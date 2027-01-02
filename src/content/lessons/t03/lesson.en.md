## Data structures in an embedded system

A UART receiver or sensor producer may deliver data faster than the application can handle it momentarily. A data structure defines how data is represented and which operations preserve its contract. An array offers contiguous bounded storage; a list supports insertion/removal with explicit linking and allocation costs; a queue preserves FIFO order. Decide ownership and bounded resource usage before choosing the implementation.

## Select a structure from hardware requirements and workload

Estimate the arrival rate, processing rate, maximum service interruption, initial backlog and worst burst. A producer at 1000 records/s can create about 30 records during a 30 ms pause; 64 slots of 16 payload bytes require 1024 bytes before metadata. If mean consumption is 900 records/s while arrivals remain 1000/s, backlog grows by 100/s. More capacity delays overflow but cannot solve permanent overload.

| Structure | Benefit | Trade-off |
|---|---|---|
| Fixed array/ring | Predictable capacity and locality | Full-state policy required |
| Linked list | Flexible insertion | Allocation, fragmentation and pointer overhead |
| FIFO | Preserves arrival order | Head-of-line delay |
| Heap/priority queue | Priority selection | Different ordering and cost |

```formula
Backlog during a 30 ms pause :: 1000 × 0.030 = 30 :: Approximately 30 records, excluding phase and existing backlog.
Payload capacity of 64 slots :: 64 × 16 = 1024 :: Bytes, excluding metadata.
Backlog growth rate :: 1000 − 900 = 100 :: Records per second at the assumed average rates.
```

## Throughput, buffering and backpressure

A 50 Hz source with 16-byte samples generates 800 bytes per second. During a 100 ms writer pause about five samples arrive, plus any existing backlog and phase margins. Define full behavior: block in a sleepable context, reject a new record, drop an old record, or coordinate flow control. Never silently overwrite a record unless that is the documented policy. Track accepted, dropped, consumed and outstanding counts.

## Producer/consumer: full, empty and closed states

Empty does not mean producer finished. A producer may publish more data later; a closed queue can still hold unread values. The consumer should return end-of-stream only when closed AND empty. Producers wait for space when the queue is full, consumers wait for data when it is empty, and closing wakes waiters. Use a predicate under the same synchronization primitive as the state change.

```flow
Producer | Build a complete value.
Space check | Wait, reject or drop according to the declared policy.
Publish | Store the value before updating the logical queue state.
Consumer | Remove the oldest published value.
Close | Stop accepting new data and notify waiters.
Drain | Consume remaining records before reporting end.
```

## Ring buffer state and operations

This lesson uses head as the next write slot, tail as the next read slot and count as the number of live entries. Start with all zero. Push succeeds only when count is below capacity: write at head, advance modulo capacity and increment count. Pop requires count positive: retrieve tail, advance tail and decrement count. The same physical index can denote full or empty; count disambiguates.

```c
#define CAP 4
struct queue {
    int a[CAP];
    unsigned head, tail, count;
};
int push(struct queue *q, int value) {
    if (q->count == CAP) return 0;
    q->a[q->head] = value;
    q->head = (q->head + 1) % CAP;
    q->count++;
    return 1;
}
```

## Work through head, tail and count for capacity four

The invariant is head = (tail + count) mod CAP and count is within zero to CAP. With capacity four, from an empty queue enqueue A and B, dequeue A, enqueue C, D and E. The last enqueue wraps to index zero and fills all slots.

| Action | head | tail | count | Logical FIFO |
|---|---:|---:|---:|---|
| Init | 0 | 0 | 0 | empty |
| Push A | 1 | 0 | 1 | A |
| Push B | 2 | 0 | 2 | A B |
| Pop A | 2 | 1 | 1 | B |
| Push C | 3 | 1 | 2 | B C |
| Push D | 0 | 1 | 3 | B C D |
| Push E | 1 | 1 | 4 | B C D E |

Full and empty both have head equal to tail. T14 reverses the names of these two indexes; always read the local convention. Modulo can be replaced by a bitmask only when capacity is a power of two and types/arithmetic satisfy the intended contract.

