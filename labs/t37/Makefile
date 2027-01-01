CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
clean:
	rm -f model
.PHONY: symbols-check
symbols: symbols.c
	$(CC) -std=c11 -O0 -g -Wall -Wextra -Werror $< -o $@
symbols-check: symbols
	./symbols
	nm -n symbols | grep ' worker$$'
