## 01 · Concurrency debugging without undefined behavior

A data race in C userspace can make program behavior undefined, so intentionally running a racy program is not a reliable way to teach interleavings. Instead use a deterministic sequential model of two tasks reading and writing a shared counter; contrast it with a genuinely synchronized pthread test. This lesson connects T14 FIFO invariants to kernel race, lock and lifetime diagnosis.

## 02 · Map the concurrency problem

Identify shared state, allowed accesses, object lifetime, synchronization and ordering before choosing a primitive. Trace competing operations and construct an explicit schedule that violates an invariant. Then use context-appropriate locks/references or another documented protocol. Dynamic diagnostic tools add evidence for exercised paths; none proves universal race freedom.

```flow
Data race and lost update | Unsynchronized conflicting accesses may violate the C memory model.
Invariants and critical section | Lock protects multi-field contract, not just one statement.
Atomic and refcount | Atomic operation alone cannot protect object lifetime.
RCU | Read-mostly synchronization uses grace periods.
Lock ordering | AB/BA cycle can deadlock.
Lockdep | Dynamic dependency checker covers observed lock paths.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| Data race and lost update | Unsynchronized conflicting accesses may violate the C memory model. | Use an explicit schedule and invariant, not probability. |
| Invariants and critical section | Lock protects multi-field contract, not just one statement. | Draw interleaving and review complete lock scope. |
| Atomic and refcount | Atomic operation alone cannot protect object lifetime. | Read reference contract and acquire/release paths. |
| RCU | Read-mostly synchronization uses grace periods. | Trace read-side, publish, writer serialization and reclamation. |
| Lock ordering | AB/BA cycle can deadlock. | Draw wait graph and document consistent hierarchy. |
| Lockdep | Dynamic dependency checker covers observed lock paths. | Check config, classes and both orders. |
| KASAN, KCSAN, UBSAN | Tools target distinct error classes with limited coverage. | Match mode/architecture and preserve exact reports. |
| RCA and regression | Reproduce schedule, apply minimal fix, check invariant. | Record counterexample, owning resource and untested paths. |

## 03 · Data races and lost updates

Conflicting non-atomic accesses by C threads, with at least one write and no happens-before relation, cause undefined behavior. Kernel LKMM has its own primitives and rules. A lost update can be explained by two stale read-modify-write snapshots even in a safe sequential model. Logical races can also occur with individually atomic operations when a larger contract is not protected.

## 04 · Invariants and critical sections

A lock protects a defined invariant rather than just a statement. For a FIFO, head, used and corresponding buffer contents must remain consistent across validation and update. Splitting check and mutation across unlock creates a race window. Choose the critical section and lock context together; use mutexes only where sleeping is permitted, and document ownership and lock order.

## 05 · Atomic operations and reference counts

An atomic increment can preserve a counter update but does not make unrelated pointers or other fields safe. Memory ordering depends on primitive and protocol; multi-field consistency may require a lock. refcount_t protects object references under a lifetime contract, not arbitrary statistics. Obtain a valid reference before use and release only under the corresponding rules.

## 06 · RCU and read-mostly data

RCU readers access a published pointer within the relevant read-side critical section; writers publish replacements and defer reclamation until an appropriate grace period. Readers that need longer lifetime may need references. Concurrent writers still require suitable serialization. RCU is not a blanket replacement for locks, and publishing a pointer does not automatically establish every object invariant.

## 07 · Lock ordering and deadlock

If task one holds A and waits for B while task two holds B and waits for A, the wait graph has a cycle. A consistent order A before B prevents this particular inversion if every path follows it, including callbacks. Priority inversion is a different phenomenon: a higher-priority task waits on a lower-priority owner. Draw each dependency before changing lock policy.

## 08 · Lockdep as a dynamic checker

Lockdep tracks lock classes, observed dependency edges and execution-context relationships under configured kernel checking. It may report a potential cycle without an actual deadlock. Missing reports may mean unexercised paths or disabled instrumentation. Preserve configuration and triggering sequence, examine dependency graph and avoid deliberate real deadlocks merely to generate output.

## 09 · KASAN, KCSAN and UBSAN

KASAN detects many out-of-bounds and use-after-free memory errors depending on mode, with useful access/allocation/free traces. KCSAN samples potential kernel data races, so coverage is incomplete. UBSAN checks selected undefined behavior classes. Choose the relevant tool, target configuration and authorized guest. None substitutes for reasoning about ownership, ordering, missing coverage and test oracles.

## 10 · Reproduction, root cause and regression

A deterministic schedule can demonstrate a logical violation without depending on timing probability. A real synchronized stress test exercises an implementation but explores only some schedules. Combine reasoning, source review, negative tests and diagnostics. Record exact preconditions and first invariant violation, make a minimal repair, then test the counterexample and unaffected valid behavior.

## 11 · Calculate serialized and lost-update states

With x initially 10, two tasks each read 10 before either writes. Each calculates 11 and writes 11, so final value is 11 rather than intended 12. A serialized read-modify-write sees the updated value and reaches 12. This arithmetic shows the logical mechanism; it is not a guarantee that racy C execution literally follows this sequence.

```formula
Stale reads :: a = b = 10 :: snapshots before write
First write :: x = 10 + 1 = 11 :: task A
```

```formula
Second write :: x = 10 + 1 = 11 :: task B overwrites
Serialized result :: 10 + 1 + 1 = 12 :: invariant holds
```

## 12 · Scenario matrix and oracle

Use separate scenarios for stale counter reads, serialized increments, pointer lifetime, RCU deletion, lock ordering, missing lockdep report and a KASAN report. Predict counter values, allowed access and reclamation conditions. Distinguish the deterministic host model, real synchronized pthread execution and actual Linux instrumentation with matchable kernel artifacts.

| Condition | Expected result | False claim to challenge |
| --- | --- | --- |
| Two tasks read x=10 | Final 11, not 12 | Both increments always retained. |
| Serialized increments x=10 | Final 12 | Lock only write. |
| Atomic counter, invalid pointer | Need lifetime protocol | Atomic increment after pointer read always safe. |
| RCU removes node | Defer free until grace period | Free immediately. |
| A rank 0 then B rank 1 | Allowed by model | Reverse ordering okay elsewhere. |
| No lockdep report | No proof of deadlock freedom | PASS means universal safety. |
| KASAN UAF report | Trace alloc/free/access and ownership | One NULL assignment fixes lifetime. |
| 1000 schedules and pthread mutex | Bounded host tests | All kernel races fixed. |

## 13 · Case: two tasks read x=10 before writing

Both snapshots are ten and both calculate eleven. The second assignment overwrites the first result; one logical increment is lost. Model the snapshots sequentially to avoid actual C data-race UB. Verify expected final eleven versus the contract twelve, and identify the precise gap where a synchronization rule would be required.

## 14 · Case: serialize the two increments

The first task protects its entire increment and publishes eleven; the second sees eleven and publishes twelve. Lock scope includes the read, computation and write. Protecting only the final store would still allow stale computation. Compare model expectations with the safe pthread mutex program's actual count; keep in mind that coverage is finite.

## 15 · Case: atomic counter but expired pointer

A valid atomic count says nothing by itself about the lifetime of the object containing it. A task can safely update a separate atomic field yet dereference a freed object under a broken lifetime protocol. Protect reference acquisition and publication/removal appropriately; test the distinction on paper or a safe model instead of creating a real UAF.

## 16 · Case: RCU removal of a node

After removing a node from the reader-visible structure, pre-existing readers may still hold references inside their critical sections. Defer reclaim until the appropriate grace period, and follow the relevant reference protocol if pointers escape. This prevents premature free under the intended RCU contract; writer serialization and data consistency still need design and review.

## 17 · Case: acquire A rank zero then B rank one

Ascending lock ranks satisfy the model's order rule. The reverse B then A violates it and can create a cycle when paths interact. Inspect all callers and hidden acquisitions, not merely a single function. The rank model validates a pair of ranks; it does not acquire actual locks or prove an entire dependency graph.

## 18 · Case: lockdep emits no report

No warning can mean that the relevant paths were not exercised, lockdep was disabled or an erroneous assumption lies outside its checks. Verify configuration and coverage, review all lock-order paths and preserve a negative model test. Do not equate silence with proof. Use authorized guest observations and the actual kernel's documentation.

## 19 · Case: KASAN reports use-after-free

Read the reported access, allocation and free stacks where available, plus exact artifact identity and context. Identify which lifetime rule was violated and whether an earlier teardown or reference acquisition bug caused the access. A null check at the observed dereference may hide one symptom without fixing the ownership problem. Add regression for the actual lifetime transition.

## 20 · Case: one thousand schedules and real mutex test

The finite host model repeats chosen input vectors and the separate pthread program increments safely with a mutex. Passing both demonstrates selected arithmetic and synchronization behavior, not comprehensive kernel race freedom. Record counts, conditions, tool coverage and separate evidence tiers. Extend oracle cases when a new hypothesis introduces a different invariant.

## 21 · Complete models and build

Read model.c, safe_threads.c and the supplied Makefile before running. The deterministic function uses local snapshots and assignments, not concurrently racy C. The pthread test uses real synchronized workers. Predict exact final values, lock-rank outcomes and totals; keep source unchanged and record actual status. No kernel module or fault injection is used.

```c
/* Deterministic lost-update model; no real undefined C data race. */
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>

