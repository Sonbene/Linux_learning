#!/bin/sh
# Invoke from labs/t08; record relative artifact names for verification.
set -eu
out=${1:-out}
cc=${CC:-cc}
(
    printf 'compiler='
    "$cc" -dumpmachine
    "$cc" --version | sed -n '1p'
    printf 'sysroot='
    "$cc" -print-sysroot
    printf '\n'
    file "$out/collector"
    readelf -h -l -d -W "$out/collector"
) > "$out/build-info.txt"
(cd "$out" && sha256sum collector abi build-info.txt > SHA256SUMS)
(cd "$out" && sha256sum -c SHA256SUMS)
