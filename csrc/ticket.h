/* ticket.h: one complaint as a fixed 512-byte record.
 * Record n lives at byte offset n * sizeof(struct ticket) in tickets.dat,
 * so lseek() reaches any ticket in O(1) and fcntl() can lock exactly one record. */
#ifndef TICKET_H
#define TICKET_H

#include <stdint.h>

#define TICKET_SIZE 512
#define TICKET_TEXT 360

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

#endif
