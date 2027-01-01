# T33 — offline lab

Run `make check` in a disposable copy. The model is synthetic and does not access hardware, bootloader storage, kernel memory or production devices. Read the lesson for prerequisites, expected results, optional guest work and limitations.

For optional U-Boot integration, copy labinfo.c into cmd/ in a disposable v2025.01 source checkout, register the object only for CONFIG_SANDBOX, build sandbox and test read-only commands. The host model is not an upstream ABI smoke test.
