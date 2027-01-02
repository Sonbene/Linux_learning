## 01 · From transferring data to controlling a device

Read/write transfer arbitrary data but cannot reserve a special byte for control because all 256 byte values are valid payload. We need a separate operation to inspect capacity and generation or clear a specific record. The example defines a small ioctl ABI with GET_STATS and conditional CLEAR, using the existing finite snapshot policy. The two operations illustrate stable structure layout, validation, compatibility and a logical race across syscalls.

## 02 · Objectives, prerequisites and scope

Learn API versus ABI, ioctl direction/size encoding, fixed-width layout, padding, compat dispatch and error semantics. Design a shared UAPI header and check it at compile time. Predict what happens when another writer changes the record between querying and clearing. Test native layout with the host toolchain and runtime only in the designated guest, distinguishing a 32-bit compile test from actual compat execution.

## 03 · Data path and control path

The data path transports samples or record bytes. The control path queries capabilities or changes device configuration, sometimes with destructive side effects. Data and control can share a file description while using separate operations. A small text scalar may fit sysfs; a structured operation tied to an fd may fit ioctl; a standard subsystem or netlink may be more appropriate for other relationships. Write an ABI decision before introducing custom commands.

```flow
Application | Prepare request according to UAPI.
read/write | Data transfer and replacement.
ioctl | Structured control request.
Kernel ABI | Exact dispatch, access checks and uaccess.
State machine | Protect bytes, len and generation with same mutex.
Response | Output or errno according to contract.
```

## 04 · API, ABI and UAPI commitments

API describes source-level names, types and semantics. ABI includes calling convention, integer representation, structure offsets, encoded requests and binary results. Linux UAPI is the interface exposed to userspace; it must be considered separately from unstable internal kernel APIs. A rebuilt program may compile against a changed header, yet an existing binary still sends old request numbers and layout. Preserve published commands and documented meaning across compatible updates.

## 05 · The ioctl syscall path

A userspace ioctl(fd, request, ...) has an argument whose meaning depends on the command. It can be a pointer, scalar or unused. The kernel resolves the file description and dispatches to the appropriate operation, commonly unlocked_ioctl. The macros encode metadata; they neither automatically copy a struct nor enforce its permissions or size. The handler must switch on exact supported commands and validate arguments before accessing memory or changing state.

## 06 · Decoding ioctl numbers

_IO is commonly used for no-data operations, _IOR denotes userspace reads from the kernel, _IOW writes from userspace into the kernel, and _IOWR goes both ways. These directions are from userspace's viewpoint. Type/magic, command number, direction and size help distinguish commands; layout can vary by architecture. Pass the type rather than sizeof(type) to the macro. Inspect _IOC_DIR, _IOC_TYPE, _IOC_NR and _IOC_SIZE in the matching headers, without assuming they perform runtime validation.

```c
#define EXAMPLE_NOP _IO('R', 99)
#define EXAMPLE_GET _IOR('R', 0, struct rec_stats)
#define EXAMPLE_SET _IOW('R', 1, struct rec_clear)
```

## 07 · Copy direction and exact validation

GET_STATS needs a writable user buffer; the driver creates a zeroed metadata snapshot under lock and copies to user. CLEAR needs a readable rec_clear request; copy from user, validate version/reserved fields and compare generation under lock before mutation. An unknown command does not access a user payload and returns ENOTTY. Successful control operations return zero. EBADF means unsuitable fd access, EFAULT a failed user copy, EINVAL invalid known input and EAGAIN a stale generation in this ABI.

| Command | Application buffer | Driver operation | Success |
|---|---|---|---|
| GET_STATS | Writable rec_stats | Snapshot metadata; copy_to_user | 0 |
| CLEAR | Readable rec_clear | copy_from_user; validate version/reserved and generation | 0 |
| Unknown | Not accessed | Reject exact command | ENOTTY (error) |

## 08 · Why fixed-width fields alone do not guarantee padding

A structure with __u32, __u64 and __u32 can have size 24 on x86-64 but 16 with typical i386 alignment, despite identical field widths. Place the 64-bit field first, use explicit 32-bit fields and reserve defined padding. rec_stats is planned as 24 bytes and rec_clear as 16; use sizeof and offsetof assertions to verify rather than rely on hand arithmetic. Zero every output byte, including reserved fields, to avoid exposing uninitialized data.

```flow
Bytes 0–7 | generation, aligned __u64.
Bytes 8–11 | version, __u32 ABI version.
Bytes 12–15 | len, valid bytes.
Bytes 16–19 | capacity, maximum 64.
Bytes 20–23 | reserved, always zero output.
```

