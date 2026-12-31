# T12 — finite snapshot record
Linux userspace: make check client (model plus compile, no root). Model residual is a supplied test input, not execution of kernel uaccess.
Only in a disposable Linux VM with snapshot and matching headers: make module; modinfo labrec.ko; sudo insmod ./labrec.ko; cat /sys/class/misc/labrec/dev; ls -l /dev/labrec. After confirming device identity: sudo timeout 10s ./rec_client; sudo rmmod labrec. No force unload.
ABI: write 1..64 replaces entire record; zero length no-op; >64 EMSGSIZE; on copy failure EFAULT and no commit. Snapshot at open; no seek, no append. Dup shares offset; concurrent reads of one description are not supported as an atomic position contract. Test assumes no external writers.
