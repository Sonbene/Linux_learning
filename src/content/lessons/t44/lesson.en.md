## 01 · Design recovery instead of infinite retry

T43 established a data path, but ideal replay cannot prove reliability under faults. A display can keep showing 22 °C after the bus disconnects: value and confidence are different. Define observable failure states, bounded retry and recovery evidence. The model uses fake time, a 500 ms freshness deadline and three consecutive good samples. These are teaching requirements, not general device limits; it never resets a physical watchdog or actuator.

## 02 · Map the error and recovery boundaries

Trace errors from operation and partial side effects to identity validation, state transitions, retry scheduling, supervision and storage recovery. Preserve the last-known reading separately from a currently acceptable reading. Record counter and state snapshots in the same clock/session, and test each failure separately. A returned error number is evidence at one interface, not proof of a physical root cause.

```flow
Error taxonomy | Distinguish retryable errors, malformed data, configuration and contract failure.
Freshness and identity | A repeated value is not necessarily the same sample; time and identity matter.
State machine and safe state | Define states and transitions rather than conflicting booleans.
Bounded exponential backoff | Schedule retry rather than busy-waiting.
Supervisor and watchdog | Supervision differs from a verified progress contract.
Crash-consistent segment | Only validated prefix is trusted after an interrupted write.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| Error taxonomy | Distinguish retryable errors, malformed data, configuration and contract failure. | Record errno, operation, transferred bytes, retry attempt and disposition. |
| Freshness and identity | A repeated value is not necessarily the same sample; time and identity matter. | Test exact deadline, future, duplicate, decreasing order and session changes. |
| State machine and safe state | Define states and transitions rather than conflicting booleans. | Assert transition, health and watermark; inject failure during recovery. |
| Bounded exponential backoff | Schedule retry rather than busy-waiting. | Compare attempts and deadlines under outage; verify cap, cancellation and idle usage. |
| Supervisor and watchdog | Supervision differs from a verified progress contract. | Review service and watchdog docs; mock no-progress heartbeat without a real watchdog. |
| Crash-consistent segment | Only validated prefix is trusted after an interrupted write. | Test golden binary, bit flip, bad order and EOF; compare read-only digest. |
| Loss accounting and backpressure | Overflow and invalid input must be observable. | Reconcile IDs and counters with queue and files, separating retention from loss. |
| Fault injection and recovery deadline | Test both failure and recovery against an independent oracle. | Record predicted and actual transitions, changed input, restart logs and timing scope. |

## 03 · Error taxonomy

Distinguish transient, permanent configuration, bad input and failures that prevent the contract. EINTR with no transferred bytes may permit retry; a short write already made progress. ETIMEDOUT identifies a deadline at its layer, ENOSPC requires resource policy rather than a busy loop. I2C ENXIO can indicate address NACK, EAGAIN may indicate arbitration loss; context matters. Retry an idempotent operation only under a bound; state-changing requests need identity/readback to avoid duplicate effects.

## 04 · Freshness and identity

Use documented clock semantics: CLOCK_MONOTONIC is unaffected by discontinuous wall adjustments but normally excludes suspend, whereas CLOCK_BOOTTIME includes suspend. Never subtract different boot/session clocks. Reject future timestamps before unsigned subtraction, then check age, increasing sequence and nondecreasing timestamps. Equal values can belong to different samples. A valid checksum cannot establish freshness. Define wrap and session rollover instead of assuming counters never wrap.

## 05 · State machine and safe-state policy

Keep INIT, RECOVERING, RUNNING, DEGRADED, FAULT and STOPPED distinct. INIT lacks sufficient evidence; startup times out at 500 ms in the fake-clock example. RECOVERING counts consecutive good samples; RUNNING requires fresh data and storage. A failure resets the recovery streak. Storage failure enters latched FAULT; the model needs external reinitialization rather than implicit recovery. Define entry/exit actions and synchronize state, timestamp and sample as one snapshot. Safe state is product-specific, not guaranteed by an enum.

## 06 · Bounded exponential backoff

Use absolute retry deadlines in the same monotonic clock. Start at 100 ms, then 200, 400 and at most 800 ms; do not replay all elapsed retries if scheduling is late. Separate timeout per attempt from total outage policy, handle arithmetic overflow, and reset delay only after genuine recovery. Real fleets may use bounded jitter to avoid synchronized retry storms; this fixture is deterministic. A timer/poll-based wait with cancellation prevents spinning.

## 07 · Supervisor and watchdog

A supervisor manages process lifecycle and restart rate; a watchdog monitors an agreed progress contract. systemd Restart=on-failure, StartLimitIntervalSec and StartLimitBurst can bound crash loops. WatchdogSec and sd_notify WATCHDOG=1 communicate service liveness, not guaranteed healthy data unless policy ties feeding to meaningful progress. Kernel watchdog behavior depends on driver/configuration (including nowayout). Study only in a dedicated guest; do not open a real watchdog on a work system.

## 08 · Crash-consistent segment recovery

T43's 24-byte wire record includes magic/version/valid, LE32 sequence, LE64 timestamp, signed LE32 temperature and FNV-1a over the first 20 bytes. Read-only scanner validates the prefix and increasing sequence; clean EOF differs from torn tail, invalid record or I/O failure. FNV-1a is noncryptographic. Never invent padding bytes or truncate evidence automatically. Preserve a copy, reconcile any uncertain entry and respect filesystem/device durability semantics after file and directory sync.

## 09 · Loss accounting and backpressure

For one session produced valid records equal persisted plus queued plus dropped, including in-flight within Q or explicitly separately. Invalid frames and source gaps are different counters; retired committed records are not queue drops. Uncertain writes are not silently counted as durable; scan and reconcile. Choose a bounded loss policy according to freshness and history requirements, and report counter reset/restart identity. A zero drop counter alone cannot prove no loss.

## 10 · Fault injection and recovery deadlines

Use fake monotonic time for deterministic state tests, not to claim scheduler latency. Inject malformed frame, duplicate, expiry, storage error and disconnect separately via adapter/mock boundaries. Assert retry cannot occur early, deadline expiry, consecutive GOOD and safe state. Measure real recovery from device availability to sufficient validated samples in the same run, not supervisor launch. In a guest record actual timestamps, version, workload and limits.

## 11 · Calculate freshness and backoff

The strict deadline in this model is age less than 500 ms (different exact-boundary policy from some earlier examples). last_ts=30, now=529 gives 499 ms; now=530 gives expiry. Backoff caps at 800 ms with absolute deadlines. Three valid samples 10 ms apart require 20 ms after the first, not an upper bound on total physical recovery. Compute counter conservation from one consistent snapshot.

```formula
Freshness :: age = now - ts; valid iff 0 <= age < 500 ms :: 529 minus 30 equals 499; 530 minus 30 equals 500 and fails.
Retry :: d_next = min(2 d, 800 ms) :: 100,200,400,800 ms; fake monotonic deadlines.
```

```formula
Recovery :: streak >= 3 AND storage_ok :: Three samples 10 ms apart span 20 ms after first good; not total recovery bound.
Accounting :: produced = persisted + queued + dropped :: 1000=900+64+36; include in-flight if outside Q.
```

## 12 · Scenario matrix and oracle

Separate deadline, duplicate/future timestamp, broken recovery streak, bounded retry, progress vs PID, torn tails, storage failure and ordering. Write expected transition and watermark before running each case. Keep host deterministic checks and measured restart evidence separate from realistic hardware failure or service-manager integration.

| Condition | Expected outcome | Misconception to reject |
| --- | --- | --- |
| Timeout at 500 ms | Stale at now=530, last_ts=30 | Wait for another sample to expire. |
| Future or duplicate sample | Reject, preserve watermark | Same value means duplicate. |
| Failure during recovery | Reset streak; not healthy | One GOOD restores RUNNING. |
| Long disconnection | Respect retry_at and cap 800 ms | Faster retry always improves recovery. |
| Live thread, no commit progress | Health not established | PID exists, feed watchdog. |
| Torn tail after restart | Two valid prefix records; read-only | Zero-pad into a record. |
| Full queue and storage failure | Report loss and safe state | Hide drop counter. |
| Valid checksum, decreasing order | Reject; keep last good | Checksum proves freshness. |

## 13 · Case: timeout exactly at 500 ms

For last_ts=30 and now=530, age is 500 ms and the model reports stale; now=529 remains within the bound if other conditions hold. Do not wait for the next sample to detect expiration. Advance fake time at 499, 500 and 501 age, assert state/health, and compare the requirement's explicit inequality.

## 14 · Case: future timestamps and duplicates

Reject future time before subtracting unsigned values. Reject repeated or decreasing sequence in the current session; do not mistake equal temperature for duplicate identity. On reject keep prior watermark and reset streak per policy. Exercise valid checksum with invalid time/order and a valid sample of identical value with new identity.

## 15 · Case: error during recovery

A single good reading cannot restore RUNNING. An invalid or stale reading during RECOVERING resets the consecutive-good streak; health remains failed until three good samples and storage are present. Vary one event in a timeline and predict all streak/state values. Reject a patch that counts nonconsecutive successes as equivalent.

## 16 · Case: prolonged disconnection

The next retry is eligible at retry_at, never earlier. Delay saturates at 800 ms, and no scheduling delay should cause a burst of missed attempts. Record the expected absolute deadlines in fake time, test before and exactly at eligibility, and verify reset after genuine recovery. Real attempt duration and total outage are separate budgets.

## 17 · Case: thread alive but no committed progress

A live PID or heartbeat does not prove fresh sensor data, storage progress or adequate latency. Define what constitutes observable progress and where it is measured. A service stuck on disk I/O can still have a live supervisory thread. Avoid unconditional watchdog feeding and test health under a controlled stall.

## 18 · Case: torn tail after restart

Two intact records plus seven bytes yield a TORN condition and a valid prefix of two. The read-only scanner must not turn the tail into a valid record or mutate the file. Run an independent scanner process against a copy, compare digest before/after and retain the corrupt artifact. Reconciliation after a real restart requires session and segment identity.

## 19 · Case: queue full and storage failure

Do not hide drop counters. Apply the bounded acceptance policy, account queued/in-flight/committed/dropped, and expose a failed health state. The fixture latches FAULT on storage failure; production recovery needs explicit authorization and validated storage progress. Reconcile uncertain commits before retry, preserving the data-loss invariant.

## 20 · Case: checksum valid but sequence decreases

A correct checksum only supports byte-integrity detection, not ordering or semantic validity. Reject the decreasing sequence and keep the last-good watermark. Produce a valid-checksum negative fixture and test that the scanner reports order failure rather than accepting it or advancing the prefix.

## 21 · Complete C and Python fixtures

The C model uses a bounded fake clock and explicit transitions to test freshness, safe state and retry. recover.py scans copied binary records using explicit little-endian fields, validates checksum/range/order and runs independent subprocess restart fixtures. Read source before build; execute a disposable copy without privileges. It is not a real watchdog/scheduler, hardware recovery or reboot qualification.

```c
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
enum state { INIT, RUNNING, DEGRADED, FAULT, RECOVERING, STOPPED };
enum { STALE = 500, LIMIT = 800, GOOD = 3 };
struct policy {
    enum state state;
    uint64_t now, last_ts, retry_at;
    unsigned last_seq, streak, delay, rejects;
    bool have, storage_ok;
};
static void advance(struct policy *p, uint64_t now)
{
    assert(now >= p->now && now <= UINT64_MAX - LIMIT);
    p->now = now;
    if (p->state == STOPPED || p->state == FAULT) return;
    if (!p->storage_ok) { p->state = FAULT; p->streak = 0; return; }
    if ((!p->have && now >= STALE) ||
        (p->have && now - p->last_ts >= STALE)) {
        p->state = DEGRADED; p->streak = 0;
    }
}
static bool sample(struct policy *p, unsigned seq, uint64_t ts, bool valid)
{
    if (p->state == STOPPED || p->state == FAULT) return false;
    if (!valid || ts > p->now || p->now - ts >= STALE ||
        (p->have && (seq <= p->last_seq || ts < p->last_ts))) {
        p->rejects++; p->streak = 0;
        if (p->state != INIT) p->state = DEGRADED;
        return false;
    }
    p->have = true; p->last_ts = ts; p->last_seq = seq;
    if (p->state != RUNNING) {
        p->state = RECOVERING;
        if (++p->streak == GOOD) { p->state = RUNNING; p->delay = 100; }
    }
    return true;
}
static bool retry(struct policy *p)
{
    if (p->state != DEGRADED || p->now < p->retry_at) return false;
    p->retry_at = p->now + p->delay;
    if (p->delay < LIMIT) p->delay *= 2;
    return true;
}
static bool health(const struct policy *p)
{
    return p->state == RUNNING && p->storage_ok && p->have &&
        p->now - p->last_ts < STALE;
}
int main(void)
{
    struct policy p = { .state = INIT, .delay = 100, .storage_ok = true };
    assert(!health(&p));
    struct policy empty = p;
    advance(&empty, 499); assert(empty.state == INIT);
    advance(&empty, 500); assert(empty.state == DEGRADED && retry(&empty));
    for (unsigned i = 1; i <= 3; ++i) {
        advance(&p, i * 10); assert(sample(&p, i, i * 10, true));
    }
    assert(p.state == RUNNING && health(&p));
    advance(&p, 529); assert(health(&p));
    advance(&p, 530); assert(p.state == DEGRADED && !health(&p));
    assert(retry(&p) && !retry(&p));
    advance(&p, 630); assert(retry(&p) && p.delay == 400);
    advance(&p, 830); assert(retry(&p) && p.delay == 800);
    advance(&p, 1230); assert(retry(&p) && p.delay == LIMIT);
    assert(!sample(&p, 4, 730, true)); /* exact expiry */
    assert(sample(&p, 4, 1230, true) && p.state == RECOVERING);
    assert(!sample(&p, 4, 1230, true) && p.state == DEGRADED);
    assert(!sample(&p, 5, 1231, true)); /* future */
    assert(!sample(&p, 5, 1229, true)); /* backwards */
    assert(sample(&p, 5, 1230, true));
    advance(&p, 1240); assert(sample(&p, 6, 1240, true));
    advance(&p, 1250); assert(sample(&p, 7, 1250, true));
    assert(health(&p) && p.delay == 100 && p.rejects == 4);
    p.storage_ok = false; advance(&p, 1251);
    assert(p.state == FAULT && !health(&p));
    p.state = STOPPED; advance(&p, 1252);
    assert(!sample(&p, 8, 1252, true) && !retry(&p));
    puts("PASS: six states, expiry boundary, bounded retry, ordered recovery, safe stop");
}
```

```python
"""Read-only scanner of one T43 segment; fixture, not power-loss qualification."""
import json
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

