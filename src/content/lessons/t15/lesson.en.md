## 01 · A driver that survives device disappearance

A driver can have correct read/write and still fail if a client holds a descriptor after removal. Removing a pathname or deregistering a device does not revoke existing descriptions. If a callback accesses freed instance memory, the result is use-after-free. This chapter builds a controlled virtual START/STOP lifecycle for the P2 record device, demonstrating references, offline state, unpublication and asynchronous work draining.

## 02 · Why lifetime is an essential driver skill

USB removal, unbinding, firmware failure and other transitions can make a device unavailable while applications remain active. The kernel cannot require all processes to close their descriptors first. Define which operations may finish, which fail and when each resource can actually be freed. Module code, device heap memory and bus resources have separate lifetimes. Successful normal I/O once is far weaker evidence than safe teardown under a held descriptor.

## 03 · Prerequisites and references

Review T10 initialization/unwind, T11 VFS and file operations, T12 immutable snapshots, T13 control ABI and T14 locking and waiting. Use Linux 6.12 kref, workqueue and driver model/VFS documentation and source. The exercise deliberately uses virtual STOP in RAM instead of unbinding a real board device. Host model and compile tests require ordinary tools; guest runtime needs a matching disposable VM.

## 04 · Three lifetimes are not interchangeable

Module code and static data must remain valid during callbacks. A dynamically allocated instance has its own identity and reference ownership. A file description contains a session pointing to that exact instance, which can be shared by several numeric fds. START can create a new instance while old descriptors still reference the offline one. Separate all three lifetimes in a drawing; the global active pointer is not the session's identity.

```flow
Module code | Functions live while referenced.
Published instance | active holds one owner reference.
Open description | Session retains instance and snapshot.
FD | dup shares description.
STOP | active detached; old instance offline.
Final release | Last put destroys memory.
```

## 05 · Module references versus device references

.owner=THIS_MODULE allows normal VFS fops references to keep module code loaded. Ordinary rmmod should fail while relevant references remain. But a driver can be unbound while module code is still loaded, so this does not protect d->latest or other allocated state against remove. An instance reference, admission policy and quiescing protocol are needed independently. Holding a kref also does not grant access to released MMIO or a removed bus endpoint.

## 06 · kref principles and ownership rules

kref_init establishes one reference. kref_get requires an existing reference or synchronization ensuring the object cannot disappear during acquisition; a dangling pointer followed by get is invalid. kref_put invokes release on the final drop. Serialize lookup of active and get under gate, detach under the same gate, and keep the owner's reference until work drains. kref manages object lifetime, not simultaneous access to mutable fields; use state locks for those.

```c
/* Minh họa lỗi; KHÔNG dùng trong driver. */
d = active;
/* CPU B: active=NULL, kref_put(d), kfree(d) */
kref_get(&d->ref);
```

## 07 · State machine: close the entrance before cleaning up

START initializes a fresh object, mutex, kref, record and embedded work. Publish an owner through active and register the endpoint. STOP marks offline and detaches active so new readers cannot acquire it, deregisters the endpoint and drains asynchronous work. Existing sessions retain RAM but refuse new admitted operations with ENODEV. A later START creates a new object, never resurrects the old one; per-record generation is not a globally unique instance ID.

```flow
START | Initialize all state and owner.
Publish | Set active under gate, register endpoint.
Online | Admit sessions and I/O.
STOP | Mark offline, detach.
Drain | Deregister and cancel work outside state lock.
Offline RAM | Retain only referenced state.
Free | Final put destroys instance.
```

## 08 · Create a reference ownership table

At START there is one published owner. Opening R and W creates two session references, total three. After STOP and drain, the owner drops its reference; R and W still hold two. Closing R leaves one; closing W releases the final reference and frees the object once. dup(R) shares its description rather than adding an instance session. Repeat the table with a new START while old R is still open and count each distinct instance.

