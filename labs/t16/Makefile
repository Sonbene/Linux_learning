CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
contract: contract.c ../t15/record.h
	$(CC) $(CFLAGS) $< -o $@
broken: contract.c ../t15/record.h
	$(CC) $(CFLAGS) -DBUG $< -o $@
check: contract broken
	./contract
	sh -c 'ulimit -c 0; if ./broken >/dev/null 2>&1; then exit 1; fi'
	sh bisect_demo.sh
	sh -n run_guest.sh
clean:
	rm -f contract broken
