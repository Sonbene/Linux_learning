## 01 · Kernel module lifecycle: executing code inside the kernel

T09 prepared a controlled guest and matching KDIR. A loadable module adds code and data to a running kernel. The loader validates and links the module, calls its init routine, and retains it if initialization succeeds. Unload requires the applicable lifetime and reference conditions; normal exit releases owned resources.

```flow
Build | Compile source with matching Kbuild configuration.
Load | Validate, allocate module sections and resolve relocations.
Init | Acquire resources and establish valid state.
Live | Expose only fully initialized objects where applicable.
Unload | Prevent new references and quiesce active work.
Exit | Release resources in a valid order.
```

The sample only allocates small RAM resources in a disposable guest; no hardware or device interface is published.

## 02 · Built-in and loadable module

For a tristate option, y generally links the feature into the kernel, m builds a loadable module and n disables it. Built-in initialization is tied to normal boot/initcall ordering. Code linked into vmlinux cannot be removed by rmmod. A loadable .ko is relocated and initialized when requested.

module_init/module_exit macros have different expansion/use in built-in and module cases. __init marks initialization code that can be discarded when no longer required; never retain a callable reference into discarded init code. Follow the source and configuration for the relevant kernel version.

## 03 · Kernel address space and privilege

Kernel code executes with privileges and mappings that ordinary userspace cannot access directly. It can corrupt shared kernel state if it dereferences an invalid pointer, races with another CPU or mishandles lifetime. A module is not a protected userspace process with an independent failure boundary.

Execution context is per invocation, not a property of the entire module. A callback may run in process, workqueue, interrupt or atomic context, with different sleeping/locking constraints. Decide which API is valid at each call site.

## 04 · No libc or main in kernel code

Kernel modules use kernel headers and APIs such as pr_info, kmalloc/kfree, mutexes, completion and reference counting. They do not link userspace libc or expose main(argc,argv). module_init and module_exit register lifecycle routines, and module parameters use kernel metadata and parameter APIs.

The short example demonstrates entry/exit declarations and logging. A user-space program compiled by gcc is not a module merely because its file is renamed .ko. Conversely, kernel module code is not a regular executable.

```c
#include <linux/init.h>
#include <linux/module.h>
static int __init hello_init(void)
{
    pr_info("hello: init\n");
    return 0;
}
static void __exit hello_exit(void)
{
    pr_info("hello: exit\n");
}
module_init(hello_init);
module_exit(hello_exit);
MODULE_LICENSE("GPL");
```

## 05 · External Kbuild and generating an ELF .ko

```flow
Kbuild obj-m | Select the external module object.
Compiler | Use generated headers and kernel-specific flags.
Object files | Produce target relocatable ELF artifacts.
MODPOST | Validate exported references/version information and generate metadata.
Link | Produce the .ko module with sections and relocations.
```

Use the matching configured KDIR and compiler from T09. The external Makefile's -C selects the kernel build directory and M identifies the module source/build location. Inspect the resulting .ko with file/readelf/modinfo; never infer compatibility merely from successful linking.

## 06 · Module loader and internal state machine

When a user-space tool requests module loading, the kernel checks privilege and policy, module format/architecture, metadata, symbols and compatibility. It allocates module memory, resolves references and applies architecture-specific relocations, then calls initialization if required conditions succeed.

A module can fail validation before any init log. If init returns an error, the loader cleans up its own module state but does not call normal module_exit to release resources that init acquired. Init must unwind its own partial acquisitions. The exact loader helper names and ordering depend on version.

## 07 · Metadata, license, parameters and exported symbols

MODULE_LICENSE, DESCRIPTION, AUTHOR and VERSION record module metadata. Declare the real license; metadata is not a method to bypass restrictions. EXPORT_SYMBOL and EXPORT_SYMBOL_GPL expose applicable kernel symbols for consumers; internal functions are not automatically usable from another module.

module parameters provide typed configuration; their permissions and lifetime must be valid for the intended interface. The sample fail_step parameter selects controlled failure after resource acquisition, without exhausting actual RAM. Inspect modinfo and build metadata before guest tests.

```bash
modinfo ./lifecycle.ko
modinfo -p ./lifecycle.ko
modinfo -F vermagic ./lifecycle.ko
readelf -hW ./lifecycle.ko
```

## 08 · insmod, modprobe, depmod and rmmod

| Tool | Role |
|---|---|
| insmod | Request loading a specified .ko file |
| modprobe | Resolve configured module names, aliases and dependencies |
| depmod | Build dependency metadata for a module tree |
| rmmod | Request removal subject to references and policy |
| modinfo | Inspect module metadata |

Modprobe uses the appropriate module tree for the running release; insmod does not generally resolve and load all external dependencies automatically. A tool exit status and kernel log answer different questions. Never force module removal in an attempt to make a teaching test pass.

