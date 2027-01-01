CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check dt-check clean
marker: marker.c
	$(CC) $(CFLAGS) $< -o $@
check: marker
	python3 test_marker.py
dt-check:
	sh dt-check.sh
clean:
	rm -f marker