```formula
rec_stats size :: 8 + 4 × 4 = 24 :: One __u64 and four __u32 fields; verify toolchain layout.
rec_clear size :: 8 + 4 + 4 = 16 :: One __u64 and two __u32 fields.
```

## 09 · Endianness, signedness and numeric ranges

The ioctl structs are a native ABI between processes and a kernel on the same system, not a portable network or disk representation. Define endianness explicitly when serializing across systems. Avoid native long, pointers or compiler bitfield layout in a stable shared ABI. A 64-bit generation counter uses unsigned arithmetic; this sample compares equality under lock rather than ordering it as a timestamp. Wraparound implies an extremely long-term ABA limitation, so do not call it a globally unique identity.

```formula
64-bit counter :: next = (generation + 1) mod pow(2;64) :: Compare equality under lock; not a timestamp.
```

## 10 · Versioning without breaking old binaries

Adding a version field alone does not guarantee compatibility: increasing sizeof changes the command's encoded size. Old binaries continue sending the old value. Introduce a separate well-defined V2 command if a new binary layout or meaning is necessary, preserve old commands, and reject unsupported versions/reserved bits according to their contract. Review a compatibility matrix covering old/new client and native/compat execution. Avoid unknowable implicit defaults.

## 11 · The shared UAPI header

The header contains include guards, fixed-width Linux UAPI fields and request definitions shared between kernel and client. It does not expose internal locks, pointers or record storage. GET_STATS has generation, version, len, capacity and zero reserved; CLEAR carries expected generation, version and reserved. The code is a lab ABI, not a registered upstream interface. Verify field offsets, size, encoded number and documented access semantics before writing the handler.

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

## 12 · The race between GET_STATS and CLEAR

Client A reads generation 9, then B writes a replacement and increments generation to 10. A's unconditional CLEAR would destroy B's newer data. Each syscall separately holding a mutex is insufficient because the inter-syscall interval is not locked. CLEAR takes expected_generation and checks it under the same lock used by writers. Mismatch returns EAGAIN without mutation. A can reread metadata and deliberately reconsider whether clearing generation 10 is still appropriate.

```flow
A GET_STATS | Observe generation 9.
B WRITE | Replace record under lock; generation 10.
A CLEAR(9) | Validate input and compare under lock.
Mismatch | Return EAGAIN without clearing B.
Reconsider | Query new stats; decide whether clear is still appropriate.
```

## 13 · Locking, usercopy and metadata snapshots

GET initializes its entire output struct, acquires the mutex, copies current metadata and unlocks before copy_to_user. Other writers may update latest before the result reaches the client; the snapshot was valid at its observation point. CLEAR stages user input outside the lock, validates fields and performs conditional mutation under lock. Keep comparison and clear together. Do not assume any ioctl with output failure automatically rolls back prior side effects; this ABI avoids such an ambiguous control operation.

## 14 · Complete control driver

The control example uses its own node and internal record representation from T12. Open copies a snapshot; read uses a helper; write replaces the shared latest and increments generation. The ioctl switch uses complete command values, mode checks, UAPI copy, reserved/version validation and conditional comparison. Analyze which functions access mutable latest and which read immutable per-open data. Test unknown and malformed commands rather than accepting only the encoded nr.