| Transition | Owner | R | W | Total |
|---|---:|---:|---:|---:|
| START | 1 | 0 | 0 | 1 |
| Open R | 1 | 1 | 0 | 2 |
| Open W | 1 | 1 | 1 | 3 |
| STOP, drained | 0 | 1 | 1 | 2 |
| Close R | 0 | 0 | 1 | 1 |
| Close W | 0 | 0 | 0 | 0 |

```formula
Instance A lifetime :: refs = owner + sessions :: Count published owner and sessions, not duplicate fd numbers.
After opening R and W :: refs = 1 + 1 + 1 = 3 :: STOP drops owner; two sessions remain.
After both sessions close :: refs = 2 − 1 − 1 = 0 :: Final reference triggers release once.
```

## 09 · Locking: what is protected and in which order?

control_lock serializes START and STOP. gate protects active and lookup/get; the instance lock protects offline, latest, generation and work status. When both gate and instance lock are needed, take gate first. Data callbacks already own a session reference and do not need control_lock. Avoid calling misc deregistration while holding a gate that the core's open path may need. Document lock dependencies and never wait synchronously for work under a lock the worker acquires.

## 10 · Define semantics for in-flight I/O

A read admitted before STOP may finish copying its immutable snapshot after offline is set, because its session still owns the object. A later read rejects with ENODEV, even if the old position had reached EOF. A writer may stage user bytes before STOP; when it acquires the state lock after STOP, it must recheck offline before replacing data or scheduling work. Admission points, rather than wall-clock simultaneity, define the contract. Review zero-count and invalid argument precedence against code.

```flow
Writer | Stage user bytes, possible fault.
STOP | Gate then state lock; offline and detach.
Writer | Recheck state; return ENODEV.
Worker | Cancel or complete after lock release.
Owner drop | After drain; session still holds object.
Close | Final kref_put may free.
```

## 11 · Workqueues and asynchronous sources

The embedded work item uses container_of to recover its live instance. schedule_work can run on another CPU and may coalesce submissions, so work_runs is not a guaranteed count of writes. Stop new submissions under the same state protection before cancel_work_sync. Call synchronous cancellation without the work's required lock, while retaining the owner reference. After cancellation returns and no producer can requeue, drop the owner. Extend the design carefully for timers and IRQs.

## 12 · Blocked FIFO readers need an additional step

The finite P2 snapshot returns EOF rather than sleeping for data. T14's FIFO may have waiters when remove starts. Set terminal/offline state and wake both queues; the wait predicate must include offline so a waiter does not immediately sleep again. Recheck state under lock, then return the documented error or drain if the ABI permits. Existing callbacks retain a reference until completion. Removing a node alone cannot wake or cancel every blocked actor.

## 13 · Hardware relationship: virtual STOP versus real remove

Real devices own IRQs, DMA, regulators, clocks, bus resources and mappings. A kref-protected heap object can outlive hardware access rights. Prevent new operations and asynchronous submissions, quiesce the appropriate IRQ/DMA/timer paths, drain work and release resources in dependency order before invalid access becomes possible. devm resource lifetime is tied to device binding, not an arbitrary held fd. Consult the actual subsystem remove and synchronization rules; RAM STOP is only a controlled model.

## 14 · The P2 interface contract

The management node has restricted mode 0600 and no-payload START/STOP commands. START while active returns EBUSY; STOP without an active instance returns ENODEV. The data node keeps T13's fixed-width metadata and conditional clear, with records up to 64 bytes and NUL-safe length. New opens snapshot the latest; writes replace all-or-none. Explicit offline checks and old/new instance separation prevent held descriptors from operating on a restarted device.

## 15 · Complete shared ABI

The lab retains record.h and rec_uapi.h from earlier lessons. p2_uapi.h adds management commands without changing the sizes or field offsets of existing data requests. Read the header before examining callback state and permissions. Distinguish internal instance pointers, sessions and locks from userspace structures; public structures cannot expose a kernel pointer. Re-run layout and exact-command checks when changing the header.

