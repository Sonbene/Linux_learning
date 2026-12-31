# T13 — ioctl ABI
Linux userspace: make check client. layout asserts UAPI native offsets and command encoding; it does not execute ioctl. Optional cc -m32 with a real SDK; compat runtime requires 64-bit guest CONFIG_COMPAT and working loader.
Only in disposable VM snapshot with matching headers: make module; modinfo control.ko; sudo insmod ./control.ko; cat /sys/class/misc/labctrl/dev; ls -l /dev/labctrl; after confirming identity, sudo timeout 10s ./ctrl_client; sudo rmmod control.
GET_STATS requires readable fd, CLEAR writable. CLEAR checks request version/reserved/expected_generation. Snapshot-at-open remains immutable. Unknown command ENOTTY. No destructive operations on other devices. Do not force unload.