```c
// SPDX-License-Identifier: GPL-2.0
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/mutex.h>
#include <linux/slab.h>
#include <linux/uaccess.h>
#include <linux/compat.h>
#include "record.h"
#include "rec_uapi.h"

static DEFINE_MUTEX(lock);
static struct record latest;
static __u64 generation;
static int ctrl_open(struct inode *inode, struct file *f)
{
    struct record *s;
    int ret;
    if (f->f_flags & O_APPEND)
        return -EINVAL;
    ret = nonseekable_open(inode, f);
    if (ret)
        return ret;
    s = kzalloc(sizeof(*s), GFP_KERNEL);
    if (!s)
        return -ENOMEM;
    if (mutex_lock_interruptible(&lock)) {
        kfree(s);
        return -ERESTARTSYS;
    }
    *s = latest;
    mutex_unlock(&lock);
    f->private_data = s;
    return 0;
}
static int ctrl_release(struct inode *inode, struct file *f)
{
    (void)inode;
    kfree(f->private_data);
    return 0;
}
static ssize_t ctrl_read(struct file *f, char __user *buf,
                         size_t n, loff_t *pos)
{
    struct record *s = f->private_data;
    return simple_read_from_buffer(buf, n, pos, s->bytes, s->len);
}
static ssize_t ctrl_write(struct file *f, const char __user *buf,
                          size_t n, loff_t *pos)
{
    unsigned char tmp[REC_CAP];
    (void)pos;
    if (!n)
        return 0;
    if (f->f_flags & O_APPEND)
        return -EINVAL;
    if (n > REC_CAP)
        return -EMSGSIZE;
    if (copy_from_user(tmp, buf, n))
        return -EFAULT;
    if (mutex_lock_interruptible(&lock))
        return -ERESTARTSYS;
    rec_replace(&latest, tmp, n);
    ++generation;
    mutex_unlock(&lock);
    return n;
}
static long ctrl_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    void __user *p = (void __user *)arg;
    struct rec_stats stats;
    struct rec_clear req;
    long ret;
    switch (cmd) {
    case REC_GET_STATS:
        if (!(f->f_mode & FMODE_READ))
            return -EBADF;
        memset(&stats, 0, sizeof(stats));
        if (mutex_lock_interruptible(&lock))
            return -ERESTARTSYS;
        stats.generation = generation;
        stats.version = REC_ABI_VERSION;
        stats.len = latest.len;
        stats.capacity = REC_CAP;
        mutex_unlock(&lock);
        return copy_to_user(p, &stats, sizeof(stats)) ? -EFAULT : 0;
    case REC_CLEAR:
        if (!(f->f_mode & FMODE_WRITE))
            return -EBADF;
        if (copy_from_user(&req, p, sizeof(req)))
            return -EFAULT;
        if (req.version != REC_ABI_VERSION || req.reserved)
            return -EINVAL;
        if (mutex_lock_interruptible(&lock))
            return -ERESTARTSYS;
        if (req.expected_generation != generation) {
            ret = -EAGAIN;
        } else {
            memset(&latest, 0, sizeof(latest));
            ++generation;
            ret = 0;
        }
        mutex_unlock(&lock);
        return ret;
    default:
        return -ENOTTY;
    }
}
static const struct file_operations ctrl_fops = {
    .owner = THIS_MODULE,
    .open = ctrl_open,
    .release = ctrl_release,
    .read = ctrl_read,
    .write = ctrl_write,
    .unlocked_ioctl = ctrl_ioctl,
#ifdef CONFIG_COMPAT
    .compat_ioctl = compat_ptr_ioctl,
#endif
};
static struct miscdevice ctrl_dev = {
    .minor = MISC_DYNAMIC_MINOR,
    .name = "labctrl",
    .fops = &ctrl_fops,
    .mode = 0600,
};
static int __init ctrl_init(void)
{
    return misc_register(&ctrl_dev);
}
static void __exit ctrl_exit(void)
{
    misc_deregister(&ctrl_dev);
}
module_init(ctrl_init);
module_exit(ctrl_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM fixed-layout ioctl teaching ABI");
```

## 15 · 32-bit userspace on a 64-bit kernel

A 64-bit kernel can support 32-bit applications when architecture, configuration, loader and libraries allow it. The compat path must account for pointer representation and structure layout. With matching pointer-based commands and identical fixed layout, compat_ptr_ioctl can forward to the native handler; it is inappropriate for a scalar argument whose bits are not a pointer. Verify layout with a 32-bit build and run the actual binary on CONFIG_COMPAT where available; native success is not compat evidence.

```flow
32-bit client | Matching struct layout; compat syscall.
Compat callback | Convert pointer representation.
Native handler | Exact request and 24/16-byte layout.
Usercopy / lock | Validate and mutate or observe state.
Return | Zero or errno; verify actual compat runtime.
```

## 16 · Compile-time structure verification

Use _Static_assert and offsetof to check the promised offsets, sizes and command direction/size. The program prints sizeof pointer and long, plus request numbers, for the actual build ABI. On conventional x86-64 the planned structures are 24 and 16 bytes, but the toolchain is the authority. A failing assertion means investigate the ABI; don't simply adjust the expected values without design review. Record cross-compiler and native toolchain identity.

