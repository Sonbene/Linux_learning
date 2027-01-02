## 01 · When a driver serves several processes

A continuous measurement stream differs from T12's finite snapshot: an empty queue may receive more data later. The driver must decide whether readers wait, writers block when full, or data is discarded. Here a bounded FIFO holds eight four-byte records, with explicit finish and drain semantics. Multiple readers compete for records rather than each getting a copy. Define the policy before choosing synchronization primitives.

## 02 · Objectives, prerequisites and scope

Study process and atomic context, sleeping, preemption, mutexes, spinlocks, reference counts and memory ordering. Draw producer/consumer interleavings and explain wait predicates, lost wakeups, nonblocking I/O and poll masks. The model and guest client check 100 distinct records with deterministic boundaries and timeouts. Success is exact delivery and termination under the defined contract, not simply that the program eventually exits.

## 03 · Concurrency, parallelism and race conditions

Concurrency means overlapping activities which can interleave even on a single CPU; parallelism means simultaneous execution on different cores. Interrupts and preemption can interrupt a read-modify-write sequence. Two writers can both read used=0 and update to 1, losing one increment. An atomic increment by itself cannot coordinate slot selection, payload publication and head advancement. Identify the invariant that all actors must preserve at every legal interleaving.

## 04 · Process context versus atomic context

During a syscall, the current scheduled task can usually sleep where the context permits. mutex_lock_interruptible may block, and usercopy or GFP_KERNEL allocation can fault or reclaim. Hard IRQ and other non-sleepable sections cannot use sleeping operations; context depends on entry and lock state, not only the function name. Use target-kernel documentation, including PREEMPT_RT caveats. The lab's producer and consumer run from syscalls, not hardware interrupts.

## 05 · Mutex: one owner protecting an invariant

The mutex covers ring contents, head, used and finished as one state. Select a slot, write its bytes and publish used together; dequeue advances head only after successful data delivery. Releasing the lock between selection and update can let another thread use the same slot. Never wait for data while holding the mutex needed by the producer. A reader awakened later must acquire it and verify the current condition instead of trusting an earlier observation.

```flow
Task A | Lock and inspect queue.
Task B | Wait for the same mutex.
A commit | Store bytes and update indexes.
A unlock | Publish state and allow other owner.
B acquire | Re-read current protected state.
```

## 06 · Spinlocks, atomics and refcounts have different purposes

A mutex is a sleeping lock for appropriate task context. A spinlock protects short critical sections where its context and configuration permit; never place a sleeping usercopy inside a non-sleepable section. atomic_t operates atomically on an individual variable with specific ordering semantics; refcount_t protects reference count integrity and kref implements object lifetime. Neither automatically protects the FIFO's compound state. Wait queues arrange notification and sleeping, not ownership of payload.

## 07 · Memory visibility and ordering

Compilers and CPUs may reorder memory according to their models. Publishing ready before payload is safely visible can make a reader observe stale bytes, especially on a weakly ordered architecture such as Arm. Lock acquisition/release supplies synchronization for the protected state. READ_ONCE and WRITE_ONCE constrain particular accesses, but are not a full barrier or a replacement for the lock. The lab uses advisory reads for wake/readiness and rechecks compound state under mutex.

## 08 · Constructing the producer/consumer ring

K=8 physical slots; head identifies the oldest valid record, used counts occupied slots. tail=(head+used)%K only identifies an insertion position if used<K. Starting head=6 and used=2, occupied slots are 6 and 7; enqueue slot 0 makes used=3. Pop slot 6 gives head=7 and used=2; next tail is 1. The physical index wraps while FIFO order remains unchanged. Two readers serialize removal under lock; printed thread completion ordering does not prove dequeue ordering.

