obj-m += control.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: module client check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: ctrl_client
ctrl_client: client.c rec_uapi.h
	$(HOSTCC) $(UCFLAGS) $< -o $@
layout: layout.c rec_uapi.h
	$(HOSTCC) $(UCFLAGS) $< -o $@
check: layout
	./layout
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f ctrl_client layout
