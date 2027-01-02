## 01 · Reliability and release qualification

A prototype passing a single run is not a release candidate. Define endurance, fault recovery, data integrity and a return to known-good artifacts; then collect evidence at the specified tier. The lab uses an in-memory A/B trial state machine, temporary-file hashes and synthetic trend/gate fixtures. It never flashes, reboots a device, cuts power or runs an eight-hour soak automatically. Physical qualification, trusted signatures and real rollback remain separate tests.

## 02 · Map reliability mechanisms

Connect requirements to long-running workload, fault matrix, persistence contract, bounded trial/rollback, provenance, resource limits and review. Every gate has a test ID and exact result PASS, FAIL or NOT RUN. Missing mandatory evidence blocks release even if other gates pass. Keep evidence identities and unresolved risks, not just a summary score.

```flow
Reliability and acceptance gates | Define pass/fail before running a test.
Endurance and trends | Long workload helps expose resource drift and recovery failures.
Fault matrix and recovery | Test different faults against safe-state and recovery requirements.
Power loss and filesystem persistence | Atomicity, visibility and durability are different.
A/B slots, bootcount and confirmation | Promote candidate only after specified evidence of health.
Artifact identity, signatures and licensing | A trusted digest checks bytes, not identity by itself.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| Reliability and acceptance gates | Define pass/fail before running a test. | List owner, test ID, environment, result, artifact and open risks per mandatory gate. |
| Endurance and trends | Long workload helps expose resource drift and recovery failures. | Capture actual timestamps, raw counters, session IDs and resource/sequence trends. |
| Fault matrix and recovery | Test different faults against safe-state and recovery requirements. | Map fault, injection layer, expected, actual and restore; label SIM/GUEST/HW separately. |
| Power loss and filesystem persistence | Atomicity, visibility and durability are different. | Test cut points in copies; real power-loss tests need controlled hardware procedure. |
| A/B slots, bootcount and confirmation | Promote candidate only after specified evidence of health. | Draw durable metadata and commit points; distinguish simulation from guest rollback. |
| Artifact identity, signatures and licensing | A trusted digest checks bytes, not identity by itself. | Compare manifest, source, config, toolchain and signature evidence; keep keys private. |
| Resources, wear and hardening | Long-run reliability includes resource, privilege and storage limits. | Verify caps and device documentation/telemetry; do not infer lifespan from a fixture. |
| Release notes and regression | Release requires reproducibility, evidence and known-good recovery. | Independent review, test results, known limitations and proof for every mandatory PASS. |

## 03 · Reliability requirements and acceptance gates

Reliability is meaningful for a specified environment, workload and duration. Availability is time serving the defined contract, not merely PID uptime. Choose allowable recovery time, data loss, latency and known-good fallback before testing. Define mandatory host, guest, board, signature, soak and rollback gates according to product requirements. NOT RUN describes missing evidence, not implementation failure, but cannot satisfy a mandatory condition.

## 04 · Endurance and resource trends

An eight-hour study soak can reveal resource growth, queue drift, thermal variation, retention bugs and recovery failures. It is not universal reliability proof. Use a disposable guest and capped resources with explicit input rate, deadline, start/end, record counts, loss, RSS, disk and log use, restarts and health. Separate warmup and retention plateaus from sustained growth; RSS high water may stay elevated. Preserve session resets and stop safely on budget violations.

## 05 · Fault matrix and verification of recovery

Cover disconnect/malformed source, storage failure/short write, own-process crash, reboot and configuration mismatch as separate categories. Use mock adapter or bounded guest filesystem, own test process and snapshot; never fill the system disk or disrupt services. Specify expected safe state, time bound, accepted/dropped records and recovery proof for each case. Isolate one variable and preserve evidence. An error code alone does not establish physical cause.

## 06 · Power loss and filesystem persistence

Atomic visibility and durability differ. A successful write may only update page cache; fsync or fdatasync requests persistence according to file/device semantics. Same-filesystem rename publishes a namespace transition, but syncing a file does not necessarily sync the new name. Typical staged-file protocol includes file sync, rename and parent-directory sync, checking all errors. Controller, volatile caches, flash translation and power-loss protection impose limits. Use T43/T44 scan/reconcile; do not claim power-cut qualification from host file tests.

## 07 · A/B slots, bootcount and health confirmation

The model keeps A stable and B candidate with three trial attempts. Debit an attempt before each candidate boot; if exhausted, select A. Promote B only after correct identity, health and persistence. Real designs need durable atomic/redundant attempt metadata, recovery image and verification. U-Boot bootcount/bootlimit/altbootcmd can select an alternate action when the limit is exceeded, but do not create a complete A/B or verification solution automatically. Study exact version/configuration and use disposable fixtures.

## 08 · Artifact identity, signature and licensing

SHA-256 checks bytes against a trusted expected digest, not origin when an unsigned manifest can be changed with the artifact. Authenticity requires a trusted signature/key and enforcement policy, with rollback/version policy handled separately. Linux module signing concerns module verification under kernel configuration, not all rootfs/app artifacts. Keep keys private. Buildroot legal-info and Yocto/SBOM support inventory and license review but cannot establish blanket compliance.

## 09 · Resources, flash wear and hardening

Bound logs, FIFO and retention, maintain disk headroom and record storage trends. Physical/logical write amplification requires measurement in the same scope; payload size alone does not determine flash endurance. FTL, journaling, erase blocks, wear leveling, workload and temperature matter. Follow documented vendor endurance ratings and product budget. Use least privilege, valid configuration and controlled update policy without speculative changes to production permissions.

## 10 · Release notes and regression

A release package connects source/config/toolchain and target identity to artifact hashes, tests, limits, known issues, licenses and recovery instructions. Require positive, boundary, negative and regression tests across relevant tiers. Preserve flaky outcomes and investigate, rather than deleting them. Automated gate checks statuses and completeness; a reviewer must verify provenance and the actual evidence. A missing required test prevents qualification.

## 11 · Calculate endurance, availability and trial budgets

At ideal 10 Hz over eight hours, predict 288000 arrivals and 6912000 payload bytes at 24 B each before metadata or retention. Measure time-in-contract over observation time for availability. A finite trial budget decrements on selection before a candidate run. Use actual physical/logical bytes for write amplification. Release qualification is the conjunction of every mandatory PASS, not a weighted average.

```formula
Soak arrivals :: N = rate * duration :: 10*8*3600=288000 if periodic; 24 B gives 6912000 payload bytes.
Availability :: ratio = frac(time_in_contract;observation_window) :: PID uptime is insufficient; define health interval.
```

```formula
Trial budget :: remaining_next = remaining - 1 :: Three B attempts; fourth selects A if unconfirmed.
Write amplification :: WA = frac(physical_bytes;logical_bytes) :: Requires measurements in matching scope, not a fixture.
Qualification :: qualified = AND(all mandatory == PASS) :: FAIL and NOT RUN block a mandatory gate.
```

## 12 · Scenario matrix and oracle

Separate required guest/soak evidence, synthetic trend rows, failed sensor health in trial, crash during publication, exhausted attempts, unsigned digest replacement, resource growth and unexplained loss. Each scenario should test the gate independently and specify what physical evidence remains missing. Do not treat expected output as an actual endurance test.

| Condition | Expected outcome | Misconception to reject |
| --- | --- | --- |
| Guest and soak NOT RUN | Mandatory gate blocks release | Host PASS substitutes all tests. |
| Nine synthetic hourly rows | Trend predicate only | Table equals actual soak. |
| Sensor fails during trial | No confirm; bounded rollback | Alive app is enough. |
| Crash at rename | Namespace and durability differ | Atomic rename guarantees power-cut persistence. |
| Trial attempts=0 | Choose stable A | Boot B forever. |
| Image and unsigned hash replaced | Digest match is not authentication | SHA-256 alone verifies vendor. |
| Log/flash bytes grow | Check trend and budget | Infer lifespan from payload alone. |
| Unexplained missing record | Hold release and investigate | Remove sample from denominator. |

## 13 · Case: guest and soak are NOT RUN

If these gates are mandatory, release is blocked despite a passing host model. Identify exact missing test, environment and owner. Distinguish an explicitly scoped teaching demo from a qualified product release; do not silently promote incomplete evidence to PASS.

## 14 · Case: nine synthetic hourly rows

These data exercise a trend predicate and thresholds only. They are not eight hours of actual sampling, temperature or memory measurements. Run a properly scoped, time-bounded soak with real timestamped evidence if ready. Label an interrupted or skipped soak accordingly and retain counters and workload configuration.

## 15 · Case: sensor fault during candidate trial

Even if the process starts, missing sensor health prevents confirmation. Candidate trial remains bounded; if no valid confirmation before attempts expire, return to known-good A by the specified rollback policy. Test failure of each requirement (identity, health, persistence) individually, rather than promoting on a boot banner.

## 16 · Case: crash during rename

An atomic namespace operation does not guarantee power-loss durability, especially before directory sync. Enumerate cut points before and after file sync, rename, directory sync and ack, with old/new/uncertain possible observations according to filesystem/device. Scan and reconcile using identity; do not assert exact outcomes without the required storage semantics or actual tests.

## 17 · Case: trial attempts reach zero

The fixture stops selecting B and returns stable A when the remaining budget is zero; three B trial choices are allowed, fourth is A if not confirmed. Assert debit before selection and a stable-state invariant after exhaustion. Real metadata needs durable persistence and robust recovery; never equate a RAM transition with actual bootloader rollback.

## 18 · Case: image and unsigned hash both replaced

A digest match proves bytes against the presented expected digest, not who authorized that digest. Use trusted metadata and validated signatures with the chosen key policy and version constraints. A tampered file with unchanged manifest is a useful negative fixture, but authentication and rollback policy are separate acceptance criteria.

## 19 · Case: log or flash writes grow over time

Compare retention and rotation caps, actual logical/physical write counters, queue trends, workload, free space and thermal conditions. Measure long-duration behavior rather than multiplying payload by a guessed lifetime. A widening resource trend can block acceptance; determine cause from independent evidence and avoid destructive storage tests.

## 20 · Case: one record missing without explanation

Unexplained loss violates the integrity gate even with excellent throughput and uptime. Reconcile source identity, accepted/queued/committed/dropped and retirement counts; distinguish intentional retention from unaccounted loss. Preserve invalid/torn and uncertain commit evidence, reproduce and regress before qualifying release.

## 21 · Complete slot and release-gate fixtures

The C model exercises A/B choice, retry exhaustion and conditional promotion in RAM. release.py checks temporary file digest, synthetic trend and exact mandatory gate statuses. Read the programs, then run in a disposable copy as a normal user. This produces host contract evidence only, not an actual boot, OTA, hardware signature, power-cut or eight-hour soak.

```c
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
enum slot { A, B };
struct boot { enum slot stable, candidate; unsigned attempts; bool trial; };
static enum slot choose(struct boot *b)
{
    if (!b->trial) return b->stable;
    if (!b->attempts) { b->trial = false; return b->stable; }
    --b->attempts; /* simulated durable debit, before entering trial */
    return b->candidate;
}
static void confirm(struct boot *b, bool identity, bool healthy, bool persisted)
{
    if (b->trial && identity && healthy && persisted) {
        b->stable = b->candidate; b->trial = false;
    }
}
int main(void)
{
    struct boot base = { A, B, 3, true };
    const char *faults[] = {"sensor", "disk", "process", "reboot", "config"};
    for (unsigned i = 0; i < sizeof faults / sizeof faults[0]; ++i) {
        struct boot b = base;
        for (unsigned t = 0; t < 3; ++t) {
            assert(choose(&b) == B);
            if (i == 0) confirm(&b, true, false, true);
            if (i == 1) confirm(&b, true, true, false);
            /* process and reboot do not send confirmation. */
            if (i == 4) confirm(&b, false, true, true);
        }
        assert(choose(&b) == A && !b.trial);
        printf("PASS fixture: %s -> stable A\n", faults[i]);
    }
    struct boot b = base; assert(choose(&b) == B);
    confirm(&b, true, true, true);
    assert(choose(&b) == B && b.stable == B && !b.trial);
    puts("PASS: confirmation commits B; five fault fixtures remain A");
}
```

```python
"""Educational release gate; no actual soak, deployment, or signature verification."""
import hashlib
import tempfile
from pathlib import Path

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def gate(results, required):
    return all(results.get(k) == "PASS" for k in required)

