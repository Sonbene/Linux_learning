#!/bin/sh
# Run only after manually loading p2.ko in a disposable VM with devtmpfs.
set -eu
[ "$#" -eq 3 ] && [ "$1" = --guest ] ||
    { echo "usage: $0 --guest /absolute/p2_client /new/report-dir" >&2; exit 2; }
client=$2
out=$3
[ "$(id -u)" = 0 ] && [ -d /sys/module/p2 ] &&
    [ -c /dev/p2ctl ] && [ -x "$client" ] ||
    { echo 'guest module/client prerequisites missing' >&2; exit 2; }
mkdir "$out"  # refuse an existing report; keep the first evidence
uname -r > "$out/release.txt"
sha256sum "$client" > "$out/client.sha256"
dmesg > "$out/dmesg.before"
printf 'round\tstatus\n' > "$out/status.tsv"
rc=0
for i in $(seq 1 100); do
    status=0
    timeout 15s "$client" > "$out/run-$i.stdout" 2> "$out/run-$i.stderr" || status=$?
    printf '%s\t%s\n' "$i" "$status" >> "$out/status.tsv"
    if [ "$status" -ne 0 ]; then rc=1; break; fi
done
dmesg > "$out/dmesg.after"
# Detect a lost baseline rather than silently treating wrapped logs as clean.
python3 - "$out" <<'PY'
import pathlib,sys
p=pathlib.Path(sys.argv[1])
before=(p/'dmesg.before').read_bytes()
after=(p/'dmesg.after').read_bytes()
if not after.startswith(before):
    print("INCONCLUSIVE: kernel log baseline changed",file=sys.stderr)
    raise SystemExit(2)
(p/'dmesg.new').write_bytes(after[len(before):])
PY
if grep -Ei 'WARNING:|BUG:|KASAN:|KCSAN:|Oops:' "$out/dmesg.new"; then rc=1; fi
if [ "$rc" -ne 0 ]; then
    echo 'FAIL: preserve first failure and investigate; no force unload' >&2
    exit 1
fi
echo 'PASS: 100 client runs; inspect full new kernel log manually'
