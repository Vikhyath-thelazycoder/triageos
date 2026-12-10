/* ticket_store.c: fixed-size ticket records with fcntl() record locks,
 * plus the small helpers every engine program shares (paths, SLA table,
 * JSON output, events.log).
 *
 * Locking protocol (all locks are advisory fcntl locks, released on close):
 *   byte 0          header lock: held while a new id is chosen and written,
 *                   so two writers can never get the same id
 *   [id*512, 512)   record lock: F_WRLCK to write a ticket, F_RDLCK to read it
 * Always header before record, never the other way round, so no deadlock. */
#include "ticket.h"

#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

static int lock(int fd, short type, off_t start, off_t len)
{
    struct flock fl;
    memset(&fl, 0, sizeof fl);
    fl.l_type = type;
    fl.l_whence = SEEK_SET;
    fl.l_start = start;
    fl.l_len = len;
    while (fcntl(fd, F_SETLKW, &fl) == -1)      /* blocks until the range is free */
        if (errno != EINTR)                      /* a signal (e.g. SIGALRM) is not an error */
            return -1;
    return 0;
}

static int unlock(int fd, off_t start, off_t len)
{
    return lock(fd, F_UNLCK, start, len);
}

/* ---------------------------------------------------------------- paths */

const char *data_dir(void)
{
    static char dir[PATH_MAX];
    if (dir[0])
        return dir;
    const char *d = getenv("DATA_DIR");
    if (!d || !*d)
        d = "/tmp/triage";
    if (mkdir(d, 0750) == -1 && errno != EEXIST) {
        /* fall through: open() of a file inside will report the real error */
    }
    char cwd[PATH_MAX];                          /* make it absolute, so a daemon can chdir("/") */
    int r = -1;
    if (d[0] != '/' && getcwd(cwd, sizeof cwd))
        r = snprintf(dir, sizeof dir, "%s/%s", cwd, d);
    if (r < 0 || (size_t)r >= sizeof dir)        /* absolute already, or too long to join */
        snprintf(dir, sizeof dir, "%s", d);
    return dir;
}

int data_path(char *buf, size_t n, const char *file)
{
    int r = snprintf(buf, n, "%s/%s", data_dir(), file);
    return (r < 0 || (size_t)r >= n) ? -1 : 0;
}

/* ---------------------------------------------------------------- store */

int store_open(void)
{
    char path[PATH_MAX];
    if (data_path(path, sizeof path, "tickets.dat") == -1) {
        errno = ENAMETOOLONG;
        return -1;
    }
    return open(path, O_RDWR | O_CREAT, 0640);
}

int store_count(int fd)
{
    struct stat st;
    if (fstat(fd, &st) == -1)
        return -1;
    return (int)(st.st_size / TICKET_SIZE);     /* a torn tail record is ignored */
}

static int write_record(int fd, const struct ticket *t, int id)
{
    if (lseek(fd, (off_t)id * TICKET_SIZE, SEEK_SET) == -1)
        return -1;
    ssize_t w = write(fd, t, TICKET_SIZE);
    if (w != TICKET_SIZE) {
        if (w >= 0)
            errno = EIO;
        return -1;
    }
    return 0;
}

int store_append(int fd, struct ticket *t)
{
    int id = -1;
    if (lock(fd, F_WRLCK, 0, 1) == -1)
        return -1;
    int n = store_count(fd);
    if (n == -1)
        goto out;
    if (n == 0) {                                /* new file: write the header record */
        struct ticket h;
        memset(&h, 0, sizeof h);
        copy_field(h.text, sizeof h.text, "TriageOS tickets.dat v1 (512-byte records)");
        if (write_record(fd, &h, 0) == -1)
            goto out;
        n = 1;
    }
    t->id = n;
    if (lock(fd, F_WRLCK, (off_t)n * TICKET_SIZE, TICKET_SIZE) == -1)
        goto out;
    if (write_record(fd, t, n) == 0)
        id = n;
    unlock(fd, (off_t)n * TICKET_SIZE, TICKET_SIZE);
out:
    {
        int e = errno;
        unlock(fd, 0, 1);
        errno = e;
    }
    return id;
}

int store_read(int fd, int id, struct ticket *t)
{
    int n = store_count(fd);
    if (n == -1)
        return -1;
    if (id < 1 || id >= n)
        return 1;
    off_t off = (off_t)id * TICKET_SIZE;
    if (lock(fd, F_RDLCK, off, TICKET_SIZE) == -1)
        return -1;
    ssize_t r = pread(fd, t, TICKET_SIZE, off);
    int e = errno;
    unlock(fd, off, TICKET_SIZE);
    if (r != TICKET_SIZE) {
        errno = r < 0 ? e : EIO;
        return -1;
    }
    return t->id == id ? 0 : 1;                  /* a zeroed hole is not a ticket */
}

int store_update(int fd, int id, int (*fn)(struct ticket *, void *), void *arg)
{
    int n = store_count(fd);
    if (n == -1)
        return -1;
    if (id < 1 || id >= n)
        return 2;
    off_t off = (off_t)id * TICKET_SIZE;
    struct ticket t;
    int rc = -1;
    if (lock(fd, F_WRLCK, off, TICKET_SIZE) == -1)
        return -1;
    if (pread(fd, &t, TICKET_SIZE, off) != TICKET_SIZE)
        goto out;
    if (t.id != id) {
        rc = 2;
        goto out;
    }
    rc = fn(&t, arg);
    if (rc == 1 && write_record(fd, &t, id) == -1)
        rc = -1;
out:
    {
        int e = errno;
        unlock(fd, off, TICKET_SIZE);
        errno = e;
    }
    return rc;
}

