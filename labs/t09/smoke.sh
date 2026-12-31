#!/bin/sh
# Execute in lab guest, with collector/probe in PATH.
set -eu
guest_probe
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
printf '\245\003\000\000A\000B\172' > "$tmp/input"
collector 3000 < "$tmp/input" > "$tmp/out" 2> "$tmp/log"
printf '0 3 410042\n' > "$tmp/expected"
cmp "$tmp/out" "$tmp/expected"
grep -Fx 'accepted=1 status=0' "$tmp/log"
printf '\245\003\000' > "$tmp/truncated"
rc=0
collector 3000 < "$tmp/truncated" > "$tmp/out" 2> "$tmp/log" || rc=$?
test "$rc" -eq 3
test ! -s "$tmp/out"
grep -Fx 'accepted=0 status=3' "$tmp/log"
echo 'PASS: P1 smoke in current environment'