```formula
Head bounds :: 0 ≤ head < K :: Physical array index.
Occupancy bounds :: 0 ≤ used ≤ K :: Number of valid records.
FIFO record slot :: slot(i) = (head + i) mod K :: Require 0 <= i < used; C uses % for nonnegative values.
Next write slot :: tail = (head + used) mod K :: Enqueue only when used < K.
Head after removal :: head_new = (head + 1) mod K :: Pop only when used > 0.
Occupancy after removal :: used_new = used − 1 :: Update head and used under same lock.
```

```formula
Step 1: initial head=6, used=2 :: tail = (6 + 2) mod 8 = 0 :: FIFO slots 6 then 7; next write wraps to 0.
Step 2: writer enqueues at slot 0 :: used = 2 + 1 = 3 :: Head stays 6; FIFO 6,7,0.
Step 3: reader pops slot 6 :: head = (6 + 1) mod 8 = 7 :: used becomes 2; remaining FIFO 7,0.
Step 4: calculate next insertion :: tail = (7 + 2) mod 8 = 1 :: Enqueue gives FIFO 7,0,1.
```

## 09 · Stream contract for each state

For an empty running queue, positive reads wait or return EAGAIN in nonblocking mode; writes enqueue if there is room. At capacity, writes wait or report EAGAIN while reads can progress. After FINISH, writes return EPIPE and readers drain existing records; once empty they see EOF. Read needs room for a four-byte record and write accepts exactly four bytes, except zero-count no-op. Invalid lengths and terminal state have specified outcomes, not arbitrary truncation.

| State | Positive read >= 4 | Write = 4 |
|---|---|---|
| Running, empty | Wait or EAGAIN | Enqueue |
| Running, partly full | Dequeue | Enqueue |
| Running, full | Dequeue | Wait or EAGAIN |
| Finished, nonempty | Drain | EPIPE |
| Finished, empty | EOF | EPIPE |

## 10 · Wait queues from the scheduler's viewpoint

A wait queue contains waiter entries, not samples. An interruptible task whose predicate is false can register and yield CPU until notified, signaled or otherwise runnable again. Wakeup makes a waiter eligible to run; it does not give it a record or guarantee immediate scheduling. Update the protected state before notifying and use a wait primitive that covers registration plus condition checking. Reacquire the data lock and recheck after returning from wait.

## 11 · Lost wakeups and predicate checks

A broken reader samples empty, unlocks, then sleeps independently. A writer may publish and wake before the reader registers, leaving the reader asleep despite data. Adding delay does not remove the race. wait_event_interruptible checks the condition with its registration protocol; if the producer changed used before entry, the condition can already be true. Use a predicate including terminal state, and loop under the mutex after wake. The producer must be able to acquire the lock while the consumer waits.

```flow
Reader | Observe empty and unlock.
Writer | Enqueue, unlock, wake.
wait_event | Predicate already true avoids missed notification.
Reader loop | Reacquire and recheck.
Dequeue | Consume only if still available; otherwise wait.
```

## 12 · Two woken readers do not imply two records

R1 and R2 sleep while the queue is empty. W adds one record and wakes them. R1 acquires the mutex first, copies four bytes, pops it and makes used zero. R2 then sees empty and running, unlocks, and waits again or returns EAGAIN as appropriate. A single if before wait cannot authorize dequeue. FINISH wakes both queues so a remaining blocked reader can observe empty and finished and return EOF without receiving a record.

```flow
Writer | Enqueue one and wake readers.
R1 | Lock, copy and pop; used=0.
R2 | Lock, observe empty, no dequeue.
R2 wait | Release lock and recheck condition.
FINISH | Set terminal state, wake both; empty reader EOF.
```

## 13 · Blocking, O_NONBLOCK, signals and timeouts

Blocking I/O sleeps waiting for data or terminal condition, rather than spinning. O_NONBLOCK is a file-status flag shared by dup descriptions and can change through fcntl. It prevents waiting for the queue condition in this ABI, not every possible scheduler delay, mutex acquisition or user page fault. Interruptible waits can return restart-related errors; userspace may observe EINTR. Set explicit timeouts in the test harness and distinguish expected EAGAIN from terminal EOF.