```c
/* SPDX-License-Identifier: GPL-2.0 */
#ifndef ELM_RECORD_H
#define ELM_RECORD_H
#define REC_CAP 64
/* Shared RAM policy; caller serializes access. */
struct record {
    unsigned char bytes[REC_CAP];
    unsigned int len;
};
static inline void rec_replace(struct record *r, const unsigned char *src,
                               unsigned int n)
{
    unsigned int i;
    /* Precondition: 0 < n <= REC_CAP, entire src initialized. */
    for (i = 0; i < n; ++i)
        r->bytes[i] = src[i];
    for (; i < REC_CAP; ++i)
        r->bytes[i] = 0;
    r->len = n;
}
#endif
```

```c
/* SPDX-License-Identifier: GPL-2.0 WITH Linux-syscall-note */
#ifndef ELM_REC_UAPI_H
#define ELM_REC_UAPI_H
#include <linux/types.h>
#include <linux/ioctl.h>
#define REC_ABI_VERSION 1U
#define REC_IOC_MAGIC 'R' /* Local teaching ABI, not globally allocated. */
struct rec_stats {
    __u64 generation;
    __u32 version;
    __u32 len;
    __u32 capacity;
    __u32 reserved;
};
struct rec_clear {
    __u64 expected_generation;
    __u32 version;
    __u32 reserved;
};
#define REC_GET_STATS _IOR(REC_IOC_MAGIC, 0, struct rec_stats)
#define REC_CLEAR _IOW(REC_IOC_MAGIC, 1, struct rec_clear)
#endif
```

```c
/* SPDX-License-Identifier: GPL-2.0 WITH Linux-syscall-note */
#ifndef ELM_P2_UAPI_H
#define ELM_P2_UAPI_H
#include "rec_uapi.h"
#define P2_START _IO('L', 0)
#define P2_STOP _IO('L', 1)
#endif
```

## 16 · Complete kernel module

Read the implementation in dependency groups: allocation and final release; control lookup and open; snapshot read, replace and ioctl; START publication; STOP detach, deregister and cancellation. misc core sets initial private_data, then successful open installs the session. Each failed open unwinds acquired references and allocation. Inspect gate/control/state ordering and whether any new work can be queued after offline. Use target headers and never exercise deliberately broken lifetime code in a non-disposable kernel.

