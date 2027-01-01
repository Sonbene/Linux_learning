CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 stage.py --test
clean:
	rm -f model