WIRE = 24

def checksum(data):
    h = 2166136261
    for b in data:
        h = ((h ^ b) * 16777619) & 0xffffffff
    return h

def record(seq, ms, milli=22000):
    b = struct.pack("<2sBBIQi", b"EL", 1, 1, seq, ms, milli)
    return b + struct.pack("<I", checksum(b))

def scan(path):
    last = None
    count = 0
    with path.open("rb") as source:
        while True:
            b = source.read(WIRE)
            if not b:
                status = "clean"
                break
            if len(b) != WIRE:
                status = "torn"
                break
            magic, ver, kind, seq, ms, val, crc = struct.unpack("<2sBBIQiI", b)
            if (magic, ver, kind) != (b"EL", 1, 1) or crc != checksum(b[:20]) or not -40000 <= val <= 125000:
                status = "corrupt"
                break
            if last and (seq <= last[0] or ms < last[1]):
                status = "order"
                break
            last = (seq, ms)
            count += 1
    return {"count": count, "last": list(last) if last else None, "status": status}

def main():
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "segment"
        original = record(1, 10) + record(2, 20) + record(3, 30)[:13]
        p.write_bytes(original)
        for _ in range(10):
            actual = json.loads(subprocess.check_output(
                [sys.executable, __file__, "--scan", str(p)], text=True))
            assert actual == {"count": 2, "last": [2, 20], "status": "torn"}
            assert p.read_bytes() == original
        broken = bytearray(record(2, 20))
        broken[16] ^= 1
        p.write_bytes(record(1, 10) + broken)
        assert scan(p)["status"] == "corrupt" and scan(p)["count"] == 1
        p.write_bytes(record(2, 20) + record(1, 10))
        assert scan(p)["status"] == "order"
        p.write_bytes(record(1, 10))
        assert scan(p)["status"] == "clean"
    print("PASS: ten fresh scanner processes; torn tail, corruption and ordering")