def trend(rows):
    # Example fixed criteria for one synthetic workload, not universal limits.
    return all(row["unexplained_loss"] == 0 and row["rss_kib"] <= 8192 for row in rows)

def main():
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "fixture.img"
        p.write_bytes(b"candidate version 1")
        expected = digest(p)
        assert digest(p) == expected
        p.write_bytes(b"candidate version 2")
        assert digest(p) != expected
    rows = [dict(hour=i, rss_kib=2048+i*32, unexplained_loss=0) for i in range(9)]
    assert trend(rows)
    rows[-1]["unexplained_loss"] = 1
    assert not trend(rows)
    required = ("host", "guest", "hardware", "soak_8h", "signature", "rollback")
    results = dict(host="PASS", guest="NOT_RUN", hardware="NOT_RUN",
                   soak_8h="NOT_RUN", signature="NOT_RUN", rollback="NOT_RUN")
    assert not gate(results, required)
    pretend = dict.fromkeys(required, "PASS")
    assert gate(pretend, required)
    pretend["soak_8h"] = "FAIL"
    assert not gate(pretend, required)
    print("PASS: tamper, unexplained loss, missing and failed gate detected; release NOT qualified")

if __name__ == "__main__":
    main()
```

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 release.py
clean:
	rm -f model
```