## 14 · poll, epoll, readiness and HUP

poll registers interest through poll_wait on the driver's read and write queues, then evaluates current state. An input bit means a read may progress, not that a record has been reserved. Another consumer can drain it before the caller runs. HUP can coexist with readable queued data; drain before considering EOF. Return accurate readiness for running/full/finished states and wake relevant waiters after transitions. epoll similarly observes readiness; application loops must handle actual syscall results.

```flow
poll | Kernel invokes driver poll callback.
poll_wait | Register both wait queues.
Sample | Observe advisory used/finished.
Wake | Change state then notify.
Re-evaluate | Return readiness, timeout or signal.
Read/write | Check actual return; slot not reserved.
```

## 15 · Ownership and faults when dequeuing

Stage each write's four bytes in caller-local storage before waiting or acquiring the shared data lock. A signal or failed copy can discard the uncommitted record. On read, choose the lab's policy of copying while holding the mutex and dequeue only after a complete copy succeeds. A partial usercopy may affect user memory even if no record is consumed; the ABI's retry and failure rules must say so. Never store raw user pointers as queued records.

## 16 · Shutdown and lifetime

FINISH declares logical end-of-stream; it does not unload the module. Set finished under the mutex, prevent future enqueues and notify both readers and writers. Drain until zero then return EOF; writes return EPIPE, without assuming the custom driver automatically sends SIGPIPE as a pipe would. Repeated FINISH is idempotent in this design. A fresh module instance is needed for the next fresh test. Held descriptions keep ordinary module references; T15 covers instance teardown.

```flow
Running | Producers and consumers may wait.
FINISH | Block more writes; wake both queues.
Draining | Consume remaining records; IN and HUP possible.
Ended | EOF, EPIPE and HUP.
Close / unload | Drop references and unload normally.
```

## 17 · Small UAPI and complete kernel FIFO

FIFO_FINISH uses _IO with no data pointer, so compat can use the same handler. Exact command validation and write-mode checks still matter. stream_open communicates stream semantics without relying on a file position. Study the static queue, wait predicates, transitions and callbacks in the complete example. Separate synchronous data protection from lifetime of the registered device and code. This is an educational RAM queue, not a hot-pluggable hardware driver.

```c
/* SPDX-License-Identifier: GPL-2.0 WITH Linux-syscall-note */
#ifndef ELM_FIFO_UAPI_H
#define ELM_FIFO_UAPI_H
#include <linux/ioctl.h>
#define FIFO_WIDTH 4
#define FIFO_CAP 8
#define FIFO_FINISH _IO('Q', 0) /* Local teaching ABI; ignored arg. */
#endif
```

