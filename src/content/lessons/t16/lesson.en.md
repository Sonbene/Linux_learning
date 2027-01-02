## 01 · From a working driver to evidence

A driver that loads and passes one command may still violate its ABI on binary input, removal or concurrency. T16 defines a test strategy for P2: contract, independent oracle, boundary partitions, negative cases, deterministic interleavings and reproducible reporting. Separate host policy, kernel build and actual guest/syscall validation. The regression lab deliberately demonstrates detection of an incorrect C-string assumption in a bounded record.

## 02 · Prerequisites and scope

Review the P2 record, ioctl and lifetime contract, and the Linux C build/test workflow. The lab needs compiler, make, Git and optional Python and guest tools per supplied scripts. KUnit, kselftest and kernel diagnostics are studied as distinct mechanisms, not necessarily run in this environment. A quoted expected log is not measured output; report actual missing features and pending hardware qualification explicitly.

## 03 · Scientific method for debugging

Define a falsifiable hypothesis, such as an embedded NUL incorrectly shortening the record. Choose a small controlled input and expected bytes/status, then run and collect evidence. If observations disagree, change the hypothesis rather than declaring success. Keep environment, initial state and exact action order so another engineer can reproduce the issue. A regression test is the stabilized form of a falsifying experiment.

```flow
Contract | State promises and limits.
Hypothesis | Predict a falsifiable outcome.
Fixture | Control input and schedule.
Oracle | Derive expected bytes, errno or state.
Observe | Capture actual output, status and metadata.
Revise | Minimize, diagnose and retain regression.
```

## 04 · An independent oracle defines correctness

For a record 00 ff 41 7f, the ABI says length is four and all four bytes must match. If both implementation and expected-value calculation use strlen, a broken behavior can pass. Derive the oracle from specification, arithmetic, a separate model or explicit expected table. Compare exact bytes, count, errno and preserved state, not just output containing PASS. Test the test itself by ensuring a known broken variant fails for the intended reason.

## 05 · Evidence tiers

Host policy tests exercise pure C parsing, byte handling and bounds. A matching Kbuild verifies inclusion, types, exports and artifact generation. Kernel unit tests can test internal primitives in a suitable kernel; kselftest or the P2 client observes userspace ABI in a real instance. Board tests cover physical timing/electrical behavior. A PASS in one tier cannot automatically promote the others. A SKIP records unavailable capability, not success or failure.

## 06 · Extracting the T15 contract

Turn each promise into preconditions and postconditions: mode and length, snapshot at open, binary preservation, conditional clear, held fd after STOP and restart isolation. For read specify which open came before the write, position and requested count. For STOP identify the active instance, outstanding sessions and worker state. Every test needs an observable oracle, bounded timeout and cleanup. A negative return must be checked against the exact promised error.

## 07 · Equivalence classes and boundaries

For maximum length 64, classify zero, 1..63, 64 and greater than 64; use 0,1,63,64,65 for boundary representatives. Test binary NUL at beginning, middle and end as well as ordinary text. Huge allocations add no value when size 65 already reaches the branch under test. Include zero-length no-op and repeated EOF. Document why each case exercises a different behavior rather than collecting random inputs.

## 08 · Negative tests and atomic failure

A failed write or clear must not partially update latest. Capture bytes, length and generation using an independent observation, attempt the invalid operation, then compare afterward. For stale CLEAR, ensure a successful intervening writer establishes the expected newer state and EAGAIN preserves it. Unknown commands and bad modes should fail exactly as defined. Avoid using errno from an unrelated setup failure as proof of the business rule.

## 09 · Concurrency: use barriers instead of random sleeps

Stress creates many schedules but does not reliably establish a specific precondition. Use a barrier or condition/pipe to guarantee reader A opens and reads a prefix before writer B replaces latest, then reader A reads the rest. The oracle is original A bytes. Model both possible open/STOP orders; check allowed outcomes rather than requiring a particular log sequence. Combine deterministic scenarios with bounded stress and record scheduling assumptions.

