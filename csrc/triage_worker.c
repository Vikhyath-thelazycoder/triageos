/* triage_worker.c (B2): one process per complaint.
 *
 *   complaint on stdin --> [worker] --pipe--> [sh triage.sh] --pipe--> [worker]
 *                              |                                         |
 *                              +--> tickets.dat (fcntl lock, lseek, write)
 *                              +--> events.log  (O_APPEND)
 *                              +--> JSON {ticket, trace} on stdout
 *
 * usage : triage_worker [room] < complaint.txt     (room: a-z 0-9 -, max 15)
 * env   : DATA_DIR (default /tmp/triage), TRIAGE_SH (default shell/triage.sh)
 * exit  : 0 ok, 1 usage / no text, 2 classifier failed, 3 storage error
 * Every step in the trace is a real system call, timed with CLOCK_MONOTONIC. */
#include "ticket.h"

#include <errno.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#define MAX_IN   1000                            /* bytes of complaint we keep */
#define MAX_OUT  4096                            /* triage.sh prints one short line */
#define TIMEOUT  10                              /* seconds before the child is killed */

struct step {
    const char *name, *where;
    char call[96], detail[200];
    long ret, us;                                /* us < 0: not timed */
    int pid;
};
static struct step steps[16];
static int nsteps;
static struct timespec t0;
static volatile pid_t child;                     /* for the alarm handler */

static long elapsed_us(void)
{
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (t.tv_sec - t0.tv_sec) * 1000000L + (t.tv_nsec - t0.tv_nsec) / 1000;
}

static struct step *add(const char *name, const char *where, long ret, long started, int pid)
{
    struct step *s = &steps[nsteps < 15 ? nsteps++ : 15];
    s->name = name;
    s->where = where;
    s->ret = ret;
    s->us = started < 0 ? -1 : elapsed_us() - started;
    s->pid = pid;
    s->call[0] = s->detail[0] = '\0';
    return s;
}

static void on_alarm(int sig)
{
    (void)sig;
    if (child > 0)
        kill(-child, SIGKILL);                   /* whole group: sh and its awk/grep children */
}

/* Output: {"ok":..,"error":..,"ticket":..,"reasons":[..],"scores":{..},"trace":{..}} */
static char *f_reasons = "", *f_scores = "";

static void print_list(const char *s, const char *sep, int as_object)
{
    putchar(as_object ? '{' : '[');
    int first = 1;
    while (*s) {
        s += strspn(s, " ");
        size_t n = strcspn(s, sep);
        char item[200];
        snprintf(item, sizeof item, "%.*s", (int)(n < sizeof item ? n : sizeof item - 1), s);
        s += n;
        s += strspn(s, sep);
        char *eq = strchr(item, '=');
        if (!*item || (as_object && !eq))
            continue;
        if (!first)
            putchar(',');
        first = 0;
        if (as_object) {
            *eq = '\0';
            json_str(stdout, item);
            printf(":%.4g", atof(eq + 1));
        } else {
            json_str(stdout, item);
        }
    }
    putchar(as_object ? '}' : ']');
}

static int finish(int code, const char *error, const struct ticket *t)
{
    printf("{\"ok\":%s,\"error\":", code == 0 ? "true" : "false");
    if (error)
        json_str(stdout, error);
    else
        fputs("null", stdout);
    fputs(",\"ticket\":", stdout);
    if (t)
        ticket_json(stdout, t);
    else
        fputs("null", stdout);
    fputs(",\"reasons\":", stdout);
    print_list(f_reasons, ";", 0);
    fputs(",\"scores\":", stdout);
    print_list(f_scores, ",", 1);
    printf(",\"trace\":{\"pid\":%d,\"total_us\":%ld,\"steps\":[", (int)getpid(), elapsed_us());
    for (int i = 0; i < nsteps; i++) {
        struct step *s = &steps[i];
        printf("%s{\"n\":%d,\"name\":", i ? "," : "", i + 1);
        json_str(stdout, s->name);
        fputs(",\"where\":", stdout);
        json_str(stdout, s->where);
        if (s->call[0]) {
            fputs(",\"call\":", stdout);
            json_str(stdout, s->call);
        }
        printf(",\"ret\":%ld,\"pid\":%d", s->ret, s->pid);
        if (s->us >= 0)
            printf(",\"us\":%ld", s->us);
        if (s->detail[0]) {
            fputs(",\"detail\":", stdout);
            json_str(stdout, s->detail);
        }
        putchar('}');
    }
    puts("]}}");
    return code;
}

static int valid_room(const char *r)
{
    size_t n = strlen(r);
    if (n < 1 || n > 15)
        return 0;
    for (; *r; r++)
        if (!((*r >= 'a' && *r <= 'z') || (*r >= '0' && *r <= '9') || *r == '-'))
            return 0;
    return 1;
}

static int one_of(const char *s, const char *const *set)
{
    for (; *set; set++)
        if (strcmp(s, *set) == 0)
            return 1;
    return 0;
}