```formula
Count invariant :: 0 ≤ count ≤ CAP :: CAP is the number of usable slots.
Write head, read tail (T03) :: head = (tail + count) mod CAP :: Do not confuse with the opposite naming convention in T14.
```

## Complete source: queue.h, queue.c and main.c

The header declares the fixed-capacity integer queue and its functions. push/pop return success or rejection without silently changing a full/empty queue; callers must provide live initialized state and a writable output separate from the queue. It is a single-threaded implementation, not an IRQ-safe queue.

Look at each operation's precondition before reading the body. The main program tests wrap-around and order with assertions. Run the original source and then add a minimum-capacity test, a full rejection test and an empty pop test that confirms the output remains unchanged.

```c
#ifndef QUEUE_H
#define QUEUE_H
#include <stddef.h>
#define CAP 4
struct queue { size_t head, tail, count; int a[CAP]; };
int push(struct queue *q, int x);
int pop(struct queue *q, int *out);
#endif
```

```c
#include "queue.h"
int push(struct queue *q, int x) {
    if (q->count == CAP) return 0;
    q->a[q->head] = x;
    q->head = (q->head + 1) % CAP;
    q->count++;
    return 1;
}
int pop(struct queue *q, int *out) {
    if (!q->count) return 0;
    *out = q->a[q->tail];
    q->tail = (q->tail + 1) % CAP;
    q->count--;
    return 1;
}
```

```c
#include "queue.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
int main(void) {
    struct queue q={0};
    int ref[CAP]={0},out=0;
    size_t n=0, wraps=0;
    uint32_t seed=42;
    for (int i=0;i<1000;i++) {
        seed=1664525U*seed+1013904223U;
        if (seed >> 31) {
            int ok=push(&q,i);
            assert(ok == (n<CAP));
            if(ok){ref[n++]=i;if(!q.head)wraps++;}
        } else {
            int ok=pop(&q,&out);
            assert(ok == (n!=0));
            if(ok){assert(out==ref[0]);n--;memmove(ref,ref+1,n*sizeof *ref);}
        }
        assert(n==q.count && q.head<CAP && q.tail<CAP);
        assert(q.head==(q.tail+n)%CAP);
    }
    printf("1000 OK, wraps=%zu, capacity=%d\n",wraps,CAP);
    return 0;
}
```

## Data races and memory visibility

Without synchronization, one thread can update the queue while another observes partially changed state. Conflicting ordinary C accesses from different threads with at least one write and no happens-before relationship produce a data race and undefined behavior. Even independently atomic indexes are insufficient without a protocol that publishes initialized data and protects reuse of slots.

Use a mutex for the first implementation; it serializes the compound state update and establishes the required synchronization. An SPSC lock-free algorithm is a different design, requiring precise acquire/release ordering and ownership assumptions.

## From a single push to two CPUs

With count initially one, imagine producer and consumer both loading one. Producer computes two and stores it; consumer computes zero and stores it. The expected count after one push and one pop remains one, yet the illustrative interleaving loses an update. In C a non-atomic race is undefined, so this is a mental model, not an exhaustive execution trace.

Protect count, head, tail and slot ownership together. A volatile counter or a sleep between threads does not fix the race. A correct trace identifies publication and removal at synchronization points, not merely the order of log messages.

## Multi-threaded lab: wait for space, close and drain

The supplied thread_queue.c runs a producer of 10,000 sequential integers and a consumer. The producer waits while the queue is full. The consumer waits while empty and not closed; it drains all published items even after the producer closes. The condition wait atomically releases the mutex while waiting and reacquires it before returning.

Use a while loop around each predicate, since a wakeup is not a guarantee that the condition still holds. Signal or broadcast after changing state as required. Validate sequence, exact count and successful thread joins without relying on sleep or CPU count. Build using the pthread options in the original demonstration.

