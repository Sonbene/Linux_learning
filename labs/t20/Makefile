CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
debounce: debounce.c
	$(CC) $(CFLAGS) $< -o $@
check: debounce
	python3 test_debounce.py
clean:
	rm -f debounce