```c
// SPDX-License-Identifier: GPL-2.0
/* Record stream, not T12's finite snapshot device. Linux 6.12. */
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/mutex.h>
#include <linux/poll.h>
#include <linux/uaccess.h>
#include <linux/wait.h>
#include "fifo_uapi.h"

static DEFINE_MUTEX(lock);
static DECLARE_WAIT_QUEUE_HEAD(can_read);
static DECLARE_WAIT_QUEUE_HEAD(can_write);
static unsigned char ring[FIFO_CAP][FIFO_WIDTH];
static unsigned int head, used;
static bool finished;

static ssize_t fifo_read(struct file *f, char __user *buf,
                         size_t n, loff_t *pos)
{
    int ret;
    (void)pos;
    if (!n)
        return 0;
    if (n < FIFO_WIDTH)
        return -EMSGSIZE;
    for (;;) {
        if (mutex_lock_interruptible(&lock))
            return -ERESTARTSYS;
        if (used)
            break;
        if (finished) {
            mutex_unlock(&lock);
            return 0;
        }
        mutex_unlock(&lock);
        if (f->f_flags & O_NONBLOCK)
            return -EAGAIN;
        ret = wait_event_interruptible(can_read,
                READ_ONCE(used) != 0 || READ_ONCE(finished));
        if (ret)
            return ret;
    }
    /* Do not consume on partial fault; user buffer may be partly changed. */
    if (copy_to_user(buf, ring[head], FIFO_WIDTH)) {
        mutex_unlock(&lock);
        return -EFAULT;
    }
    head = (head + 1) % FIFO_CAP;
    WRITE_ONCE(used, used - 1);
    mutex_unlock(&lock);
    wake_up_interruptible(&can_write);
    return FIFO_WIDTH;
}

static ssize_t fifo_write(struct file *f, const char __user *buf,
                          size_t n, loff_t *pos)
{
    unsigned char staged[FIFO_WIDTH];
    unsigned int tail;
    int ret;
    (void)pos;
    if (!n)
        return 0;
    if (n != FIFO_WIDTH)
        return -EMSGSIZE;
    if (copy_from_user(staged, buf, n))
        return -EFAULT;
    for (;;) {
        if (mutex_lock_interruptible(&lock))
            return -ERESTARTSYS;
        if (finished) {
            mutex_unlock(&lock);
            return -EPIPE;
        }
        if (used < FIFO_CAP)
            break;
        mutex_unlock(&lock);
        if (f->f_flags & O_NONBLOCK)
            return -EAGAIN;
        ret = wait_event_interruptible(can_write,
                READ_ONCE(used) < FIFO_CAP || READ_ONCE(finished));
        if (ret)
            return ret;
    }
    tail = (head + used) % FIFO_CAP;
    memcpy(ring[tail], staged, FIFO_WIDTH);
    WRITE_ONCE(used, used + 1);
    mutex_unlock(&lock);
    wake_up_interruptible(&can_read);
    return FIFO_WIDTH;
}

static __poll_t fifo_poll(struct file *f, poll_table *pt)
{
    __poll_t mask = 0;
    unsigned int n;
    bool done;
    poll_wait(f, &can_read, pt);
    poll_wait(f, &can_write, pt);
    /* Advisory readiness, not a reservation. */
    n = READ_ONCE(used);
    done = READ_ONCE(finished);
    if (n)
        mask |= EPOLLIN | EPOLLRDNORM;
    if (!done && n < FIFO_CAP)
        mask |= EPOLLOUT | EPOLLWRNORM;
    if (done)
        mask |= EPOLLHUP;
    return mask;
}

static long fifo_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    (void)arg;
    if (cmd != FIFO_FINISH)
        return -ENOTTY;
    if (!(f->f_mode & FMODE_WRITE))
        return -EBADF;
    if (mutex_lock_interruptible(&lock))
        return -ERESTARTSYS;
    WRITE_ONCE(finished, true);
    mutex_unlock(&lock);
    wake_up_interruptible_all(&can_read);
    wake_up_interruptible_all(&can_write);
    return 0;
}

static const struct file_operations fifo_fops = {
    .owner = THIS_MODULE,
    .open = stream_open,
    .read = fifo_read,
    .write = fifo_write,
    .poll = fifo_poll,
    .unlocked_ioctl = fifo_ioctl,
#ifdef CONFIG_COMPAT
    .compat_ioctl = fifo_ioctl,
#endif
};
static struct miscdevice fifo_dev = {
    .minor = MISC_DYNAMIC_MINOR,
    .name = "labfifo",
    .fops = &fifo_fops,
    .mode = 0600,
};
static int __init fifo_init(void)
{
    return misc_register(&fifo_dev);
}
static void __exit fifo_exit(void)
{
    misc_deregister(&fifo_dev);
}
module_init(fifo_init);
module_exit(fifo_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM bounded record stream with wait queues");
```

## 18 · Walking through read and write branches