```c
/* Compile natively, and separately with a real 32-bit SDK if available. */
#include <stddef.h>
#include <stdio.h>
#include "rec_uapi.h"

_Static_assert(sizeof(struct rec_stats) == 24, "stats ABI");
_Static_assert(sizeof(struct rec_clear) == 16, "clear ABI");
_Static_assert(offsetof(struct rec_stats, generation) == 0, "generation");
_Static_assert(offsetof(struct rec_stats, version) == 8, "version");
_Static_assert(offsetof(struct rec_stats, len) == 12, "len");
_Static_assert(offsetof(struct rec_stats, capacity) == 16, "capacity");
_Static_assert(offsetof(struct rec_stats, reserved) == 20, "reserved");
_Static_assert(offsetof(struct rec_clear, version) == 8, "clear version");
_Static_assert(offsetof(struct rec_clear, reserved) == 12, "clear reserved");
_Static_assert(_IOC_SIZE(REC_GET_STATS) == 24, "encoding");
_Static_assert(_IOC_SIZE(REC_CLEAR) == 16, "encoding");
_Static_assert(_IOC_DIR(REC_GET_STATS) == _IOC_READ, "output");
_Static_assert(_IOC_DIR(REC_CLEAR) == _IOC_WRITE, "input");

int main(void)
{
    printf("stats=%zu clear=%zu pointer=%zu long=%zu\n",
           sizeof(struct rec_stats), sizeof(struct rec_clear),
           sizeof(void *), sizeof(long));
    printf("GET type=%u nr=%u size=%u dir=%u cmd=0x%lx\n",
           (unsigned)_IOC_TYPE(REC_GET_STATS),
           (unsigned)_IOC_NR(REC_GET_STATS),
           (unsigned)_IOC_SIZE(REC_GET_STATS),
           (unsigned)_IOC_DIR(REC_GET_STATS),
           (unsigned long)REC_GET_STATS);
    puts("PASS: native UAPI layout");
}
```

```bash
make check client
file layout ctrl_client
# Dự kiến PASS: native UAPI layout
# Nếu SDK và libc 32-bit đã được cài:
cc -m32 -std=c11 -Wall -Wextra -Werror layout.c -o layout32
file layout32
./layout32
```

## 17 · Building and verifying in a guest

make check exercises userspace layout and the client target compiles without opening hardware. The module target uses target Kbuild. In a disposable guest confirm release, build tree and .ko metadata, then verify the matching lab node and registration before the client. Keep compile-only, native guest execution and compat runtime results separate. Use ordinary unload only after closing clients and save actual results.

```makefile
obj-m += control.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: module client check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: ctrl_client
ctrl_client: client.c rec_uapi.h
	$(HOSTCC) $(UCFLAGS) $< -o $@
layout: layout.c rec_uapi.h
	$(HOSTCC) $(UCFLAGS) $< -o $@
check: layout
	./layout
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f ctrl_client layout
```

```bash
make check client
# Chỉ guest VM riêng, headers tương ứng
make module
modinfo ./control.ko
sudo insmod ./control.ko
cat /sys/class/misc/labctrl/dev
ls -l /dev/labctrl
sudo timeout 10s ./ctrl_client
sudo rmmod control
```

## 18 · Client tests for valid, invalid and boundary commands

The client checks initial version, capacity, reserved bytes and length; writes ABCD and verifies generation progression. CLEAR with an old generation yields EAGAIN, invalid version/reserved yields EINVAL, inappropriate read-only clear yields EBADF, unknown or wrong encoded-size requests yield ENOTTY. A protected user buffer checks EFAULT. Verify that rejected clear leaves the record unchanged; success must be evidenced by metadata/readback rather than return code alone.

```c
/* Runtime test only in a dedicated guest with the labctrl module. */
#define _DEFAULT_SOURCE
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <unistd.h>
#include "rec_uapi.h"

int main(void)
{
    int fd = open("/dev/labctrl", O_RDWR);
    assert(fd >= 0);
    struct rec_stats a, b;
    assert(ioctl(fd, REC_GET_STATS, &a) == 0);
    assert(a.version == REC_ABI_VERSION && a.capacity == 64 &&
           a.reserved == 0 && a.len <= a.capacity);
    assert(write(fd, "ABCD", 4) == 4);
    assert(ioctl(fd, REC_GET_STATS, &b) == 0);
    assert(b.generation == a.generation + 1 && b.len == 4);
    struct rec_clear req = {a.generation, REC_ABI_VERSION, 0};
    assert(ioctl(fd, REC_CLEAR, &req) == -1 && errno == EAGAIN);
    req.expected_generation = b.generation;
    req.version = 2;
    assert(ioctl(fd, REC_CLEAR, &req) == -1 && errno == EINVAL);
    req.version = REC_ABI_VERSION;
    req.reserved = 1;
    assert(ioctl(fd, REC_CLEAR, &req) == -1 && errno == EINVAL);
    req.reserved = 0;
    int ro = open("/dev/labctrl", O_RDONLY);
    assert(ro >= 0);
    assert(ioctl(ro, REC_CLEAR, &req) == -1 && errno == EBADF);
    assert(ioctl(fd, _IO(REC_IOC_MAGIC, 99), 0UL) == -1 &&
           errno == ENOTTY);
    assert(ioctl(fd, _IOR(REC_IOC_MAGIC, 0, __u32), &a) == -1 &&
           errno == ENOTTY);
    long pg = sysconf(_SC_PAGESIZE);
    assert(pg > 0);
    void *bad = mmap(NULL, (size_t)pg, PROT_NONE,
                     MAP_PRIVATE|MAP_ANONYMOUS, -1, 0);
    assert(bad != MAP_FAILED);
    assert(ioctl(fd, REC_CLEAR, bad) == -1 && errno == EFAULT);
    assert(ioctl(fd, REC_GET_STATS, bad) == -1 && errno == EFAULT);
    assert(munmap(bad, (size_t)pg) == 0);
    assert(ioctl(fd, REC_GET_STATS, &a) == 0);
    assert(a.generation == b.generation && a.len == 4);
    assert(ioctl(fd, REC_CLEAR, &req) == 0);
    assert(ioctl(fd, REC_GET_STATS, &a) == 0);
    assert(a.generation == b.generation + 1 && a.len == 0);
    char snapshot[4];
    assert(read(ro, snapshot, 4) == 4 && snapshot[0] == 'A');
    assert(close(ro) == 0 && close(fd) == 0);
    puts("PASS: ioctl layout, stale/version/permission/fault and clear");
}
```