```flow
Reader | Open A, read prefix, signal barrier.
Writer | Wait, replace with B, signal.
Reader | Read remaining bytes of A.
Controller | STOP, old read should reject.
New reader | START, new empty instance.
```

## 10 · Binary regression: why strlen is wrong

A record is bytes plus explicit length. strlen stops at the first NUL and may over-read if there is no terminator. Replace input length calculation with validated count and compare binary buffers using memcmp of the specified length. The deliberate broken host variant should fail the known binary case; normal code must pass. Do not run the broken fixture in the kernel. Keep the regression to prevent a future refactor from reintroducing the same error.

```c
#include <assert.h>
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include "../t15/record.h"
/* Deliberate policy regression only in userspace; BUG must fail. */
static int write_model(struct record *r, const unsigned char *p,
                       unsigned n, unsigned residual)
{
    if (!n) return 0;
    if (n > REC_CAP) return -EMSGSIZE;
    if (residual) return -EFAULT;
#ifdef BUG
    /* Wrong: treating valid NUL byte as string terminator. */
    unsigned k=0; while (k<n && p[k]) ++k; n=k;
    if (!n) return 0;
#endif
    rec_replace(r,p,n);
    return (int)n;
}
int main(void)
{
    struct record r={0}, old;
    unsigned char p[65]={0,0xff,0x41,0x7f};
    assert(write_model(&r,p,64,0)==64);
    assert(write_model(&r,p,4,0)==4 && r.len==4);
    old=r;
    assert(write_model(&r,p,0,0)==0);
    assert(write_model(&r,p,65,0)==-EMSGSIZE);
    assert(write_model(&r,p,3,1)==-EFAULT);
    assert(r.len==old.len && !memcmp(r.bytes,old.bytes,REC_CAP));
    assert(write_model(&r,p+2,1,0)==1 && r.bytes[0]==0x41);
    for (unsigned i=1;i<REC_CAP;++i) assert(r.bytes[i]==0);
    puts("PASS: binary boundary and failure oracle");
}
```

## 11 · Makefile and red/green testing

The check target compiles the normal and intentionally broken variants, expects normal success and expects the broken program to fail its oracle. A missing executable or setup failure is not a valid red result; inspect the reason and build dependencies. Test automation also exercises the Git demonstration and shell syntax. Preserve stderr and exit code for unexpected failures. A passing red/green suite establishes detection of a known regression, not completeness.

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
contract: contract.c ../t15/record.h
	$(CC) $(CFLAGS) $< -o $@
broken: contract.c ../t15/record.h
	$(CC) $(CFLAGS) -DBUG $< -o $@
check: contract broken
	./contract
	sh -c 'ulimit -c 0; if ./broken >/dev/null 2>&1; then exit 1; fi'
	sh bisect_demo.sh
	sh -n run_guest.sh
clean:
	rm -f contract broken
```

## 12 · Git bisect: finding the first bad revision

Bisect searches a history between known good and known bad commits using a repeatable predicate. The test returns 0 for good, a defined failure status for bad, and 125 to skip untestable revisions; other runner/setup errors need explicit handling. It narrows a monotonic good-to-bad assumption along the commit graph. Read the resulting diff, explain why it changes the predicate, and then validate a fix rather than treating the candidate as proof by itself.

```flow
Known good | Revision passes oracle.
Known bad | Revision fails same oracle.
Midpoint | Git chooses candidate in graph.
Run | 0 good; defined failure bad; 125 skip.
Narrow | Find first-bad candidate.
Explain | Review diff, regression and fix.
```

## 13 · An isolated Git experiment

The supplied script initializes a temporary demonstration repository with purpose-built good and bad commits. It does not rewrite the learning project's branch or push to a remote. Predict the first bad revision, run the oracle and examine the selected diff. Keep a stable test outside revisions being checked in a real investigation. If one revision cannot build, skip it and acknowledge that the first bad commit may be ambiguous.

```bash
#!/bin/sh
# Creates four commits only in a disposable temp repository.
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
git config user.name 'ELM Fixture'
git config user.email 'fixture@example.invalid'
git config commit.gpgsign false
cat > check.sh <<'CHECK'
#!/bin/sh
set -eu
# Oracle: reject >64, accept 64.
[ "$(sh policy.sh 64)" = OK ] && [ "$(sh policy.sh 65)" = ERR ]
CHECK
for i in 1 2 3 4; do
    cap=64
    [ "$i" -lt 3 ] || cap=65
    printf '#!/bin/sh\nif [ "$1" -le %s ]; then echo OK; else echo ERR; fi\n' "$cap" > policy.sh
    printf '%s\n' "$i" > version
    git add policy.sh version check.sh
    git commit -qm "fixture $i"
    case "$i" in
        1) good=$(git rev-parse HEAD);;
        3) culprit=$(git rev-parse HEAD);;
    esac