if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--scan":
        print(json.dumps(scan(Path(sys.argv[2]))))
    else:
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
	python3 recover.py
clean:
	rm -f model
```

```bash
cd labs/t44
make check
```

## 22 · Walk through the state machine and scanner

advance enforces monotonic input and deadline bounds; STOPPED/FAULT do not silently recover. sample short-circuits invalid, future, stale and order checks before updating watermark; retry checks state and retry_at; health combines running state, freshness and storage. The Python scanner uses <2sBBIQiI, masks FNV multiplication to 32 bits and distinguishes clean/torn/invalid. Change expiry from inclusive to strict in a copy or allow bad order; negative boundaries should catch the regression. Restore and record results.

```flow
Supervisor and watchdog | Review service and watchdog docs; mock no-progress heartbeat without a real watchdog.
Crash-consistent segment | Test golden binary, bit flip, bad order and EOF; compare read-only digest.
Loss accounting and backpressure | Reconcile IDs and counters with queue and files, separating retention from loss.
Fault injection and recovery deadline | Record predicted and actual transitions, changed input, restart logs and timing scope.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| Timeout at 500 ms | Stale at now=530, last_ts=30 | Fake clock 499/500/501. |
| Future or duplicate sample | Reject, preserve watermark | Vary sequence and timestamp independently. |
| Failure during recovery | Reset streak; not healthy | Inject failure between good samples. |
| Long disconnection | Respect retry_at and cap 800 ms | Test absolute deadlines and attempt counts. |

