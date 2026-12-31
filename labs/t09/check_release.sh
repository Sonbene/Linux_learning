#!/bin/sh
# Compare observed guest uname -r (argument 1) to actual prepared build tree.
set -eu
if [ "$#" -lt 2 ]; then
    echo "usage: $0 GUEST_RELEASE KDIR [make args...]" >&2
    exit 2
fi
guest=$1
kdir=$2
shift 2
test -r "$kdir/.config" || { echo "missing .config" >&2; exit 2; }
built=$(make -s --no-print-directory -C "$kdir" "$@" kernelrelease)
printf 'guest=%s\nbuild=%s\n' "$guest" "$built"
if [ "$guest" != "$built" ]; then
    echo "FAIL: release mismatch" >&2
    exit 1
fi
grep -q '^CONFIG_MODULES=y$' "$kdir/.config" || {
    echo "FAIL: modules disabled" >&2; exit 1;
}
grep -q '^CONFIG_MODULE_UNLOAD=y$' "$kdir/.config" || {
    echo "FAIL: module unloading disabled" >&2; exit 1;
}
if grep -q '^CONFIG_MODVERSIONS=y$' "$kdir/.config" && [ ! -s "$kdir/Module.symvers" ]; then
    echo "FAIL: MODVERSIONS needs full-build Module.symvers" >&2; exit 1
fi
echo "PASS: basic release/config gate (not proof of ABI identity)"
