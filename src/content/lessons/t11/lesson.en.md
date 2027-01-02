## 01 · How C applications communicate with devices

An embedded Linux application may collect temperature samples, send UART commands or control an LED. Each peripheral has its own registers, electrical limits and access rules. User code cannot treat a physical register address as an ordinary C pointer. The MMU and CPU privilege model separate applications from hardware access; a driver mediates this boundary and coordinates multiple clients.

A driver manages a physical device or logical resource and exposes an interface with documented semantics. This chapter builds a character device backed by 256 bytes of RAM. It deliberately avoids hardware access so that registration, file operations, ownership and errors can be studied independently.

## 02 · Driver, kernel module and subsystem

A module is a loadable unit of kernel code, normally a relocatable ELF .ko containing symbols, relocations and metadata. Drivers may also be built into the kernel. A driver implements behavior of a device type, while a subsystem supplies shared policy and APIs such as I2C, SPI, GPIO, TTY and input. The driver can bind multiple device instances with separate state and lifetime. Decide whether an existing subsystem already defines the interface before inventing a new character-device ABI.

## 03 · User space, kernel space and system calls

Both kernel and application instructions execute on the CPU, but with different privilege and address translation. ARMv8-A commonly runs ordinary user code at EL0 and the kernel at EL1; on x86 the ring model is different. A syscall enters the kernel using the architecture ABI. A privilege transition is not necessarily a scheduler context switch. The current task may sleep and be rescheduled later during a blocking operation. Kernel code uses kernel APIs such as pr_info and kmalloc, not libc printf or malloc.

```flow
User application | Allocate a user buffer and call read.
libc / syscall ABI | Marshal syscall number and arguments.
Kernel entry | Change privilege; verify fd and access.
VFS / callback | Resolve struct file and enforce device contract.
User return | Copy bytes safely and report count or error.
```

## 04 · Character, block and network devices

Character devices may deliver streams, commands or events; a read is not restricted to one character. /dev/null discards writes and returns EOF; /dev/zero provides zero bytes. A block device such as eMMC exposes block storage through the block subsystem, request queues and sector-based I/O. Regular files live above a filesystem and page cache. Network interfaces are generally accessed through sockets and the networking stack, not by opening a corresponding /dev node. Choose based on semantics rather than physical bus type.

## 05 · VFS and the limits of everything is a file

VFS supplies common file abstractions so read(fd, buf, n) can dispatch to a regular file, pipe or device. Each has its own operations and contracts. In ls -l, c indicates a character special file and b a block special file; the two device numbers replace the regular file size field. The node stores identification, not the backing bytes. A stale or manually created node need not resolve to an active driver. Compare ls -l with the matching kernel registration and sysfs identity.

```bash
ls -l /dev/null /dev/zero
stat /dev/null
cat /proc/devices
ls -l /proc/self/fd
```

## 06 · Major, minor and dev_t

The dev_t value identifies a device number. The major commonly identifies a registered range and the minor an instance or channel within it. Neither is inherently a pin, IRQ or physical address. Allocate a range dynamically with alloc_chrdev_region; it returns 0 or a negative errno and writes the selected dev_t to the output argument. Use MAJOR/MINOR/MKDEV in kernel code and major/minor from sys/sysmacros.h for a userspace stat st_rdev. Do not assume bit layout or a fixed major across boots.

```c
/* Chỉ minh họa toán học, không cấp phát thực sự. */
dev_t ex = MKDEV(240, 3);
unsigned int maj = MAJOR(ex); /* 240 */
unsigned int min = MINOR(ex); /* 3 */
```

```c
dev_t devno;
int ret = alloc_chrdev_region(&devno, 0, 1, "vchar");
if (ret < 0)
    return ret;
/* ... */
unregister_chrdev_region(devno, 1);
```

## 07 · Four objects: dev_t, cdev, class and device

