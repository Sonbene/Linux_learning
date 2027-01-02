## 01 · Interrupts and asynchronous driver work

An event-driven driver responds to device signals but cannot do every operation in interrupt context. This chapter connects GPIO events and driver lifetime to hard IRQ, threaded handler, workqueues, shared lines, coalescing and shutdown. Use a deterministic accepted/merged/handled model and safe source reading; no claim of actual IRQ latency or physical edge capture.

## 02 · Trace the event through execution contexts

A peripheral asserts a source, an interrupt controller routes it, Linux maps the IRQ, a handler checks and acknowledges it, and optional deferred work produces application data. Each stage may have separate queueing and ownership. During stop, close the producer gate before synchronization and release. Counter changes do not alone prove end-to-end processing.

```flow
IRQ routing | Controller maps device signals to Linux IRQs.
Trigger, mask, ACK | Edge and level sources require different handling.
Hard IRQ context | Ordinary handler cannot sleep and must be bounded.
Shared interrupt | Handler checks whether its device owns the source.
Threaded IRQ and workqueue | Move sleepable work to suitable context.
Event coalescing | A worker batch does not equal a physical event.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| IRQ routing | Controller maps device signals to Linux IRQs. | Inspect irqdomain, binding, resource and guest interrupt observation. |
| Trigger, mask, ACK | Edge and level sources require different handling. | Check source status, trigger and handler without raw writes. |
| Hard IRQ context | Ordinary handler cannot sleep and must be bounded. | Read caller/context, check sleeping functions and guest evidence. |
| Shared interrupt | Handler checks whether its device owns the source. | Review request flags, dev_id, source and return. |
| Threaded IRQ and workqueue | Move sleepable work to suitable context. | Consult genericirq/workqueue APIs and teardown. |
| Event coalescing | A worker batch does not equal a physical event. | Compare accepted, merged and handled accounting. |
| Teardown synchronization | Stop producer, synchronize/drain, then free. | Trace producer gate, work completion and post-stop rejection. |
| IRQ latency and storm | Counter is not exact edge count or processing latency. | Compare status, trigger, timestamps, loss and authorized signal. |

## 03 · IRQ routing and namespaces

Hardware interrupt numbers are controller-local; Linux IRQ domains map them to virtual IRQ identifiers using controller topology and firmware specifiers. GPIO line offsets, interrupt source identifiers and Linux IRQ numbers are distinct. A handler registers for the mapped Linux IRQ. Verify provider, trigger and mapping rather than inferring from identical or nearby numbers.

## 04 · Trigger, mask and acknowledgement

Edge-triggered sources signal a transition; level-triggered sources can remain asserted while the device condition is pending. Interrupt controller acknowledgement and device-side status clearing are distinct operations. Consult the device's specified handling order and side effects. A source not cleared can recur when unmasked, while indiscriminate clearing can lose events.

## 05 · Hard IRQ execution context

Hard IRQ handlers must avoid sleeping and should be bounded. Sleepable mutexes, ordinary sleeping bus transfers and GFP_KERNEL allocation are not appropriate in normal hard IRQ context. Use context-appropriate synchronization and defer longer work. Read device status only according to its contract, establish whether the source is yours and return the correct handler result.

## 06 · Shared interrupts

For a shared line, each action checks whether its device generated the interrupt and uses a distinct appropriate dev_id for registration and cleanup. A handler that finds no source returns IRQ_NONE; IRQ_HANDLED or IRQ_WAKE_THREAD is appropriate when its own handling contract applies. Disabling a shared line can affect other devices; distinguish source mask and global IRQ state.

## 07 · Threaded IRQ and workqueues

request_threaded_irq can use a primary handler and thread_fn; IRQF_ONESHOT has masking semantics for threaded handling subject to controller/core support. Ordinary workqueue callbacks run in worker process context and may use sleepable operations where suitable. Softirq/atomic contexts differ. Choose based on event ordering, latency, lifetime and execution requirements rather than calling an I2C transfer in hard IRQ.

## 08 · Coalescing versus event preservation

A work item already pending may not be independently queued again. If each event carries distinct data, explicitly maintain bounded events, timestamps or counters and overflow policy instead of assuming one worker equals one event. Coalescing can be correct when only latest state matters. Define accepted, merged, handled and lost counts so the contract is measurable.

## 09 · Teardown synchronization

Stop new producers first, then synchronize IRQ/worker execution and drain or cancel according to policy before freeing state. cancel_work_sync alone cannot prevent a producer from queueing work again after it returns. Do not wait for a handler while holding a lock it needs. Account for dev_id, registration lifetime, PM and error unwind separately.

## 10 · IRQ latency and storms

Interrupt counters show handler-related activity but do not directly represent exact physical edges, payload delivery or elapsed time. A level source left asserted or electrical noise can contribute to excessive activity. Analyze controller/device status, handled/none results, deferred queue and application latency. Rate limits and debounce solve different problems; measure under controlled conditions.

## 11 · Quantify batches and invariants

The deterministic fixture accepts events while active, schedules one pending work item and counts later arrivals merged while that item is pending. Each worker consumes a pending batch once. With 100 inputs grouped by five, the model yields 20 handled work items and 80 merged events after final drain. Distinguish this accounting from real interrupt counts.

```formula
Batches :: frac(100;5) = 20 :: five accepted events per modeled batch
Merged :: 20 × 4 = 80 :: merged event count
```

```formula
Accounting :: 100 = 20 + 80 :: accepted equals handled plus merged after drain
Post-stop :: rejected = 1 :: not accepted
```

## 12 · Scenario matrix

Separate mapping, level clearing, sleepable work, shared IRQ source discrimination, coalescing and stop ordering. Use independent expected values for accepted/handled/merged and event after stop. A Linux IRQ counter and a completed synthetic worker batch are different measurements; preserve the original input and observation window.

| Condition | Expected result | False claim to challenge |
| --- | --- | --- |
| GPIO 17 maps to IRQ 64 | Use mapped IRQ | IRQ 17 always correct. |
| Uncleared level source | May retrigger or storm | ACK always sufficient. |
| Hard IRQ needs I2C | Defer to sleepable context | Acquire mutex in hard IRQ. |
| Shared IRQ, not own source | IRQ_NONE | Always IRQ_HANDLED. |
| 100 events, batches of 5 | 20 batches, 80 merged | Always 100 callbacks. |
| Stop with pending batch | Gate active then drain | Free before drain. |
| Ten stop sequences | Sequential invariants only | Proves SMP race freedom. |
| IRQ counter rises, app lags | Measure backlog and latency | Only raise IRQ priority. |

## 13 · Case: GPIO offset 17 maps to IRQ 64

GPIO 17 and Linux IRQ 64 can identify related objects without numerical equality. The mapping follows registered provider and IRQ domain, not a universal conversion formula. Confirm firmware trigger and appropriate resource acquisition. Compare the mapped IRQ's authorized observation with the correct GPIO line identity.

## 14 · Case: level interrupt remains asserted

If the device-side condition stays asserted, acknowledgement at the controller alone may not remove the underlying source. Repeated handling after unmask is plausible. Follow the specified device status/clear procedure and review ordering, rather than simply raising priority or disabling unrelated shared sources. Use existing evidence and paper/model analysis for unknown hardware.

## 15 · Case: hard IRQ needs an I2C read

An I2C transfer typically needs sleepable context. The primary handler should only perform operations valid in its context, then arrange appropriate threaded IRQ or workqueue handling per design. Confirm the source and synchronization contract; merely adding a mutex inside hard IRQ is not a fix. Check provider sleeping capability and teardown dependencies.

## 16 · Case: shared IRQ not from this device

When device status shows no relevant source, return IRQ_NONE rather than claiming the interrupt. Its peer may need to handle the same line. Use a consistent dev_id and avoid clearing another device's state. For shared lines, counter attribution and diagnosing spurious IRQs need careful distinction between actions and physical source.

## 17 · Case: 100 inputs grouped by five

The model accepts 100 events, but only one work item is pending for each group of five. One schedules, four merge; after drain, 20 worker invocations and 80 merged events account for the 100 accepted. This is valid for the defined coalescing policy only. A per-edge data contract instead requires a queue or counted delivery.

## 18 · Case: stop with the final batch pending

The fixture closes active first, then drains the remaining pending work. The final accepted batch is counted once; later events are rejected. If state were released before drain, a worker could access invalid state. If active stayed true, new work could arrive during cleanup. Verify pending is false and counts stable after stop.

## 19 · Case: ten stop sequences

Repeat synthetic start/event/stop cases to test deterministic cleanup and no accepted events after closing the gate. A successful loop does not reproduce asynchronous kernel scheduling, IRQ synchronization or physical input. Add cases for empty pending state and already-stopped state, and describe the lifetime proof that a real driver would still require.

## 20 · Case: IRQ count increases while userspace lags

An interrupt rate increase could coexist with delayed workers, queue pressure, coalescing, dropped events or slow application consumption. Measure timestamps at meaningful boundaries and count expected versus delivered sequences. Do not assume IRQ priority alone resolves the bottleneck. Verify workload, context, scheduling and queue occupancy separately.

## 21 · Complete host model and build

Read the RAM-only event model and Makefile, predict results and run checks as an unprivileged host program. It represents active/pending flags and accounting, not Linux IRQ APIs or parallel scheduling. The source provides deterministic positive and negative cases; record actual output and identify unmodeled memory ordering and callback concurrency.

```c
/* Sequential event/worker ownership model, not Linux IRQ execution. */
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>