```c
// SPDX-License-Identifier: GPL-2.0
/* Finite record teaching driver; load only in an isolated Linux VM. */
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/mutex.h>
#include <linux/kref.h>
#include <linux/slab.h>
#include <linux/uaccess.h>
#include <linux/workqueue.h>
#include <linux/compat.h>
#include "record.h"
#include "p2_uapi.h"

struct instance {
    struct kref ref;
    struct mutex lock;
    struct work_struct work;
    struct record latest;
    __u64 generation;
    unsigned int work_runs;
    bool offline;
};
struct session {
    struct instance *dev;
    struct record snapshot;
};
static DEFINE_MUTEX(control_lock);
static DEFINE_MUTEX(gate);
static struct instance *active; /* Owns one reference while published. */

static void destroy(struct kref *ref)
{
    struct instance *d = container_of(ref, struct instance, ref);
    kfree(d);
}
static void audit_work(struct work_struct *work)
{
    struct instance *d = container_of(work, struct instance, work);
    mutex_lock(&d->lock);
    if (!d->offline)
        ++d->work_runs;
    mutex_unlock(&d->lock);
}

static int data_open(struct inode *inode, struct file *f)
{
    struct session *s;
    int ret;
    if (f->f_flags & O_APPEND)
        return -EINVAL;
    ret = nonseekable_open(inode, f);
    if (ret)
        return ret;
    s = kzalloc(sizeof(*s), GFP_KERNEL);
    if (!s)
        return -ENOMEM;
    mutex_lock(&gate);
    if (!active) {
        mutex_unlock(&gate);
        kfree(s);
        return -ENODEV;
    }
    s->dev = active;
    kref_get(&s->dev->ref); /* Pointer lookup + get protected together. */
    mutex_lock(&s->dev->lock);
    s->snapshot = s->dev->latest;
    mutex_unlock(&s->dev->lock);
    mutex_unlock(&gate);
    f->private_data = s;
    return 0;
}
static int data_release(struct inode *inode, struct file *f)
{
    struct session *s = f->private_data;
    (void)inode;
    kref_put(&s->dev->ref, destroy);
    kfree(s);
    return 0;
}
static ssize_t data_read(struct file *f, char __user *buf,
                         size_t n, loff_t *pos)
{
    struct session *s = f->private_data;
    bool dead;
    mutex_lock(&s->dev->lock);
    dead = s->dev->offline;
    mutex_unlock(&s->dev->lock);
    /* A read admitted before STOP may finish against immutable RAM. */
    if (dead)
        return -ENODEV;
    return simple_read_from_buffer(buf, n, pos, s->snapshot.bytes,
                                   s->snapshot.len);
}
static ssize_t data_write(struct file *f, const char __user *buf,
                          size_t n, loff_t *pos)
{
    struct instance *d = ((struct session *)f->private_data)->dev;
    unsigned char staged[REC_CAP];
    ssize_t ret;
    (void)pos;
    if (n > REC_CAP)
        return -EMSGSIZE;
    if (f->f_flags & O_APPEND)
        return -EINVAL;
    if (n && copy_from_user(staged, buf, n))
        return -EFAULT;
    mutex_lock(&d->lock);
    if (d->offline) {
        ret = -ENODEV;
    } else if (!n) {
        ret = 0;
    } else {
        rec_replace(&d->latest, staged, n);
        ++d->generation;
        /* All enqueues are gated by the same state lock as STOP. */
        schedule_work(&d->work);
        ret = n;
    }
    mutex_unlock(&d->lock);
    return ret;
}
static long data_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    struct instance *d = ((struct session *)f->private_data)->dev;
    void __user *p = (void __user *)arg;
    struct rec_stats stats;
    struct rec_clear req;
    long ret = 0;
    switch (cmd) {
    case REC_GET_STATS:
        if (!(f->f_mode & FMODE_READ))
            return -EBADF;
        memset(&stats, 0, sizeof(stats));
        mutex_lock(&d->lock);
        if (d->offline)
            ret = -ENODEV;
        else {
            stats.generation = d->generation;
            stats.version = REC_ABI_VERSION;
            stats.len = d->latest.len;
            stats.capacity = REC_CAP;
        }
        mutex_unlock(&d->lock);
        if (ret)
            return ret;
        return copy_to_user(p, &stats, sizeof(stats)) ? -EFAULT : 0;
    case REC_CLEAR:
        if (!(f->f_mode & FMODE_WRITE))
            return -EBADF;
        if (copy_from_user(&req, p, sizeof(req)))
            return -EFAULT;
        if (req.version != REC_ABI_VERSION || req.reserved)
            return -EINVAL;
        mutex_lock(&d->lock);
        if (d->offline)
            ret = -ENODEV;
        else if (req.expected_generation != d->generation)
            ret = -EAGAIN;
        else {
            memset(&d->latest, 0, sizeof(d->latest));
            ++d->generation;
        }
        mutex_unlock(&d->lock);
        return ret;
    default:
        return -ENOTTY;
    }
}

static const struct file_operations data_fops = {
    .owner = THIS_MODULE,
    .open = data_open, .release = data_release,
    .read = data_read, .write = data_write, .unlocked_ioctl = data_ioctl,
#ifdef CONFIG_COMPAT
    .compat_ioctl = compat_ptr_ioctl,
#endif
};
static struct miscdevice data_dev = {
    .minor = MISC_DYNAMIC_MINOR, .name = "labrec-p2",
    .fops = &data_fops, .mode = 0600,
};

/* Called only with control_lock; never hold gate while misc core locks. */
static int start(void)
{
    struct instance *d;
    int ret;
    if (active)
        return -EBUSY;
    d = kzalloc(sizeof(*d), GFP_KERNEL);
    if (!d)
        return -ENOMEM;
    kref_init(&d->ref);
    mutex_init(&d->lock);
    INIT_WORK(&d->work, audit_work);
    mutex_lock(&gate);
    active = d;
    mutex_unlock(&gate);
    data_dev.minor = MISC_DYNAMIC_MINOR;
    ret = misc_register(&data_dev);
    if (ret) {
        mutex_lock(&gate);
        active = NULL;
        mutex_unlock(&gate);
        kref_put(&d->ref, destroy);
    }
    return ret;
}
static int stop(void)
{
    struct instance *d;
    mutex_lock(&gate);
    d = active;
    if (!d) {
        mutex_unlock(&gate);
        return -ENODEV;
    }
    mutex_lock(&d->lock);
    d->offline = true;
    active = NULL;
    mutex_unlock(&d->lock);
    mutex_unlock(&gate);
    misc_deregister(&data_dev);
    /* Worker needs d->lock: do not wait while holding it. */
    cancel_work_sync(&d->work);
    /* Last open session, not necessarily STOP, releases the object. */
    kref_put(&d->ref, destroy);
    return 0;
}
static long ctl_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    int ret;
    (void)arg;
    if (cmd != P2_START && cmd != P2_STOP)
        return -ENOTTY;
    if (!(f->f_mode & FMODE_WRITE))
        return -EBADF;
    mutex_lock(&control_lock);
    ret = cmd == P2_START ? start() : stop();
    mutex_unlock(&control_lock);
    return ret;
}
static const struct file_operations ctl_fops = {
    .owner = THIS_MODULE, .unlocked_ioctl = ctl_ioctl,
#ifdef CONFIG_COMPAT
    .compat_ioctl = ctl_ioctl,
#endif
};
static struct miscdevice ctl_dev = {
    .minor = MISC_DYNAMIC_MINOR, .name = "p2ctl",
    .fops = &ctl_fops, .mode = 0600,
};
static int __init p2_init(void) { return misc_register(&ctl_dev); }
static void __exit p2_exit(void)
{
    mutex_lock(&control_lock);
    if (active)
        stop();
    mutex_unlock(&control_lock);
    misc_deregister(&ctl_dev);
}
module_init(p2_init);
module_exit(p2_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM P2 finite record, explicit stop and reference lifetime");
```