The reserved region prevents number collisions. cdev_init associates a cdev with its operations while cdev_add makes the mapping live; cdev_del prevents new opens through that mapping without destroying existing open descriptions. class_create and device_create expose device-model objects and identity separately. This sample publishes the cdev last, after initializing all state; a node may appear before the mapping is usable. Clients wait for successful initialization. Different publish orders require an explicit unwind and lifetime design.

```flow
dev_t region | Reserve a range without collisions.
struct cdev | Initialize operations; publish mapping.
class / device | Expose device model and dev_t via sysfs.
devtmpfs / udev | Manage node creation and permissions.
Application | Open a node with matching dev_t.
```

## 08 · The file_operations callback interface

A static const operations table connects VFS to the implementation. open checks policy and attaches per-open state; release runs when the last reference to the file description is dropped, not for every numeric fd close. read and write receive a user pointer, requested size and position pointer, and return a signed byte count or negative errno. nonseekable_open prevents unsupported seek and positional operations. .owner permits the core to keep module code alive; it is neither a data lock nor a guarantee of hardware survival after detach.

```c
static const struct file_operations vchar_fops = {
    .owner   = THIS_MODULE,
    .open    = vchar_open,
    .release = vchar_release,
    .read    = vchar_read,
    .write   = vchar_write,
};
```

## 09 · Inode, struct file, fd and private_data

Think of a pathname as a catalog name, inode as the shared object identity, struct file as an individual borrowing session, and fd as a table index. An inode for a character device stores i_rdev and can cache i_cdev. struct file contains f_op, status flags, position and private_data. dup shares the same description; a separate open creates another with its own offset. container_of recovers the enclosing object only when the member actually belongs to a live instance. Both sessions can point at the same RAM.

```flow
open A | Description A, offset zero and device private_data.
dup A | Another fd shares description A and flags/offset.
open B | Description B has its own position.
Shared device | Both descriptions use shared bytes and len under mutex.
Release | Last description reference ends the session.
```

```c
struct vchar_dev *d =
    container_of(inode->i_cdev, struct vchar_dev, cdev);
file->private_data = d;
```

## 10 · Tracing open through Linux

For Linux 6.12 follow fs/char_dev.c and VFS path lookup. A character special inode begins with default character operations. chrdev_open resolves the registered cdev from i_rdev or its cache, obtains references and replaces the file operations with the driver's fops. It invokes vchar_open before returning an fd. Subsequent calls dispatch through the installed operations without resolving the original path again. A removed pathname therefore does not revoke a held fd; missing cdev mapping, node or permissions are different failure layers.

```flow
open / openat | Enter kernel, resolve path and mode.
Character special inode | i_rdev leads to default character operations.
chrdev_open | Find cdev, or fail when no mapping.
replace_fops | Retain reference and install actual operations.
vchar_open | Validate flags, set private_data and count open.
User return | Descriptor or errno.
```

## 11 · Tracing read and write

A syscall resolves the existing fd to a struct file, checks mode and generic constraints, then dispatches through read/write or the relevant iterator operation. The classic callbacks use ssize_t for signed results, size_t for the requested count and loff_t for position. Validate the signed offset before arithmetic or conversion. A five-byte request is an upper bound, not a promise of five accepted bytes. Binary payloads can include zero, so strlen and sizeof(pointer) are incorrect measures of requested data. Libc converts negative syscall errors to -1 and errno.

```flow
Request | count is maximum bytes requested.
VFS lookup | Resolve open struct file and operation.
vchar_write | Acquire mutex, calculate space.
copy_from_user | Stage prefix, possible partial fault.
Commit | Store successful prefix and update len/pos.
Return | Actual progress, zero or error.
```

## 12 · User copy, faults and residual counts

__user marks a pointer in user address space for review tools such as sparse. Pages may be unmapped, inaccessible or fault during access; access_ok is not a promise that all bytes can be copied. In normal process context use uaccess helpers, not ordinary memcpy on untrusted user pointers. copy_from_user and copy_to_user return bytes NOT copied; zero means complete. With n=10 and residual=3, seven bytes progressed. The RAM sample commits only the successfully copied prefix, and returns -EFAULT if no positive request progresses. Usercopy may sleep, so never hold a spinlock across it.

