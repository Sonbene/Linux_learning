## 01 · Measure performance rather than guessing

A slow application response does not by itself identify a slow driver. Define latency as elapsed time between specified start and end observations for the same event and clock domain. Report sample count, missing events and measurement overhead alongside the distribution. The lesson uses 1000-point synthetic vectors to test an oracle, not a physical scheduler benchmark.

## 02 · Map a timing pipeline

Trace event arrival, IRQ/handler, enqueue, wakeup, worker scheduling, completion, user read and final action. Each boundary has a purpose and may overlap another interval. Identify stable sequence IDs and timestamp source at each location; measure queue pressure and losses. Compare equivalent workloads before attributing latency to one mechanism.

```flow
Monotonic clock | Elapsed time needs a suitable clock, not wall time.
End-to-end latency | Define common start/end contract and sequence.
Scheduler/preemption | Runnable is not necessarily running.
Queues and backpressure | Fast producers may fill queues or increase delay.
Percentile and nearest rank | Quantile differs from mean.
Jitter and measurement overhead | Report timing variability and observer effects.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| Monotonic clock | Elapsed time needs a suitable clock, not wall time. | Record clock ID, unit, resolution and pair identity. |
| End-to-end latency | Define common start/end contract and sequence. | Use correlated markers, distinguish waiting/service and report loss. |
| Scheduler/preemption | Runnable is not necessarily running. | Correlate sched_wakeup/sched_switch with workload and code markers. |
| Queues and backpressure | Fast producers may fill queues or increase delay. | Measure produced, completed, lost, depth and endpoints. |
| Percentile and nearest rank | Quantile differs from mean. | Calculate rank 990 and verify sorted vectors. |
| Jitter and measurement overhead | Report timing variability and observer effects. | Compare logging settings, trace loss and CPU consumption. |
| ftrace and perf | Tracing and profiling provide different evidence. | Check config, clock, loss and sequence mapping. |
| Regression budget | Set thresholds before an experiment. | Report distribution, repeats, uncertainty and next test. |

## 03 · Select a monotonic clock

CLOCK_MONOTONIC is suitable for elapsed time unaffected by discontinuous wall-clock changes, but its suspend semantics differ from CLOCK_BOOTTIME, which includes suspended time. MONOTONIC_RAW has its own adjustment properties. Use a documented common clock domain and compatible units; don't subtract unrelated hardware and userspace timestamps without validated correlation.

## 04 · End-to-end latency and component intervals

Latency measures delay; throughput measures completed work per unit time. Establish start and end for a single sequence and compute their difference only after validating order and identity. IRQ arrival, enqueue, queue wait and processing can contribute, but overlapping intervals cannot simply be added as independent components. Explain what each instrumentation point actually observes.

## 05 · Scheduler, preemption and wakeup

A runnable task is eligible to run, not necessarily scheduled immediately. Wakeup-to-run latency depends on runnable competition, priority, affinity, preemption, IRQs and other conditions. I/O blocking and hardware bus timing are distinct waits. Trace the same task and time window before changing any scheduler settings; prefer controlled default configurations for this lab.

## 06 · Queues and backpressure

When producers outrun consumers, occupancy can grow, increase waiting time or trigger a bounded overflow policy. Define whether to reject, drop, merge or block, and count accepted, delivered and lost events consistently. Long-run throughput is limited by the bottleneck. Missing slow events can bias latency results, so report loss and queue high-water information with percentiles.

## 07 · Percentiles and nearest rank

Sort n observations ascending. The nearest-rank percentile p uses one-based rank ceiling(p times n divided by 100); return that element. Other definitions interpolate, so state the convention. p99 describes the observed distribution, not a guaranteed worst-case bound. Report maximum and sample count; a small high-latency tail may be invisible in an average or median.

## 08 · Jitter and observation overhead

Timing varies with workload, clocks, scheduler and hardware. Instrumentation can change the observed behavior through extra logging, locking, cache effects and tracing-buffer loss. Compare baseline with and without selected tracing under the same conditions. Do not subtract a guessed constant overhead; report repeated observations, configuration and capture limits. Max observed delay is not an absolute guarantee.

## 09 · ftrace, tracepoints and perf

Kernel tracepoints and ftrace can observe selected scheduler, IRQ and workqueue events through supported tracefs facilities. trace-cmd can collect and interpret traces; perf provides profiling/counters depending on configuration, hardware and permissions. Choose minimal relevant events and bounded capture on an authorized guest. Preserve tool settings and avoid attributing sampled evidence to unobserved events.

## 10 · Regression budget and acceptance

Define acceptable p50, p99, maximum, sample count and loss before testing, with load, timeout, clock and measurement conditions. Compare baseline and changed version with equivalent input and environment. A distribution shift establishes an observation, not its cause. Use trace evidence and a discriminating experiment to isolate the first bottleneck; preserve a repeatable negative oracle.

## 11 · Compute latency, rank and loss

Subtract timestamps in the same clock after identity and monotonic checks; convert nanoseconds to microseconds consistently. Calculate nearest rank using integer-safe ceiling in the bounded sample range. Track lost events against expected inputs instead of treating absent observations as zero delay. Work through synthetic tail distributions before running the code.

```formula
Nearest rank :: floor((99 × 1000 + 99) ÷ 100) = 990 :: bounded integer ceiling
Rank p99 :: ceil(0.99 × 1000) = 990 :: one-based
```

```formula
Baseline :: p99 = 10 :: microseconds, rank 990
Loaded :: p99 = 250 :: microseconds, rank 990
```

## 12 · Scenario matrix and oracle

Separate timestamp arithmetic, identity, scheduler wait, loss, percentiles, loaded tail and tracing effects. Each row is an independent hypothetical case with explicit expected result. The oracle judges sorted values by the stated convention and does not collect hardware events. Compare acceptance criteria against peak and loss, not just mean or median.

| Condition | Expected result | False claim to challenge |
| --- | --- | --- |
| t0 1000000 ns, t1 1025000 ns | 25 microseconds | 25000 microseconds. |
| Sequence mismatch | Do not pair timestamps | Zip logs regardless of ID. |
| Long wakeup to sched_switch | Scheduler wait hypothesis | CPU computation definitely slow. |
| 20 samples lost of 1000 | Report loss and distribution | Ignore loss and report p99. |
| 990 values 10, ten 100 | p99 10, max 100 | p99 necessarily 100. |
| 980 values 20, twenty 250 | p99 250 | Mean equals p99. |
| Logging alters tail | Investigate observer effect | Subtract guessed constant. |
| Synthetic distribution passes | Algorithm only, no benchmark | Scheduler regression proved. |

## 13 · Case: t0 1000000 ns and t1 1025000 ns

For one correctly paired event the elapsed time is 25000 ns, or 25 microseconds. Verify both timestamps use the same clock and t1 is not earlier. A value without units or event identity is not a defensible latency. Reject or flag a subtraction that could wrap because its second observation precedes its first.

## 14 · Case: sequence mismatch

Start marker for event A and end marker for event B cannot produce the latency of either event, even if their timestamps are numerically ordered. Pair by stable sequence and source identity, detect duplicates and missing endpoints and retain loss statistics. Do not repair mismatches by sorting unrelated start/end events and zipping the lists.

## 15 · Case: long wakeup-to-switch interval

A task waking at one timestamp and being selected by sched_switch later indicates observed runnable-to-execution delay under the chosen trace semantics. Investigate runnable competitors, priority, CPU affinity, preemption and IRQ context. Do not call the entire delay driver execution. Correlate with the same task, queue and workload before proposing a change.

## 16 · Case: twenty missing samples out of one thousand

If 1000 events were expected and 20 lost, loss is two percent and at most 980 paired observations remain. Compute latency statistics on the valid observed subset but report the missing count and acceptance failure where budget requires. Lost events may have been the slowest ones, so silently excluding them can create deceptively good p99.

## 17 · Case: 990 observations of 10, ten of 100

For 1000 sorted samples nearest-rank p99 is element 990, which is 10; max is 100. Exactly one percent form the higher tail and are not reflected by this p99 value. Report count, p50, p99 and max in the same fixture units; do not promise latency is always ten.

## 18 · Case: loaded 980 values of 20 and twenty of 250

Nearest-rank p99 selects index 990 one-based, inside the twenty-element high tail, so p99 and maximum are 250. p50 remains 20. This differs from the one-percent tail fixture because more values enter the percentile rank. Compare against the predetermined threshold rather than using a low median as success.

## 19 · Case: logging changes the tail

Additional print or trace operations may alter execution and queueing. Compare equivalent runs with instrumentation disabled and enabled, preserving input, clock, configuration and loss. A changed tail is an observation to investigate, not automatic proof of scheduler regression. Document trace buffer drops and select lighter bounded instrumentation when appropriate.

## 20 · Case: synthetic distribution test passes

A passing percentile oracle validates the model's arithmetic and selected regression thresholds. It does not run a kernel scheduling workload, acquire timestamps from hardware or measure real latency. Report HOST fixture confidence only. Plan an authorized real workload with known event count and loss detection before claiming a performance improvement.

## 21 · Complete C model and build

The provided source and Makefile generate or process bounded synthetic arrays, sort safely and compute nearest-rank statistics. Inspect the range checks, comparison and expected assertions; run with ordinary host privileges. Record actual outputs and retain fixture identity. No hardware timing, kernel trace or scheduler configuration is changed by this arithmetic test.

```c
/* Deterministic latency fixture in microseconds; no benchmark claim. */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