```bash
cd labs/t47
make check
```

## 22 · Walk through state and gate validation

choose returns stable when no trial, ends trial when attempts are zero, otherwise debits and returns candidate. confirm promotes only when trial and matching identity, health and persisted are true. release.py uses streaming file digest, validates synthetic rows against illustrative RSS/loss ceilings and requires every exact mandatory status PASS. Remove persisted/identity in a copy or change all to any; negatives must fail. Restore and record results; no script can authenticate claimed real evidence by schema alone.

```flow
A/B slots, bootcount and confirmation | Draw durable metadata and commit points; distinguish simulation from guest rollback.
Artifact identity, signatures and licensing | Compare manifest, source, config, toolchain and signature evidence; keep keys private.
Resources, wear and hardening | Verify caps and device documentation/telemetry; do not infer lifespan from a fixture.
Release notes and regression | Independent review, test results, known limitations and proof for every mandatory PASS.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| Guest and soak NOT RUN | Mandatory gate blocks release | Audit required evidence by tier. |
| Nine synthetic hourly rows | Trend predicate only | Require actual start/end and raw records. |
| Sensor fails during trial | No confirm; bounded rollback | Exercise identity, health and persistence independently. |
| Crash at rename | Namespace and durability differ | Enumerate sync/rename/ack cut points. |

## 23 · Connect recovery planning and soak

Lab 2: read the specified U-Boot bootcount, Linux module signing, fsync and rename documentation; design cut-point fixtures and mock alternate selection, no real bootloader settings. Lab 3: prepare an eight-hour soak plan in a disposable guest with bounded logs/disk, actual runner, rate, time, observations and safe stop. Only execute a compatible existing gateway; otherwise NOT RUN. Reconcile counters and verify snapshot rollback separately. Record actual signature review only if scheme and keys are properly provided; no secrets in artifacts.

## 24 · Debugging and release RCA

One unexplained missing record should hold release. Correlate session and input IDs, queue counters, commit/prune phases, checksums, restart identity and measured timing; test fault hypotheses individually on a controlled copy. Do not treat retention as loss, omit observations or lower required gates after failure. Document confirmed or suspected root cause, regression and missing hardware/soak/signature evidence with explicit follow-up.

```flow
Symptom | Unexplained missing record
Unsupported claim | Remove sample from denominator.
Contract | Hold release and investigate
Discriminator | Reconcile IDs, counters and retained records.
Regression | Isolate one mutation in a disposable copy and rerun the relevant independent oracle.
Evidence | Report actual tier, limitations and remaining tests.
```

## 25 · Engineering mindset

Independent: design redundant trial metadata with sequence/checksum, simulated cut points and bounded attempts; write five fault cases, rollback plan and release evidence matrix. Guided: trace required gates, states and independent oracles. AI-assisted: challenge the claim that untested means passed or SHA-256 alone authenticates a vendor; request precise versioned references, negative tests and scope. Validate recovery before allowing release and protect private data.

## 26 · Interviews and next steps

Explain reliability vs availability, resource trends, fault isolation, power-loss versus atomicity, bootcount/trial confirmation, digest versus signature, flash wear and mandatory gates. Six sessions: requirements, soak plan, fault fixtures, A/B state, provenance/resource review, release defense. T48 consolidates your engineering portfolio and technical defense; it does not certify unmeasured product requirements.