```c
#define _POSIX_C_SOURCE 200809L
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "queue.h"

enum { RECORDS = 10000 };
static struct queue q;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t not_empty = PTHREAD_COND_INITIALIZER;
static pthread_cond_t not_full = PTHREAD_COND_INITIALIZER;
static int closed;

static void must(int error, const char *what)
{
    if (error) { fprintf(stderr, "%s: %s\n", what, strerror(error)); exit(1); }
}
static void *producer(void *arg)
{
    (void)arg;
    for (int i = 0; i < RECORDS; ++i) {
        must(pthread_mutex_lock(&lock), "lock");
        while (q.count == CAP)
            must(pthread_cond_wait(&not_full, &lock), "wait full");
        if (!push(&q, i)) exit(1);
        must(pthread_cond_signal(&not_empty), "signal empty");
        must(pthread_mutex_unlock(&lock), "unlock");
    }
    must(pthread_mutex_lock(&lock), "lock");
    closed = 1;
    must(pthread_cond_broadcast(&not_empty), "close");
    must(pthread_mutex_unlock(&lock), "unlock");
    return NULL;
}
static void *consumer(void *arg)
{
    (void)arg;
    int received = 0;
    for (;;) {
        int value;
        must(pthread_mutex_lock(&lock), "lock");
        while (q.count == 0 && !closed)
            must(pthread_cond_wait(&not_empty, &lock), "wait empty");
        if (q.count == 0 && closed) {
            must(pthread_mutex_unlock(&lock), "unlock");
            break;
        }
        if (!pop(&q, &value)) exit(1);
        must(pthread_cond_signal(&not_full), "signal full");
        must(pthread_mutex_unlock(&lock), "unlock");
        if (value != received++) exit(1);
    }
    if (received != RECORDS) exit(1);
    printf("FIFO: %d records, closed and drained\n", received);
    return NULL;
}
int main(void)
{
    pthread_t p, c;
    must(pthread_create(&c, NULL, consumer, NULL), "consumer");
    must(pthread_create(&p, NULL, producer, NULL), "producer");
    must(pthread_join(p, NULL), "join producer");
    must(pthread_join(c, NULL), "join consumer");
    int rc = !(q.count == 0 && closed && q.head == q.tail);
    must(pthread_cond_destroy(&not_empty), "destroy empty");
    must(pthread_cond_destroy(&not_full), "destroy full");
    must(pthread_mutex_destroy(&lock), "destroy mutex");
    return rc;
}
```

```bash
cd labs/t03
cc -std=c11 -Wall -Wextra -Werror -pthread queue.c thread_queue.c -o thread_queue
./thread_queue
```

## Toolchain stages from C to ELF

A header contains declarations and shared types; a C file defines implementation in a translation unit. The compiler driver coordinates preprocessing, compilation, assembly and linking. Preprocessing expands macros and includes; compilation generates target assembly; assembly produces relocatable object files; linking resolves symbols and produces the executable or library.

The following commands leave intermediate artifacts for inspection. A successful header inclusion does not resolve a missing implementation at link time. Compare diagnostics and identify which stage produced them.

```bash
cc -E main.c -o main.i
cc -S -O0 main.c -o main.s
cc -c main.c -o main.o
cc -c queue.c -o queue.o
nm main.o
nm queue.o
cc main.o queue.o -o queue_demo
file queue_demo
readelf -h queue_demo
```

## Inspect intermediate build artifacts

```flow
Preprocessor | Expand include directives and macros into translation units.
Compiler | Check C types and generate target assembly.
Assembler | Encode instructions and relocation information.
Linker | Resolve references and combine objects and libraries.
ELF executable | Contains headers and loadable segments for runtime.
```

Use nm on objects to distinguish defined and undefined symbols, readelf to inspect sections and relocations, and objdump when instruction evidence is needed. A stripped executable may omit debugging information while remaining valid. Do not assume symbol layout from source order.

```bash
cd labs/t03
cc -std=c11 -E queue.c -o queue.i
cc -std=c11 -S -O0 queue.i -o queue.s
cc -c queue.s -o inspect.o
readelf -h inspect.o
readelf -SW inspect.o
nm inspect.o
cc -std=c11 -c main.c -o inspect-main.o
nm -u inspect-main.o
cc inspect-main.o inspect.o -o inspect-run
readelf -h inspect-run
./inspect-run
```

