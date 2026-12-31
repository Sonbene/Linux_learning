CC ?= cc
OUT ?= out
CFLAGS ?= -O2 -g
WARN = -std=c11 -Wall -Wextra -Wpedantic -Werror
.PHONY: all check inspect clean
all: $(OUT)/collector $(OUT)/abi
$(OUT):
	mkdir -p "$@"
$(OUT)/collector: ../t07/collector.c | $(OUT)
	$(CC) $(CPPFLAGS) $(CFLAGS) $(WARN) $(LDFLAGS) $< $(LDLIBS) -o $@
$(OUT)/abi: abi.c | $(OUT)
	$(CC) $(CPPFLAGS) $(CFLAGS) $(WARN) $(LDFLAGS) $< $(LDLIBS) -o $@
check: all
	python3 ../t07/test_collector.py "$(OUT)/collector" 10000
	"$(OUT)/abi"
inspect: all
	file "$(OUT)/collector"
	readelf -h -l -d -W "$(OUT)/collector"
clean:
	rm -f "$(OUT)/collector" "$(OUT)/abi"