Read validates length, takes the mutex, and checks used. If empty and finished, unlock and return zero; if running, release the lock and either return EAGAIN or wait on used!=0||finished. After wake repeat the loop. If data exists, copy under the mutex and pop only upon success, then wake a writer. Write stages first; under lock it rejects finished, enqueues if space exists, or waits/retries if full. Trace every exit for exactly one matching unlock.

## 19 · The pthread model and 100-record experiment

pthread_cond_wait releases the associated mutex and waits, then reacquires it before returning. POSIX condition variables have similar predicate goals but do not have identical APIs to kernel wait_event. The model uses while conditions for empty/full and finished. Verify each ID occurs once and that reader threads join. Test terminal state before a waiter arrives and capacity one in a local model variant. Model success does not exercise actual kernel wait queues.

```c
/* pthread analog: demonstrates predicates, not Linux wait-queue internals. */
#include <assert.h>
#include <errno.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdio.h>
#include "fifo_uapi.h"

enum { N = 100 };
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t readable = PTHREAD_COND_INITIALIZER;
static pthread_cond_t writable = PTHREAD_COND_INITIALIZER;
static unsigned int q[FIFO_CAP], head, used, seen[N];
static bool finished;
static unsigned int total;

static int push(unsigned int v, bool nonblock)
{
    assert(pthread_mutex_lock(&lock) == 0);
    while (used == FIFO_CAP && !finished) {
        if (nonblock) {
            assert(pthread_mutex_unlock(&lock) == 0);
            return -EAGAIN;
        }
        assert(pthread_cond_wait(&writable, &lock) == 0);
    }
    if (finished) {
        assert(pthread_mutex_unlock(&lock) == 0);
        return -EPIPE;
    }
    q[(head+used) % FIFO_CAP] = v;
    ++used;
    assert(pthread_cond_signal(&readable) == 0);
    assert(pthread_mutex_unlock(&lock) == 0);
    return 1;
}
static int pop(unsigned int *v, bool nonblock)
{
    assert(pthread_mutex_lock(&lock) == 0);
    while (!used && !finished) {
        if (nonblock) {
            assert(pthread_mutex_unlock(&lock) == 0);
            return -EAGAIN;
        }
        assert(pthread_cond_wait(&readable, &lock) == 0);
    }
    if (!used) {
        assert(pthread_mutex_unlock(&lock) == 0);
        return 0;
    }
    *v = q[head];
    head = (head+1) % FIFO_CAP;
    --used;
    assert(pthread_cond_signal(&writable) == 0);
    assert(pthread_mutex_unlock(&lock) == 0);
    return 1;
}
static void finish(void)
{
    assert(pthread_mutex_lock(&lock) == 0);
    finished = true;
    assert(pthread_cond_broadcast(&readable) == 0);
    assert(pthread_cond_broadcast(&writable) == 0);
    assert(pthread_mutex_unlock(&lock) == 0);
}
static void *consume(void *unused)
{
    unsigned int v;
    (void)unused;
    while (pop(&v, false) == 1) {
        assert(v < N);
        assert(pthread_mutex_lock(&lock) == 0);
        ++seen[v];
        ++total;
        assert(pthread_mutex_unlock(&lock) == 0);
    }
    return NULL;
}
int main(void)
{
    pthread_t a,b;
    unsigned int v;
    /* Terminal state before any waiter: no additional notification needed. */
    finish();
    assert(pop(&v,false) == 0);
    assert(push(999,false) == -EPIPE);
    /* New isolated scenario: no threads or pending waiters exist yet. */
    finished = false;
    assert(pop(&v,true) == -EAGAIN);
    /* Fill before readers start: predicate survives earlier wakeup. */
    for (unsigned int i=0; i<FIFO_CAP; ++i)
        assert(push(i,true) == 1);
    assert(push(999,true) == -EAGAIN);
    assert(pthread_create(&a,NULL,consume,NULL) == 0);
    assert(pthread_create(&b,NULL,consume,NULL) == 0);
    for (unsigned int i=FIFO_CAP; i<N; ++i)
        assert(push(i,false) == 1);
    finish();
    assert(pthread_join(a,NULL) == 0);
    assert(pthread_join(b,NULL) == 0);
    assert(total == N && !used);
    for (unsigned int i=0; i<N; ++i) assert(seen[i] == 1);
    assert(pop(&v,true) == 0);
    assert(push(100,true) == -EPIPE);
    assert(pthread_cond_destroy(&readable) == 0);
    assert(pthread_cond_destroy(&writable) == 0);
    assert(pthread_mutex_destroy(&lock) == 0);
    puts("PASS: 100 unique records, two readers, full/empty/finish (model)");
}
```

