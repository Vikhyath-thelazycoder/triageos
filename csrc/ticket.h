/* ticket.h: one complaint as a fixed 512-byte record.
 * Record n lives at byte offset n * sizeof(struct ticket) in tickets.dat,
 * so lseek() reaches any ticket in O(1) and fcntl() can lock exactly one record.
 * Record 0 is a header; tickets are numbered from 1 (id = record index).
 * Outside the engine a ticket is named TKT-<1000 + id>, e.g. id 4 = TKT-1004. */
#ifndef TICKET_H
#define TICKET_H

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

#define TICKET_SIZE 512
#define TICKET_TEXT 360
#define TICKET_NAME_BASE 1000

struct ticket {
    int32_t id;
    int32_t escalated;
    int32_t refunded;
    float   confidence;
    int64_t created;
    int64_t due;
    int64_t first_reply;
    int64_t resolved;
    char    room[16];
    char    category[12];
    char    severity[10];
    char    priority[4];
    char    team[20];
    char    text[TICKET_TEXT];
    char    pad[TICKET_SIZE - 16 - 32 - 16 - 12 - 10 - 4 - 20 - TICKET_TEXT];
};

_Static_assert(sizeof(struct ticket) == TICKET_SIZE, "struct ticket must be exactly 512 bytes");

/* ---- ticket_store.c: storage and helpers shared by every program ---- */

/* Paths: $DATA_DIR (default /tmp/triage), created 0750 and made absolute. */
const char *data_dir(void);
int  data_path(char *buf, size_t n, const char *file);

/* Store: tickets.dat with fcntl record locks. All return -1 on error (errno set). */
int  store_open(void);                                   /* open(O_RDWR|O_CREAT, 0640) */
int  store_count(int fd);                                /* records incl. header (fstat) */
int  store_append(int fd, struct ticket *t);             /* assigns t->id; returns it */
int  store_read(int fd, int id, struct ticket *t);       /* 0 ok, 1 no such ticket */
/* Lock record id for writing, read it, let fn change it (fn returns 1 if it did),
 * write it back, unlock. Returns fn's result, 2 if no such ticket, or -1. */
int  store_update(int fd, int id, int (*fn)(struct ticket *, void *), void *arg);
/* Calls cb for every ticket in id order; stops early if cb returns non-zero. */
int  store_scan(int fd, int (*cb)(const struct ticket *, void *), void *arg);

/* SLA seconds per priority P0..P4; defaults, overridden by $DATA_DIR/sla.tsv ("P1\t120"). */
void sla_load(long sla[5]);
int  prio_index(const char *p);                          /* "P0".."P4" -> 0..4, else -1 */

/* Ticket names and parsing. */
int  ticket_parse_id(const char *s);                     /* "TKT-1004" or "4" -> 4; -1 bad */

/* Text helpers. */
void copy_field(char *dst, size_t n, const char *src);   /* zero-filled, UTF-8 safe cut */
size_t utf8_cut(const char *s, size_t n);                /* largest len <= n on a char boundary */
void json_str(FILE *f, const char *s);
void ticket_json(FILE *f, const struct ticket *t);

/* events.log: "epoch\troom\ttype\tid\tdetail\n", one write() with O_APPEND. Returns bytes. */
long log_event(const char *room, const char *type, int id, const char *detail);

#endif