```c
/* SAI, buf đến từ user space và count không được validate. */
memcpy(kernel_buf, buf, count);
```

```c
unsigned long not_copied = copy_from_user(tmp, buf, n);
size_t copied = n - not_copied;
if (!copied)
    return -EFAULT;
```

```formula
Bytes copied :: done = n − remain = 10 − 3 = 7 :: Residual counts uncopied bytes, not errno.
```

## 13 · Designing the vchar ABI before implementing it

The sample defines shared capacity 256, initially valid length zero, with a new description starting at position zero. Read at p<len copies at most min(count,len-p), advances by bytes actually copied, and returns EOF at end for a positive request. A zero-length operation does nothing. Write at p<256 copies up to remaining capacity, updates length by max(old length,p+written), and returns ENOSPC for positive writes at capacity. Opening again does not truncate: writing X over ABCD yields XBCD. This finite RAM policy is not a stream or ordinary file contract.

```formula
Read with valid offset :: n = min(count, len − p) :: Calculate only when p < len; a positive read at end is EOF.
Write with space :: n = min(count, 256 − p) :: Calculate only when p < 256; a positive write at capacity returns ENOSPC.
Length after progress :: len_new = max(len, p + written) :: p is the pre-write position; advance by actual copied bytes.
```

## 14 · Module init/exit, ownership and publication order

Initialize locks, counters and storage before registering callbacks. Acquire region, class, device then cdev; each failure releases only successfully acquired resources in reverse dependency order. Integer-return APIs report negative errno, while class_create/device_create may return ERR_PTR; test IS_ERR and extract PTR_ERR. A failed init must unwind itself, not rely on module_exit. If cdev_init prepared a kobject but cdev_add failed, drop the initialized reference appropriately. Avoid fallible initialization after publication unless you can safely revoke and drain all activity.

```flow
Initialize | Locks, RAM, counter before publication.
Reserve region | Allocate number range or return error.
Create class | Test error pointer; unwind region on failure.
Create device | Publish sysfs identity; unwind class/region on error.
Publish cdev | Add mapping last.
Exit | Reverse registration order and release resources.
```

## 15 · sysfs, /dev, devtmpfs, udev and permissions

device_create publishes a struct device with dev_t and uevent information. devtmpfs may create nodes automatically and udev or mdev may apply naming and ownership policy; a minimal BusyBox image may behave differently. Investigate /proc/devices, /sys/class/vchar/vchar/dev, /sys/dev/char/M:m and ls -l /dev/vchar. Compare the actual numbers, never assume a fixed major. ENOENT points to lookup/node issues; EACCES suggests mode, identity, ACL or LSM policy. Do not loosen permissions indiscriminately.

```bash
pair=$(cat /sys/class/vchar/vchar/dev) || exit 1
printf 'actual device=%s\n' "$pair"
if [ ! -e /dev/vchar ] && [ ! -L /dev/vchar ]; then
    sudo mknod -m 600 /dev/vchar c "${pair%:*}" "${pair#*:}"
    ls -l /dev/vchar
fi
```

## 16 · Complete implementation: vchar_ram.h and vchar.c

The shared RAM header implements bounds and prefix storage over an internal array. It can compile on the host for policy checks without Linux-specific callback code. The kernel module uses a mutex for bytes and valid length, stages writes to avoid committing uninitialized data, and uses file private_data for state lookup. Study the code with an ownership table: region, class, device, cdev and open descriptions. The example targets Linux 6.12; class_create takes one argument on modern kernels (6.4+). Internal kernel interfaces are version-sensitive. Build against the target headers.