## GNU Make and the dependency graph

Make describes targets, prerequisites and recipes. A target may be rebuilt when absent or when a prerequisite is newer. A recipe invokes a shell command; the graph determines whether the recipe is needed. Define the executable in terms of objects, and objects in terms of their source and headers.

Separate phony operations such as clean and check from file targets. Use variables for compiler and flags; include dependencies generated by the compiler. Make does not automatically know which macro, compiler or flags produced an existing object unless that information is recorded as a dependency or isolated by output directory.

```makefile
CC ?= cc
CFLAGS += -Wall -Wextra -MMD -MP
obj := main.o queue.o
demo: $(obj)
	$(CC) $(LDFLAGS) -o $@ $^
.PHONY: clean
clean:
	rm -f demo $(obj) $(obj:.o=.d)
-include $(obj:.o=.d)
```

## A Makefile is a graph, not a sequential shell script

When queue.h changes, both main.o and queue.o may need rebuilding even if neither C source timestamp changes. Generate .d files using compiler dependency options such as -MMD/-MP and include them so that headers become prerequisites. A stale object can link successfully against a changed data layout, producing a silent ABI mismatch across translation units.

Inspect the two dependency files, run make twice and observe which commands run. Touch or edit a header and predict which objects must rebuild. Parallel builds are safe only when all necessary dependencies are declared.

```makefile
CFLAGS := -std=c11 -Wall -Wextra -Wpedantic -g -MMD -MP
obj := main.o queue.o
check: run
	./run
run: $(obj)
	$(CC) $(LDFLAGS) $^ -o $@
-include $(obj:.o=.d)
.PHONY: check clean
clean:
	rm -f run main.o queue.o main.d queue.d
```

```bash
make clean check
make -n check
touch queue.h
make -n check
make check
cat main.d queue.d
```

## Host, target and cross-compilation

The host runs your tools. The target runs the generated executable. A cross-compiler creates instructions and an ABI for a different target; a host compiler creates native artifacts. Check the compiler's target triple, not just its filename. Successful compilation does not prove the target has the correct loader, libraries or CPU features.

A simple native queue test validates algorithmic behavior on the host. Rebuild using the target SDK and inspect the generated ELF for architecture and ABI. Run actual target tests in the appropriate guest or physical board before claiming compatibility.

## Sysroot, ABI and dynamic loader

A sysroot supplies target headers and libraries used during compilation and linking; it is not automatically a complete bootable filesystem. ABI determines sizes, alignment, calling convention and binary interface. Dynamic ELF binaries may request an interpreter path and shared library versions that must exist in the target rootfs.

Use the provided inspection commands for compiler triple, file format, ELF machine and interpreter. Do not copy host libraries to fix an ARM binary. Keep outputs for different variants separate so Make cannot reuse an incompatible object.

```bash
cc -dumpmachine
cc -print-sysroot
file inspect-run
readelf -hW inspect-run
readelf -lW inspect-run
readelf -dW inspect-run
```

```bash
aarch64-linux-gnu-gcc -dumpmachine
aarch64-linux-gnu-gcc -std=c11 queue.c main.c -o run-aarch64
readelf -hW run-aarch64
readelf -lW run-aarch64 | grep -i interpreter
```

## Independent oracle and boundary tests

Compare the ring against a simple reference sequence that does not share its index arithmetic. Execute a deterministic series of 1,000 push/pop operations, including failed pushes and pops, and compare the returned status and value each time. Test repeated wrapping, empty/full and both success/failure paths. A count invariant alone cannot detect duplicated or reordered data.

Record the seed, input operations and first mismatch. Reproduce the smallest failing sequence. For the threaded version compare the complete ordered stream after join; separately test closing while empty and closing with pending data.

## Why a queue must be finite

Embedded memory is bounded and allocation can fail. A finite queue limits resource use and turns overload into an explicit state that software can respond to. Infinite buffering hides a throughput mismatch until memory exhaustion or unacceptable latency.

Choose an overload policy based on requirements: reliable command delivery may need backpressure or explicit rejection; telemetry may allow bounded loss with counters. Do not assume blocking is acceptable inside interrupt context. Calculate latency and throughput separately from capacity.

