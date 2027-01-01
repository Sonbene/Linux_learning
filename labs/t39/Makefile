CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
clean:
	rm -f model
.PHONY: threads-check
threads: safe_threads.c
	$(CC) $(CFLAGS) -pthread $< -o $@
threads-check: threads
	./threads
