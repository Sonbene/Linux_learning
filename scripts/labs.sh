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


cd ../t07
make check
# The pipe is preloaded and all writers are closed before collector starts.
python3 - <<'PYTEST'
import os, subprocess
r, w = os.pipe()
os.write(w, bytes.fromhex("a5 00 00 00 00"))
os.close(w)
p = subprocess.run(["./collector", "1000"], stdin=r, capture_output=True, timeout=5)
os.close(r)
assert p.returncode == 0 and p.stdout == b"0 0 \n"
assert p.stderr == b"accepted=1 status=0\n"
print("PASS: HUP after queued frame")
PYTEST
cd ../t08
make OUT=out-host check inspect > build.log
grep -F 'PASS: 10000 frames' build.log
CC=cc sh manifest.sh out-host
# GNU/Linux host: missing interpreter experiment on a private executable.
cc $CFLAGS abi.c -o normal
cc $CFLAGS abi.c -Wl,--dynamic-linker="$PWD/nonexistent-loader" -o broken-loader
./normal
python3 - <<'PYTEST'
import subprocess
from pathlib import Path
assert Path("broken-loader").exists()
try:
    subprocess.run(["./broken-loader"], check=True, timeout=5)
except FileNotFoundError:
    print("PASS: missing PT_INTERP yields ENOENT")
else:
    raise AssertionError("expected ENOENT")
PYTEST
cd ../t09
cc $CFLAGS guest_probe.c -o guest_probe
# This is native host smoke only. Keep private cmdline output local.
PATH="$PWD:$tmp/t08/out-host:$PATH" sh smoke.sh > probe.log
grep -Fx 'PASS: P1 smoke in current environment' probe.log
# Synthetic build-tree fixture: test script branches without pretending to boot.
mkdir fixture
printf 'kernelrelease:\n\t@echo 6.12-fixture\n' > fixture/Makefile
printf 'CONFIG_MODULES=y\nCONFIG_MODULE_UNLOAD=y\n' > fixture/.config
sh check_release.sh 6.12-fixture fixture
if sh check_release.sh wrong-release fixture; then exit 1; fi
printf 'CONFIG_MODVERSIONS=y\n' >> fixture/.config
if sh check_release.sh 6.12-fixture fixture; then exit 1; fi
printf 'fixture only\n' > fixture/Module.symvers
sh check_release.sh 6.12-fixture fixture
printf 'CONFIG_MODULES=n\n' > fixture/.config
if sh check_release.sh 6.12-fixture fixture; then exit 1; fi
echo 'PASS: synthetic release-gate branches (not kernel build)'
cd ../t10
make check

cd ../t11
# Host-only: shared buffer policy and userspace-client compilation.
# Never load a kernel module in the build/test host.
make check client

cd ../t12
make check client
cd ../t13
make check client
cd ../t14
make check client
for run in 1 2 3 4 5 6 7 8 9 10; do timeout 5s ./fifo_model; done
# Force tight contention; do not modify the downloadable sources.
sed -i 's/^#define FIFO_CAP 8$/#define FIFO_CAP 1/' fifo_uapi.h
make check
timeout 5s ./fifo_model

cd ../t15
make check client
cd ../t16
make check
cd ../t17
make check
cd ../t18
make check
if pkg-config --atleast-version=2.0 libgpiod 2>/dev/null; then
    make lib
else
    echo 'SKIP libgpiod 2.x SDK (raw v2 capture client compiled)'
fi
cd ../t19
make check client
cd ../t20
make check

cd ../t21
make check
sh -n dt-check.sh
if command -v dtc >/dev/null 2>&1 && command -v fdtget >/dev/null 2>&1; then
    make dt-check
else
    echo 'SKIP dtc/fdtget (T21 C cell and ranges model tested)'
fi

cd ../t22
make check
sh -n dt-check.sh
if command -v dtc >/dev/null 2>&1 && command -v fdtget >/dev/null 2>&1 && command -v fdtoverlay >/dev/null 2>&1; then
    make dt-check
else
    echo 'SKIP dtc/fdtget/fdtoverlay (T22 C/Python marker model tested)'
fi
cd ../t23
make check
cd ../t24
make check
cd ../t25
make check
cd ../t26
make check
sh -n dt-check.sh
if command -v dtc >/dev/null 2>&1 && command -v fdtget >/dev/null 2>&1 && command -v fdtoverlay >/dev/null 2>&1; then
    make dt-check
else
    echo 'SKIP dtc/fdtget/fdtoverlay (T26 C polarity/lifetime model tested)'
fi

cd ../t27
make check
sh -n dt-check.sh
if command -v dtc >/dev/null 2>&1 && command -v fdtget >/dev/null 2>&1; then
    make dt-check
else
    echo 'SKIP dtc/fdtget (T27 pinctrl model tested)'
fi
cd ../t28
make check
cd ../t29
make check
cd ../t30
make check
sh -n dt-check.sh
if command -v dtc >/dev/null 2>&1 && command -v fdtget >/dev/null 2>&1; then
    make dt-check
else
    echo 'SKIP dtc/fdtget (T30 PWM policy model tested)'
fi
cd ../t31
make check
cd ../t32
make check
cd ../t33
make check
cd ../t34
make check
cd ../t35
make check
cd ../t36
make check
cd ../t37
make check
make symbols-check
cd ../t38
make check
cd ../t39
make check
make threads-check
cd ../t40
make check
cd ../t41
make check
cd ../t42
make check
cd ../t43
make check
cd ../t44
make check
cd ../t45
make check
cd ../t46
make check
cd ../t47
make check
cd ../t48
make check

# Integrated projects P1–P5: reproducible Linux-host evidence only.
cd "$root"
python3 labs/projects/check.py all