## Draw the ring and write its invariants

Use an array of CAP slots, physical indexes in [0, CAP), and count in [0, CAP]. Under this lesson's convention head is the next write position and tail the oldest valid read. Logical order consists of count entries starting at tail and wrapping modulo CAP.

A successful enqueue appends exactly one item; a successful dequeue removes exactly the oldest. Failure preserves state. Mark physical slots and logical order separately, then compare to the interactive ring workshop, which uses the opposite head/tail naming convention.

## Implement operations and test boundaries

Test CAP=1, non-power-of-two capacity, initial empty, exact full and sequential wrap-around. Ensure modulo is evaluated only with a nonzero capacity. Push must not overwrite an unread slot on failure; pop must not change the output if the queue is empty, given the sample's contract.

The short code illustrates the core operation. Extend it with assertions for the state invariant. Do not promote the learning model directly into a concurrent driver without a separate synchronization design.

```c
int pop(struct queue *q, int *out) {
    if (!q->count) return 0;
    *out = q->a[q->tail];
    q->tail = (q->tail + 1) % CAP;
    q->count--;
    return 1;
}
```

## CPU, interrupts and sample rate

A peripheral can signal an interrupt or use DMA to deliver data. Interrupt handlers should do bounded work; expensive processing can be deferred to a thread or work queue where the appropriate context permits. Interrupt latency, burst arrivals and scheduling delays affect the required buffering.

A pthread mutex/condition-variable example represents user-space synchronization, not an interrupt handler. Kernel spinlocks, wait queues and memory-order rules depend on context. Estimate the worst plausible pause and define what evidence is required on the real board.

## From header to executable

A source file may compile to an object with unresolved external symbols; linking resolves them against other objects and libraries. Shared declarations ensure type agreement within each compilation but cannot prevent a stale object from retaining an old layout.

The Makefile example builds only what is needed. Inspect object symbols, dependency files and linked ELF. Use distinct output directories or a clean rebuild when changing toolchain/flags. Make clean is a useful diagnostic but not a replacement for a correct graph.

```makefile
CFLAGS := -std=c11 -Wall -Wextra -g -MMD -MP
obj := main.o queue.o
run: $(obj)
	$(CC) $(LDFLAGS) $^ -o $@
-include $(obj:.o=.d)
```

## The bug that occurs only in incremental builds

Build a baseline, modify the shared header and run Make again. Without header prerequisites one or more objects may be stale, so link succeeds while sources disagree on structure layout. Compare timestamps, .d files and the actual commands selected by Make. Do not rely only on whether the build returned zero.

The commands demonstrate reproducing and examining this defect. Fix the graph, rebuild and repeat the same incremental sequence; a full clean build that happens to work is not sufficient regression evidence.

```bash
make clean check
cat main.d queue.d
touch queue.h
make -n check
make check
```

## Debug case: missing samples and incremental build failures

Distinguish resource pressure from ordering defects and stale binaries. Measure accepted, rejected, consumed and remaining counts, and compare exact sequence IDs. If missing samples correlate with full queue, test the documented overflow policy; if order varies with threads, inspect synchronization. If only incremental builds fail, compare object dependencies and binary identity.

Record the first broken invariant and a controlled counterexample for each hypothesis. Keep functional algorithm tests, concurrency tests and build-reproducibility checks separate.

## Six sessions for independent review

1. Compare data structures, calculate capacity and choose overload semantics.
2. Draw ring states and implement/predict every boundary.
3. Test with an independent model and repeat wrap-around.
4. Implement the pthread close/drain protocol and verify 10,000 ordered values.
5. Inspect build artifacts and fix missing header dependencies.
6. Cross-build if a suitable SDK exists; document test tiers and root cause.

## Summary and next steps

You should be able to explain why a bounded queue exists, prove its invariant, manage ownership and synchronization, and demonstrate FIFO behavior with independent evidence. Understand preprocessing, compilation, assembly and linking as distinct stages, and use Make to maintain artifact consistency. T04 moves beneath these abstractions into the processor, memory and peripherals.
