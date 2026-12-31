obj-m += p2.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: module client check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: p2_client
p2_client: client.c p2_uapi.h rec_uapi.h
	$(HOSTCC) $(UCFLAGS) -pthread $< -o $@
p2_model: model.c
	$(HOSTCC) $(UCFLAGS) -pthread $< -o $@
check: p2_model
	./p2_model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f p2_client p2_model
