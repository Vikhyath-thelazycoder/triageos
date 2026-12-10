/* ticketctl.c (B5): admin CLI over tickets.dat.
 *
 * usage : ticketctl [-j] [-r room] list           table of tickets (JSON array with -j)
 *         ticketctl [-r room] --tsv               TSV for queue_report.sh / sla_monitor.sh
 *         ticketctl [-j] show ID                  one ticket
 *         ticketctl [-j] resolve|reply|refund ID  set resolved / first_reply / refunded
 *         ID is TKT-1004 or the record number 4
 * env   : DATA_DIR (default /tmp/triage)
 * exit  : 0 ok, 1 usage, 2 no such ticket, 3 storage error */
#include "ticket.h"

#include <errno.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

static int json;
static const char *room;

static void usage(void)
{
    fputs("usage: ticketctl [-j] [-r room] list | --tsv | show ID | resolve ID | reply ID | refund ID\n"
          "       ID is TKT-1004 or 4\n", stderr);
    exit(1);
}

static const char *clock_str(int64_t t, char *buf, size_t n)
{
    if (!t)
        return "-";
    time_t tt = (time_t)t;
    struct tm tm;
    localtime_r(&tt, &tm);
    strftime(buf, n, "%Y-%m-%d %H:%M:%S", &tm);
    return buf;
}

static int want(const struct ticket *t)
{
    return !room || strcmp(t->room, room) == 0;
}

/* ---- list / tsv ---- */

struct list_state { int n; int64_t now; };

static int list_row(const struct ticket *t, void *arg)
{
    struct list_state *s = arg;
    if (!want(t))
        return 0;
    if (json) {
        if (s->n)
            putchar(',');
        ticket_json(stdout, t);
    } else {
        char due[32];
        if (t->resolved)
            snprintf(due, sizeof due, "-");
        else if (t->due >= s->now)
            snprintf(due, sizeof due, "%llds", (long long)(t->due - s->now));
        else
            snprintf(due, sizeof due, "-%llds", (long long)(s->now - t->due));
        printf("TKT-%-5d %-3s%s %-9s %-9s %-14s %-8s %8s  %-8s %.40s\n",
               TICKET_NAME_BASE + t->id, t->priority, t->escalated ? "^" : " ", t->severity,
               t->category, t->team, t->room, due, t->resolved ? "resolved" : "open", t->text);
    }
    s->n++;
    return 0;
}

static int tsv_row(const struct ticket *t, void *arg)
{
    (void)arg;
    if (want(t))
        printf("TKT-%d\t%s\t%lld\t%lld\t%lld\t%lld\t%s\t%s\t%s\t%s\t%d\t%.2f\n",
               TICKET_NAME_BASE + t->id, t->room, (long long)t->created, (long long)t->due,
               (long long)t->first_reply, (long long)t->resolved, t->category, t->severity,
               t->priority, t->team, t->escalated, t->confidence);
    return 0;
}

/* ---- updates ---- */

struct change { const char *what; int64_t now; };

static int apply(struct ticket *t, void *arg)
{
    struct change *c = arg;
    if (strcmp(c->what, "resolve") == 0 && !t->resolved)
        t->resolved = c->now;
    else if (strcmp(c->what, "reply") == 0 && !t->first_reply)
        t->first_reply = c->now;
    else if (strcmp(c->what, "refund") == 0 && !t->refunded)
        t->refunded = 1;
    else
        return 0;                                /* already done: nothing to write */
    return 1;
}

