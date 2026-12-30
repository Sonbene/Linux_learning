CFLAGS := -std=c11 -Wall -Wextra -Wpedantic -g -MMD -MP
obj := main.o queue.o
check: run
	./run
run: $(obj)
	$(CC) $(LDFLAGS) $^ -o $@
-include $(obj:.o=.d)
.PHONY: check clean
clean:
	rm -f run main.o queue.o main.d queue.d
