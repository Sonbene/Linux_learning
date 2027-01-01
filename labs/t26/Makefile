ifneq ($(KERNELRELEASE),)
obj-m := elm_led.o
else
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
KDIR ?= /lib/modules/$(shell uname -r)/build
.PHONY: check module dt-check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
busy: busy.c
	$(CC) $(CFLAGS) $< -o $@
check: model busy
	./model
dt-check:
	sh dt-check.sh
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
clean:
	rm -f model busy
endif
