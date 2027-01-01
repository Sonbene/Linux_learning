ifneq ($(KERNELRELEASE),)
obj-m := elm_platform.o
else
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
KDIR ?= /lib/modules/$(shell uname -r)/build
.PHONY: check module clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
clean:
	rm -f model
endif