static int cmp(const void *a,const void *b)
{
    uint64_t x=*(const uint64_t *)a,y=*(const uint64_t *)b;
    return (x>y)-(x<y);
}
static uint64_t quantile(uint64_t *sorted,size_t n,unsigned percent)
{
    assert(n>0 && n<=1000 && percent>=1 && percent<=100);
    size_t rank=(n*percent+99)/100;
    return sorted[rank-1];
}
int main(void)
{
    uint64_t base[1000], loaded[1000];
    for(size_t i=0;i<1000;++i) {
        base[i]=i<990 ? 10 : 100;
        loaded[i]=i<980 ? 20 : 250;
    }
    qsort(base,1000,sizeof(*base),cmp);
    qsort(loaded,1000,sizeof(*loaded),cmp);
    assert(quantile(base,1000,50)==10 && quantile(base,1000,99)==10);
    assert(quantile(loaded,1000,50)==20 && quantile(loaded,1000,99)==250);
    assert(base[999]==100 && loaded[999]==250);
    uint64_t example[]={1,2,5,9};
    assert(quantile(example,4,50)==2 && quantile(example,4,99)==9);
    puts("baseline p50=10 p99=10 max=100 us; loaded p50=20 p99=250 max=250 us");
    puts("PASS: nearest-rank on synthetic samples (n=1000 each, loss=0)");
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
cd labs/t40
make check
```

## 22 · Walkthrough and negative cases

The comparator compares values rather than subtracting, avoiding integer overflow. Sorting establishes ascending order before quantile lookup. The function accepts sample counts 1 through 1000 and percentile 1 through 100, computing rank by bounded integer ceiling. Review baseline and loaded vectors, invalid inputs, p99 rank and max assertions. Validate unsorted, singleton and boundary cases independently.

```flow
Contract | Elapsed time needs a suitable clock, not wall time.
Implementation | Runnable is not necessarily running.
State | Fast producers may fill queues or increase delay.
Verification | Compare logging settings, trace loss and CPU consumption.
Regression | Run an independent negative oracle in an isolated copy.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| t0 1000000 ns, t1 1025000 ns | 25 microseconds | Verify clock, unit and sequence. |
| Sequence mismatch | Do not pair timestamps | Check unique IDs and loss. |
| Long wakeup to sched_switch | Scheduler wait hypothesis | Correlate scheduler event and queue. |
| 20 samples lost of 1000 | Report loss and distribution | Count produced, completed and lost. |

## 23 · Source reading and measurement plan

Run make check and read Linux 6.12 ftrace and tracepoint documentation. Inspect available sched_wakeup, sched_switch and irq_handler_entry in an authorized disposable guest if supported. Define one self-generated workload, bounded capture, sequence pairing and acceptance thresholds. Compare tracing settings and loss; when no guest is available, label the measurement plan pending.

## 24 · Debug and root cause analysis

If an application exceeds its latency budget, first check event identity, timestamps and losses. Then locate the earliest interval that changes relative to baseline: IRQ-to-enqueue, wakeup-to-run, worker or application consumption. Test one competing hypothesis with equivalent conditions and retain trace evidence. A synthetic distribution does not establish scheduler regression; validate the real workload separately.

```flow
Symptom | Synthetic distribution passes
Unsupported claim | Scheduler regression proved.
Contract | Algorithm only, no benchmark
Discriminator | Measure an authorized guest workload with 1000 paired events and compare controlled baseline.
Regression | Use floor rank or wrong index in a copy; add n=3/4 boundary tests to expose rounding/off-by-one. Restore.
Evidence | Report host, guest and hardware limitations.
```

## 25 · Engineering mindset

Independent: implement an independent nearest-rank oracle and test n=1, n=4, unsorted data and one/two-percent tails; plan A/B captures of 1000 events. Guided: validate identity, units, sort/rank, loss and overhead, then trace the bottleneck. AI-assisted: challenge claims that mean or p99 establishes worst-case and require explicit formula, evidence and repeatable comparison.

## 26 · Interview and next chapter

Explain monotonic versus boottime, throughput versus latency, runnable versus running, bounded queue policy, nearest rank and jitter. Calculate the two tail fixtures, discuss missing samples and specify a trace-based regression budget. Use official Linux clock, scheduler, trace and perf documentation. T41 turns these engineering lessons into a gateway architecture and explicit system requirements.
