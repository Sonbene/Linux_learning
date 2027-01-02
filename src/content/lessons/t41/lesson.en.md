## 01 · Design a gateway around measurable requirements

P5 is a small industrial-style temperature gateway: acquire, normalize, retain and expose data and health. It is an educational gateway, not a certified safety controller. Begin with boundaries rather than a framework or custom driver. The fictional requirements are 10 Hz, a valid range of −40 to 125 °C, freshness of 500 ms and a four-record model queue. These are exercise assumptions, not device guarantees. Produce six measurable requirements, two ADRs, a data-flow diagram and an explicit recovery plan.

## 02 · Map the mechanism boundaries

Follow the chain from requirement through architecture, ownership, resource constraints and acceptance. Each boundary has inputs, outputs, failures and an owner. An observation at one layer is not proof at another: a successful acquisition does not establish persistence or timely delivery. Write a requirement-to-test-to-evidence matrix and label each result HOST, GUEST or HW.

```flow
Requirement traceability | A requirement needs a measurable condition and result.
Architecture and boundaries | Every component has an interface, responsibility and failure policy.
Data ownership and durability | RAM acceptance is not durable commitment.
Bounded queue and backpressure | A slow consumer forces a decision when storage is finite.
Health and fault policy | A running process does not prove fresh or persisted data.
Hardware and resource budgets | Laptop execution does not prove target fit.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| Requirement traceability | A requirement needs a measurable condition and result. | Map requirement, design, test and artifact; record PASS, FAIL or NOT RUN at the real tier. |
| Architecture and boundaries | Every component has an interface, responsibility and failure policy. | Define range, ownership, timeout and lifetime; mock one boundary per test. |
| Data ownership and durability | RAM acceptance is not durable commitment. | Track accepted/in-flight/committed/failed; test partial writes and crash cut points in a sandbox. |
| Bounded queue and backpressure | A slow consumer forces a decision when storage is finite. | Test empty/full, wrap, drain and gaps; size for measured stalls and memory. |
| Health and fault policy | A running process does not prove fresh or persisted data. | Capture monotonic health snapshots; test invalid data, stall, recovery and reboot independently. |
| Hardware and resource budgets | Laptop execution does not prove target fit. | Record revision, workload, RAM and disk measurements; mark missing target evidence. |
| ADR and trust boundaries | Explain rejected alternatives and decision trade-offs. | Review context, risks and revisit condition; test valid configuration and limited privileges. |
| Acceptance and integration plan | Set test and demo criteria before implementation. | Retain test IDs, predictions, actual outcomes, negative cases and open issues. |

## 03 · Requirement traceability

Give requirements stable IDs: R1 sampling at 10 Hz, R2 valid range, R3 bounded queue, R4 FIFO among accepted samples, R5 observable storage failures and loss, R6 data freshness. Define tolerances, workload, observation window and environment before testing. Count sequence and monotonic timestamps rather than loop iterations to establish rate. The single-threaded fixture checks selected R2–R5 behavior, not real sampling deadlines or hardware.

## 04 · Architecture and boundaries

Separate the data plane (hwmon/IIO or other adapter, validation, bounded queue, storage writer, consumer) from configuration, lifecycle and health. Observability reads bounded snapshots/counters, not an unlimited blocking log stream. Use an existing supported driver and confirm its ABI. Pass sample values with identity, time and units, not stack pointers or borrowed file descriptors without a lifetime contract. Mock one boundary at a time and specify timeout, ownership and error propagation.

## 05 · Data ownership and durability

A producer assigns sequence before attempting enqueue; the FIFO copies a value. Acceptance in RAM differs from durable commitment. The model allows pop only when storage_ok is true, but a real writer must reserve or peek, handle short writes, synchronize according to policy and acknowledge only after commitment. Crash between commit and acknowledgement can replay an ID; design idempotency and reconciliation. Synchronizing a file is not by itself a directory-entry durability guarantee.

## 06 · Bounded queue and backpressure

A circular FIFO tracks head and used; tail is (head + used) modulo CAP. Drop-newest rejects arrivals when full instead of overwriting accepted records. Drop-oldest favors current data at the cost of history; blocking requires a bounded wait and may stall acquisition. CAP=4 accepts seq0–3 and rejects seq4, leaving four ordered values and one drop. For real threads define synchronization, maximum stall and independent loss counters; this model is not thread safe.

## 07 · Health and fault policy

A healthy process is not necessarily a healthy gateway. Track source and storage status, valid sample age, current error, queue use, invalid and dropped data, and last committed sequence. Timestamp differences require the same monotonic/session domain. If the last valid reading is 25 °C but 900 ms old, it is stale under the 500 ms policy. Do not disguise old values as new, or clear cumulative counters when a subsystem recovers.

## 08 · Hardware and resource budgets

Start with schematic, revision, permitted electrical conditions, conversion time, bus speed, RAM, thermal conditions and storage endurance. A nominal I2C bus rate alone cannot prove 10 Hz acquisition; include scheduling, conversion and contention. Four times sizeof(sample) is only FIFO payload storage, not process RSS. Measure on the target ABI rather than assuming host padding. Set caps for queues, disk, logs and retry before integration.

## 09 · ADR and trust boundaries

ADR 001 selects a supported hwmon ABI instead of a needless custom driver; document units, permissions and compatibility. ADR 002 selects bounded drop-newest to preserve accepted FIFO order, accepting observable sequence gaps. Compare alternatives against use cases, record consequences and revisit triggers. Validate configuration and input, keep privileges limited to the service's needs and expose read-only health where suitable. Do not treat root privilege as a shortcut to correctness.

## 10 · Acceptance and integration plan

Build evidence incrementally: requirement, interface, host model, guest integration, image, physical target and endurance. Define expected positive/boundary/failure results before code. For R4 inject seq0–3, overflow, simulate storage failure, resume and verify exact ordering plus drop count. R1 requires actual time measurements under documented load. A successful fixture is not product qualification; missing target tests remain NOT RUN with an owner and plan.

## 11 · Calculate the sampling and queue budgets

Keep example units and assumptions visible. At 10 Hz the nominal period is 100 ms; an empty four-slot queue holds only four arrivals if its consumer stops. Compare arrival and service rates, not just capacity. Work out wraparound and freshness at the exact boundary before running code. Inspect integer ranges and distinguish allocated bytes from total process memory.

```formula
Sampling period :: T = frac(1000 ms;10) = 100 ms :: Nominal 10 Hz, not a scheduler guarantee.
Queue capacity :: N = 4; B = 4 × sizeof(sample) :: RAM payload only, excluding service overhead.
```

```formula
Ideal buffering :: 4 × 100 ms = 400 ms :: Initially empty, dependent on arrival phase and consumer timing.
Tail wrap :: tail = (head + used) % 4 :: Write only if used is below CAP; no overwrite on full.
Freshness :: age = now_mono − sample_mono; age > 500 ms :: The illustrative stale policy is greater than 500 ms in the same boot/clock.
```

## 12 · Build a scenario matrix

Treat each fixture as an independent experiment with a predicted state, counter and ordering. Include invalid values, full FIFO, storage failure and recovery, stale data, ABI differences and crash ambiguity. Test evidence must match the specified environment. Do not make a passing assertion the oracle for a requirement it never exercises.

| Condition | Expected outcome | Misconception to reject |
| --- | --- | --- |
| Full queue seq0–3, then seq4 | Reject seq4, drops=1, used=4 | Overwrite an accepted record. |
| Invalid temperature 999999 millidegrees | Reject before enqueue | Every numeric reading is valid. |
| Storage failure | Keep pending records, no pop | A pop means durable storage. |
| Storage recovery | Drain seq0–3 in FIFO order | printf order proves concurrent FIFO. |
| Sample age 900 ms | Stale even with active process | PID running implies health. |
| Target ABI differs with CAP4 | Measure sizeof and resources on target | Payload equals process RAM. |
| Crash after write, before ack | Possible duplicate on retry | fsync prevents every duplicate. |
| Host model PASS, no board | Host checks only; HW NOT RUN | Production is qualified. |

## 13 · Case: queue full with sequence 0–3 and arrival 4

The drop-newest policy rejects seq4, increments drops to one and keeps used=4. Existing values and head do not change. Compare all slots and counters before and after; repeat at capacity minus one. A policy that overwrites seq0 has different semantics and violates the chosen accepted-record contract.

## 14 · Case: input temperature 999999 millidegrees

Reject the invalid sample before enqueue. Test exact inclusive boundaries −40000 and 125000 and one unit outside each. Invalid input is not the same as an otherwise valid arrival rejected because the queue is full. The example push returns false for both conditions; production should classify them separately.

## 15 · Case: storage fails while data is queued

Do not pop when storage_ok is false in the fixture. Verify head, used and each queued value remain unchanged. Actual persistence has more states, including uncertain outcomes on errors after a write; keep reservations until resolved. Test a changed storage condition independently from arrival behavior.

## 16 · Case: storage recovers

After recovery the consumer drains seq0,1,2,3 with no duplicate; seq4 was never accepted. Assert sequence at the dequeue boundary, not printf order from potentially concurrent workers. A later enqueue can wrap to reused slots without changing logical ordering. Report drop count along with the delivered records.

## 17 · Case: sample age is 900 ms

The example freshness target is 500 ms; 900 ms is therefore stale even while the process runs. A timestamp from a different boot or clock domain cannot be compared directly. Use a fake clock to exercise below, at and above the deadline; specify the exact equality policy in the requirement.

## 18 · Case: CAP=4 but target ABI differs

Measure sizeof(sample) in a build for the target, including alignment and padding. Multiplying by four estimates payload array size, not total memory or actual RSS. Include stack, other buffers, allocator overhead and runtime libraries; measure the real service under the same workload.

## 19 · Case: crash after persistence and before acknowledgement

The writer may have committed the record but not recorded its acknowledgement. A retry can then duplicate it. Use session and sequence as a stable identity, scan committed records and reconcile pending data. Modelled crash cut points can test reasoning; they are not evidence of physical power-loss durability.

## 20 · Case: host PASS without a physical board

A host fixture establishes only its contract checks. It has no true sensor, physical boot, network or actual persistence in this model. Mark GUEST/HW and timing requirements NOT RUN as appropriate. Assign each missing test an environment, owner and evidence requirement, not an assumed PASS.

## 21 · Complete source and build

Read the C model and Makefile in the lab archive before executing. The assertions cover bounded storage, validation, ordered drain and a simulated storage failure. Run a disposable copy as an ordinary user; record compiler version, stdout and exit status. It does not access MMIO, a real sensor or flash. The command is a host fixture and must be reported as such.

```c
/* Requirements executable example: bounded FIFO, drop newest, health. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

enum { CAP=4 };
struct sample { uint64_t seq,ms; int milli; bool valid; };
struct gateway { struct sample q[CAP]; unsigned head,used,drops; bool storage_ok; };
static bool push(struct gateway *g,struct sample s)
{
    if (!s.valid || s.milli < -40000 || s.milli > 125000) return false;
    if (g->used==CAP) { g->drops++; return false; }
    g->q[(g->head+g->used)%CAP]=s; g->used++;
    return true;
}
static bool pop(struct gateway *g,struct sample *s)
{
    if (!g->storage_ok || !g->used) return false;
    *s=g->q[g->head]; g->head=(g->head+1)%CAP; g->used--;
    return true;
}
int main(void)
{
    struct gateway g={.storage_ok=true};
    struct sample s;
    for(unsigned i=0;i<CAP;++i)
        assert(push(&g,(struct sample){i,i*100,25000,true}));
    assert(!push(&g,(struct sample){4,400,25000,true}) && g.drops==1);
    g.storage_ok=false; assert(!pop(&g,&s) && g.used==CAP);
    g.storage_ok=true;
    for(unsigned i=0;i<CAP;++i) assert(pop(&g,&s) && s.seq==i);
    assert(!pop(&g,&s));
    assert(!push(&g,(struct sample){5,500,999999,true}));
    puts("PASS: bounded queue, ordered drain, storage failure retains data, drop observable");
}
```

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
clean:
	rm -f model
```

```bash
cd labs/t41
make check
```

## 22 · Walk through source and negative tests

push validates the sample and range first, then capacity; invalid input does not increment the overflow counter. It copies the struct to the tail and leaves head unchanged. pop checks storage_ok and used before dequeuing. Predict the main test, then extend it: enqueue 0–3, pop two, enqueue 5 and 6, drain 2,3,5,6. In a copy remove storage_ok or overwrite on full; the preservation/FIFO assertions should fail. Restore the original and document the result.

```flow
Contract | A requirement needs a measurable condition and result.
Implementation | RAM acceptance is not durable commitment.
State | A slow consumer forces a decision when storage is finite.
Verification | Record revision, workload, RAM and disk measurements; mark missing target evidence.
Regression | Mutate one condition in a copy; verify independent negative oracle.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| Full queue seq0–3, then seq4 | Reject seq4, drops=1, used=4 | Compare slot and counter snapshots. |
| Invalid temperature 999999 millidegrees | Reject before enqueue | Test −40000,125000 and adjacent outside values. |
| Storage failure | Keep pending records, no pop | Set storage_ok=false and compare head/used. |
| Storage recovery | Drain seq0–3 in FIFO order | Assert sequence at pop. |

## 23 · Connect labs to a Linux environment

Lab 2: design requirements.md and contracts.md, draw the data/control planes, create R1–R6 traceability and two ADRs. In a prepared guest inspect read-only hwmon identity or use a temp-file adapter fixture. Lab 3: record 1000 actual timestamps with a controlled slow consumer; measure missed deadlines and losses. Simulate short writes or full storage through a mock rather than filling the host disk. Record actual results or explicitly NOT RUN.

## 24 · Debugging scenario and RCA

A teammate calls a passing host model production-ready. Identify which claims exceed the fixture: real acquisition rate, storage durability, target resources and hardware identity. Build a timeline and matrix of requirements, evidence, open hypotheses and discriminating tests. Change one cause at a time. Document observed results separately from unverified causes and don't invent logs for missing target tests.

```flow
Symptom | Host model PASS, no board
Unsupported claim | Production is qualified.
Contract | Host checks only; HW NOT RUN
Discriminator | Audit requirement/tier/evidence matrix.
Regression | Isolate one mutation in a disposable copy and rerun the relevant independent oracle.
Evidence | Report actual tier, limitations and remaining tests.
```

## 25 · Engineering mindset

Independent: design R1–R6, a mock reserve/commit/ack state machine and a crash/replay test before reading hints. Guided: compare a full-queue event with invalid input and trace ownership. AI-assisted: ask why a print demo cannot prove end-to-end acceptance; require a versioned source reference, counterexample and negative oracle. Review a proposed patch for bounds, race assumptions, stale health, idempotency and evidence tiers. Write both ADRs and a risk table.

## 26 · Interview and next steps

Explain why requirement traceability precedes code, how ABI boundaries constrain adapters, why RAM acceptance differs from commitment, and how bounded queues expose backpressure. Explain freshness vs liveness, target resource evidence, ADR alternatives and acceptance tiers. Plan six sessions: use cases/risk, trace matrix, boundaries, contracts, model/negative tests, design review. T42 turns this architecture into a reproducible target image.
