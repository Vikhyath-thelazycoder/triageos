# Part B build. Same flags on macOS clang and Debian gcc; warnings are errors.
CC      ?= cc
CFLAGS  ?= -std=c11 -D_POSIX_C_SOURCE=200809L -O2 -Wall -Wextra -Werror -pedantic
BIN     := ../bin
PROGS   :=
TESTS   := $(BIN)/test_ticket

.PHONY: all test clean

all: $(addprefix $(BIN)/,$(PROGS)) $(TESTS)

$(BIN):
	mkdir -p $(BIN)

$(BIN)/%: %.c ticket.h | $(BIN)
	$(CC) $(CFLAGS) -o $@ $<

test: all
	@for t in $(TESTS); do $$t || exit 1; done

clean:
	rm -rf $(BIN)
