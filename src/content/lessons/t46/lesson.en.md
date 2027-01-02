## 01 · Performance as a measurable engineering contract

Optimizing a gateway requires defined workload, clock boundaries, throughput, p99/max latency, losses, resource budgets and evidence. This lab compares one record per write with 16-record batches using actual host /dev/null writes and generated records, not a storage, DMA or sensor benchmark. It runs three paired trials with equivalent inputs. A faster average does not automatically meet freshness or real-time requirements.

## 02 · Map performance boundaries

Follow input arrival, validation, queue wait, encode, write, optional synchronization and end observation. Choose metrics for CPU, RSS, I/O, queue and timing at their actual scope. Profile to identify a hypothesis, then change one factor in paired tests while preserving output and loss accounting. Keep scheduler/physical device measurements separate from model artifacts.

```flow
Performance budget and bottleneck | Use explicit units, workload and observation windows.
Latency, percentiles and jitter | Average hides the tail; define clocks and sample population.
CPU, RSS and I/O accounting | CPU, wall and resident memory have different scopes.
Batching, copies and durability | Fewer calls may increase wait, memory and failure window.
Trace, profiling and observer effect | Instrumentation can change the system being measured.
DMA, coherency and ordering | DMA transfers data, but still requires correct ownership and memory ordering.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| Performance budget and bottleneck | Use explicit units, workload and observation windows. | Record rates, bursts, queue, deadline, drop policy, p99, max and loss for one run. |
| Latency, percentiles and jitter | Average hides the tail; define clocks and sample population. | Keep distribution, sample count, p50/p99/max, drops and misses. |
| CPU, RSS and I/O accounting | CPU, wall and resident memory have different scopes. | Collect VmRSS/VmHWM, getrusage, faults, queue counts and I/O under matched load. |
| Batching, copies and durability | Fewer calls may increase wait, memory and failure window. | Verify bytes/count/hash/loss; measure p99/max and slow-arrival flush. |
| Trace, profiling and observer effect | Instrumentation can change the system being measured. | Record events, version, lost samples and overhead; compare trace off/on. |
| DMA, coherency and ordering | DMA transfers data, but still requires correct ownership and memory ordering. | Trace CPU/device ownership, map/sync/unmap and errors; measure actual controller separately. |
| Scheduler, PREEMPT_RT and real-time limits | Real-time is about deadlines, not simply speed. | Review scheduler/lock docs; measure target distribution under defined load. |
| Reproducible A/B decisions | Change one factor, preserve output and accept inconclusive evidence. | Capture all six JSON runs; compare paired deltas, loss, queue, hash, p99 and max. |

## 03 · Performance budget and bottleneck

Define limits before optimization: input rate and bursts, record throughput, acquisition-to-publication or durability delay, max queue, loss, CPU, RSS, disk retention and energy. A bottleneck is a layer whose service capacity restricts end-to-end work under the workload. Average throughput above average arrival does not eliminate burst drops, and a bounded queue can hit a freshness deadline before full. Report sample window and load instead of an isolated number.

## 04 · Latency, percentiles and jitter

Use start and end for one event in a comparable clock, and identify which operation the measured latency actually ends at. Nearest-rank percentile p is sorted index ceil(p*N/100) minus one. With 99 samples of 1 ms and one of 300 ms, p99=1 ms, maximum=300 ms; report max and deadline misses too. Jitter is variation under documented measurement, not a single percentile. Missing observations and observer overhead affect the result.

## 05 · CPU, RSS and I/O accounting

Wall time is elapsed time, CPU usage represents execution, and RSS measures resident physical pages by process accounting; high-water RSS is not a precise allocation counter. getrusage reports process lifetime and Linux ru_maxrss in KiB, while a loop timer may cover a shorter interval. Distinguish physical bytes, writes accepted at device boundary and logical input. RSS growth during queue fill or allocator warmup is not proof of leakage. Inspect trends under stable workload and after drain.

## 06 · Batching, copies and durability trade-offs

For 4096 records of 24 bytes, both variants encode 98304 bytes. A ideally calls write 4096 times; B with batch size16 ideally calls it 256 times, more with partial writes/EINTR. A batch reduces syscall transitions but increases waiting, local memory and the uncommitted failure window; at periodic 100 Hz the first of 16 waits 150 ms for the last. If arrival stops, a size-only buffer can wait indefinitely. Use a time flush policy. /dev/null discards bytes, so this comparison proves no durability or real arrival delay.

## 07 · Trace, profiling and observer effects

Use perf stat for applicable software/hardware counters, perf record for sampled hot paths and ftrace/tracepoints for selected scheduling/IRQ/I/O boundaries. Sampling is not complete causal tracing. Match task/event identities and timestamps; note lost events, kernel configuration, PMU availability and permissions. Compare trace off/on under the same workload, keeping bounded instrumentation. A busy sampled function does not automatically explain all misses; an idle CPU may be waiting on I/O.

## 08 · DMA, coherency and ordering

DMA moves data between device and memory without CPU copying each byte. Use the DMA API and device-specific dma_addr_t, not a cast from CPU virtual address. Coherent allocation addresses visibility, not arbitrary ordering; descriptor data must be ready before ownership/VALID via the required barriers (such as dma_wmb where applicable). Streaming mappings require direction, mapping-error checks, sync/unmap respecting CPU/device ownership. DMA setup and interrupts cost time; small transfers may favor PIO or copying. No DMA is performed in the host benchmark.

## 09 · Scheduling, PREEMPT_RT and real-time limits

SCHED_OTHER scheduling depends on kernel version; FIFO/RR priorities and SCHED_DEADLINE have distinct policies and constraints. PREEMPT_RT threads many interrupts and changes lock semantics, but raw locks, blocking I/O, firmware, thermal effects and bus arbitration remain relevant. More priority does not make disk synchronization bounded; a busy real-time task can starve others. Do not change work-host scheduler settings. A finite observed maximum is not a proven worst-case execution-time bound.

## 10 · Reproducible A/B decisions

Control build flags, generated bytes, sample count, measurement definition and environment; alternate or randomize order, record all paired trials, and report distribution/range and outliers. The exercise runs AB/BA/AB; this is enough to learn method, not broad statistical inference. Equal noncryptographic input hash/count is a sanity check, not proof of exact output equality. If B reduces calls but exceeds the latency budget, retain A or design deadline flush. Report inconclusive results when variation exceeds effect.

## 11 · Calculate queue and batch limits

Compute bytes, nominal calls and nearest rank independently before reading measurements. With N=4096, p99 rank is 4056 (one-based). An empty 64-slot queue receiving 100/s with stopped consumer reaches capacity in roughly 640 ms, phase dependent. At steady 100/s a 16-record group spans 150 ms; this is not a guaranteed bound without a time flush. Use identical units and clock boundaries.

```formula
Payload :: bytes = N * record_size :: 4096 times 24 equals 98304 bytes.
Nominal syscall count :: calls = ceil(frac(N;batch)) :: A=4096, B=256; interrupted/partial calls can increase counts.
```

```formula
Nearest-rank p99 :: rank = ceil(0.99 * N) :: 4096 gives rank 4056, zero-based index 4055.
Queue fill :: t_full = frac(capacity;input_rate - output_rate) :: 64/100=0.64 s with empty queue and stalled consumer.
Batch wait :: wait <= frac(batch - 1;rate) :: 150 ms at periodic 100 Hz; no bound if arrivals stop.
```

## 12 · Scenario matrix and oracle

Predict results for queue fill, tail percentile, RSS growth, batching, tracing overhead, DMA ordering, RT priority and inconsistent A/B trials. Confirm bytes, input count, hash, no dropped records and plausible percentile ordering for each trial. Do not make speed a deterministic assertion; it is an observation that depends on workload and environment.

| Condition | Expected outcome | Misconception to reject |
| --- | --- | --- |
| CAP64, source100 Hz | About 640 ms fill from empty | Bigger queue guarantees freshness. |
| 99×1 ms, one 300 ms | p99=1 ms, max=300 ms | p99 equals worst case. |
| VmRSS rises with queue | Leak not established | RSS growth proves kernel leak. |
| Batch16, N4096 | Nominal 256 writes; same bytes | 16× fewer calls guarantees 16× speed. |
| Tracing alters p99 | Measure observer effect | Discard trace-off run. |
| Coherent DMA descriptor | Ordering still required | Coherency removes barriers. |
| RT priority and disk wait | Deadline not guaranteed | FIFO automatically means hard real-time. |
| B faster once, slower next | Inconclusive under significant noise | Pick best run and omit max. |

## 13 · Case: 64-slot queue and 100 Hz source

With consumer stopped and initially empty, nominal capacity time is 0.64 seconds. A freshness target of 500 ms can already be violated before the queue fills. Measure occupancy and age under documented burst phase. More RAM does not solve a permanent throughput deficit or establish timely delivery.

## 14 · Case: 99 observations of 1 ms and one of 300 ms

Sorted nearest-rank p99 selects the 99th sample and equals 1 ms, while maximum is 300 ms. If deadline is 50 ms, one miss remains even though p99 looks good. Report sample count, distribution, maximum and losses; never treat p99 as a strict worst-case bound.

## 15 · Case: VmRSS and queue usage increase together

More pending data, allocator arena growth or stack/page activity may contribute. Maintain the same workload, drain the queue and observe subsequent RSS/high-water and allocations. A rising graph alone does not locate a leak in a driver. Use an independent leak/release investigation if sustained growth remains after warmup and stable occupancy.

## 16 · Case: 16-record batch with 4096 records

Both variants construct 98304 logical bytes; nominal write counts are 4096 and 256. This is a factor of 16 in call count, not necessarily speed. Compare hash, count, p99/max and real wall/CPU scope. Retain any extra retry calls, and account for arrival-to-flush delay in a separate open-loop experiment.

## 17 · Case: tracing changes p99

Instrumentation can add work, contention and dropped trace events. Compare the same workload and clock with tracing off and on. Preserve both results and tool configuration; quantify overhead, don't discard the untraced baseline or subtract a guessed constant. Select lighter bounded events if necessary.

## 18 · Case: coherent DMA descriptor

Coherency is not ordering. The device may observe an ownership bit before preceding descriptor fields unless the required barrier protocol is used. Trace CPU/device ownership, direction, mapping error/cleanup and notification ordering from the real API/device spec. No /dev/null measurement proves this mechanism.

## 19 · Case: real-time priority with blocking disk I/O

High scheduling priority can reduce some runnable wait, not bound external storage latency. Blocking, lock contention and firmware/device behavior can still miss a deadline. Review the scheduler/driver and measure in a controlled guest or target. Do not set real-time policies on the work host to force a desirable result.

## 20 · Case: B wins once and loses another trial

The effect may be small relative to noise, order or machine load. Preserve all paired measurements, compare per-pair differences and repeat under controlled conditions if needed. Do not pick the fastest run or omit max. An inconclusive result is valid evidence and may motivate a better measurement design.

## 21 · Complete measurement fixture

The C program generates deterministic records, writes to /dev/null in A or B, and records actual wall, CPU, RSS, syscall and latency observations. The Python driver runs three pairs and checks invariant counters and hash. Review both files and the Makefile, then run as an ordinary user. Results vary; they do not measure sensor arrival, flash persistence, physical DMA or energy.

```c
#define _POSIX_C_SOURCE 200809L
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <time.h>
#include <unistd.h>
enum { N = 4096, WIRE = 24, MAX_BATCH = 16 };
static uint64_t ns(void)
{
    struct timespec t;
    assert(clock_gettime(CLOCK_MONOTONIC, &t) == 0);
    return (uint64_t)t.tv_sec * UINT64_C(1000000000) + (uint64_t)t.tv_nsec;
}
static int cmp(const void *a, const void *b)
{
    uint64_t x = *(const uint64_t *)a, y = *(const uint64_t *)b;
    return (x > y) - (x < y);
}
static void write_all(int fd, const unsigned char *p, size_t n, unsigned *calls)
{
    while (n) {
        ++*calls;
        ssize_t rc = write(fd, p, n);
        if (rc < 0 && errno == EINTR) continue;
        assert(rc > 0 && (size_t)rc <= n);
        n -= (size_t)rc; p += rc;
    }
}
int main(int argc, char **argv)
{
    if (argc != 2 || (strcmp(argv[1], "A") && strcmp(argv[1], "B"))) return 2;
    unsigned batch = strcmp(argv[1], "A") == 0 ? 1 : MAX_BATCH;
    int fd = open("/dev/null", O_WRONLY | O_CLOEXEC);
    assert(fd >= 0);
    uint64_t lat[N], ready[MAX_BATCH];
    unsigned char buf[WIRE * MAX_BATCH];
    uint32_t hash = UINT32_C(2166136261);
    unsigned calls = 0;
    uint64_t begin = ns();
    for (unsigned i = 0; i < N; i += batch) {
        for (unsigned j = 0; j < batch; ++j) {
            ready[j] = ns();
            for (unsigned k = 0; k < WIRE; ++k) {
                unsigned char b = (unsigned char)((i+j)*31u + k);
                buf[j*WIRE+k] = b;
                hash = (hash ^ b) * UINT32_C(16777619);
            }
        }
        write_all(fd, buf, batch * WIRE, &calls);
        uint64_t done = ns();
        for (unsigned j = 0; j < batch; ++j) lat[i+j] = done - ready[j];
    }
    uint64_t wall = ns() - begin;
    assert(close(fd) == 0);
    struct rusage usage;
    assert(getrusage(RUSAGE_SELF, &usage) == 0);
    qsort(lat, N, sizeof(lat[0]), cmp);
    unsigned rank = (99 * N + 99) / 100;
    printf("{\"mode\":\"%s\",\"records\":%d,\"bytes\":%d,\"dropped\":0,"
           "\"hash\":%" PRIu32 ",\"write_calls\":%u,\"queue_peak\":%u,"
           "\"p99_ns\":%" PRIu64 ",\"max_ns\":%" PRIu64 ",\"wall_ns\":%" PRIu64 ","
           "\"maxrss_kib\":%ld,\"user_us\":%lld,\"sys_us\":%lld}\n",
           argv[1], N, N*WIRE, hash, calls, batch, lat[rank-1], lat[N-1], wall,
           usage.ru_maxrss,
           (long long)usage.ru_utime.tv_sec*1000000 + usage.ru_utime.tv_usec,
           (long long)usage.ru_stime.tv_sec*1000000 + usage.ru_stime.tv_usec);
}
```

```python
"""Measure real local host calls to /dev/null, not real sensor or disk."""
import json
import subprocess

