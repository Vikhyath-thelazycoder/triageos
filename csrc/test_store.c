/* test_store.c (TB-1): 100 processes append a ticket at the same moment;
 * every record must come out whole, with 100 distinct ids. Also checks
 * read, update and scan. Uses its own DATA_DIR so it never touches real data. */
#include "ticket.h"

#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

#define WRITERS 100

static int fails;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL " __VA_ARGS__); putchar('\n'); } } while (0)

static int count_cb(const struct ticket *t, void *arg)
{
    (void)t;
    ++*(int *)arg;
    return 0;
}

static int resolve_fn(struct ticket *t, void *arg)
{
    t->resolved = *(int64_t *)arg;
    return 1;
}

int main(void)
{
    char dir[64];
    snprintf(dir, sizeof dir, "/tmp/triage-test-%d", (int)getpid());
    if (mkdir(dir, 0700) == -1) {
        perror(dir);
        return 1;
    }
    setenv("DATA_DIR", dir, 1);

    int go[2];                                   /* children wait on this pipe: a starting gun */
    if (pipe(go) == -1) {
        perror("pipe");
        return 1;
    }
    for (int i = 0; i < WRITERS; i++) {
        pid_t pid = fork();
        if (pid == -1) {
            perror("fork");
            return 1;
        }
        if (pid == 0) {
            char c;
            close(go[1]);
            if (read(go[0], &c, 1) == -1) {      /* returns 0 (EOF) when the parent closes */
            }
            int fd = store_open();
            struct ticket t;
            memset(&t, 0, sizeof t);
            char text[64];
            snprintf(text, sizeof text, "writer %d pid %d", i, (int)getpid());
            copy_field(t.text, sizeof t.text, text);
            copy_field(t.room, sizeof t.room, "test");
            copy_field(t.priority, sizeof t.priority, "P2");
            t.created = i;
            _exit(fd >= 0 && store_append(fd, &t) > 0 ? 0 : 1);
        }
    }
    close(go[0]);
    close(go[1]);                                /* fire: all children start writing */
    int bad_exit = 0, st;
    while (wait(&st) > 0)
        if (!WIFEXITED(st) || WEXITSTATUS(st) != 0)
            bad_exit++;
    CHECK(bad_exit == 0, "%d writers failed", bad_exit);

    int fd = store_open();
    CHECK(store_count(fd) == WRITERS + 1, "count %d, want %d (header + %d)", store_count(fd), WRITERS + 1, WRITERS);
    int seen[WRITERS] = { 0 };
    for (int id = 1; id <= WRITERS; id++) {
        struct ticket t;
        int r = store_read(fd, id, &t);
        int w, p;
        CHECK(r == 0, "record %d unreadable (%d)", id, r);
        if (r == 0 && sscanf(t.text, "writer %d pid %d", &w, &p) == 2 && w >= 0 && w < WRITERS
            && t.created == w && strcmp(t.room, "test") == 0)
            seen[w]++;
        else
            CHECK(0, "record %d corrupt: '%.40s'", id, t.text);
    }
    for (int w = 0; w < WRITERS; w++)
        CHECK(seen[w] == 1, "writer %d stored %d times", w, seen[w]);

    int64_t when = 1765370000;
    CHECK(store_update(fd, 4, resolve_fn, &when) == 1, "update 4");
    struct ticket t4;
    CHECK(store_read(fd, 4, &t4) == 0 && t4.resolved == when, "resolved not persisted");
    CHECK(store_update(fd, WRITERS + 5, resolve_fn, &when) == 2, "update of missing id");
    CHECK(store_read(fd, 0, &t4) == 1, "header must not read as a ticket");
    int n = 0;
    store_scan(fd, count_cb, &n);
    CHECK(n == WRITERS, "scan saw %d", n);
    CHECK(ticket_parse_id("TKT-1004") == 4 && ticket_parse_id("4") == 4 && ticket_parse_id("TKT-") == -1
          && ticket_parse_id("x") == -1 && ticket_parse_id("0") == -1, "ticket_parse_id");
    char cut[6];
    copy_field(cut, sizeof cut, "ab\xe2\x82\xb9z");   /* "ab₹z": the ₹ must not be split */
    CHECK(strcmp(cut, "ab\xe2\x82\xb9") == 0, "utf8 cut");
    copy_field(cut, sizeof cut, "abcd\xe2\x82\xb9");
    CHECK(strcmp(cut, "abcd") == 0, "utf8 cut at boundary");

    close(fd);
    char cmd[128];
    snprintf(cmd, sizeof cmd, "rm -rf '%s'", dir);
    if (system(cmd) != 0) {
    }
    if (fails)
        return 1;
    printf("ok: TB-1 %d concurrent writers -> %d distinct whole records\n", WRITERS, WRITERS);
    return 0;
}
