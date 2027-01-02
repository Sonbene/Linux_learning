## 01 · sysfs: a bridge between kernel objects and userspace

Not every driver configuration requires a new ioctl. A bounded scalar threshold is a useful example of a small, documented attribute exposed as text. sysfs represents kernel objects and attributes rather than persistent disk contents; reads generate text, writes parse a request and update state. The sample threshold is RAM-only, from 0 through 100, with a strict grammar, explicit error behavior and synchronized publication. It illustrates ABI design without real peripheral side effects.

## 02 · Prerequisites

Review T11 VFS, T12 usercopy, T13 control interfaces and T15 object lifetime. Use Linux 6.12 sysfs/kernfs, kobject, driver model and ABI documentation. GPIO's old sysfs export interface is deprecated, but sysfs itself is a legitimate mechanism for suitable attributes. The host parser requires only ordinary C tools; actual attribute access uses the isolated guest with matching module build tree.

## 03 · Mental model: a file with generated contents

An ordinary ext4 file typically stores bytes; sysfs uses kernfs nodes to represent objects and attribute operations. Path lookup and permissions go through VFS/kernfs, read invokes show to generate a value, and write invokes store on input bytes. File identity and state lifetime depend on the associated object. A sysfs read is not direct access to a register, and a successful write need not mean durable storage.

```flow
User process | Open/read/write sysfs path.
VFS / kernfs | Lookup, permissions, active operations.
Attribute | Name, mode, callbacks and kobject.
show/store | Generate snapshot or parse candidate.
Driver state | Synchronized mutable state.
Return | Byte count or errno, not disk data.
```

## 04 · Kobject, kset and the device model

kobject supplies reference-managed object identity, name, parent and type. Higher-level objects such as struct device embed a kobject, and kset can group related objects and participate in uevents. The hierarchy is represented in sysfs. Prefer standard device attributes and subsystem mechanisms for real drivers; this standalone teaching module creates a private object below kernel_kobj. The attribute callbacks must remain valid while exposed.

## 05 · sysfs hierarchy and paths

/sys/devices represents the device hierarchy; /sys/bus and /sys/class expose related views and symlinks; /sys/module exposes module information and parameters. The sample creates /sys/kernel/elm_threshold with its own threshold attribute. The existence of an entry is not proof of an actual physical device. Discover the exact path and ownership in the running guest, and keep matching documentation for the private ABI.

## 06 · ABI design: one value with clear units

Prefer an ASCII value per file where appropriate, with unit, range and meaning documented. The sample threshold is a percentage-like integer 0..100, initial 50. show emits a canonical decimal plus newline. store accepts one to three ASCII digits and at most one trailing newline; reject signs, whitespace, embedded NUL and extra content. Leading zeros are accepted but readback is canonical. Invalid values preserve current state; do not interpret this RAM integer as an actual temperature or voltage.

## 07 · show: PAGE_SIZE and sysfs_emit

The regular sysfs show callback receives a PAGE_SIZE-sized buffer and returns the byte count produced. Use sysfs_emit (or sysfs_emit_at when needed) rather than an unbounded sprintf; PAGE_SIZE is not always 4096. Take the state lock to obtain a consistent scalar and emit its textual representation. At most four bytes are needed for 100 plus newline in this fixture. Distinguish the callback's generated content from the user's read chunks and file offsets.

```c
static ssize_t demo_show(struct kobject *obj,
                         struct kobj_attribute *attr, char *buf)
{
    unsigned value;
    mutex_lock(&lock);
    value = threshold;
    mutex_unlock(&lock);
    return sysfs_emit(buf, "%u\n", value);
}
```

## 08 · store: copied input is still untrusted

sysfs supplies a kernel buffer and count; it has already copied data from user space and terminates the buffer for convenience, but count is the contract. Embedded NUL can hide trailing bytes from strlen. Check the optional final newline, digit count, each ASCII byte and numeric range; parse into a local candidate. Do not use copy_from_user on this kernel buffer. Commit only after all validation and return count for successful store, otherwise negative errno.

```formula
Accumulate a digit :: v_new = 10 × v + digit :: Start at zero and validate ASCII digit before adding.
Three-digit maximum :: 999 = 9 × 100 + 9 × 10 + 9 :: No fixture arithmetic overflow; reject values greater than 100.
```

```flow
write(buffer,count) | Framework has already copied bytes.
Syntax | Optional newline and 1–3 ASCII digits.
Range | <=100 or ERANGE.
Candidate | Local, no mutation on failure.
Commit | Lock, assign, unlock.
Return | Count or negative errno.
```

## 09 · Why not blindly use atoi or sscanf?