static unsigned racy_schedule(unsigned x)
{
    unsigned a=x,b=x; /* both read before either writes */
    x=a+1; x=b+1;
    return x;
}
static unsigned serialized(unsigned x)
{
    x=x+1; x=x+1;
    return x;
}
/* Two resources ordered by immutable rank. */
static bool order_ok(unsigned first,unsigned second)
{
    return first<second;
}
int main(void)
{
    for (unsigned i=0;i<1000;++i) {
        assert(racy_schedule(i)==i+1); /* oracle demonstrates lost update */
        assert(serialized(i)==i+2);
        assert(order_ok(0,1) && !order_ok(1,0) && !order_ok(0,0));
    }
    puts("PASS: 1000 schedules, lost update explained, AB/BA rejected");
}
```

```c
#include <assert.h>
#include <pthread.h>
#include <stdio.h>

static pthread_mutex_t lock=PTHREAD_MUTEX_INITIALIZER;
static unsigned total;
static void *run(void *unused)
{
    (void)unused;
    for (unsigned i=0;i<1000;++i) {
        assert(pthread_mutex_lock(&lock)==0);
        ++total;
        assert(pthread_mutex_unlock(&lock)==0);
    }
    return NULL;
}
int main(void)
{
    pthread_t a,b;
    assert(pthread_create(&a,NULL,run,NULL)==0);
    assert(pthread_create(&b,NULL,run,NULL)==0);
    assert(pthread_join(a,NULL)==0);
    assert(pthread_join(b,NULL)==0);
    assert(total==2000);
    assert(pthread_mutex_destroy(&lock)==0);
    puts("PASS: synchronized 2000 increments");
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
.PHONY: threads-check
threads: safe_threads.c
	$(CC) $(CFLAGS) -pthread $< -o $@
threads-check: threads
	./threads
```

```bash
cd labs/t39
make check
```

## 22 · Walkthrough and negative tests

racy_schedule intentionally uses two local old values and sequential stores; serialized computes increments in order. order_ok compares synthetic ranks without holding any lock. main exercises 1000 inputs. safe_threads protects shared updates with a mutex. Follow every assertion and explicit return check, then design a schedule for another multi-step check-and-act invariant.

```flow
Contract | Unsynchronized conflicting accesses may violate the C memory model.
Implementation | Atomic operation alone cannot protect object lifetime.
State | Read-mostly synchronization uses grace periods.
Verification | Check config, classes and both orders.
Regression | Run an independent negative oracle in an isolated copy.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| Two tasks read x=10 | Final 11, not 12 | Calculate deterministic state without UB. |
| Serialized increments x=10 | Final 12 | Review complete critical section. |
| Atomic counter, invalid pointer | Need lifetime protocol | Review reference and reclamation. |
| RCU removes node | Defer free until grace period | Trace read-side and grace period. |

## 23 · Source reading and safe diagnostic lab

Run make check and make threads-check in an isolated lab copy. Draw the AB/BA wait graph without running a deliberate lock inversion. Read Linux 6.12 lockdep, RCU, refcount, KASAN, KCSAN and UBSAN documentation; use official report examples. If an authorized guest exists, study its existing instrumentation and logs, not destructive kernel tests.

## 24 · Debug and root cause analysis

Suppose the safe pthread test passes but a driver still intermittently fails during close or removal. Verify exact source and object identity, then trace producer stop, callback finish, release and reference acquisition. Separate lock-order, data consistency and lifetime hypotheses. Document a reproducible schedule, fix the first contract violation and add a negative regression plus unaffected positive behavior.

```flow
Symptom | 1000 schedules and pthread mutex
Unsupported claim | All kernel races fixed.
Contract | Bounded host tests
Discriminator | If authorized, observe appropriate guest debug configuration; record limitations.
Regression | Replace serialized increment with stale snapshots or permit BA in rank model; assertion must fail. Restore and verify mutex test.
Evidence | Report host, guest and hardware limitations.
```

## 25 · Engineering mindset

Independent: write a check-then-act schedule and a reference-lifetime timeline; propose a lock hierarchy and test each invariant. Guided: identify shared data, context, order, lifetime then choose tools. AI-assisted: review generated patches for atomic-as-universal-fix, premature RCU reclamation or cancel-under-lock; verify against LKMM and versioned docs, then test safely.

## 26 · Interview and next step

Explain C data-race UB versus a deterministic lost-update model, lock scope, atomic versus refcount, RCU publication/grace periods, lock ordering and diagnostic tool limitations. Design one regression that reproduces an invariant violation without executing unsafe code. T40 extends the diagnosis from correctness to latency, scheduling and quantitative evidence.