```c
/* SPDX-License-Identifier: GPL-2.0 */
#ifndef VCHAR_RAM_H
#define VCHAR_RAM_H

#ifdef __KERNEL__
#include <linux/types.h>
#include <linux/string.h>
#else
#include <stddef.h>
#include <string.h>
#endif

#define VCHAR_CAP 256U
struct vchar_ram {
    unsigned char bytes[VCHAR_CAP];
    size_t len;
};

/* Pure buffer policy; caller validates signed offsets and serializes access. */
static inline size_t vchar_space(size_t pos, size_t count)
{
    if (pos >= VCHAR_CAP)
        return 0;
    return count < VCHAR_CAP - pos ? count : VCHAR_CAP - pos;
}

/* src contains the bytes successfully copied from user space, not the request. */
static inline size_t vchar_store(struct vchar_ram *ram, size_t pos,
                                  const unsigned char *src, size_t count)
{
    size_t n = vchar_space(pos, count);

    if (!n)
        return 0;
    if (pos > ram->len)
        memset(ram->bytes + ram->len, 0, pos - ram->len);
    memcpy(ram->bytes + pos, src, n);
    if (pos + n > ram->len)
        ram->len = pos + n;
    return n;
}
#endif
```

```c
// SPDX-License-Identifier: GPL-2.0
/* Teaching driver for Linux 6.12 API; load only in a disposable Linux VM. */
#include <linux/module.h>
#include <linux/init.h>
#include <linux/fs.h>
#include <linux/cdev.h>
#include <linux/device.h>
#include <linux/mutex.h>
#include <linux/atomic.h>
#include <linux/uaccess.h>
#include <linux/err.h>
#include <linux/kobject.h>
#include <linux/kernel.h>
#include "vchar_ram.h"

#define VCHAR_NAME "vchar"

struct vchar_dev {
    struct cdev cdev;
    struct mutex lock;
    struct vchar_ram ram;
    atomic_t opens;
};

static struct vchar_dev vdev;
static dev_t devno;
static struct class *vclass;
static int fail_step;
module_param(fail_step, int, 0444);
MODULE_PARM_DESC(fail_step, "Inject init failure after region(1), class(2), device(3)");

static int vchar_open(struct inode *inode, struct file *file)
{
    struct vchar_dev *d = container_of(inode->i_cdev, struct vchar_dev, cdev);
    int ret;

    if (file->f_flags & O_APPEND)
        return -EINVAL;  /* Explicitly unsupported by this teaching ABI. */
    ret = nonseekable_open(inode, file);
    if (ret)
        return ret;
    file->private_data = d;
    pr_info("vchar: open descriptions=%d\n", atomic_inc_return(&d->opens));
    return 0;
}

static int vchar_release(struct inode *inode, struct file *file)
{
    struct vchar_dev *d = file->private_data;

    (void)inode;
    pr_info("vchar: release descriptions=%d\n", atomic_dec_return(&d->opens));
    return 0;
}

static ssize_t vchar_read(struct file *file, char __user *buf,
                          size_t count, loff_t *ppos)
{
    struct vchar_dev *d = file->private_data;
    ssize_t ret;

    if (mutex_lock_interruptible(&d->lock))
        return -ERESTARTSYS;
    /* Bounds, EOF, partial user copy and advancing *ppos are handled here. */
    ret = simple_read_from_buffer(buf, count, ppos, d->ram.bytes, d->ram.len);
    mutex_unlock(&d->lock);
    return ret;
}

static ssize_t vchar_write(struct file *file, const char __user *buf,
                           size_t count, loff_t *ppos)
{
    struct vchar_dev *d = file->private_data;
    unsigned char tmp[VCHAR_CAP];
    size_t n, copied;
    ssize_t ret;

    if (!count)
        return 0;
    if (file->f_flags & O_APPEND)
        return -EINVAL;
    if (mutex_lock_interruptible(&d->lock))
        return -ERESTARTSYS;

    if (*ppos < 0) {
        ret = -EINVAL;
        goto out;
    }
    if (*ppos >= VCHAR_CAP) {
        ret = -ENOSPC;
        goto out;
    }
    n = vchar_space((size_t)*ppos, count);
    /* copy_from_user returns the number of bytes NOT copied. */
    copied = n - copy_from_user(tmp, buf, n);
    if (!copied) {
        ret = -EFAULT;
        goto out;
    }
    /* Commit only the copied prefix; failed copy must not zero old RAM. */
    ret = vchar_store(&d->ram, (size_t)*ppos, tmp, copied);
    *ppos += ret;
out:
    mutex_unlock(&d->lock);
    return ret;
}

static const struct file_operations vchar_fops = {
    .owner   = THIS_MODULE,
    .open    = vchar_open,
    .release = vchar_release,
    .read    = vchar_read,
    .write   = vchar_write,
    /* nonseekable_open disables lseek, pread and pwrite. */
};

static int __init vchar_init(void)
{
    struct device *device;
    int ret;

    if (fail_step < 0 || fail_step > 3)
        return -EINVAL;
    mutex_init(&vdev.lock);
    atomic_set(&vdev.opens, 0);
    memset(&vdev.ram, 0, sizeof(vdev.ram));

    ret = alloc_chrdev_region(&devno, 0, 1, VCHAR_NAME);
    if (ret)
        return ret;
    if (fail_step == 1) {
        ret = -EIO;
        goto err_region;
    }

    vclass = class_create(VCHAR_NAME); /* Linux >= 6.4 */
    if (IS_ERR(vclass)) {
        ret = PTR_ERR(vclass);
        goto err_region;
    }
    if (fail_step == 2) {
        ret = -EIO;
        goto err_class;
    }

    device = device_create(vclass, NULL, devno, NULL, VCHAR_NAME);
    if (IS_ERR(device)) {
        ret = PTR_ERR(device);
        goto err_class;
    }
    if (fail_step == 3) {
        ret = -EIO;
        goto err_device;
    }

    /* Publish dispatch LAST: no fallible setup after cdev_add.
     * A node may briefly be visible before open can succeed.
     */
    cdev_init(&vdev.cdev, &vchar_fops);
    vdev.cdev.owner = THIS_MODULE;
    ret = cdev_add(&vdev.cdev, devno, 1);
    if (ret) {
        kobject_put(&vdev.cdev.kobj); /* init happened; add did not */
        goto err_device;
    }
    pr_info("vchar: ready %u:%u, capacity=%u\n",
            MAJOR(devno), MINOR(devno), VCHAR_CAP);
    return 0;

err_device:
    device_destroy(vclass, devno);
err_class:
    class_destroy(vclass);
err_region:
    unregister_chrdev_region(devno, 1);
    return ret;
}

static void __exit vchar_exit(void)
{
    /* .owner pins module while normal opens are held. Never force unload. */
    cdev_del(&vdev.cdev);
    device_destroy(vclass, devno);
    class_destroy(vclass);
    unregister_chrdev_region(devno, 1);
    pr_info("vchar: removed\n");
}

module_init(vchar_init);
module_exit(vchar_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("Embedded Linux Mastery: bounded RAM character device");
```

