CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Wpedantic -O0 -g3
offset: offset.c
	$(CC) $(CFLAGS) $< -o $@
.PHONY: trace check clean
trace: offset
	strace -yy -o trace.txt -e trace=openat,unlink,read,write,lseek,pread64,close ./offset
check: offset
	@./offset > actual.txt && grep -Fx 'w=4 n=4 data=[ABCD]' actual.txt
clean:
	rm -f offset offset-observe actual.txt trace.txt
.PHONY: observe
observe: offset.c
	$(CC) $(CFLAGS) -DOBSERVE $< -o offset-observe
	./offset-observe
