obj-m += fifo.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: module client check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: fifo_client
fifo_client: client.c fifo_uapi.h
	$(HOSTCC) $(UCFLAGS) -pthread $< -o $@
fifo_model: model.c fifo_uapi.h
	$(HOSTCC) $(UCFLAGS) -pthread $< -o $@
check: fifo_model
	./fifo_model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f fifo_client fifo_model
