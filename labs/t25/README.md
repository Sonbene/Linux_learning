# T25 — staging/release safety
make check: creates independent A/B synthetic staging sets in a temporary
directory, rejects swapped DTB, missing file, wrong revision/release and extra
files, restores a copy of A. C model tests a bounded trial and fallback. The
manifest verifies exact bytes and target contract, not signature or boot.
For real staging use a private directory, actual kernel/DTB/modules/firmware,
a target-specific manifest and independent trusted expected board/release.
Do NOT flash a disk or update bootloader from this lab. A real A/B updater
needs power-fail-safe metadata, signature/trust, persistence and health policy.