## 17 · Understanding open and release parameter by parameter

chrdev_open resolves the cdev and the callback retrieves its enclosing device from inode->i_cdev. Open rejects unsupported flags before changing state, calls nonseekable_open and attaches the device to private_data. The open counter counts descriptions awaiting release, not fd integers. dup does not invoke open again. The atomic counter prevents lost counter updates but cannot substitute for the mutex or object references. Release decrements once on final description reference. Logging order on parallel CPUs is not an ordering proof.

```c
static int vchar_open(struct inode *inode, struct file *file);
static int vchar_release(struct inode *inode, struct file *file);
```

## 18 · Understanding read, write and file position

The read callback obtains the device through private_data and holds the interruptible mutex while the helper clamps count to valid bytes and performs uaccess. It updates offset by actual bytes copied. A signal may interrupt acquisition; the kernel may restart or expose EINTR according to circumstances. Write validates count, flags and signed position, stages at most available capacity, commits copied bytes, and updates length under the lock. Every successful lock acquisition has an unlock path. Shared-description offset behavior under concurrent calls requires a separate review; a data mutex alone is not a blanket guarantee.

## 19 · Building with the matching kernel: Kbuild and toolchain

Do not compile a module using the same command used for a standalone C program. Kbuild selects the configured headers, generated files, flags, architecture, modpost and symbol metadata. obj-m chooses the external module. The host model and userspace client have separate build targets. Use a disposable VM with a known matching kernel build tree, record uname -r and uname -m, and inspect the resulting .ko with modinfo. On a cross-build, use the target build tree and compiler, not the host uname automatically.