rows = []
for pair in range(3):
    for mode in ("AB" if pair % 2 == 0 else "BA"):
        row = json.loads(subprocess.check_output(["./model", mode], text=True))
        assert row["records"] == 4096 and row["bytes"] == 98304
        assert row["dropped"] == 0 and row["p99_ns"] <= row["max_ns"]
        assert row["queue_peak"] == (1 if mode == "A" else 16)
        assert row["write_calls"] >= 4096 // row["queue_peak"]
        rows.append(row)
        print(json.dumps(dict(pair=pair+1, **row)))
assert len({r["hash"] for r in rows}) == 1
print("PASS: three A/B pairs, equal content/count, loss=0; no timing performance claim")
```

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	python3 ab.py
clean:
	rm -f model
```

```bash
cd labs/t46
make check
```

## 22 · Walk through the source and negative tests

Each run opens /dev/null, generates the same byte pattern and FNV hash, timestamps before encode and after write_all for each batch, and tracks calls including retries. Sorted latency uses nearest rank. Process resource usage and loop wall time have different scope. ab.py expects 4096 records, bytes, valid percentile ordering, equal hash and no loss, not fixed timing. Mutate B input in a copy and expect equality test failure; add a known percentile fixture instead of testing out-of-bounds rank. Restore sources.

