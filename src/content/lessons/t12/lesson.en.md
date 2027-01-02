## 01 · From a working driver to a driver with a contract

T11 registered a finite byte device. Now ask what a caller can infer if write(64) returns 63, and what a second read should see after another writer changes data. This chapter chooses an immutable per-open snapshot and all-or-none replacement of a record up to 64 bytes. These are deliberate ABI choices, not defaults imposed by VFS. The model and Linux client test the contract separately.

## 02 · Objectives and prerequisites

Connect C pointers, VFS descriptions, signed offsets and mutex-protected state to a precise I/O contract. Derive counts and residuals on 0, 1, 64 and 65 byte boundaries. Understand why a position belongs to a description while the latest record is shared. Use T11's model and optional disposable VM; compiling a client alone is not kernel runtime evidence. Compare the policy to a streaming sensor rather than assuming every device is a finite record.

## 03 · Why I/O is a contract

When write returns 10, the caller can advance its source by ten bytes according to the ABI. Returning ten after accepting two silently loses eight. Returning an error after changing state introduces uncertainty about retry and side effects. Define success, short I/O, zero-byte calls, rejection and commit before coding. This device commits a complete bounded record or keeps the previous one, making failed replacement testable with readback.

## 04 · Following read/write on both sides of the boundary

Review Linux 6.12 fs/read_write.c, ksys_read, vfs_read and vfs_write. The exact call path depends on architecture and operation type, including iterator variants. VFS validates access mode and common limits and passes the description and position to the driver. The callback still enforces the device contract, and libc translates return errors into errno. A read of an immutable snapshot can be reasoned about independently from the shared latest record.

```flow
Application | User address and byte count.
Syscall boundary | Enter kernel and validate fd access.
VFS / fops | Pass file, pointer, count and position.
Policy | Check bounds, semantics and locking.
uaccess | Copy across address-space boundary with fault handling.
Return | Count, zero or errno.
```

## 05 · Why a user pointer cannot be memcpy'd directly

A numeric address in one process does not necessarily identify the same memory in another. Mapping and permissions may change or fault while the kernel accesses an application buffer. The CPU's elevated privilege does not make the bytes trustworthy. Use copy_to_user/from_user or the appropriate scalar helpers in an allowed context. access_ok only checks an address range for suitability, not whether every byte will be transferred. Preserve binary data rather than assuming a NUL-terminated string.

## 06 · Partial copy and the meaning of residual

Consider a two-page buffer crossing from readable memory to a PROT_NONE page. Depending on the implementation, copying may transfer a prefix or nothing; do not assume a specific prefix count. The residual is the number not copied: with n=12, residual=3, nine copied. A prefix is insufficient for this all-or-none record write. Discard staging and leave shared state unchanged on any nonzero residual. The read helper may instead report positive progress and advance the position accordingly.

```c
unsigned char tmp[64];
size_t n = 12;
unsigned long remain = copy_from_user(tmp, user_buf, n);
size_t done = n - remain;
```

```formula
Bytes copied :: done = 12 − 3 = 9 :: Nine bytes are not enough for all-or-none replacement.
```

## 07 · Count, capacity, length and offset

Capacity is always 64; length is the number of valid bytes in the current record, bounded by capacity. Count is what the caller asks for now and can be larger. Offset is the next read position. For len=4, pos=1 and count=99, only three bytes can be read. Validate signed positions first and test pos>=len before subtraction, preventing unsigned underflow. The bytes outside the valid length are not an ABI output.

```formula
Available bytes :: available = 4 − 1 = 3 :: Subtract only after validating position.
Maximum read :: n = min(99, 3) = 3 :: Requested count does not guarantee available data.
```

## 08 · EOF, short read and error are different outcomes

A positive request at the end of a finite snapshot returns 0, meaning EOF; count=0 returns zero without proving end-of-file. A short positive read is normal when fewer bytes remain or a usercopy makes partial progress. Error means a negative errno in the callback and usually -1 with errno at the libc boundary. A stream awaiting data instead may block or return EAGAIN. Do not loop indefinitely on zero or treat all short reads as failures.

## 09 · Multiple possible write semantics