static void show(const struct ticket *t)
{
    if (json) {
        ticket_json(stdout, t);
        putchar('\n');
        return;
    }
    char b1[32], b2[32], b3[32], b4[32];
    printf("TKT-%d (record %d, offset %d)\n"
           "  room        %s\n  status      %s%s%s\n"
           "  category    %s\n  severity    %s\n  priority    %s%s\n  team        %s\n"
           "  confidence  %.2f\n  created     %s\n  due         %s\n"
           "  first reply %s\n  resolved    %s\n  text        %s\n",
           TICKET_NAME_BASE + t->id, t->id, t->id * TICKET_SIZE, t->room,
           t->resolved ? "resolved" : "open", t->refunded ? ", refunded" : "", "",
           t->category, t->severity, t->priority, t->escalated ? " (escalated by sla_daemon)" : "",
           t->team, t->confidence, clock_str(t->created, b1, sizeof b1), clock_str(t->due, b2, sizeof b2),
           clock_str(t->first_reply, b3, sizeof b3), clock_str(t->resolved, b4, sizeof b4), t->text);
}

static int fail_store(void)
{
    fprintf(stderr, "ticketctl: tickets.dat: %s\n", strerror(errno));
    return 3;
}

int main(int argc, char **argv)
{
    for (int i = 1; i < argc; i++)               /* getopt is short-options only */
        if (strcmp(argv[i], "--tsv") == 0)
            argv[i] = "tsv";
    int opt;
    while ((opt = getopt(argc, argv, "jr:")) != -1) {
        if (opt == 'j')
            json = 1;
        else if (opt == 'r')
            room = optarg;
        else
            usage();
    }
    if (optind >= argc)
        usage();
    const char *cmd = argv[optind];
    const char *arg = optind + 1 < argc ? argv[optind + 1] : NULL;
    if (optind + 2 < argc)
        usage();

    int fd = store_open();
    if (fd == -1)
        return fail_store();

    if (strcmp(cmd, "list") == 0 || strcmp(cmd, "tsv") == 0) {
        if (arg)
            usage();
        struct list_state s = { 0, (int64_t)time(NULL) };
        int tsv = cmd[0] == 't';
        if (tsv)
            puts("id\troom\tcreated\tdue\tfirst_reply\tresolved\tcategory\tseverity\tpriority\tteam\tescalated\tconfidence");
        else if (json)
            putchar('[');
        else
            printf("%-9s %-4s %-9s %-9s %-14s %-8s %8s  %-8s %s\n",
                   "ID", "PRI", "SEVERITY", "CATEGORY", "TEAM", "ROOM", "DUE", "STATUS", "TEXT");
        if (store_scan(fd, tsv ? tsv_row : list_row, &s) == -1)
            return fail_store();
        if (json && !tsv)
            puts("]");
        else if (!tsv && s.n == 0)
            puts("(no tickets)");
        return 0;
    }

    if (!arg)
        usage();
    int id = ticket_parse_id(arg);
    if (id == -1)
        usage();
    struct ticket t;

    if (strcmp(cmd, "show") == 0) {
        int r = store_read(fd, id, &t);
        if (r == -1)
            return fail_store();
        if (r == 1) {
            fprintf(stderr, "ticketctl: no ticket %s\n", arg);
            return 2;
        }
        show(&t);
        return 0;
    }

    if (strcmp(cmd, "resolve") == 0 || strcmp(cmd, "reply") == 0 || strcmp(cmd, "refund") == 0) {
        struct change c = { cmd, (int64_t)time(NULL) };
        int r = store_update(fd, id, apply, &c);  /* fcntl write lock on this record only */
        if (r == -1)
            return fail_store();
        if (r == 2) {
            fprintf(stderr, "ticketctl: no ticket %s\n", arg);
            return 2;
        }
        if (store_read(fd, id, &t) != 0)
            return fail_store();
        if (r == 1) {
            char type[24];
            snprintf(type, sizeof type, "ticket.%s", cmd);
            log_event(t.room, type, id, "ticketctl");
        }
        if (json) {
            show(&t);
        } else {
            printf("TKT-%d %s%s\n", TICKET_NAME_BASE + id,
                   strcmp(cmd, "resolve") == 0 ? "resolved" : strcmp(cmd, "reply") == 0 ? "first reply recorded" : "refunded",
                   r == 1 ? "" : " (already)");
        }
        return 0;
    }
    usage();
    return 1;
}