```makefile
# Linux >= 6.4, target header tree chosen explicitly.
obj-m += vchar.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2

.PHONY: all module client check clean
all: module client
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: vchar_test
vchar_test: test.c vchar_ram.h
	$(HOSTCC) $(UCFLAGS) test.c -o $@
vchar_model: model_test.c vchar_ram.h
	$(HOSTCC) $(UCFLAGS) model_test.c -o $@
check: vchar_model
	./vchar_model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f vchar_test vchar_model
```

```bash
uname -r
uname -m
test -d "/lib/modules/$(uname -r)/build" || echo "Thiếu build tree"
make check client      # không cần headers/root
make                   # chỉ guest có headers
file vchar.ko vchar_test
modinfo vchar.ko
```

## 20 · Loading and inspecting the driver in a guest

Use a snapshot-capable, disposable Linux guest, not the web terminal or a production board. The expected observations after a successful load are a registered region, sysfs device number, and a matching character node if devtmpfs/manager is configured. Inspect the log before using a node. A fresh RAM instance starts empty; writing a text example then reopening for reading starts at offset zero. cat should finish after a positive read and EOF. Record actual output and normal cleanup; host-model results alone do not establish that the module loaded.

```bash
sudo insmod ./vchar.ko
lsmod | grep -w vchar
grep -w vchar /proc/devices
cat /sys/class/vchar/vchar/dev
ls -l /dev/vchar
sudo dmesg | grep 'vchar:' | tail -12
```

```bash
printf 'Hello Embedded Linux\n' | sudo tee /dev/vchar
sudo cat /dev/vchar
sudo dmesg | grep 'vchar:' | tail -12
sudo rmmod vchar
```

## 21 · A userspace client that verifies the complete ABI

A text echo/cat demo exercises only one path. The C client checks binary bytes including NUL, short transfers, EOF, independent opens, dup, seek rejection, append rejection, capacity and cleanup. It validates node identity using the sysfs device number and stat/fstat before using the lab endpoint. Run only against the intended guest fixture with no competing client. Unexpected partial I/O fails the deterministic test; production applications should account for partial transfers, signals and their own timeout policy. Keep expected and observed results separate.

