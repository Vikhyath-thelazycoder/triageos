/* test_ticket.c: checks the on-disk record layout the whole engine relies on. */
#include <assert.h>
#include <stddef.h>
#include <stdio.h>
#include "ticket.h"

int main(void)
{
    assert(sizeof(struct ticket) == TICKET_SIZE);
    assert(offsetof(struct ticket, created) % 8 == 0);   /* 64-bit times stay aligned */
    assert(offsetof(struct ticket, text) + TICKET_TEXT <= TICKET_SIZE);
    printf("ok: struct ticket = %zu bytes, text at offset %zu\n",
           sizeof(struct ticket), offsetof(struct ticket, text));
    return 0;
}