struct device { bool active,pending; unsigned accepted,merged,handled,rejected; };
static void irq(struct device *d)
{
    if (!d->active) { d->rejected++; return; }
    d->accepted++;
    if (d->pending) d->merged++;
    else d->pending=true;
}
static void worker(struct device *d)
{
    if (!d->pending) return;
    d->pending=false; d->handled++;
}
static void stop(struct device *d)
{
    d->active=false; /* producer stopped first */
    worker(d); /* drain final accepted batch in this policy */
}
int main(void)
{
    for (int run=0;run<10;++run) {
        struct device d={.active=true};
        for (int i=0;i<100;++i) {
            irq(&d);
            if (i%5==4 && i!=99) worker(&d);
        }
        stop(&d); irq(&d);
        assert(d.accepted==100 && d.merged==80 && d.handled==20);
        assert(d.accepted==d.handled+d.merged && d.rejected==1 && !d.pending);
    }
    puts("PASS: 100 accepted = 20 batches + 80 merged; ten clean stops");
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
cd labs/t38
make check
```

## 22 · Walk through event, worker and stop

irq rejects inactive input, increments accepted, merges if pending or schedules a new pending item. worker consumes pending once and increments handled. stop closes active before draining. main sends 100 events, invokes worker per group except pending final group, then stops and checks counts. Verify post-stop events never change accepted or schedule work.

```flow
Contract | Controller maps device signals to Linux IRQs.
Implementation | Ordinary handler cannot sleep and must be bounded.
State | Handler checks whether its device owns the source.
Verification | Compare accepted, merged and handled accounting.
Regression | Run an independent negative oracle in an isolated copy.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| GPIO 17 maps to IRQ 64 | Use mapped IRQ | Check resource and irqdomain. |
| Uncleared level source | May retrigger or storm | Check source status and trigger. |
| Hard IRQ needs I2C | Defer to sleepable context | Review context/caller. |
| Shared IRQ, not own source | IRQ_NONE | Check status and dev_id. |

## 23 · Source reading and guest plan

Read Linux v6.12 generic IRQ, workqueue docs and drivers/input/keyboard/gpio_keys.c. Trace probe, request, debounce timer/work, wakeup and remove/suspend context. If authorized disposable guest and matching build environment exist, use prior harmless teaching timer/workqueue setup to observe lifecycle; do not load on the host or claim real hardware IRQ validation.

## 24 · RCA: event rate and lag

Record input time and identity, IRQ observation, worker schedule and completion, queue status and application action. Compare two hypotheses such as producer overload versus worker starvation. Change only a controlled variable and maintain loss/accounting evidence. A higher interrupt count may simply expose the symptom; fix the specific violated latency or ownership contract and add regression.

```flow
Symptom | IRQ counter rises, app lags
Unsupported claim | Only raise IRQ priority.
Contract | Measure backlog and latency
Discriminator | Correlate sequence, times, queue and scheduler.
Regression | Omit active=false or final drain in a copy; post-stop or handled/pending invariant must fail. Restore.
Evidence | Report host, guest and hardware limitations.
```

## 25 · Engineering mindset

Independent: compare per-event queue and coalescing policy, predict counters for 100 event signatures and drain versus discard shutdown. Guided: trace routing, context, acknowledgement and deferred work before cleanup. AI-assisted: review generated handler for sleeping calls, false shared-line claims, cancellation races and unexplained merge/drop; validate with exact API docs and model tests.

## 26 · Interview and bridge

Explain hwirq versus Linux IRQ, edge versus level, mask versus ACK, hard versus threaded context, shared IRQ returns and coalescing. Design stop ordering without deadlocking a worker and demonstrate which counters prove a policy. Consult Linux genericirq and workqueue documentation. T39 examines concurrency invariants, lifetime and race-analysis tools.
