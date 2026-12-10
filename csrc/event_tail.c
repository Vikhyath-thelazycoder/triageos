/* event_tail.c (B4): `tail -f` written with system calls. Prints only lines
 * appended after it starts; feeds the live terminal panel on the API screen.
 *
 *   open -> fstat -> lseek(SEEK_END) -> loop { fstat; grew? read + write(1);
 *   shrank? lseek(0) (truncated); replaced (new inode)? reopen; nanosleep 200 ms }
 *
 * usage : event_tail [-a] [FILE]     -a: print existing content first
 *         FILE defaults to $DATA_DIR/events.log; waits for it to appear
 * exit  : 0 when stdout closes or on SIGTERM/SIGINT, 1 usage */
#include "ticket.h"

#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

static volatile sig_atomic_t stop;
static void on_term(int s) { (void)s; stop = 1; }

static void nap(void)
{
    struct timespec ts = { 0, 200 * 1000000L };  /* 200 ms */
    nanosleep(&ts, NULL);                        /* EINTR just ends the nap early */
}

static int open_wait(const char *path)
{
    int fd;
    while ((fd = open(path, O_RDONLY)) == -1 && !stop) {
        if (errno != ENOENT)
            return -1;
        nap();
    }
    return fd;
}

int main(int argc, char **argv)
{
    int opt, from_start = 0;
    while ((opt = getopt(argc, argv, "a")) != -1) {
        if (opt != 'a') {
            fprintf(stderr, "usage: event_tail [-a] [FILE]\n");
            return 1;
        }
        from_start = 1;
    }
    char path[PATH_MAX];
    if (optind < argc)
        snprintf(path, sizeof path, "%s", argv[optind]);
    else if (data_path(path, sizeof path, "events.log") == -1)
        return 1;

    struct sigaction sa;
    memset(&sa, 0, sizeof sa);
    sigemptyset(&sa.sa_mask);
    sa.sa_handler = on_term;
    sigaction(SIGTERM, &sa, NULL);
    sigaction(SIGINT, &sa, NULL);
    sa.sa_handler = SIG_IGN;
    sigaction(SIGPIPE, &sa, NULL);               /* reader gone -> write() fails -> exit 0 */

    int fd = open_wait(path);
    if (fd == -1) {
        if (stop)
            return 0;
        perror(path);
        return 1;
    }
    off_t off = from_start ? 0 : lseek(fd, 0, SEEK_END);

    char buf[4096];
    while (!stop) {
        struct stat st, now;
        if (fstat(fd, &st) == -1)
            break;
        if (stat(path, &now) == 0 && (now.st_ino != st.st_ino || now.st_dev != st.st_dev)) {
            close(fd);                           /* log was replaced (rotated): follow the new one */
            if ((fd = open_wait(path)) == -1)
                break;
            off = 0;
            continue;
        }
        if (st.st_size < off) {                  /* truncated: start again from the top */
            off = lseek(fd, 0, SEEK_SET);
        } else if (st.st_size > off) {
            if (lseek(fd, off, SEEK_SET) == -1)
                break;
            ssize_t r = 0;
            while (off < st.st_size && (r = read(fd, buf, sizeof buf)) > 0) {
                for (ssize_t done = 0; done < r;) {
                    ssize_t w = write(1, buf + done, (size_t)(r - done));
                    if (w == -1) {
                        if (errno == EINTR)
                            continue;
                        return 0;                /* EPIPE: nobody is listening */
                    }
                    done += w;
                }
                off += r;
            }
            if (r == -1 && errno != EINTR)
                break;
            continue;                           /* check again at once: more may have come */
        }
        nap();
    }
    if (fd != -1)
        close(fd);
    return 0;
}