atoi lacks a suitable failure indication and can accept a numeric prefix such as 12garbage. scanf-style conversions may accept whitespace, signs or partial input in ways that do not match the ABI. Kernel kstrtoint/kstrtouint can be appropriate for many documented attributes, but check their exact accepted grammar and bounds. Here the shared strict byte parser defines one consistent grammar for host and kernel and does not mutate output on failure.

## 10 · Atomicity and mutexes

Several processes may invoke show/store concurrently. Parse outside the lock; acquire the mutex for the commit of a valid candidate and snapshot for show. A single naturally aligned scalar does not replace a synchronization protocol for related state or hardware operations. Each valid individual store is serialized; a sequence across multiple attributes is not automatically a transaction. Define the observation point and avoid assuming the last command started is the last committed.

## 11 · Permissions and security: mode is not validation

Mode 0644 allows owner writes and broader reads subject to normal system policy. A permitted writer can still send malformed or out-of-range inputs, so callbacks must validate. Do not make attributes world-writable for convenience. Design least privilege for the actual service or administrator and distinguish VFS/LSM rejection from callback rejection. This guest attribute is deliberately restricted; parser tests need no elevated privilege and do not prove a permission policy.

## 12 · Kobject lifetime and sysfs removal

Initialize the kobject and attribute group before claiming init success. If sysfs_create_group fails, drop the kobject reference without leaving a partial registration. On normal exit remove the group, then kobject_put. Attribute removal uses kernfs active-operation protection; respect the API's lifetime requirements and drain callbacks before freeing state. A previously opened sysfs fd does not guarantee continuing valid callbacks after removal. Additional worker or hardware lifetimes require their own protocol.

```flow
Init | Create kobject and initial value.
Create group | Publish attribute and callbacks.
Operations | Active show/store, synchronized state.
Exit | Remove group and drain active use.
kobject_put | Release owned reference.
Removed | Path no longer resolves; no ongoing callback promise.
```

## 13 · Choosing between sysfs, ioctl, chardev, debugfs and configfs

sysfs fits concise, stable attributes with documented values; ioctl fits fd-scoped structured operations; character read/write can deliver records or streams; debugfs is for diagnostics and does not promise a stable production ABI; configfs represents userspace-created kernel objects. Use existing subsystem conventions where available. Avoid using sysfs as a binary stream, arbitrary log dump or multi-file transaction. Match the mechanism to lifecycle, compatibility and error semantics.

| Interface | Suitable for | Avoid |
|---|---|---|
| sysfs | Small stable text attributes | Large binary streams |
| ioctl | Structured fd-scoped operations | Unnecessary private commands |
| chardev | Data records and streams | Ambiguous embedded control |
| debugfs | Diagnostics | Stable application ABI |
| configfs | Userspace-created objects | General log stream |

## 14 · Hardware relationship: is a threshold a register?

The fixture only changes RAM. An ADC comparator threshold might require converting physical units to register codes using reference voltage, resolution and rounding; a bus operation can fail, or hardware may not apply the setting immediately. Define whether the attribute reports requested, cached or actual state and what failure means. Use the relevant subsystem and datasheet. A text value of 50 does not justify writing literal 50 to an unknown register.

## 15 · Shared parser: one policy for model and module

The header selects kernel or standard C types and errno definitions, then validates explicit pointer/length input without allocation. Its caller provides a valid kernel buffer. It accumulates at most three digits, so the fixture's bounded arithmetic cannot overflow unsigned int, and rejects values above 100. The output pointer is updated only on success. Reuse this pure policy for host tests, but do not claim the host executes sysfs callbacks or VFS permission checks.

```c
#ifndef ELM_THRESHOLD_H
#define ELM_THRESHOLD_H
#ifdef __KERNEL__
#include <linux/errno.h>
#include <linux/types.h>
#else
#include <errno.h>
#include <stddef.h>
#endif
/* Input is bytes, not necessarily a NUL-terminated string. */
static inline int parse_threshold(const char *s, size_t n, unsigned *out)
{
    unsigned v = 0;
    size_t i;
    if (n && s[n - 1] == '\n')
        --n;
    if (!n || n > 3)
        return -EINVAL;
    for (i = 0; i < n; ++i) {
        if (s[i] < '0' || s[i] > '9')
            return -EINVAL;
        v = v * 10 + (unsigned)(s[i] - '0');
    }
    if (v > 100)
        return -ERANGE;
    *out = v;
    return 0;
}
#endif
```

## 16 · Complete module

The module initializes threshold=50, exposes a kobj_attribute with mode 0644 and supplies show/store functions. Its NULL-terminated attribute array and group metadata remain live during registration. Store calls the shared parser and commits under mutex; show snapshots and formats with sysfs_emit. Check the create/rollback and remove/reference paths. A successful module build proves neither actual node availability nor application permissions in the guest.

