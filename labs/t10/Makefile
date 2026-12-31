ifneq ($(KERNELRELEASE),)
obj-m := lifecycle.o
else
KDIR ?= /lib/modules/$(shell uname -r)/build
CC ?= cc
.PHONY: module check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
check:
	$(CC) -std=c11 -Wall -Wextra -Wpedantic -Werror model.c -o model
	./model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f model
endif