```flow
Trace, profiling and observer effect | Record events, version, lost samples and overhead; compare trace off/on.
DMA, coherency and ordering | Trace CPU/device ownership, map/sync/unmap and errors; measure actual controller separately.
Scheduler, PREEMPT_RT and real-time limits | Review scheduler/lock docs; measure target distribution under defined load.
Reproducible A/B decisions | Capture all six JSON runs; compare paired deltas, loss, queue, hash, p99 and max.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| CAP64, source100 Hz | About 640 ms fill from empty | Compare peak and sample age. |
| 99×1 ms, one 300 ms | p99=1 ms, max=300 ms | Sort and count deadline misses. |
| VmRSS rises with queue | Leak not established | Drain queue and compare trends. |
| Batch16, N4096 | Nominal 256 writes; same bytes | Compare count, hash, wall and p99. |

## 23 · Connect profiling to real workloads

Lab 2: collect the six JSON rows from paired runs, compare all metrics and decide against a written budget; optionally use GNU time and permitted perf in a prepared guest, marking missing tools or access NOT RUN. Lab 3: design a timestamped, open-loop source and bounded queue with real arrival/commit clocks, and compare trace off/on with limited events. Real target tests require matching configuration, bus and clock evidence; do not change host scheduler or claim eight-hour soak.

## 24 · Debugging and root cause analysis

A faster B trial does not establish a universally superior implementation. Investigate whether call count reduction, encoding, scheduling, arrival-to-flush wait, I/O or observer effect actually changed the distribution. Validate equivalence before performance comparison. Use repeated controlled pairs and a predetermined p99/max/loss budget, document observed versus conjectured cause, and propose a negative regression or follow-up experiment. Do not hide the worse run.

```flow
Symptom | B faster once, slower next
Unsupported claim | Pick best run and omit max.
Contract | Inconclusive under significant noise
Discriminator | Repeat paired workload and keep outliers.
Regression | Isolate one mutation in a disposable copy and rerun the relevant independent oracle.
Evidence | Report actual tier, limitations and remaining tests.
```

## 25 · Engineering mindset

Independent: add a batch4 and deadline-flush model under explicit arrival timing and drop accounting. Predict p99/max, queue peak and loss, then write an ADR accepting or rejecting the change. Guided: inspect identities and counters first, then timing, profiling and mechanism. AI-assisted: challenge throughput-above-arrival guarantees and coherent-memory barrier misconceptions; ask for exact versioned references and counterexamples. Require experimental evidence, not a plausible optimization patch.

## 26 · Interviews and next steps

Explain throughput vs latency; percentile versus maximum; CPU time vs wall/RSS; batching delay and durability; trace overhead; DMA mapping/coherency/ordering; scheduler limits; and reproducible A/B conclusions. Six sessions: budget and baseline, metrics, source run, profiling, DMA/RT reading, ADR/review. T47 extends tests to endurance, fault matrix and release gates.