```bash
make check
# Dự kiến:
# PASS: 100 unique records, two readers, full/empty/finish (model)
for i in $(seq 1 20); do timeout 5s ./fifo_model || break; done
```

## 20 · Real Linux client: poll, full queue and drain

On a fresh guest instance, open nonblocking and test small read, empty EAGAIN and initial writable mask. Enqueue eight IDs and verify full EAGAIN and readable mask. Two threads use separate blocking descriptions; the producer sends the remaining IDs, using bounded poll/write retry. FINISH lets readers drain and join. A histogram of IDs must contain each 0..99 exactly once. Aggregate count alone could hide duplicates and losses.

```c
/* Single test run per fresh module load, in a dedicated VM only. */
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <sys/ioctl.h>
#include <unistd.h>
#include "fifo_uapi.h"

enum { N = 100 };
static unsigned int seen[N], total;
static pthread_mutex_t tally = PTHREAD_MUTEX_INITIALIZER;
static void *consumer(void *unused)
{
    uint32_t v;
    (void)unused;
    int fd = open("/dev/labfifo", O_RDONLY);
    assert(fd >= 0);
    for (;;) {
        ssize_t n = read(fd, &v, sizeof(v));
        if (n < 0 && errno == EINTR) continue;
        if (!n) break;
        assert(n == FIFO_WIDTH && v < N);
        assert(pthread_mutex_lock(&tally) == 0);
        ++seen[v];
        ++total;
        assert(pthread_mutex_unlock(&tally) == 0);
    }
    assert(close(fd) == 0);
    return NULL;
}
int main(void)
{
    pthread_t a,b;
    uint32_t v;
    int fd = open("/dev/labfifo", O_RDWR|O_NONBLOCK);
    assert(fd >= 0 && sizeof(v) == FIFO_WIDTH);
    assert(read(fd,&v,1) == -1 && errno == EMSGSIZE);
    assert(read(fd,&v,sizeof(v)) == -1 && errno == EAGAIN);
    struct pollfd p = {.fd=fd,.events=POLLIN|POLLOUT};
    assert(poll(&p,1,0) == 1 && (p.revents & POLLOUT) &&
           !(p.revents & POLLIN));
    for (v=0; v<FIFO_CAP; ++v)
        assert(write(fd,&v,sizeof(v)) == FIFO_WIDTH);
    assert(write(fd,&v,sizeof(v)) == -1 && errno == EAGAIN);
    assert(poll(&p,1,0) == 1 && (p.revents & POLLIN) &&
           !(p.revents & POLLOUT));
    assert(pthread_create(&a,NULL,consumer,NULL) == 0);
    assert(pthread_create(&b,NULL,consumer,NULL) == 0);
    for (;v<N;++v) {
        for (;;) {
            ssize_t n = write(fd,&v,sizeof(v));
            if (n == FIFO_WIDTH) break;
            assert(n == -1 && (errno == EAGAIN || errno == EINTR));
            p.events = POLLOUT;
            assert(poll(&p,1,3000) == 1);
            assert(p.revents & POLLOUT);
        }
    }
    assert(ioctl(fd,FIFO_FINISH,0UL) == 0);
    assert(pthread_join(a,NULL) == 0);
    assert(pthread_join(b,NULL) == 0);
    assert(total == N);
    for (unsigned int i=0;i<N;++i) assert(seen[i] == 1);
    assert(read(fd,&v,sizeof(v)) == 0);
    assert(write(fd,&v,sizeof(v)) == -1 && errno == EPIPE);
    p.events = POLLIN|POLLOUT;
    assert(poll(&p,1,0) == 1 && (p.revents & POLLHUP));
    assert(close(fd) == 0);
    assert(pthread_mutex_destroy(&tally) == 0);
    puts("PASS: real FIFO, readiness and 100 unique records");
}
```

