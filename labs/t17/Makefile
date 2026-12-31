CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
map_model: map_model.c
	$(CC) $(CFLAGS) $< -o $@
inventory: inventory.c
	$(CC) $(CFLAGS) $< -o $@
check: map_model inventory
	./map_model
	sh -n sim.sh
clean:
	rm -f map_model inventory