```c
/* Run only against the teaching /dev/vchar in a disposable guest.
 * Start with a fresh module, no other processes accessing it.
 */
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/sysmacros.h>
#include <unistd.h>
#include "vchar_ram.h"

#define PATH "/dev/vchar"

static void die(const char *what)
{
    perror(what);
    exit(EXIT_FAILURE);
}
static void check(int condition, const char *what)
{
    if (!condition) {
        fprintf(stderr, "FAIL: %s\n", what);
        exit(EXIT_FAILURE);
    }
}
static dev_t verify_node(void)
{
    unsigned int maj, min;
    struct stat st;
    FILE *attr = fopen("/sys/class/vchar/vchar/dev", "r");

    if (!attr) die("open sysfs dev");
    check(fscanf(attr, "%u:%u", &maj, &min) == 2, "parse actual device number");
    if (fclose(attr) < 0) die("close sysfs dev");
    if (stat(PATH, &st) < 0) die("stat " PATH);
    check(S_ISCHR(st.st_mode) && major(st.st_rdev) == maj &&
          minor(st.st_rdev) == min, "node must match the teaching module");
    return st.st_rdev;
}
static int open_dev(int flags)
{
    dev_t expected = verify_node();
    int fd = open(PATH, flags);
    struct stat st;

    if (fd < 0) die("open " PATH);
    if (fstat(fd, &st) < 0) die("fstat");
    check(S_ISCHR(st.st_mode) && st.st_rdev == expected, "opened wrong node");
    return fd;
}
static void close_dev(int fd)
{
    if (close(fd) < 0) die("close");
}

int main(int argc, char **argv)
{
    unsigned char b[4], blob[VCHAR_CAP + 1], out[VCHAR_CAP];
    const unsigned char packet[] = {0x41, 0x00, 0x42, 0x43};
    int fd, a, same, other;
    size_t i;

    if (argc == 2 && strcmp(argv[1], "--hold") == 0) {
        fd = open_dev(O_RDONLY);
        puts("fd held; press Enter to close");
        (void)getchar();
        close_dev(fd);
        return 0;
    }
    if (argc != 1) {
        fprintf(stderr, "usage: %s [--hold]\n", argv[0]);
        return 2;
    }

    fd = open_dev(O_RDWR);
    check(read(fd, b, 1) == 0, "fresh buffer empty (reload first)");
    check(write(fd, packet, sizeof packet) == (ssize_t)sizeof packet,
          "binary packet write");
    check(read(fd, b, sizeof b) == 0, "same fd already at EOF");
    close_dev(fd);

    a = open_dev(O_RDONLY);
    same = dup(a);
    if (same < 0) die("dup");
    other = open_dev(O_RDONLY);
    check(read(a, b, 1) == 1 && b[0] == 0x41, "first fd reads A");
    check(read(same, b, 1) == 1 && b[0] == 0, "dup shares offset, reads NUL");
    check(read(other, b, 1) == 1 && b[0] == 0x41, "new open starts at zero");
    check(read(a, b, sizeof b) == 2 && b[0] == 0x42 && b[1] == 0x43,
          "short read B,C");
    check(read(same, b, 1) == 0, "dup at EOF");
    errno = 0;
    check(lseek(a, 0, SEEK_SET) == -1 && errno == ESPIPE, "no seek");
    close_dev(same);
    close_dev(a);
    close_dev(other);
    puts("PASS: binary data, EOF, short read, dup, independent open, no seek");

    for (i = 0; i < sizeof blob; ++i)
        blob[i] = (unsigned char)(i & 0xff);
    fd = open_dev(O_WRONLY);
    check(write(fd, blob, sizeof blob) == VCHAR_CAP, "257-byte write is short");
    check(write(fd, blob, 0) == 0, "zero write at capacity");
    errno = 0;
    check(write(fd, blob, 1) == -1 && errno == ENOSPC, "full buffer ENOSPC");
    close_dev(fd);
    fd = open_dev(O_RDONLY);
    check(read(fd, out, sizeof out) == VCHAR_CAP, "read full capacity");
    check(memcmp(out, blob, VCHAR_CAP) == 0, "exact bytes preserved");
    check(read(fd, b, 1) == 0, "EOF after full read");
    close_dev(fd);
    puts("PASS: capacity, short write, zero write, ENOSPC, content");

    (void)verify_node();
    errno = 0;
    fd = open(PATH, O_WRONLY | O_APPEND);
    if (fd >= 0) close_dev(fd);
    check(fd == -1 && errno == EINVAL, "O_APPEND rejected");
    fd = open_dev(O_WRONLY);
    check(fcntl(fd, F_SETFL, O_APPEND) == 0, "set O_APPEND via fcntl");
    errno = 0;
    check(write(fd, blob, 1) == -1 && errno == EINVAL,
          "write rejects O_APPEND added after open");
    close_dev(fd);
    for (i = 0; i < 10; ++i) {
        fd = open_dev(O_RDONLY);
        close_dev(fd);
    }
    puts("PASS: append rejection and 10 open/close cycles");
    return 0;
}
```