## 17 · Host model: ownership verification, not kernel execution

The pthread model represents active pointer, references, STOP and restart. It does not call the actual kref, misc subsystem or uaccess helpers. Assertions verify the old instance remains until the held sessions drop and the new instance is separate, with exactly the expected frees. Draw a reference table and compare it to the test. A correct model provides useful design evidence but must not be reported as a kernel runtime or hotplug test.

```c
/* Ownership model, not kernel kref or workqueue runtime. */
#include <assert.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
struct object { unsigned refs, serial; bool offline; };
static pthread_mutex_t gate = PTHREAD_MUTEX_INITIALIZER;
static struct object *active;
static unsigned serial, destroyed;
static void start(void)
{
    assert(pthread_mutex_lock(&gate) == 0);
    assert(!active);
    active = calloc(1, sizeof(*active));
    assert(active);
    active->refs = 1;
    active->serial = ++serial;
    assert(pthread_mutex_unlock(&gate) == 0);
}
static struct object *get(void)
{
    assert(pthread_mutex_lock(&gate) == 0);
    struct object *o = active;
    if (o) { assert(o->refs); ++o->refs; }
    assert(pthread_mutex_unlock(&gate) == 0);
    return o;
}
static void put_locked(struct object *o)
{
    assert(o->refs);
    if (!--o->refs) {
        assert(o->offline);
        ++destroyed;
        free(o);
    }
}
static void put(struct object *o)
{
    assert(pthread_mutex_lock(&gate) == 0);
    put_locked(o);
    assert(pthread_mutex_unlock(&gate) == 0);
}
static void stop(void)
{
    assert(pthread_mutex_lock(&gate) == 0);
    struct object *o = active;
    assert(o);
    o->offline = true;
    active = NULL;
    put_locked(o);
    assert(pthread_mutex_unlock(&gate) == 0);
}
static void *opener(void *unused)
{
    (void)unused;
    for (unsigned i=0; i<50; ++i) {
        struct object *o = get();
        assert(o && o->serial == 2);
        put(o);
    }
    return NULL;
}
int main(void)
{
    pthread_t a,b;
    start();
    struct object *held = get();
    assert(held && held->refs == 2);
    stop();
    assert(!get() && held->offline && destroyed == 0);
    start();
    assert(pthread_create(&a,NULL,opener,NULL) == 0);
    assert(pthread_create(&b,NULL,opener,NULL) == 0);
    assert(pthread_join(a,NULL) == 0 && pthread_join(b,NULL) == 0);
    assert(held->serial == 1 && held->offline && destroyed == 0);
    put(held);
    assert(destroyed == 1);
    stop();
    assert(destroyed == 2);
    assert(pthread_mutex_destroy(&gate) == 0);
    puts("PASS: held lifetime, restart, 100 opens and exactly two frees (model)");
}
```