## 21 · Build, observe and extend tests

Compile model and client on the host; build and load only in a matching disposable guest. Expected guest output states successful FIFO readiness and 100 distinct records; do not label it measured until the client runs. A trace may show a different interleaving on every run; a read of four bytes after FINISH is valid if queued records remain. Test timeouts, signals and cleanup. Do not force unload to end a stuck test; preserve evidence and restore the guest if necessary.

```makefile
obj-m += fifo.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: module client check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: fifo_client
fifo_client: client.c fifo_uapi.h
	$(HOSTCC) $(UCFLAGS) -pthread $< -o $@
fifo_model: model.c fifo_uapi.h
	$(HOSTCC) $(UCFLAGS) -pthread $< -o $@
check: fifo_model
	./fifo_model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f fifo_client fifo_model
```

```bash
make check client
# Chỉ VM riêng, headers đúng kernel và snapshot
make module
modinfo ./fifo.ko
sudo insmod ./fifo.ko
cat /sys/class/misc/labfifo/dev
ls -l /dev/labfifo
sudo timeout 15s ./fifo_client
sudo rmmod fifo
```

## 22 · Debugging lock ordering and deadlocks

A lock dependency cycle can exist when A holds data and waits for session while B holds session and waits for data. Define one order covering data path, open, release, IRQ/work and teardown. Lockdep in a suitably configured kernel can reveal dependency problems, even before a particular run deadlocks. Start with the earliest blocked operation and inspect waiting actors and held locks; increasing sleep or adding random locks is not a root-cause fix.

## 23 · From a RAM FIFO to interrupts and hardware

A UART IRQ cannot perform ordinary sleeping mutex acquisition or uaccess in hard IRQ context. A real producer may transfer bytes to kernel storage using an appropriate short lock or subsystem FIFO, then wake a reader operating in process context; threaded IRQ and work queues change the context constraints. DMA adds separate buffer ownership and coherency requirements. Keep sample capture, notification, userspace delivery and device lifetime distinct.

## 24 · Engineering mindset

Challenge five claims: atomic used++ suffices, successful wait means data is reserved, poll-ready guarantees progress, spinlock around uaccess is safe, and closing an fd in another thread always cancels blocking I/O. Draw a counterexample for each with state, owner and context. Verify against the driver and authoritative synchronization documentation. A race-free happy-path demo is not a proof; use invariants plus controlled schedules.

## 25 · Six study sessions and an independent challenge

Study context and locks first, then build the ring state table and work through finish. Draw lost-wakeup and competing-reader schedules. Run the host model and test a capacity-one variant. If guest is available, build/load/client, compare traces and validate timeout paths. Design a new test for FINISH while a writer is full or a reader is empty. Record which evidence is missing and explain why a removable device needs more than a static queue.

## 26 · Summary and the transition to T15

Concurrent correctness means preserving state and ownership under all supported schedules. Locking serializes queue changes; wait queues arrange notification with predicates; O_NONBLOCK and poll expose advisory progress. EAGAIN differs from EOF, and HUP can accompany buffered input. Use documented kernel locking, wait and poll interfaces for your version. T15 makes device lifetime and asynchronous teardown explicit.