```c
#include <linux/init.h>
#include <linux/kernel.h>
#include <linux/kobject.h>
#include <linux/module.h>
#include <linux/mutex.h>
#include <linux/sysfs.h>
#include "threshold.h"

static struct kobject *node;
static DEFINE_MUTEX(lock);
static unsigned threshold = 50;

static ssize_t threshold_show(struct kobject *obj,
                              struct kobj_attribute *attr, char *buf)
{
    unsigned snapshot;
    mutex_lock(&lock);
    snapshot = threshold;
    mutex_unlock(&lock);
    return sysfs_emit(buf, "%u\n", snapshot);
}

static ssize_t threshold_store(struct kobject *obj,
                               struct kobj_attribute *attr,
                               const char *buf, size_t count)
{
    unsigned candidate;
    int rc = parse_threshold(buf, count, &candidate);
    if (rc)
        return rc;
    mutex_lock(&lock);
    threshold = candidate;
    mutex_unlock(&lock);
    return count;
}

static struct kobj_attribute threshold_attr =
    __ATTR(threshold, 0644, threshold_show, threshold_store);
static struct attribute *attrs[] = { &threshold_attr.attr, NULL };
static const struct attribute_group group = { .attrs = attrs };

static int __init threshold_init(void)
{
    int rc;
    node = kobject_create_and_add("elm_threshold", kernel_kobj);
    if (!node)
        return -ENOMEM;
    rc = sysfs_create_group(node, &group);
    if (rc) {
        kobject_put(node);
        node = NULL;
    }
    return rc;
}

static void __exit threshold_exit(void)
{
    sysfs_remove_group(node, &group);
    kobject_put(node);
}
module_init(threshold_init);
module_exit(threshold_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM bounded text attribute");
```

## 17 · Host tests: syntax, boundaries and preserved state

The thirteen cases cover valid 0/100 and leading zeros, invalid 101, signed input, embedded NUL, empty input, internal newline, too many digits, whitespace and newline alone. Initialize the output sentinel to 42 and verify it is unchanged on failure. The optional newline makes 100 followed by newline valid despite four raw bytes, while four digits are invalid. Distinguish syntax EINVAL from range ERANGE and independently derive expected values.

```c
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "threshold.h"
int main(void)
{
    const struct { const char *s; size_t n; int rc; unsigned value; } cases[] = {
        {"0",1,0,0}, {"100\n",4,0,100}, {"07",2,0,7}, {"99",2,0,99},
        {"101",3,-ERANGE,0}, {"-1",2,-EINVAL,0}, {"+2",2,-EINVAL,0},
        {"1\0x",3,-EINVAL,0}, {"",0,-EINVAL,0}, {"1\n2",3,-EINVAL,0},
        {"1000",4,-EINVAL,0}, {" 5",2,-EINVAL,0}, {"\n",1,-EINVAL,0}
    };
    for (size_t i=0;i<sizeof cases/sizeof cases[0];++i) {
        unsigned v=42;
        assert(parse_threshold(cases[i].s,cases[i].n,&v)==cases[i].rc);
        assert(v==(cases[i].rc ? 42 : cases[i].value));
    }
    puts("PASS: 13 parser cases; invalid input preserves output");
}
```

## 18 · Runtime client: distinguish zero bytes and errno

The client opens a fresh fd for each operation and saves errno immediately after syscall, before close may overwrite it. Check that a valid store reports exactly its supplied count; read canonical bytes and verify EOF behavior. For rejected values inspect readback independently, proving state did not change. The runtime test in the designated guest checks callback behavior; running as an authorized guest user does not automatically validate all other permission profiles.

```c
#define _POSIX_C_SOURCE 200809L
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
static const char *path="/sys/kernel/elm_threshold/threshold";
static void write_case(const char *s, size_t n, int err)
{
    int fd=open(path,O_WRONLY);
    assert(fd>=0);
    ssize_t r=write(fd,s,n);
    int e=errno;
    assert(close(fd)==0);
    assert(err ? (r==-1 && e==err) : r==(ssize_t)n);
}
static void read_expect(const char *s)
{
    char b[32];
    int fd=open(path,O_RDONLY);
    assert(fd>=0);
    ssize_t n=read(fd,b,sizeof b);
    assert(n==(ssize_t)strlen(s) && !memcmp(b,s,(size_t)n));
    assert(read(fd,b,sizeof b)==0);
    assert(close(fd)==0);
}
int main(void)
{
    write_case("42\n",3,0); read_expect("42\n");
    write_case("101",3,ERANGE); read_expect("42\n");
    write_case("-1",2,EINVAL); read_expect("42\n");
    write_case("1\0x",3,EINVAL); read_expect("42\n");
    write_case("1\n2",3,EINVAL); read_expect("42\n");
    write_case("0",1,0); read_expect("0\n");
    write_case("100\n",4,0); read_expect("100\n");
    write_case("07",2,0); read_expect("7\n");
    puts("PASS: sysfs valid/invalid writes and readback");
}
```

