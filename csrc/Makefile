# Part B build. Same flags on macOS clang and Debian gcc; warnings are errors.
CC      ?= cc
CFLAGS  ?= -std=c11 -D_POSIX_C_SOURCE=200809L -O2 -Wall -Wextra -Werror -pedantic
BIN     := ../bin
PROGS   := triage_worker sla_daemon event_tail ticketctl
TESTS   := test_ticket test_store
LIB     := ticket_store.c

.PHONY: all test clean

all: $(addprefix $(BIN)/,$(PROGS) $(TESTS))

$(BIN):
	mkdir -p $(BIN)

# Every program links the shared store; each stays a single static binary.
$(BIN)/%: %.c $(LIB) ticket.h | $(BIN)
	$(CC) $(CFLAGS) -o $@ $< $(LIB)

test: all
	@for t in $(TESTS); do $(BIN)/$$t || exit 1; done

clean:
	rm -rf $(BIN)
