CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check dt-check clean
cells: cells.c
	$(CC) $(CFLAGS) $< -o $@
check: cells
	./cells
dt-check:
	sh dt-check.sh
clean:
	rm -f cells board.dtb disabled.dtb roundtrip.dts