## 09 · Resource ownership and dependency graph

A driver can own allocations, device numbers, mapped resources, interrupts, timers, workqueues, references and registered interfaces. Each has a corresponding acquisition/release contract and an execution-context requirement. If B depends on A, acquire A before B and release B before A.

Draw a graph that includes asynchronous references. Removing a published interface may prevent new users but does not automatically stop outstanding callbacks. Track acquired, published, active and released states explicitly rather than relying on one initialized flag.

## 10 · kmalloc, kzalloc and kfree

kmalloc allocates kernel memory according to size and GFP flags and returns null on failure for a positive allocation size. The implementation may use slab caches and the page allocator. kzalloc additionally zeroes the allocated bytes; neither operation initializes higher-level locks or object invariants automatically.

kfree releases compatible allocations; pair the correct allocator and release API. vmalloc provides a virtually contiguous range with different physical backing and corresponding release API. Don't use an allocation pointer directly as a device DMA address. Validate size before allocating and handle allocation failure.

## 11 · GFP flags and allocation context

```flow
Identify context | Can this invocation sleep?
Sleepable path | GFP_KERNEL permits ordinary reclaim/sleep behavior.
Atomic path | Use bounded non-sleeping design; GFP_ATOMIC only if appropriate.
Failure | Every allocation can fail; implement the required fallback.
```

Hard IRQ and spinlock-held paths cannot sleep. GFP_ATOMIC is not a faster universal replacement: it has different allocation constraints and can fail. Prefer preallocation or defer work when this fits the design. Know what locks and context surround each allocation site.

## 12 · Reverse-order unwind and cleanup labels

| State at failure | Owned resources | Required cleanup |
|---|---|---|
| Before A succeeds | None | Return error |
| A succeeds; second acquisition fails | A | Release A |
| A and B succeed; later injected failure | A and B | Release B, then A |
| Init succeeds | A and B retained | Normal exit releases B then A |

Use labels to represent resource states, not arbitrary jump destinations. Preserve the meaningful failure code, and do not release resources that were never acquired. If a callback has been published, quiescing that callback is part of rollback before freeing its dependencies.

## 13 · Lifetime, references and concurrent teardown

Module code lifetime and a device object's lifetime are distinct. Module references can prevent code unload while a consumer exists; a driver's private_data and dynamically allocated device state require their own reference/ownership contract. Removing a registration may stop new operations while old users remain.

Teardown typically first prevents new work, then stops/flushes asynchronous paths using the correct context, waits for or accounts for existing references and finally releases resources. Do not free a buffer while IRQ handlers, timer callbacks, work items or open file references can access it. T11 will introduce file_operations and per-open state.

## 14 · pr_info, pr_err and kernel logs

pr_* macros use the kernel logging infrastructure with severity levels. printk records events in a finite ring buffer; console visibility depends on loglevel and other settings. pr_debug may be compiled out or controlled through dynamic debug. dmesg access can be restricted.

Capture relevant messages with return status and module identity. A missing visible message does not prove a function never executed without checking log policy. Avoid producing excessive logs in timing-sensitive paths or exposing memory addresses/data unnecessarily.

## 15 · Complete lifecycle.c and each control-flow branch

The sample owns two small RAM allocations A and B. Read init from the first acquisition: failure before A returns immediately; failure after A must release A; failure after B releases B then A. On normal success the retained resources are released in exit, in reverse order.

The fail_step parameter deliberately selects two safe initialization failures, not real memory pressure. Predict log order and ownership after every branch before executing the guest test. Do not add device publication or asynchronous work without designing its separate rollback path. The original source is included unchanged.

```c
#include <linux/errno.h>
#include <linux/init.h>
#include <linux/module.h>
#include <linux/slab.h>

static unsigned int fail_step;
module_param(fail_step, uint, 0444);
MODULE_PARM_DESC(fail_step, "Inject init failure after resource 1 or 2");

static u8 *a;
static u8 *b;

static void release_a(void)
{
    kfree(a);
    a = NULL;
    pr_info("lifecycle: release A\n");
}
static void release_b(void)
{
    kfree(b);
    b = NULL;
    pr_info("lifecycle: release B\n");
}
static int __init lifecycle_init(void)
{
    int ret = -ENOMEM;
    if (fail_step > 2)
        return -EINVAL;
    pr_info("lifecycle: init teaching-v1\n");
    a = kzalloc(32, GFP_KERNEL);
    if (!a)
        return -ENOMEM;
    pr_info("lifecycle: acquire A\n");
    if (fail_step == 1)
        goto err_a;
    b = kmalloc(64, GFP_KERNEL);
    if (!b)
        goto err_a;
    pr_info("lifecycle: acquire B\n");
    if (fail_step == 2)
        goto err_b;
    b[0] = a[0];
    pr_info("lifecycle: live\n");
    return 0;
err_b:
    release_b();
err_a:
    release_a();
    pr_info("lifecycle: rollback %d\n", ret);
    return ret;
}
static void __exit lifecycle_exit(void)
{
    release_b();
    release_a();
    pr_info("lifecycle: exit\n");
}
module_init(lifecycle_init);
module_exit(lifecycle_exit);
MODULE_LICENSE("GPL");
MODULE_AUTHOR("Embedded Linux Mastery");
MODULE_DESCRIPTION("Teaching module: acquisition and reverse-order unwind");
MODULE_VERSION("1.0");
```