Ordinary files may support overwrite, append and positional writes. T11 accepts a prefix up to capacity. Here one write of 1..64 bytes replaces the previous record entirely; count zero is a no-op and 65 fails EMSGSIZE without truncation. O_APPEND and seeking are not supported. A replacement of 64 bytes by one byte leaves one valid byte, regardless of stale bytes outside length. This policy makes record boundaries equal to individual successful write calls, not arbitrary shell command boundaries.

## 10 · Descriptors, open descriptions and snapshots

struct file is one open description, while an inode represents shared filesystem identity. The misc subsystem passes a miscdevice through initial private_data; the driver's open replaces it with an allocated session. dup shares session and offset with the original. Another open gets its own snapshot and position. A writer replaces latest without modifying sessions already opened. Release frees the session at the last description reference; closing one duplicate does not free it.

```flow
Open A | Create session and snapshot; pos=0.
dup A | Same description, no new snapshot.
Open B | Separate session and position.
Write W | Replace latest, leave old snapshots unchanged.
Close | Release at final reference.
```

## 11 · Choosing snapshot versus live reads

Suppose latest is ABCD. A opens and reads A. B writes Z, so a live reader at position 1 would see EOF; if B writes QWER, it would read WER and construct a mixed record. A mutex per individual read cannot prevent modification between calls. A snapshot copied at open keeps A's remaining BCD stable; B's new open sees the new record. The trade-off is per-description memory and the fact that an old fd does not automatically see later content.

## 12 · Invariants and the commit point

Maintain len<=64 and initialized valid bytes only; snapshot data is immutable after open. For a positive replacement return, latest contains the exact staged record at the commit point under data_lock. All validation and usercopy finish before shared state changes. If locking is interrupted or copying fails, no replacement occurs. A later writer may legitimately change latest before the first writer returns to userspace. Define the atomic observation point rather than implying permanence after return.

```flow
Validate count | Zero no-op; >64 EMSGSIZE; no append.
Stage | Copy into local buffer; reject residual.
Acquire | Lock interruptibly.
Commit | Replace latest bytes and len together.
Publish | Unlock; next open sees latest.
Return | Count, or error before commit.
```

## 13 · Sharing a RAM policy with a host model

record.h holds an internal representation and bounded helper functions that can compile in kernel and userspace. It is not a public serialized UAPI. The caller verifies n<=64 before narrowing count, and the helper copies exactly valid bytes. The same policy in a host model enables small deterministic boundary tests. Such tests do not exercise real uaccess faults, actual scheduling or kernel registration, so retain separate evidence tiers.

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

## 14 · Complete miscdevice implementation

Unlike T11's explicit cdev/class workflow, miscdevice manages registration under the misc character major and assigns a minor dynamically. It still routes operations through VFS. The code defines a shared latest record, data_lock, and per-session snapshots. Study the ordering of rejection, allocation, copy, locking, commit and cleanup. The sample uses its own /dev/labrec node in the designated guest; do not confuse it with vchar or an unrelated device.

