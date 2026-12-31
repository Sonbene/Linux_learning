#!/bin/sh
set -eu
export LC_ALL=C
root=$(pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
unzip -q public/labs.zip -d "$tmp/package"
diff -r labs "$tmp/package/labs"
cp -R labs/* "$tmp/"
cd "$tmp/t01"
cc -std=c11 -Wall -Wextra -Werror intro_io.c -o intro_io
./intro_io > intro.log
grep -Fx "at end: 0" intro.log
grep -Fx "from start: 4, ABCD" intro.log
make
./offset | grep -Fx 'w=4 n=0 data=[]'
make observe
cc -std=c11 -Wall -Wextra shared.c -o shared
./shared | grep -Fx 'A B A'
sed -i '/ssize_t n = read/i\    if (lseek(fd, 0, SEEK_SET) < 0) { close(fd); return 1; }' offset.c
make check
cc -std=c11 -Wall -Wextra -Werror names.c -o names
./names
cd ../t02
for f in borrow packet; do cc -std=c11 -Wall -Wextra -Werror "$f.c" -o "$f"; done
./borrow | grep -F 'view=58 copy=41 bytes=3'
./packet
cc -std=c11 -Wall -Wextra -Werror owned_packet.c -o owned_packet
./owned_packet
cd ../t03
make check
touch queue.h
make -n check | grep queue.c
make check
make clean check
cc -std=c11 -Wall -Wextra -Werror -pthread queue.c thread_queue.c -o thread_queue
timeout 15s ./thread_queue
cp queue.h original.h
for cap in 1 6; do
    sed "s/^#define CAP 4$/#define CAP $cap/" original.h > queue.h
    cc -std=c11 -Wall -Wextra -Werror -pthread queue.c thread_queue.c -o thread_queue
    timeout 15s ./thread_queue
done
mv original.h queue.h
sed "s/RECORDS = 10000/RECORDS = 0/" thread_queue.c > empty_queue.c
cc -std=c11 -Wall -Wextra -Werror -pthread queue.c empty_queue.c -o empty_queue
timeout 15s ./empty_queue
cd ../t04
CFLAGS="-std=c11 -Wall -Wextra -Wpedantic -Werror -g"
cc $CFLAGS -fPIE -pie maps.c -o maps
./maps > maps.out
./maps > second.out
readelf -SW maps | grep -q '.bss'
test "$(wc -l <maps.out)" -eq 5
readelf -lW maps | grep -q LOAD
cc $CFLAGS bank.c -o bank
./bank
cc $CFLAGS pages.c -o pages
./pages
cd ../t05
cc $CFLAGS -DLEAK_LAB "$root/tests/decoder.c" -o probe_leak
./probe_leak
cc $CFLAGS "$root/tests/decoder.c" -o probe_clean
./probe_clean
cc $CFLAGS -Og -fno-inline -DBUG_LAB decoder.c -o broken
if ./broken >failure.log; then echo "Bug fixture should fail"; exit 1; fi
grep -Fx 'heartbeat=-1 normal=2 short=-1' failure.log
cc $CFLAGS -Og -fno-inline decoder.c -o fixed
./fixed
cc $CFLAGS -O2 decoder.c -o fast
./fast
cc $CFLAGS -O0 -DLEAK_LAB decoder.c -o leaky
./leaky
cc $CFLAGS -O0 decoder.c -o clean
./clean
cc $CFLAGS -O1 -fno-omit-frame-pointer -fsanitize=address,undefined decoder.c -o sanitized
./sanitized
if command -v gdb >/dev/null 2>&1; then
    gdb -q -nx -batch -x inspect.gdb ./broken > debug.log
    grep -q '#0 .*decode' debug.log
    grep -q '#1 .*main' debug.log
else echo 'SKIP gdb (not installed)'; fi
if command -v valgrind >/dev/null 2>&1; then
    rc=0
    valgrind --leak-check=full --show-leak-kinds=definite --errors-for-leak-kinds=definite --error-exitcode=77 ./leaky 2>leaks.log || rc=$?
    test "$rc" -eq 77
    grep -q 'definitely lost: 4 bytes' leaks.log
    valgrind --leak-check=full --show-leak-kinds=definite --errors-for-leak-kinds=definite --error-exitcode=77 ./clean
else echo 'SKIP valgrind (not installed)'; fi
cc $CFLAGS unwind.c -o unwind
./unwind
cd ../t06
cc $CFLAGS offsets.c -o offsets
./offsets
cc $CFLAGS stream.c -o stream
./stream
cc $CFLAGS events.c -o events
./events
cc $CFLAGS "$root/tests/interrupted.c" -o interrupted
./interrupted
if [ "${TRACE_LABS:-0}" = 1 ]; then
    strace -f -yy -o offsets.log -e trace=openat,dup,read,pread64,lseek,write,close ./offsets
    grep -q 'pread64(.*"D", 1, 3)' offsets.log
    strace -f -yy -o stream.log -e trace=read,write,close,lseek ./stream
cc $CFLAGS events.c -o events
./events
    grep -q ESPIPE stream.log
    grep -q EAGAIN stream.log
else echo 'SKIP strace (set TRACE_LABS=1 on a Linux host with ptrace)'; fi

cd ../t11
# Host-only: shared buffer policy and userspace-client compilation.
# Never load a kernel module in the build/test host.
make check client