done
git bisect start HEAD "$good"
git bisect run sh check.sh
test "$(git rev-parse refs/bisect/bad)" = "$culprit"
git bisect reset
echo 'PASS: isolated four-version bisect found fixture 3'
```

## 14 · Reproducible builds and module ABI matching

A module depends on kernel release, architecture, config, generated headers, compiler compatibility, exports and possibly Module.symvers for MODVERSIONS. Host uname may describe a different kernel than the target. Record source revision and build artifacts; use the exact configured build tree. Inspect vermagic and metadata, but do not force load mismatching modules. A correct build is independent of behavior after registration.

## 15 · KUnit: unit tests using kernel primitives

KUnit supplies suites, cases and assertions for in-kernel tests of state transitions, parsers and internal APIs. KUNIT_ASSERT stops a case when prerequisites fail; KUNIT_EXPECT records a failure and continues. It can run in eligible kernel/UML environments depending on configuration. Pure policy tested in userspace can complement rather than replace KUnit. Neither test by itself exercises physical peripherals, full ABI or all concurrent schedules.

```c
/* Sketch KUnit, không phải suite build sẵn của P2. */
static void record_keeps_binary(struct kunit *test)
{
    struct record r = {0};
    const unsigned char payload[] = {0, 0xff, 0x41, 0x7f};
    rec_replace(&r, payload, sizeof(payload));
    KUNIT_EXPECT_EQ(test, (size_t)r.len, sizeof(payload));
    KUNIT_EXPECT_EQ(test, memcmp(r.bytes, payload, sizeof(payload)), 0);
}
```

## 16 · kselftest: observing interfaces from outside the kernel

Linux kselftest contains userland tests and harness conventions for visible interfaces, including status and SKIP. The existing P2 client is a useful syscall-level test before any integration into a harness. Feature absence must be reported as skipped rather than pass. Keep environment checks distinct from assertion failures, exercise real return values and independent readback, and avoid marking the kernel qualified solely from host C tests.

## 17 · Sanitizers, lock debugging and observation limits

ASan and UBSan find classes of memory/undefined-behavior defects in instrumented user code; TSan may help with races where supported. KASAN instruments kernel memory accesses, KCSAN detects some races by sampling, and lockdep checks lock dependencies/context. These tools have configuration and coverage limits and may change timing. No diagnostic in one run proves absence of bugs. Read the target config, capture the first warning and retain ordinary functional tests.

## 18 · Guest runner: collect evidence like an engineer

The explicit guest runner verifies prerequisites, uses a new report directory to avoid overwriting evidence, and runs each client round with a timeout. status.tsv and before/after kernel logs record what occurred. It stops on first failure rather than masking it with later successes. Record module/kernel identity and log-analysis limitations; a warning match is a reason for investigation, not automatically a diagnosis. Run only against the designated fixture.

```bash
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
```

## 19 · Lab 1: host regression and investigation

Predict why the broken variant fails: the binary payload length differs, not a scheduling race. Build and run the normal and negative fixtures and verify actual status. Extend a local copy with a bug that keeps correct length but drops trailing bytes, then check that memcmp catches it. Record input, expected, actual and reason; ensure the normal variant still passes after improving the test.

```bash
cd labs/t16
make check
printf 'status=%s\n' "$?"
```

## 20 · Lab 2: Git bisect and history

Run the isolated Git demonstration and inspect the identified first bad commit. Verify that the learning repo's worktree and branch are unchanged if running inside it. Explain the reduction in search steps and why one consistent predicate matters. Draw a history including an unbuildable commit and reason about what 125 skip can and cannot establish. Add a red/green test for the resulting fix.

```bash
sh bisect_demo.sh
git status --short
```

## 21 · Lab 3: P2 guest soak and report

If a snapshot-capable matching guest is available, execute the bounded runner after verifying the lab module and nodes. Expected 100 successful client rounds contain up to 10,000 open/read/close operations from the client concurrency loops; they are not 10,000 distinct schedules. Report actual rounds and warnings, preserve the first failure and do not force unload a module with active clients. Without a guest, keep this evidence pending.

```bash
cd labs/t15
make module client
sudo insmod ./p2.ko
sudo timeout 15s ./p2_client
cd ../t16
report="$PWD/report-$(date +%s)"
sudo sh run_guest.sh --guest "$(realpath ../t15/p2_client)" "$report"
sudo cat "$report/status.tsv"
sudo tail -n 30 "$report/dmesg.new"
sudo rmmod p2
```

## 22 · Debugging a flaky failure after 37 rounds

Imagine round 37 times out. Earlier success neither disproves a deadlock nor identifies one. Investigate the first failing stage from stderr/stdout, current process state, stuck syscall if trace tooling permits, and new kernel diagnostics. Compare with expected lock and lifecycle ordering; test CPU resource and runner hypotheses separately. Increasing the timeout without understanding the failure is not a fix. Reduce to a controlled interleaving and add a regression.

## 23 · Bug reports and regression acceptance

Use a precise title such as held-fd GET_STATS after STOP returns stale metadata. Include version, environment, expected contract, minimal reproduction, actual evidence, suspected cause, next experiment and cleanup. For a fix, show the old version failing the same oracle and the new version passing with related tests intact. Preserve failure logs locally and do not publish private system data. Declare the verified scope and unresolved hypotheses.

## 24 · Independent challenge: a P2 release dossier

Write a matrix of at least 12 cases with tier, precondition, input, oracle, cleanup and actual status. Add a new case for one missing ABI or concurrency path, implement a host model or bounded guest test, and include a deliberate pure-C regression. Record source revision, artifact hash, compiler/kernel config and first failure. Mark unrun guest and hardware checks explicitly instead of treating a release checklist as approval.

## 25 · Engineering mindset

Predict which tests catch NUL errors versus state changes or races. Ask why repeating one case cannot replace testing a boundary. Review AI-generated test matrices for reused implementation logic in the oracle, missing state checks after errors, sleep-dependent races and inflated success claims. Demand reproduction and a counterexample, and review patches against existing binary ABI. Use evidence to decide what is known and what remains uncertain.

## 26 · Summary and next steps

Contract-driven verification transfers to GPIO, parsers, DMA and bus I/O. Read KUnit, kselftest, sanitizer and Git bisect documentation appropriate to your environment. Even under an independent, fixed failure probability p, repeated tests can miss a rare bug; real schedules may be correlated. Use deterministic tests, code review and dynamic diagnostics in addition to stress. T17 turns to GPIO identity and hardware relationships.

```formula
Probability of missing failure in N independent runs :: P_miss = pow(1−p;N) :: Assumes constant p and independent runs.
With p=0.01 and 100 runs :: P_miss = pow(0.99;100) ≈ 0.366 :: Roughly 36.6 percent chance of not seeing the defect under this assumption.
```
