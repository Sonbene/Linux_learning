CC ?= cc
CFLAGS ?= -O2 -g
WARN = -std=c11 -Wall -Wextra -Wpedantic -Werror
.PHONY: all check clean
all: collector pty_demo
collector: collector.c
	$(CC) $(CPPFLAGS) $(CFLAGS) $(WARN) $(LDFLAGS) $< $(LDLIBS) -o $@
pty_demo: pty_demo.c
	$(CC) $(CPPFLAGS) $(CFLAGS) $(WARN) $(LDFLAGS) $< $(LDLIBS) -lutil -o $@
check: all
	python3 test_collector.py ./collector 100
	timeout 5s ./pty_demo
clean:
	rm -f collector pty_demo