```c
// SPDX-License-Identifier: GPL-2.0
/* Linux 6.12 teaching module, disposable VM only. */
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/slab.h>
#include <linux/mutex.h>
#include <linux/uaccess.h>
#include "record.h"

static DEFINE_MUTEX(data_lock);
static struct record latest;
struct session {
    struct record snapshot;
};

static int rec_open(struct inode *inode, struct file *file)
{
    struct session *s;
    int ret;
    if (file->f_flags & O_APPEND)
        return -EINVAL;
    ret = nonseekable_open(inode, file);
    if (ret)
        return ret;
    s = kzalloc(sizeof(*s), GFP_KERNEL);
    if (!s)
        return -ENOMEM;
    if (mutex_lock_interruptible(&data_lock)) {
        kfree(s);
        return -ERESTARTSYS;
    }
    s->snapshot = latest;
    mutex_unlock(&data_lock);
    file->private_data = s;
    return 0;
}

static int rec_release(struct inode *inode, struct file *file)
{
    (void)inode;
    kfree(file->private_data);
    return 0;
}

static ssize_t rec_read(struct file *file, char __user *buf,
                        size_t count, loff_t *pos)
{
    struct session *s = file->private_data;
    /* Immutable per-open snapshot; VFS position is not a record lock. */
    return simple_read_from_buffer(buf, count, pos,
                                   s->snapshot.bytes, s->snapshot.len);
}

static ssize_t rec_write(struct file *file, const char __user *buf,
                         size_t count, loff_t *pos)
{
    unsigned char staged[REC_CAP];
    (void)pos; /* Record replacement, not positional overwrite. */
    if (!count)
        return 0;
    if (file->f_flags & O_APPEND)
        return -EINVAL;
    if (count > REC_CAP)
        return -EMSGSIZE;
    if (copy_from_user(staged, buf, count))
        return -EFAULT; /* No committed prefix on fault. */
    if (mutex_lock_interruptible(&data_lock))
        return -ERESTARTSYS;
    rec_replace(&latest, staged, count);
    mutex_unlock(&data_lock);
    return count;
}
static const struct file_operations rec_fops = {
    .owner = THIS_MODULE,
    .open = rec_open,
    .release = rec_release,
    .read = rec_read,
    .write = rec_write,
};
static struct miscdevice rec_dev = {
    .minor = MISC_DYNAMIC_MINOR,
    .name = "labrec",
    .fops = &rec_fops,
    .mode = 0600,
};
static int __init rec_init(void)
{
    return misc_register(&rec_dev);
}
static void __exit rec_exit(void)
{
    misc_deregister(&rec_dev);
}
module_init(rec_init);
module_exit(rec_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM finite snapshot record");
```

## 15 · Walking through rec_open and release

Open rejects O_APPEND and configures nonseekable behavior, then allocates a zero-initialized session with GFP_KERNEL in process context. It acquires data_lock interruptibly and copies the current record, releasing the lock before publication via private_data. Failure after allocation frees the session and does not claim successful open. The immutable snapshot belongs to the open description. Release frees it once after the last reference, including dup references, disappears.

## 16 · Walking through rec_read and simple_read_from_buffer

Read can use the snapshot without data_lock because no writer modifies it. simple_read_from_buffer checks position, clamps requested bytes against available data and calls copy_to_user. It returns positive progress, EOF or error and advances ppos only by bytes copied. Inspect the actual helper in the target kernel. This is a finite read policy, not a promise that all Linux devices support seek or that concurrent access to one description has independent positions.

## 17 · Walking through rec_write and waiting

Check count=0, unsupported flags and count>64 before copying. Stage the entire record in the syscall's local storage so an invalid pointer or interrupted lock does not mutate latest. copy_from_user occurs before acquiring the data lock, reducing time held during faults. After full copy, acquire lock, replace bytes/length together and unlock. Multiple writers can commit in lock-acquisition order, which may differ from call-start order. Return the successful byte count.

## 18 · Build and interpret evidence correctly

The Makefile separates check and client compilation from module compilation. The latter requires exact KDIR for the target kernel and correct toolchain. Native policy tests do not require kernel headers; module build does not show it can load or run. Use the supplied commands in a disposable extracted lab directory and record environment, versions, exit status and the exact artifacts. If headers are unavailable, report a build gap instead of inventing a pass.

```makefile
obj-m += labrec.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: module client check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: rec_client
rec_client: client.c
	$(HOSTCC) $(UCFLAGS) $< -o $@
rec_model: model.c record.h
	$(HOSTCC) $(UCFLAGS) $< -o $@
check: rec_model
	./rec_model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f rec_client rec_model
```

```bash
make check client
uname -r
# Chỉ VM disposable; headers đúng release
make module
modinfo ./labrec.ko
sudo insmod ./labrec.ko
ls -l /dev/labrec
cat /sys/class/misc/labrec/dev
sudo timeout 10s ./rec_client
sudo rmmod labrec
```

## 19 · Running the userspace policy model

The model simulates residual and position behavior with explicit test arguments. Assertions cover empty record, zero no-op, full capacity, too-large request and failed replacement preserving old bytes. Because it is independent of the syscall and MMU, it cannot prove kernel usercopy behavior, registration or locking correctness. Predict the expected state before each test, introduce a harmless regression in a local model copy and verify that the assertions reject it.