## 16 · Makefile and module compilation

make check compiles a host user-space model; this does not need kernel headers. make module invokes the external Kbuild flow. For the ARM32 guest supply the exact KDIR and cross-toolchain prefix, and inspect the artifact's architecture and metadata. Native distro kernels may be used for build-only checking against their own matching headers; do not load the sample on the host.

Preserve compiler/configuration information. A green model test and a successfully generated .ko represent two independent tiers of evidence, neither being a runtime module test.

```makefile
ifneq ($(KERNELRELEASE),)
obj-m := lifecycle.o
else
KDIR ?= /lib/modules/$(shell uname -r)/build
CC ?= cc
.PHONY: module check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
check:
	$(CC) -std=c11 -Wall -Wextra -Wpedantic -Werror model.c -o model
	./model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f model
endif
```

```bash
# Host, trong labs/t10:
make check
# Sau khi xác minh KDIR/PREFIX từ guest T09:
make module KDIR="$KDIR" ARCH=arm CROSS_COMPILE="$PREFIX"
file lifecycle.ko
readelf -hW lifecycle.ko
modinfo ./lifecycle.ko
```

## 17 · Host model checks ownership and allocation failures

The model represents resources A/B and live state with Boolean state. It records reverse release order using a decimal encoding: releasing B then A produces 21. It does not allocate real kernel memory or call kernel APIs.

Assertions ensure B cannot be dropped without valid ownership and A cannot be dropped while B still depends on it. The deterministic cases cover normal success, acquisition failures and injected later failure. Run the model's cycles and deliberately mutate cleanup in a private copy to verify the assertions catch the violation.

```c
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>

struct state { bool a, b, live; unsigned releases; };
static void drop_a(struct state *s)
{
    assert(s->a && !s->b);
    s->a = false;
    s->releases = s->releases * 10 + 1;
}
static void drop_b(struct state *s)
{
    assert(s->b && s->a);
    s->b = false;
    s->releases = s->releases * 10 + 2;
}
static bool start(struct state *s, unsigned fail)
{
    assert(!s->a && !s->b && !s->live);
    if (fail == 3) return false; /* A allocation fails */
    s->a = true;
    if (fail == 1 || fail == 4) goto err_a; /* B not acquired */
    s->b = true;
    if (fail == 2) goto err_b;
    s->live = true;
    return true;
err_b:
    drop_b(s);
err_a:
    drop_a(s);
    return false;
}
static void stop(struct state *s)
{
    assert(s->live);
    s->live = false;
    drop_b(s);
    drop_a(s);
}
int main(void)
{
    const unsigned expected[] = {21, 1, 21, 0, 1};
    for (unsigned i = 0; i < 5; ++i) {
        struct state s = {0};
        if (start(&s, i)) stop(&s);
        assert(!s.a && !s.b && !s.live && s.releases == expected[i]);
        printf("case=%u release-order=%u\n", i, s.releases);
    }
    for (unsigned i = 0; i < 10; ++i) {
        struct state s = {0};
        assert(start(&s, 0));
        stop(&s);
        assert(!s.a && !s.b && !s.live && s.releases == 21);
    }
    puts("PASS: lifecycle model (not kernel runtime)");
    return 0;
}
```

```bash
make check
# case=0 release-order=21
# case=1 release-order=1
# case=2 release-order=21
# case=3 release-order=0
# case=4 release-order=1
# PASS: lifecycle model (not kernel runtime)
```

## 18 · Load/unload in the guest and verify the artifact

Boot the disposable guest prepared in T09 and identify uname, machine and configuration. Build the module using its matching KDIR and SDK, integrate it into the controlled rootfs/overlay and inspect the metadata. Follow the original commands only inside the guest; do not mount production disks or alter the host.

Compare insmod/rmmod results with the expected lifecycle logs and module-list state. If loading fails before init, investigate loader format, symbols, policy and compatibility rather than assuming an allocation failure.

