/* sla_daemon.c (B3): escalate tickets whose SLA ran out, driven by signals.
 *
 *   setitimer(1 s) --SIGALRM--> tick: scan tickets.dat; for each open ticket with
 *   now > due and not yet escalated: priority one level up (P2 -> P1), escalated = 1,
 *   new due = now + SLA(new priority); "ESCALATE room TKT-n old new" -> sla.fifo
 *
 *   SIGUSR1 reload $DATA_DIR/sla.tsv      SIGTERM / SIGINT  clean exit 0
 *   SIGPIPE ignored: a vanished FIFO reader is EPIPE, then we reopen later
 *
 * usage : sla_daemon [-d]      -d: detach (fork + setsid + chdir /), else foreground
 * env   : DATA_DIR (default /tmp/triage)
 * exit  : 0 on SIGTERM, 1 usage, 2 setup error */
#include "ticket.h"

#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

/* Handlers only set flags; all real work happens in the main loop. */
static volatile sig_atomic_t got_tick, got_reload, got_term;
static void on_alarm(int s) { (void)s; got_tick = 1; }
static void on_usr1(int s)  { (void)s; got_reload = 1; }
static void on_term(int s)  { (void)s; got_term = 1; }

static long sla[5];
static int fifo_fd = -1;
static char fifo_path[PATH_MAX];

#define MAX_BATCH 256
struct due_list { int n; int id[MAX_BATCH]; int64_t now; };

static int find_breached(const struct ticket *t, void *arg)
{
    struct due_list *d = arg;
    if (!t->resolved && !t->escalated && t->due > 0 && d->now > t->due && d->n < MAX_BATCH)
        d->id[d->n++] = t->id;
    return 0;
}

struct bump { int64_t now; char old[4], new[4]; };

static int escalate(struct ticket *t, void *arg)
{
    struct bump *b = arg;
    if (t->resolved || t->escalated || b->now <= t->due)   /* re-check under the write lock */
        return 0;
    int p = prio_index(t->priority);
    if (p < 0)
        p = 4;
    int np = p > 0 ? p - 1 : 0;
    b->old[0] = b->new[0] = 'P';
    b->old[1] = (char)('0' + p);
    b->new[1] = (char)('0' + np);
    b->old[2] = b->new[2] = '\0';
    copy_field(t->priority, sizeof t->priority, b->new);
    t->escalated = 1;
    t->due = b->now + sla[np];
    return 1;
}

static void fifo_send(const char *line)
{
    if (fifo_fd == -1)                           /* no reader yet: ENXIO, try again next tick */
        fifo_fd = open(fifo_path, O_WRONLY | O_NONBLOCK);
    if (fifo_fd == -1)
        return;
    if (write(fifo_fd, line, strlen(line)) == -1 && (errno == EPIPE || errno == EBADF)) {
        close(fifo_fd);                          /* reader went away (SIGPIPE ignored) */
        fifo_fd = -1;
    }
}

static void check(int store)
{
    struct due_list d = { 0, { 0 }, (int64_t)time(NULL) };
    if (store_scan(store, find_breached, &d) == -1) {
        log_event("-", "sla.error", 0, strerror(errno));
        return;
    }
    for (int i = 0; i < d.n; i++) {
        struct bump b = { d.now, "", "" };
        if (store_update(store, d.id[i], escalate, &b) != 1)
            continue;
        struct ticket t;
        if (store_read(store, d.id[i], &t) != 0)
            continue;
        char line[96], detail[64];
        snprintf(line, sizeof line, "ESCALATE %s TKT-%d %s %s\n",
                 t.room, TICKET_NAME_BASE + t.id, b.old, b.new);
        snprintf(detail, sizeof detail, "%s -> %s (SIGALRM)", b.old, b.new);
        log_event(t.room, "ticket.escalated", t.id, detail);
        fifo_send(line);
    }
}

static void daemonize(void)
{
    pid_t pid = fork();
    if (pid == -1) {
        perror("fork");
        exit(2);
    }
    if (pid > 0)
        _exit(0);                                /* parent returns to the shell */
    setsid();                                    /* new session, no controlling terminal */
    if (chdir("/") == -1) {
    }
    umask(027);
    int null = open("/dev/null", O_RDWR);
    if (null != -1) {
        dup2(null, 1);
        dup2(null, 2);
        if (null > 2)
            close(null);
    }
}

int main(int argc, char **argv)
{
    int opt, detach = 0;
    while ((opt = getopt(argc, argv, "d")) != -1) {
        if (opt != 'd') {
            fprintf(stderr, "usage: sla_daemon [-d]\n");
            return 1;
        }
        detach = 1;
    }
    data_dir();                                  /* resolve DATA_DIR to an absolute path first */
    if (data_path(fifo_path, sizeof fifo_path, "sla.fifo") == -1)
        return 2;
    if (detach)
        daemonize();

    int null = open("/dev/null", O_RDONLY);      /* a daemon reads nothing from stdin */
    if (null != -1) {
        dup2(null, 0);
        if (null > 0)
            close(null);
    }

    struct stat st;
    if (mkfifo(fifo_path, 0640) == -1 && errno != EEXIST) {
        perror(fifo_path);
        return 2;
    }
    if (stat(fifo_path, &st) == -1 || !S_ISFIFO(st.st_mode)) {
        fprintf(stderr, "sla_daemon: %s exists and is not a FIFO\n", fifo_path);
        return 2;
    }
    int store = store_open();
    if (store == -1) {
        perror("tickets.dat");
        return 2;
    }

    struct sigaction sa;
    memset(&sa, 0, sizeof sa);
    sigemptyset(&sa.sa_mask);
    sa.sa_handler = on_alarm;
    sigaction(SIGALRM, &sa, NULL);
    sa.sa_handler = on_usr1;
    sigaction(SIGUSR1, &sa, NULL);
    sa.sa_handler = on_term;
    sigaction(SIGTERM, &sa, NULL);
    sigaction(SIGINT, &sa, NULL);
    sa.sa_handler = SIG_IGN;
    sigaction(SIGPIPE, &sa, NULL);

    sla_load(sla);
    char msg[64];
    snprintf(msg, sizeof msg, "started pid %d, tick 1s", (int)getpid());
    log_event("-", "sla.start", 0, msg);

    struct itimerval it = { { 1, 0 }, { 1, 0 } };
    setitimer(ITIMER_REAL, &it, NULL);

    while (!got_term) {
        /* pause() sleeps until any signal. A signal landing between the flag checks and
         * pause() waits at most one tick, because the timer keeps firing. */
        if (!got_tick && !got_reload)
            pause();
        if (got_reload) {
            got_reload = 0;
            sla_load(sla);
            snprintf(msg, sizeof msg, "reloaded P0=%ld P1=%ld P2=%ld P3=%ld P4=%ld",
                     sla[0], sla[1], sla[2], sla[3], sla[4]);
            log_event("-", "sla.reload", 0, msg);
        }
        if (got_tick) {
            got_tick = 0;
            check(store);
        }
    }

    struct itimerval off = { { 0, 0 }, { 0, 0 } };
    setitimer(ITIMER_REAL, &off, NULL);
    if (fifo_fd != -1)
        close(fifo_fd);                          /* reader sees EOF */
    close(store);
    log_event("-", "sla.stop", 0, "SIGTERM, clean exit");
    return 0;
}
