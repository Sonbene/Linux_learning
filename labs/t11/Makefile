# Linux >= 6.4, target header tree chosen explicitly.
obj-m += vchar.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2

.PHONY: all module client check clean
all: module client
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: vchar_test
vchar_test: test.c vchar_ram.h
	$(HOSTCC) $(UCFLAGS) test.c -o $@
vchar_model: model_test.c vchar_ram.h
	$(HOSTCC) $(UCFLAGS) model_test.c -o $@
check: vchar_model
	./vchar_model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f vchar_test vchar_model