## 18 · A client using real syscalls

The guest client tests binary data, 64/65 boundaries, stale clear, held fd across STOP, new START and two threads each performing 50 open/read/close cycles. Success requires actual matching module and lab nodes. Compare the old fd's ENODEV to a fresh instance's empty snapshot. Assertions may stop with partial state: preserve the first failure, close clients safely and restore a clean guest before retrying.

```c
/* Dedicated disposable-VM lab only; assumes fresh idle module. */
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>
#include "p2_uapi.h"
static const char *node = "/dev/labrec-p2";
static void *openers(void *arg)
{
    (void)arg;
    for (unsigned i=0;i<50;++i) {
        int fd=open(node,O_RDONLY);
        assert(fd>=0);
        char b[4];
        assert(read(fd,b,sizeof b)==0); /* New generation is empty. */
        assert(close(fd)==0);
    }
    return NULL;
}
int main(void)
{
    int ctl=open("/dev/p2ctl",O_RDWR);
    assert(ctl>=0 && ioctl(ctl,P2_START,0UL)==0);
    assert(ioctl(ctl,P2_START,0UL)==-1 && errno==EBUSY);
    int w=open(node,O_RDWR);
    unsigned char p[65]={0,0xff,0x41,0x7f}, out[4];
    assert(w>=0 && write(w,p,0)==0);
    assert(write(w,p,64)==64);
    assert(write(w,p,65)==-1 && errno==EMSGSIZE);
    assert(write(w,p,4)==4);
    int r=open(node,O_RDONLY);
    assert(r>=0);
    struct rec_stats s;
    assert(ioctl(w,REC_GET_STATS,&s)==0 && s.len==4 && s.reserved==0);
    assert(write(w,"Z",1)==1);
    struct rec_clear c={s.generation,REC_ABI_VERSION,0};
    assert(ioctl(w,REC_CLEAR,&c)==-1 && errno==EAGAIN);
    for (unsigned i=0;i<4;++i) assert(read(r,out+i,1)==1);
    assert(!memcmp(out,p,4) && read(r,out,1)==0);
    assert(ioctl(ctl,P2_STOP,0UL)==0);
    assert(read(r,out,1)==-1 && errno==ENODEV);
    assert(write(w,p,1)==-1 && errno==ENODEV);
    assert(ioctl(w,REC_GET_STATS,&s)==-1 && errno==ENODEV);
    int miss=open(node,O_RDONLY);
    assert(miss<0 && (errno==ENOENT || errno==ENXIO || errno==ENODEV));
    assert(ioctl(ctl,P2_START,0UL)==0);
    pthread_t a,b;
    assert(pthread_create(&a,NULL,openers,NULL)==0);
    assert(pthread_create(&b,NULL,openers,NULL)==0);
    assert(pthread_join(a,NULL)==0 && pthread_join(b,NULL)==0);
    assert(read(r,out,1)==-1 && errno==ENODEV);
    assert(close(r)==0 && close(w)==0);
    assert(ioctl(ctl,P2_STOP,0UL)==0);
    assert(close(ctl)==0);
    puts("PASS: P2 finite ABI, held fd, restart, 100 opens");
}
```

