# T11 • RAM character device

Teaching ABI for Linux 6.12 (class_create signature from 6.4). Only build/load in a disposable VM/guest you control. The lab changes no real device registers. Do not load this module or test unload on the workstation, employer board, or hosting server. Snapshot first. Use the running guest's exact kernel headers and configuration. Do not force module loading/unloading or disable signature enforcement. If module loading is unavailable, use make check and review source; that only exercises the shared RAM policy.

## Files
- vchar.c: external kernel module.
- vchar_ram.h: shared pure bounded buffer policy.
- test.c: native user-space verification, requires a fresh module.
- model_test.c: tests the same RAM policy header on any Linux C compiler.
- Makefile: kbuild, native client and host policy test.

## Host-only
```bash
make check client
```

## Guest
```bash
uname -r
test -d "/lib/modules/$(uname -r)/build"
make
modinfo ./vchar.ko
sudo insmod ./vchar.ko
cat /sys/class/vchar/vchar/dev
ls -l /dev/vchar
sudo ./vchar_test
sudo dmesg | grep 'vchar:' | tail -20
sudo rmmod vchar
```

The client requires fresh module RAM and no other access. Run the separate shell echo/cat demonstration only after reloading; writing from a new fd overwrites from offset 0 but does not truncate. No lseek/pread/pwrite or O_APPEND. Separate opens have independent offsets. Simultaneous calls on one shared open description are outside the position-atomicity contract; serialize such calls in user space. Kernel mutex protects shared data/len.

If sysfs dev exists but node is absent, check devtmpfs/udev in the guest; the chapter explains an optional manual node using *actual* major/minor. Never overwrite an existing path. Remove only a node you created, after close and unload.

## Failure-injection (guest only)
```bash
for step in 1 2 3; do
    if sudo insmod ./vchar.ko fail_step="$step"; then
        echo "unexpected success at $step"; sudo rmmod vchar; break
    fi
    test ! -e /sys/class/vchar || break
    if grep -w vchar /proc/devices; then break; fi
done
sudo insmod ./vchar.ko
sudo ./vchar_test
sudo rmmod vchar
```

Verify logs and return codes; absence of /dev/vchar may be asynchronous. These are expected behaviors, not captured kernel execution logs. For held fd: in terminal A run sudo ./vchar_test --hold; in terminal B try sudo rmmod vchar, expect refusal while fd is open. Press Enter in A then unload normally. Never use rmmod -f. On any unexpected result stop and restore guest snapshot.