```makefile
ifneq ($(KERNELRELEASE),)
obj-m := threshold.o
else
KDIR ?= /lib/modules/$(shell uname -r)/build
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check client module clean
model: model.c threshold.h
	$(CC) $(CFLAGS) $< -o $@
client: client.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
clean:
	rm -f model client
endif
```

## 19 · Lab 1: host parser model

Predict each test's result and output sentinel before running. In a local host-only copy, use strlen in place of count to expose the embedded-NUL counterexample, then restore the correct logic. Add 20 followed by two newlines and expect rejection, and 001 with canonical value 1. Record count, grammar decision and actual status. Never load deliberately broken parser variants on a working system.

```bash
cd labs/t19
make check client
```

## 20 · Lab 2: real attribute in the VM

Use matching headers and a disposable guest, then locate the precise lab attribute. Expected default is 50; valid 42 becomes canonical readback, the client checks invalid requests and ends at its defined final value. For 101, expect ERANGE and unchanged previous state, with utility wording depending on locale. Record real status, permission and logs before normal unload. If the guest is unavailable, leave runtime pending.

```bash
uname -r
make module client
sudo insmod ./threshold.ko
cat /sys/kernel/elm_threshold/threshold
printf '42\n' | sudo tee /sys/kernel/elm_threshold/threshold
cat /sys/kernel/elm_threshold/threshold
sudo ./client
cat /sys/kernel/elm_threshold/threshold
```

```bash
sudo rmmod threshold
test ! -e /sys/kernel/elm_threshold/threshold
```

## 21 · Lab 3: concurrent writers and reader

With the lab fixture loaded, initialize one valid value then run bounded writers repeatedly submitting 12 and 98 and independent reads. Each fresh read should observe a valid whole committed value, not mixed digits. Final value depends on commit order, not command-start order. Ensure authorization and time limits are in place and collect exit status/cleanup. This stress test is supplementary evidence, not proof of every interleaving.

```bash
P=/sys/kernel/elm_threshold/threshold
printf '12\n' | sudo tee "$P" >/dev/null
sudo sh -c 'for i in $(seq 1 100); do printf "12\n" > "$1" || exit; done' sh "$P" &
a=$!
sudo sh -c 'for i in $(seq 1 100); do printf "98\n" > "$1" || exit; done' sh "$P" &
b=$!
for i in $(seq 1 100); do
    v=$(cat "$P") || break
    case "$v" in 12|98) ;; *) printf 'unexpected: %s\n' "$v"; break;; esac
done
wait "$a"; wait "$b"
```

## 22 · Debugging failed write of 101 that changes readback

Suppose an old store assigns threshold before checking range, returns ERANGE but leaves 101. Reproduce with independent read before and after the failing write, no concurrent writer, and exact input count. The violated invariant is atomic failure, not the displayed error message. Parse and validate a local candidate first, then commit under lock. Add a regression requiring both errno and unchanged state; check the host parser and real callback separately.

## 23 · Independent challenge: a calibration ABI

Design a signed calibration_offset with explicit milli-units and range -500..500. Specify sign rules, canonical output, overflow prevention, optional newline, permission and failure behavior. Do not merely change the maximum of the unsigned parser. Test -501,-500,-1,0,500,501, malformed and embedded-NUL input and sentinel preservation. Choose a suitable kernel helper only after confirming grammar compatibility. Keep the implementation in a host model until the ABI is reviewed.

## 24 · Engineering mindset

Write the ABI before callback code and predict grammar results and readback. Review AI-generated code using sprintf, atoi, strlen, unnecessary usercopy on sysfs buffers, return 0 for successful store, or mutation before validation. Challenge advice to change permissions rather than diagnose ownership. Compare with official sysfs_emit and lifecycle documentation. Verify each claim with explicit boundary/failure tests and distinguish RAM state from hardware readback.

## 25 · Interview and checklist

Explain why sysfs is not persistent disk storage, how kobjects and attributes are related, show/store returns, count versus terminating NUL, group unwind, mutex snapshot and remove behavior. Compare debugfs/configfs, ioctl and GPIO legacy sysfs. Complete the quiz and cards, and record host tests and optional VM runtime separately. Be able to explain why a failed store must preserve the prior value.

## 26 · Summary and next steps

sysfs suits small stable text attributes, not all binary data and control. T19 combined object hierarchy, ABI grammar, bounded parsing, locking, return values and lifecycle. Treat units, syntax and meaning as long-term obligations; future changes should preserve the old ABI. Review official sysfs, kobject and ABI docs. T20 uses a validated GPIO trace and a debounce FSM, where window configuration similarly needs a clear contract.