```makefile
obj-m += p2.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: module client check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: p2_client
p2_client: client.c p2_uapi.h rec_uapi.h
	$(HOSTCC) $(UCFLAGS) -pthread $< -o $@
p2_model: model.c
	$(HOSTCC) $(UCFLAGS) -pthread $< -o $@
check: p2_model
	./p2_model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f p2_client p2_model
```

## 19 · Lab 1: predict, run the model and make a counterexample

On ordinary Linux run the policy model and calculate reference totals for both instances before execution. Inspect exit code and the final free-count assertion. In a copy of the host model, remove a reference acquisition or alter the detach order and predict which invariant fails. Do not load this broken variant as kernel code. Restore the original, document the reproduction and explain which lock closes the lookup/get race.

```bash
cd labs/t15
make check client
```

## 20 · Lab 2: STOP and restart in a VM

Use a snapshot-capable guest with the matching build tree and devtmpfs setup. Build and verify the module and intended nodes, run the supplied client within its time limit and inspect kernel logs. Expected success includes held-fd rejection, fresh instance isolation and normal cleanup. If a node is absent, trace registration instead of guessing major/minor. If a client hangs, do not force unload; preserve the evidence and restore the guest if needed.

```bash
uname -r
test -d "/lib/modules/$(uname -r)/build"
make module client
modinfo ./p2.ko
sudo insmod ./p2.ko
ls -l /dev/p2ctl
sudo timeout 15s ./p2_client
sudo dmesg | tail -n 40
sudo rmmod p2
```

## 21 · Lab 3: timeline and race review

Draw three schedules: open takes gate and gets a reference before STOP; STOP detaches before another open; a writer stages before STOP but checks offline afterward. Add work running just before and after offline transition. For each, record active, total references, state lock owner and allowable return. Explain why no path can acquire a reference from an already freed object or requeue work after shutdown admission closes.

## 22 · Debugging a crash after remove despite blocked rmmod

Hypothetical old code deregisters the data node and immediately frees driver_data. An existing file description later calls GET_STATS and dereferences it. A KASAN report could reveal use-after-free, but the bug might also silently corrupt a result. A module reference cannot keep arbitrary heap memory alive. Reproduce the held-fd scenario in the safe model or fixed disposable guest; inspect allocation, detach, references and final release. Do not wait for another crash to define ownership.

## 23 · Independent challenge: review FIFO teardown

Extend the T14 design on paper with per-instance references, an offline boolean and separate read/write wait queues. Decide whether queued records are drained or discarded on removal and state errno behavior. Draw full-writer and empty-reader cases, update predicate then wake, forbid new IRQ/work submissions and avoid waiting under the state lock. Supply an ownership table, lock-order diagram and deterministic tests, while marking the real hardware teardown pending.

## 24 · Engineering mindset

For each pointer ask who owns a reference and which action invalidates it. Challenge suggestions that atomic pointer loads, a NULL check or .owner alone solve use-after-free. Review cancel_work_sync against worker lock acquisition. Trace open/STOP on two CPUs and identify the linearization point of admission. Require tests with held fd and new instance, not force unloading or arbitrary waits. Validate against target kernel reference and workqueue documentation.

## 25 · Interview, checklist, quiz and flashcards

Explain module/instance/session lifetime, lookup + get, offline admission, owner drop, worker cancellation and blocked-waiter wakeup without notes. Draw two live objects while old sessions remain. Check exactly two frees in the host model and record the actual compile or guest evidence separately. Use the quiz and cards to find gaps; do not mark real runtime or hardware success simply because a conceptual answer is correct.

## 26 · Summary, references and next steps

The core safe sequence is initialize fully, publish, acquire references under the gate, detach and stop new work, drain, then drop the owner. Old sessions own memory while the new instance is independent. Real peripherals need their own resource and asynchronous shutdown protocol. Read Linux kref, workqueues, miscdevice and driver model APIs. T16 tests P2 contract, binary regression and release evidence.
