obj-m += labrec.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: module client check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: rec_client
rec_client: client.c
	$(HOSTCC) $(UCFLAGS) $< -o $@
rec_model: model.c record.h
	$(HOSTCC) $(UCFLAGS) $< -o $@
check: rec_model
	./rec_model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f rec_client rec_model