```c
#include <assert.h>
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include "record.h"

/* User-space policy model, NOT uaccess, VFS, or module execution. */
static int replace(struct record *r, const unsigned char *p,
                   unsigned int n, unsigned int residual)
{
    if (!n) return 0;
    if (n > REC_CAP) return -EMSGSIZE;
    if (residual) return -EFAULT;
    rec_replace(r, p, n);
    return (int)n;
}
static int read_at(const struct record *r, unsigned int *pos,
                   unsigned char *out, unsigned int count,
                   unsigned int residual)
{
    unsigned int n;
    if (*pos >= r->len || !count) return 0;
    n = r->len - *pos;
    if (n > count) n = count;
    assert(residual <= n);
    n -= residual;
    if (!n) return -EFAULT;
    memcpy(out, r->bytes + *pos, n);
    *pos += n;
    return (int)n;
}
int main(void)
{
    struct record latest = {0}, a, b;
    unsigned char p[65] = {0, 0xff, 0x41, 0x7f}, out[64];
    unsigned int pa = 0, pb = 0;
    assert(read_at(&latest, &pa, out, 1, 0) == 0);
    assert(replace(&latest, p, 4, 0) == 4);
    a = latest;
    assert(replace(&latest, p, 0, 0) == 0);
    assert(replace(&latest, p, 65, 0) == -EMSGSIZE);
    assert(replace(&latest, p, 3, 1) == -EFAULT);
    assert(!memcmp(&a, &latest, sizeof(a)));
    assert(replace(&latest, p + 2, 1, 0) == 1);
    b = latest;
    assert(read_at(&a, &pa, out, 0, 0) == 0 && pa == 0);
    for (unsigned int i = 0; i < 4; ++i)
        assert(read_at(&a, &pa, out+i, 1, 0) == 1);
    assert(read_at(&a, &pa, out, 1, 0) == 0);
    assert(!memcmp(out, p, 4));
    assert(read_at(&b, &pb, out, 1, 1) == -EFAULT && pb == 0);
    assert(read_at(&b, &pb, out, 1, 0) == 1 && out[0] == 0x41);
    assert(replace(&latest, p, 64, 0) == 64);
    assert(replace(&latest, p, 1, 0) == 1);
    for (unsigned int i = 1; i < REC_CAP; ++i)
        assert(latest.bytes[i] == 0);
    pa = 0;
    assert(read_at(&a, &pa, out, 4, 2) == 2 && pa == 2);
    puts("PASS: boundaries, snapshot, residual and EOF (model)");
}
```

```bash
make check
# Dự kiến:
# PASS: boundaries, snapshot, residual and EOF (model)
```

## 20 · A real Linux client verifies the ABI

The client uses bytes 00 ff 41 7f and explicit sizes, checks 64 versus 65, then exercises dup and separate snapshots. A guarded mapping with PROT_NONE creates a user-access fault at a page boundary in the disposable guest. Verify failing replacement leaves the record unchanged without assuming how many bytes the kernel attempted. Record actual errno and readback independently. Compile-only is not the same as executing this client against the intended lab module.