int main(int argc, char **argv)
{
    clock_gettime(CLOCK_MONOTONIC, &t0);
    int me = (int)getpid();
    const char *room = argc > 1 ? argv[1] : "live";
    if (argc > 2 || !valid_room(room)) {
        fprintf(stderr, "usage: triage_worker [room] < complaint.txt   (room: a-z 0-9 -, max 15)\n");
        return 1;
    }
    const char *script = getenv("TRIAGE_SH");
    if (!script || !*script)
        script = "shell/triage.sh";

    struct sigaction sa;
    memset(&sa, 0, sizeof sa);
    sa.sa_handler = SIG_IGN;
    sigaction(SIGPIPE, &sa, NULL);               /* a dead child gives EPIPE, not death */
    sa.sa_handler = on_alarm;
    sigemptyset(&sa.sa_mask);
    sigaction(SIGALRM, &sa, NULL);               /* no SA_RESTART: blocked calls get EINTR */

    /* 1. read the complaint: keep MAX_IN bytes, drain the rest so the writer never blocks */
    char text[MAX_IN + 1];
    size_t len = 0, total = 0;
    long s = elapsed_us();
    for (;;) {
        char buf[1024];
        ssize_t r = read(0, buf, sizeof buf);
        if (r == -1 && errno == EINTR)
            continue;
        if (r <= 0)
            break;
        size_t keep = len < MAX_IN ? MAX_IN - len : 0;
        if (keep > (size_t)r)
            keep = (size_t)r;
        memcpy(text + len, buf, keep);
        len += keep;
        total += (size_t)r;
    }
    text[len] = '\0';
    len = utf8_cut(text, len);                   /* never cut a ₹ in half */
    text[len] = '\0';
    struct step *st = add("Read complaint", "triage_worker.c", (long)len, s, me);
    snprintf(st->call, sizeof st->call, "read(0, buf, %d)", MAX_IN);
    if (total > len)
        snprintf(st->detail, sizeof st->detail, "%zu bytes, truncated to %zu", total, len);
    else
        snprintf(st->detail, sizeof st->detail, "%zu bytes from stdin", len);
    if (strspn(text, " \t\r\n") == len)
        return finish(1, "no text on stdin", NULL);

    /* 2-3. two pipes: parent -> child (complaint), child -> parent (result) */
    int to_child[2], from_child[2];
    s = elapsed_us();
    if (pipe(to_child) == -1 || pipe(from_child) == -1)
        return finish(2, strerror(errno), NULL);
    st = add("Create pipes", "triage_worker.c", 0, s, me);
    snprintf(st->call, sizeof st->call, "pipe() x2");
    snprintf(st->detail, sizeof st->detail, "to child fd %d->%d, from child fd %d->%d",
             to_child[1], to_child[0], from_child[1], from_child[0]);

    /* 4. fork */
    s = elapsed_us();
    pid_t pid = fork();
    if (pid == -1)
        return finish(2, strerror(errno), NULL);
    if (pid == 0) {                              /* child: stdin/stdout become the pipes */
        setpgid(0, 0);                           /* own process group, so a timeout kills it all */
        dup2(to_child[0], 0);
        dup2(from_child[1], 1);
        close(to_child[0]);
        close(to_child[1]);
        close(from_child[0]);
        close(from_child[1]);
        execl("/bin/sh", "sh", script, (char *)NULL);  /* fixed path, no user arguments */
        _exit(127);
    }
    setpgid(pid, pid);                           /* both sides set it: no race with the alarm */
    child = pid;
    alarm(TIMEOUT);
    st = add("Spawn classifier", "triage_worker.c", (long)pid, s, me);
    snprintf(st->call, sizeof st->call, "fork()");
    snprintf(st->detail, sizeof st->detail, "child pid %d", (int)pid);

    st = add("Exec triage.sh", "child process", 0, -1, (int)pid);
    snprintf(st->call, sizeof st->call, "dup2(pipe,0) + dup2(pipe,1) + execl(\"/bin/sh\")");
    snprintf(st->detail, sizeof st->detail, "sh %s", script);

    close(to_child[0]);
    close(from_child[1]);

    /* 5. send the complaint, then close so the child sees EOF */
    s = elapsed_us();
    ssize_t w = write(to_child[1], text, len);   /* len <= 1000 < PIPE_BUF: one atomic write */
    close(to_child[1]);
    st = add("Write to pipe", "triage_worker.c", (long)w, s, me);
    snprintf(st->call, sizeof st->call, "write(%d, text, %zu) + close", to_child[1], len);

    /* 6. read the classifier's answer */
    char out[MAX_OUT];
    size_t olen = 0;
    s = elapsed_us();
    for (;;) {
        ssize_t r = read(from_child[0], out + olen, sizeof out - 1 - olen);
        if (r == -1 && errno == EINTR && child > 0)
            continue;
        if (r <= 0 || (olen += (size_t)r) == sizeof out - 1)
            break;
    }
    out[olen] = '\0';
    close(from_child[0]);
    st = add("Read from pipe", "triage_worker.c", (long)olen, s, me);
    snprintf(st->call, sizeof st->call, "read(%d, buf, %d)", from_child[0], MAX_OUT - 1);

    /* 7. reap the child and check how it ended */
    int status = 0;
    s = elapsed_us();
    pid_t wr;
    while ((wr = waitpid(pid, &status, 0)) == -1 && errno == EINTR)
        ;
    alarm(0);
    child = 0;
    st = add("Wait for child", "triage_worker.c", (long)wr, s, me);
    snprintf(st->call, sizeof st->call, "waitpid(%d, &status, 0)", (int)pid);
    if (WIFEXITED(status))
        snprintf(st->detail, sizeof st->detail, "exit status %d", WEXITSTATUS(status));
    else if (WIFSIGNALED(status))
        snprintf(st->detail, sizeof st->detail, "killed by signal %d%s", WTERMSIG(status),
                 WTERMSIG(status) == SIGKILL ? " (timeout)" : "");
    if (!WIFEXITED(status) || WEXITSTATUS(status) != 0) {
        char err[sizeof st->detail + 32];
        snprintf(err, sizeof err, "classifier failed: %s", st->detail);
        return finish(2, err, NULL);
    }

    /* 8. parse "category severity priority team confidence reasons scores" */
    char *field[7] = { 0 };
    char *p = out;
    out[strcspn(out, "\n")] = '\0';
    for (int i = 0; i < 7 && p; i++) {
        field[i] = p;
        p = strchr(p, '\t');
        if (p)
            *p++ = '\0';
    }
    static const char *const cats[] = { "payment", "refund", "delivery", "product", "security", "feedback", NULL };
    static const char *const sevs[] = { "critical", "high", "medium", "low", NULL };
    if (!field[4] || !one_of(field[0], cats) || !one_of(field[1], sevs) || prio_index(field[2]) < 0)
        return finish(2, "classifier output not understood", NULL);
    f_reasons = field[5] ? field[5] : "";
    f_scores = field[6] ? field[6] : "";

    struct ticket t;
    memset(&t, 0, sizeof t);
    copy_field(t.room, sizeof t.room, room);
    copy_field(t.category, sizeof t.category, field[0]);
    copy_field(t.severity, sizeof t.severity, field[1]);
    copy_field(t.priority, sizeof t.priority, field[2]);
    copy_field(t.team, sizeof t.team, field[3]);
    t.confidence = (float)atof(field[4]);
    for (char *c = text; *c; c++)                /* one line on disk */
        if (*c == '\n' || *c == '\r' || *c == '\t')
            *c = ' ';
    for (size_t e = strlen(text); e > 0 && text[e - 1] == ' '; e--)
        text[e - 1] = '\0';
    copy_field(t.text, sizeof t.text, text + strspn(text, " "));
    long sla[5];
    sla_load(sla);
    t.created = (int64_t)time(NULL);
    t.due = t.created + sla[prio_index(t.priority)];

    st = add("Naive Bayes", "triage.sh", 0, -1, (int)pid);
    snprintf(st->call, sizeof st->call, "awk -f nb_score.awk");
    snprintf(st->detail, sizeof st->detail, "%s (confidence %.2f)", t.category, t.confidence);
    st = add("Rules -> priority", "triage.sh", 0, -1, (int)pid);
    snprintf(st->call, sizeof st->call, "grep -E + case");
    snprintf(st->detail, sizeof st->detail, "%s/%s -> %s -> %s, due in %lds",
             t.category, t.severity, t.priority, t.team, sla[prio_index(t.priority)]);

    /* 9. store the ticket under a record lock */
    s = elapsed_us();
    int fd = store_open();
    int id = fd == -1 ? -1 : store_append(fd, &t);
    if (fd != -1)
        close(fd);
    if (id == -1) {
        char err[120];
        snprintf(err, sizeof err, "storage error: %s", strerror(errno));
        return finish(3, err, NULL);
    }
    st = add("Store ticket", "ticket_store.c", TICKET_SIZE, s, me);
    snprintf(st->call, sizeof st->call, "fcntl(F_SETLKW) + lseek(%ld) + write(%d)",
             (long)id * TICKET_SIZE, TICKET_SIZE);
    snprintf(st->detail, sizeof st->detail, "TKT-%d = record %d", TICKET_NAME_BASE + id, id);

    /* 10. one atomic line in events.log */
    s = elapsed_us();
    char ev[120];
    snprintf(ev, sizeof ev, "%s %s %s %.2f", t.priority, t.category, t.team, t.confidence);
    long lw = log_event(room, "ticket.created", id, ev);
    st = add("Append event", "triage_worker.c", lw, s, me);
    snprintf(st->call, sizeof st->call, "open(events.log, O_APPEND) + write");

    return finish(0, NULL, &t);
}
