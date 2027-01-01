# T31 — boot evidence model
Run `make check` in a disposable copy. Output is synthetic; no real boot log
is parsed, no board operations, no persistent environment changes. A stage that
has not been observed is unknown, not proven failed. See lesson for QEMU
comparison using separately built artifacts and read-only U-Boot inventory.
