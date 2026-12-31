CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check lib clean
model: model.c event_policy.h
	$(CC) $(CFLAGS) $< -o $@
raw_capture: raw_capture.c event_policy.h
	$(CC) $(CFLAGS) $< -o $@
events: events.c event_policy.h
	pkg-config --atleast-version=2.0 libgpiod
	$(CC) $(CFLAGS) $< -o $@ $$(pkg-config --cflags --libs libgpiod)
lib: events
check: model raw_capture
	./model
clean:
	rm -f model raw_capture events
