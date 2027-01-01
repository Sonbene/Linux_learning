# T43 — bounded telemetry collector (Linux host)
Run `make check` in a disposable copy with GCC/Clang and Make; no root.
The program creates its own private temporary directory under /tmp, writes
only synthetic telemetry inside it and removes its own known files on success.
Do not pass a device, mount, or production directory. Assertions must remain
enabled; a failed assertion may leave that private directory for inspection.
The replay uses real write/fsync/rename/read and synthetic timing/source.
ENOSPC/EINTR/short writes are injected through a wrapper, not a filled disk.
The fixed 24-byte frame is a new P5 teaching format, not the T07 wire ABI.
The single-thread model does not implement persistent restart IDs, concurrent
writers, live device adapters, real power loss, or a strict wall-clock fsync bound.
The five subcommands are independent; no external loop or hardware required.
For optional host RSS: `/usr/bin/time -v ./gateway replay`. Compare results
under the same filesystem/toolchain. Never infer target timing from host.