```c
/* Run only against the dedicated labrec node in a disposable VM. */
#define _DEFAULT_SOURCE
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>
int main(void)
{
    unsigned char p[65] = {0, 0xff, 0x41, 0x7f}, b[4];
    int w = open("/dev/labrec", O_WRONLY);
    assert(w >= 0);
    assert(write(w, p, 0) == 0);
    assert(write(w, p, 64) == 64);
    assert(write(w, p, 65) == -1 && errno == EMSGSIZE);
    assert(write(w, p, 4) == 4);
    int a = open("/dev/labrec", O_RDONLY), same = dup(a);
    assert(a >= 0 && same >= 0);
    long pg = sysconf(_SC_PAGESIZE);
    assert(pg > 0);
    unsigned char *m = mmap(NULL, (size_t)pg * 2, PROT_READ|PROT_WRITE,
                            MAP_PRIVATE|MAP_ANONYMOUS, -1, 0);
    assert(m != MAP_FAILED);
    m[pg-1] = 0x99;
    assert(mprotect(m+pg, (size_t)pg, PROT_NONE) == 0);
    assert(write(w, m+pg-1, 2) == -1 && errno == EFAULT);
    int faultcheck = open("/dev/labrec", O_RDONLY);
    assert(faultcheck >= 0);
    assert(read(faultcheck, b, 4) == 4 && !memcmp(p,b,4));
    assert(close(faultcheck) == 0);
    assert(munmap(m, (size_t)pg * 2) == 0);
    assert(write(w, "Z", 1) == 1);
    int fresh = open("/dev/labrec", O_RDONLY);
    assert(fresh >= 0);
    assert(read(a, b, 0) == 0);
    for (int i = 0; i < 4; ++i)
        assert(read(i % 2 ? same : a, b+i, 1) == 1);
    assert(!memcmp(b,p,4));
    assert(read(a,b,1) == 0);
    assert(read(fresh,b,1) == 1 && b[0] == 'Z');
    assert(read(fresh,b,1) == 0);
    assert(lseek(a, 0, SEEK_SET) == -1 && errno == ESPIPE);
    assert(close(fresh) == 0 && close(same) == 0 &&
           close(a) == 0 && close(w) == 0);
    puts("PASS: real labrec contract");
}
```

## 21 · CLI demonstrations and the limits of cat

printf, tee and cat are convenient demonstrations but do not guarantee a particular division of write syscalls. In a record ABI, splitting one apparent output into two writes replaces twice. A C client with explicit call size and binary comparison is the oracle. cat may issue a large read followed by a read returning EOF. Use bounded timeouts for debugging, and inspect strace only when it is available in the disposable guest.

```bash
# Chỉ sau khi kiểm đúng node trong VM
printf ABCD | sudo tee /dev/labrec >/dev/null
sudo timeout 2s cat /dev/labrec
sudo od -An -tx1 /dev/labrec
sudo strace -f -e trace=openat,read,close -o /tmp/labrec.trace timeout 2s cat /dev/labrec
```

## 22 · Debugging endless cat and torn records

If cat repeats ABCD, inspect whether read ignores or fails to advance position. Returning len repeatedly is not a valid finite snapshot policy. If a record mixes two generations, plot read A, write B, read A again. A live policy plus per-call mutex can cause this without a data race at the C level. Reproduce with small known bytes and compare old and new open descriptions; don't replace the mutex with arbitrary sleeps.

## 23 · Hardware relationships and lab limits

RAM storage can be read repeatedly without side effects. Sensor registers and FIFOs may consume samples on access, require bus transactions or change autonomously. A failed copy to userspace does not necessarily allow replay of a hardware operation. A production design may buffer capture separately and choose a subsystem whose ABI defines event or record behavior. Preserve electrical and timing constraints; do not conclude that a RAM model has verified real peripheral behavior.

## 24 · Engineering mindset

Independent: draw latest, two snapshots and positions, then predict write ABCD, open A, read one, write Z, open B and read both. Guided: check count, residual, commit and description identity in that order. AI-assisted: review claims that strlen measures binary data or that a per-call live-read mutex guarantees snapshots. Require counterexamples with exact bytes and an independently calculated expected result. Validate using official uaccess and VFS documentation and your own model.

## 25 · Study plan and independent challenges

First derive boundary and residual tables; next write an architecture decision comparing finite snapshots, partial overwrite and a stream. Trace every callback's error and ownership path. Run model and compile client, then optional guest tests. Create a deterministic two-reader test with a writer change between reads, including NUL bytes. If guest evidence is missing, mark it pending. Explain why a future FIFO needs different EOF and waiting semantics.

## 26 · Summary, references and next steps

A reliable I/O interface has explicit return, ownership and commit rules. Count, capacity, length and offset answer different questions. T12 uses per-open immutable snapshots, replacement writes and conservative failure handling. Review the Linux VFS, uaccess, miscdevice and relevant helper source for the target kernel. T13 adds metadata and compare-and-clear control without changing the record model; T14 moves to streams and readiness.