## 23 · Connect guest supervision and restart labs

Lab 2: read clock_gettime, fsync and kernel watchdog API; compare suspend and wall adjustment; in a prepared guest inspect only a dedicated test service's restart/watchdog configuration and logs. Model wall-clock jump with monotonic progress. Lab 3: scan a copied T43 segment, compare SHA-256 before/after and run controlled fault/restart of your own test service in a disposable snapshot if available. Never reset a real system watchdog or simulate power loss on a work machine; missing guest evidence remains NOT RUN.

## 24 · Debugging scenario: correct checksum, wrong order

A valid checksum cannot establish a new sample; the parser must reject stale identity/order before state mutation. Compare session IDs, exact wire fields, checksum and last accepted watermark. Isolate a single out-of-order record, reproduce rejection, and verify a following good sample can meet recovery rules. Document trigger vs root cause, exact expected/observed state and remaining persistence risks.

```flow
Symptom | Valid checksum, decreasing order
Unsupported claim | Checksum proves freshness.
Contract | Reject; keep last good
Discriminator | Inject reordered complete frame.
Regression | Isolate one mutation in a disposable copy and rerun the relevant independent oracle.
Evidence | Report actual tier, limitations and remaining tests.
```

## 25 · Engineering mindset

Independent: redesign the policy for 200 ms freshness and four consecutive good samples, extend session rollover and authorized storage recovery, and calculate a bounded retry count over ten seconds. Guided: sketch states and timed transitions before viewing hints. AI-assisted: challenge the claim that all errors can be retried indefinitely; require operation, transferred bytes, deadline, caller and source version, negative fixtures and an explicit terminal disposition. Verify experimentally without private logs.

## 26 · Interviews and next steps

Explain errno context, idempotency, monotonic/session clocks, state/health snapshots, backoff and watchdog progress. Distinguish crash prefix validation and durable recovery, and show loss counters and deadline tests. Six sessions: taxonomy, freshness/FSM, retry/supervision, scanner, fault injection, RCA and integration review. T45 moves from controlled fixtures toward board-specific evidence.