```bash
sudo insmod ./vchar.ko
cat /sys/class/vchar/vchar/dev
ls -l /dev/vchar
sudo ./vchar_test
sudo dmesg | grep 'vchar:' | tail -20
sudo rmmod vchar
```

```bash
make check client
```

## 22 · Debugging by layers

First determine whether path lookup, registration or a callback fails. For ENOENT examine sysfs and node creation; for ENXIO compare dev_t registration and mapping; for EACCES investigate permissions without changing global policy. A live module without matching node is not proof of a read bug. If cat loops, inspect positive returns and offset advancement. If a client reads EOF after its own write, compare shared versus independent descriptions. Reproduce with the smallest input and record the first failing return value, not only a final log.

```bash
# Trong guest đã nạp đúng module và có data.
sudo strace -yy -e trace=openat,read,write,close cat /dev/vchar
sudo dmesg | grep 'vchar:' | tail -20
```

```bash
# Chỉ guest, module đang unloaded.
for step in 1 2 3; do
    if sudo insmod ./vchar.ko fail_step="$step"; then
        echo "unexpected success step=$step"
        sudo rmmod vchar
        break
    fi
    test ! -e /sys/class/vchar || { echo "class leaked"; break; }
    if grep -w vchar /proc/devices; then echo "region leaked"; break; fi
done
sudo dmesg | grep 'vchar:' | tail -20
```

## 23 · Concurrency, locks, waiting and lifetime

A syscall normally runs in process context where sleeping locks and uaccess can be allowed. Hard interrupt context cannot sleep. The RAM mutex protects both bytes and length, otherwise a reader might see new length with old bytes or a mixture of records. Holding it across usercopy simplifies this sample but may increase latency during page faults. A production stream may stage outside the lock and revalidate before commit. Wait queues, reference counting and asynchronous teardown are separate mechanisms; none is replaced by the lock.

## 24 · ioctl, mmap, interrupts and real hardware

Read/write are data paths; control operations may require a versioned ioctl with fixed layout, correct direction, exact command validation and documented error behavior. mmap can reduce copies in some designs, but requires mapping, permissions, synchronization and lifetime policy. Real peripherals need resource management, clocks, pinctrl, power and correct subsystem APIs. Interrupts and DMA introduce asynchronous ownership, ordering and coherency. The RAM sample intentionally has none of those. T13 implements control and T14 develops a FIFO; do not manufacture hardware results.

```flow
Application | Data/control according to ABI.
VFS / subsystem | Resolve fd and dispatch operations.
Driver state | Validate and manage resources and lifetime.
Controller | Use documented framework and resources.
Events / data | IRQ/DMA report progress; queue/wake appropriately.
Application | Observe count/readiness/error and verify.
```

## 25 · Practice and review like an engineer

Draw a single inode and two file descriptions A and C, with B=dup(A). Predict offsets and return values after writing ABCD and reading via B then C. Derive a 257-byte write and a subsequent ENOSPC. Read chrdev_open, cdev_add and replace_fops in the matching kernel source rather than memorizing a function name. Challenge an AI suggestion that residual means copied bytes or that publishing the cdev before mutex initialization is harmless. Verify each claim experimentally using the supplied model and optional guest.

## 26 · Ten-day study plan and mastery criteria

Days 1–2: map application, VFS, dev_t and node; days 3–4: trace descriptions and derive byte-copy results. Days 5–6: read the complete source, build model/client and inspect unwind. Days 7–8: if a guest is available, run node/ABI and held-fd tests and collect real logs. Days 9–10: compare concurrency and hardware interfaces, then explain the design without notes. Mastery requires an explicit contract and a reproducible test, not just successful insmod. Mark guest or hardware evidence pending when it has not been collected.
