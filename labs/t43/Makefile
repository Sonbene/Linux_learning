CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
gateway: gateway.c
	$(CC) $(CFLAGS) $< -o $@
check: gateway
	./gateway codec
	./gateway replay
	./gateway fault
	./gateway pipe
	./gateway tail
clean:
	rm -f gateway