## 19 · Interpreting traces and common failures

strace may print custom ioctl values as hex or decode fields depending on its version; it does not know every private header. Follow the actual fd from open and compare request extraction against the header compiled into the client. ENOTTY may mean wrong node, incompatible request number or unavailable compat dispatcher, not a generic hardware failure. Record actual sizeof/offsets, magic/nr/direction/size and failure errno, then isolate one difference.

```bash
# Trong guest, module đúng và client đã build
sudo strace -f -e trace=openat,ioctl,write,read,close -o /tmp/labctrl.trace timeout 10s ./ctrl_client
```

## 20 · When should ioctl be avoided?

Use read/write for byte streams and records; use sysfs for a small documented text attribute; netlink suits some structured networking/configuration relationships; an established subsystem already provides conventional APIs. ioctl is useful for fd-scoped operations with a defined binary contract but commands become long-term maintenance obligations. Avoid hiding control markers in arbitrary binary payload and avoid proliferating private ioctls when a standard ABI exists.

## 21 · Real hardware, side effects and access permissions

A real ADC configuration may require stopping capture, managing clocks and power, settling analog conditions or handling bus errors. Failure halfway through a hardware transaction need not roll back the device like a RAM assignment. Define the commit point, permission policy and recovery/readback strategy, including unknown hardware state after failure. Validate units against authoritative specifications, use subsystem interfaces, and avoid extrapolating the lab into undocumented register access.

## 22 · Debugging a 32-bit app after a 64-bit kernel upgrade

Suppose a native client succeeds and an older 32-bit binary returns ENOTTY. Possible causes include native long in its header, divergent padding/request size, missing compat callback or an incorrect node. First record file architecture, target kernel configuration and node identity, then compare layout probes and encoded requests. Reproduce with native and compat clients separately. Fix the actual ABI discrepancy; changing every unknown command to accepted would obscure the problem.

## 23 · Debugging a stale clear of a valid record

A sees generation 12; B replaces the record with generation 13; A clears and B loses data. Even if all locks and permissions worked, the operation violated the client's intent. Use two descriptions in deterministic order, not random stress. A conditional clear against 12 must fail EAGAIN, preserving B's record. Check generation and readback. This is a protocol-level race, distinguish it from an unsynchronized memory access.

## 24 · Engineering mindset

Review an AI claim that _IOR means the driver reads user memory, long is portable, or a version field makes resizing safe. Derive counterexamples using copy direction, native and compat offsets, and exact request values. Predict side effects on stale clear and copy faults before testing. Read the kernel ioctl design and compat source. Require explicit assumptions and independent tests rather than a confident answer or a successful compile.

## 25 · Six-session study and evidence plan

Write a decision comparing data/control interfaces, then calculate layouts for a good and bad struct. Walk through permissions, copy, validation and commit for each command. Run layout/client compilation and optional guest tests. Construct a deterministic stale-clear counterexample, and if compatible tools exist run an actual 32-bit client on the 64-bit guest. Draft a V2 command that preserves old binary behavior. List each unverified environment in the evidence report.

## 26 · Summary and further reading

A stable ioctl is more than an integer and a switch: it is a direction, layout, permission, error and side-effect contract. Version, reserved fields and exact request matching remain explicit. Conditional generation checks remove the demonstrated logical race; they do not make all driver operations transactional. Consult Linux ioctl design, userspace ABI and compat documentation and target kernel source. T14 introduces wait queues and streaming semantics.