int store_scan(int fd, int (*cb)(const struct ticket *, void *), void *arg)
{
    int n = store_count(fd);
    if (n == -1)
        return -1;
    for (int id = 1; id < n; id++) {
        struct ticket t;
        int r = store_read(fd, id, &t);
        if (r == -1)
            return -1;
        if (r == 0 && cb(&t, arg))
            break;
    }
    return 0;
}

/* ---------------------------------------------------------------- SLA */

void sla_load(long sla[5])
{
    static const long def[5] = { 60, 120, 300, 900, 3600 };  /* demo-scaled, see PART_A A2 */
    memcpy(sla, def, sizeof def);
    char path[PATH_MAX];
    if (data_path(path, sizeof path, "sla.tsv") == -1)
        return;
    FILE *f = fopen(path, "r");
    if (!f)
        return;
    char p[8];
    long secs;
    while (fscanf(f, "%7s %ld", p, &secs) == 2) {
        int i = prio_index(p);
        if (i >= 0 && secs > 0)
            sla[i] = secs;
    }
    fclose(f);
}

int prio_index(const char *p)
{
    if (p[0] == 'P' && p[1] >= '0' && p[1] <= '4' && p[2] == '\0')
        return p[1] - '0';
    return -1;
}

int ticket_parse_id(const char *s)
{
    int base = 0;
    if (strncmp(s, "TKT-", 4) == 0) {
        s += 4;
        base = TICKET_NAME_BASE;
    }
    if (!*s)
        return -1;
    char *end;
    errno = 0;
    long v = strtol(s, &end, 10);
    if (*end || errno || v - base < 1 || v - base > INT_MAX)
        return -1;
    return (int)(v - base);
}

/* ---------------------------------------------------------------- text */

size_t utf8_cut(const char *s, size_t n)
{
    size_t len = strlen(s);
    if (len <= n)
        return len;
    while (n > 0 && ((unsigned char)s[n] & 0xC0) == 0x80)  /* inside a multi-byte char */
        n--;
    return n;
}

void copy_field(char *dst, size_t n, const char *src)
{
    memset(dst, 0, n);                           /* no stale bytes reach the disk */
    memcpy(dst, src, utf8_cut(src, n - 1));
}

void json_str(FILE *f, const char *s)
{
    fputc('"', f);
    for (; *s; s++) {
        unsigned char c = (unsigned char)*s;
        if (c == '"' || c == '\\')
            fprintf(f, "\\%c", c);
        else if (c == '\n')
            fputs("\\n", f);
        else if (c == '\t')
            fputs("\\t", f);
        else if (c < 0x20 || c == 0x7f)
            fprintf(f, "\\u%04x", c);
        else
            fputc(c, f);
    }
    fputc('"', f);
}

static void json_time(FILE *f, const char *key, int64_t v)
{
    if (v)
        fprintf(f, ",\"%s\":%lld", key, (long long)v);
    else
        fprintf(f, ",\"%s\":null", key);
}

void ticket_json(FILE *f, const struct ticket *t)
{
    fprintf(f, "{\"id\":\"TKT-%d\",\"num\":%d,\"room\":", TICKET_NAME_BASE + t->id, t->id);
    json_str(f, t->room);
    fputs(",\"category\":", f);
    json_str(f, t->category);
    fputs(",\"severity\":", f);
    json_str(f, t->severity);
    fputs(",\"priority\":", f);
    json_str(f, t->priority);
    fputs(",\"team\":", f);
    json_str(f, t->team);
    fprintf(f, ",\"confidence\":%.2f,\"status\":\"%s\",\"escalated\":%s,\"refunded\":%s",
            t->confidence, t->resolved ? "resolved" : "open",
            t->escalated ? "true" : "false", t->refunded ? "true" : "false");
    json_time(f, "created", t->created);
    json_time(f, "due", t->due);
    json_time(f, "first_reply", t->first_reply);
    json_time(f, "resolved", t->resolved);
    fputs(",\"text\":", f);
    json_str(f, t->text);
    fputc('}', f);
}

/* ---------------------------------------------------------------- events.log */

static void clean(char *dst, size_t n, const char *src)
{
    copy_field(dst, n, src ? src : "");
    for (char *p = dst; *p; p++)
        if (*p == '\t' || *p == '\n' || *p == '\r')
            *p = ' ';
}

long log_event(const char *room, const char *type, int id, const char *detail)
{
    char path[PATH_MAX], r[32], ty[32], d[400], line[512];
    if (data_path(path, sizeof path, "events.log") == -1)
        return -1;
    clean(r, sizeof r, room);
    clean(ty, sizeof ty, type);
    clean(d, sizeof d, detail);
    int len = snprintf(line, sizeof line, "%lld\t%s\t%s\t%d\t%s\n",
                       (long long)time(NULL), r, ty, id, d);
    if (len < 0)
        return -1;
    if ((size_t)len >= sizeof line)
        len = sizeof line - 1, line[len - 1] = '\n';
    int fd = open(path, O_WRONLY | O_APPEND | O_CREAT, 0640);
    if (fd == -1)
        return -1;
    ssize_t w = write(fd, line, (size_t)len);    /* one write with O_APPEND: lines never interleave */
    close(fd);
    return w;
}
