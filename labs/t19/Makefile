ifneq ($(KERNELRELEASE),)
obj-m := threshold.o
else
KDIR ?= /lib/modules/$(shell uname -r)/build
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check client module clean
model: model.c threshold.h
	$(CC) $(CFLAGS) $< -o $@
client: client.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
clean:
	rm -f model client
endif