```bash
# Chỉ guest lab đã kiểm release, cwd /opt/elm:
uname -r
uname -m
cd /opt/elm
ls -l lifecycle.ko
grep -w lifecycle /proc/modules || true
insmod ./lifecycle.ko
lsmod | grep -w lifecycle
cat /sys/module/lifecycle/parameters/fail_step
dmesg | grep 'lifecycle:' | tail -12
rmmod lifecycle
dmesg | grep 'lifecycle:' | tail -12
```

## 19 · Guest failure injection and ten normal cycles

Start from a guest state in which the module is not loaded. The sample fail_step=1 injects failure after A; the expected cleanup releases A. fail_step=2 injects failure after A and B; expected cleanup releases B then A. In each case initialization fails, so normal exit is not invoked to repair the rollback.

Use the provided test commands in the disposable guest and verify module presence/absence, return status and scoped logs. Perform ten successful load/unload cycles when supported. If no guest is available, report runtime testing pending; host model results are not fabricated kernel logs.

```bash
# Guest riêng, module đã unload và cwd /opt/elm:
test -r /proc/modules || exit 1
for step in 1 2; do
  if insmod ./lifecycle.ko fail_step="$step"; then
    echo "unexpected success $step"; rmmod lifecycle; exit 1
  fi
  if grep -w lifecycle /proc/modules; then exit 1; fi
done
dmesg | grep 'lifecycle:' | tail -20
for i in 1 2 3 4 5 6 7 8 9 10; do
  insmod ./lifecycle.ko || exit 1
  rmmod lifecycle || exit 1
  if grep -w lifecycle /proc/modules; then exit 1; fi
done
echo '10 normal lifecycle cycles completed'
```

## 20 · Debug scenario: init fails but an allocation remains

Consider the deliberately wrong example in which A is acquired and B fails, then init returns without dropping A. Module memory and the variable that pointed to A may be reclaimed by the loader, while the separately allocated resource remains leaked. Exit cannot be relied on after failed init.

Correct the error path so it releases only A and returns the original error. Run the deterministic model failure case and verify ownership is empty; then test the safe injected failure in the guest if available. Do not attempt to recreate the problem by exhausting memory.

```c
a = kzalloc(32, GFP_KERNEL);
if (!a)
    return -ENOMEM;
b = kmalloc(64, GFP_KERNEL);
if (!b)
    return -ENOMEM; /* BUG: mất ownership A */
return 0;
```

## 21 · Debug scenario: sleeping in atomic context and unknown symbol

If a sleepable GFP_KERNEL allocation is placed in a hard IRQ or spinlock-held path, reclaim or sleeping behavior may violate context restrictions. Identify the actual call path and locks; select preallocation, deferral or a non-sleeping allocation design with a failure policy, rather than changing flags blindly.

An unknown symbol or invalid module format occurs in a different layer. Inspect actual ELF, release, exported symbols, configuration and Module.symvers. Do not force loading. Distinguish loader rejection from the sample's deliberate init failure.

## 22 · Read Linux 6.12 source and hardware relationships

Study include/linux/module.h and init.h for module/lifecycle definitions; inspect kernel/module/main.c for loading, initialization and deletion paths in the selected tag. Trace which state belongs to loader and which resources must be managed by module code. Study allocation documentation for the required context.

The sample touches only RAM and ownership. Later drivers obtain MMIO, IRQ, clocks and other hardware resources using subsystem APIs. The same dependency and teardown reasoning applies, but hardware operations require additional platform-specific evidence.

## 23 · Engineering Mindset

Review the incorrect claims that module_exit always runs after init failure, GFP_ATOMIC is always superior, and forced removal is a useful general test. Disprove them with the loader contract, ownership graph and deterministic host model. Predict exact acquisition/release order, then compare real guest observations if available.

Identify which state changes would be dangerous if a resource had been published to another task. Ask what reference holds the module code and what reference holds the particular object.

## 24 · Six sessions and readiness for T11

1. Compare built-in modules, loaded modules and user programs; read entry/exit macros.
2. Draw GFP context, resource dependencies and every unwind path.
3. Run the host ownership model and mutation test.
4. Build against the matching KDIR and inspect module metadata.
5. Run normal/injected guest tests in a disposable image if available.
6. Explain publication, teardown and references, and record pending runtime evidence.

## 25 · Extension: add resource C without breaking the invariant

Suppose C is asynchronous work. Distinguish initialization of a work object from scheduling it, which publishes an activity. If acquiring C fails before publication, release previously owned B and A according to the dependency graph. If it has been scheduled and can touch A/B, first prevent additional work and synchronize/cancel the relevant activity in a valid context before freeing its dependencies.

Write a complete ownership table for failure before A, after A, after B, after C initialization, after publication and normal removal. Extend the host state model and tests before attempting a guest implementation. Preserve exact release ordering and acknowledge any additional reference requirements.
