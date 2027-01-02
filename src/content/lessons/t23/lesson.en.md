## 01 · One driver is not one device

A board may have several controllers of the same design. Linux registers one reusable driver and creates separate device objects, each with resources and a lifetime. Per-instance state is essential; otherwise probing the second device can overwrite the first one's configuration. This lesson uses synthetic platform devices without register access.

## 02 · Bus, device, driver and class

A bus defines registration and matching rules. A device represents an instance; a driver implements an interface for compatible instances. A class groups functionality exposed to userspace, regardless of the physical bus. Registration order can vary, and matching may trigger probe later. Binding and interface publication are separate phases.

```flow
Firmware | instances and resources
Register device | parent and bus relationships
Register driver | match table and callbacks
Match | apply bus rules
Probe | validate and initialize
Bound | interfaces, PM and lifetime
Unbind | quiesce, remove and release
```

## 03 · Platform bus versus enumerated buses

Platform devices commonly represent SoC-integrated controllers and other non-self-enumerating hardware. PCI and USB enumerate hardware with standard protocols; I2C clients are created on adapters using explicit descriptions or other supported mechanisms. Use the bus subsystem suited to the device rather than forcing every peripheral into a platform driver.

| Device | Typical object | Identity/resource |
| --- | --- | --- |
| SoC UART | platform_device | MMIO/IRQ/DT/ACPI |
| PCI NIC | pci_dev | PCI ID/BAR/IRQ |
| I2C sensor | i2c_client | Address/adapter/compatible |
| USB peripheral | usb_interface/device | Descriptor/interface |
| Software char endpoint | Design-dependent | cdev/miscdevice, not necessarily platform |

## 04 · OF population and Linux device objects

The kernel unflattens DT into node structures. OF population can create platform devices for eligible nodes; specialized buses create their own client objects. Availability, parent population and binding rules matter. A node in sysfs does not by itself mean a registered platform device exists. Inspect the bus and actual device link.

## 05 · Matching is not module naming

An OF match table lists supported compatible strings and optional match data. MODULE_DEVICE_TABLE exports aliases for module discovery; it does not itself perform probe. The bus matching path decides whether a device fits a registered driver. An insmod success only proves registration did not fail, not that any instance bound.

```c
static const struct of_device_id elm_match[] = {
    { .compatible = "edu,elm-platform" },
    { }
};
MODULE_DEVICE_TABLE(of, elm_match);
```

## 06 · Probe as a staged transaction

Probe checks identity and binding properties, allocates one private state, acquires resources, initializes the device and publishes interfaces only after readiness. Return precise errno on failure and unwind what was acquired. A provider that is not ready can defer; an invalid mandatory property should fail rather than silently become a default.

```flow
Match | candidate device type
Validate | required length, range and meaning
Allocate | one state per instance
Acquire | binding-defined resources
Initialize | safe hardware and data
Publish | readiness before exposure
Result | zero or precise errno
```

## 07 · Per-device state across multiple instances

Allocate state per struct device and attach it with platform_set_drvdata. Callbacks retrieve their own instance. Immutable tables may be shared, but mutable IDs, locks and resources belong to each instance. Probe ordering is not guaranteed. Test two independent IDs and verify removal of one leaves the other unaffected.

```formula
Shared global :: state(A) = state(B) = 42 :: B overwrites A
Per-instance :: state(A).id = 7; state(B).id = 42 :: independent allocations and IDs
Memory scaling :: total ≈ count × sizeof(state) :: excludes allocator overhead and immutable shared tables
```

## 08 · Read properties under the binding

Use device/property or OF helpers that understand types, check return status and validate value ranges after successful decoding. The binding tells whether a property is mandatory and what alternatives exist. Distinguish missing data from invalid values. A driver's default is appropriate only where the documented contract permits it.

## 09 · Deferred probe and supplier readiness

A referenced supplier may be described yet not registered. The resource API can return -EPROBE_DEFER so the core retries when dependencies become available. Preserve the errno, preferably through dev_err_probe, and keep probe safe to repeat. Do not convert a permanently invalid property into indefinite deferral or assume registration order.

| API result | Meaning | Action |
| --- | --- | --- |
| Valid handle | Resource acquired | Continue |
| -EPROBE_DEFER | Provider not ready | Propagate |
| -EINVAL | Invalid input or contract | Log and fail |
| -ENOMEM | Allocation failed | Unwind and return |
| -EBUSY | Conflict | Identify owner |

## 10 · MMIO resource to __iomem pointer

A translated reg becomes a resource with inclusive start and end. Use the relevant platform resource and managed ioremap helper; check ERR_PTR results and access mapped registers through I/O accessors. Validate offsets, access width, alignment and hardware preconditions. The synthetic fixture has no reg and must never touch MMIO.

```formula
Resource size :: size = end − start + 1 :: inclusive 0x1000 to 0x10ff equals 0x100 bytes
Offset bound :: offset ≤ size − width :: require size at least width and avoid overflow
Last 32-bit offset :: 0x100 − 4 = 0xFC :: alignment still required
```

```c
/* Illustrative fragment in a real driver's probe, with valid binding. */
void __iomem *base = devm_platform_ioremap_resource(pdev, 0);
if (IS_ERR(base))
    return dev_err_probe(&pdev->dev, PTR_ERR(base), "map resource\n");
/* Only read a documented safe status register, not an arbitrary offset. */
```

## 11 · IRQ, supplies, clocks, reset and pins

Resource providers implement distinct ownership and dependency contracts. Obtain resources through subsystem APIs and establish the device-specific initialization order from its datasheet. Ensure successful clock enables, regulator enables and interrupt setup are paired with appropriate cleanup. Accessing a powered-down or reset block is not a valid diagnostic.

```flow
Power | rail and enable sequence
Clock and reset | stable rate and reset release
Pinctrl | board routing and electrical mode
MMIO | access documented registers only when ready
IRQ | mask, acknowledge and request as specified
Publish | functional I/O after readiness
```

## 12 · Managed resources do not manage all activity

Devres associates actions with a device and releases managed resources during error unwind and detach, normally in reverse acquisition order. It is not a substitute for stopping workqueues, DMA, interrupts or callbacks before dependent state disappears. Register appropriate cleanup actions for side effects, not just allocations.

```formula
Resource order :: acquire A → B → C; release C → B → A :: release dependents before suppliers
Unwind :: owned_after_failure = 0 :: no remaining privately acquired resources on failure
```

| Event | Devres assistance | Driver responsibility |
| --- | --- | --- |
| Probe fail | Managed release | Undo unmanaged effects |
| Remove | Release mapping/allocation | Quiesce and cancel work |
| Suspend | Not automatic teardown | Save/restore and sequence |
| Open userspace fd | Not fd lifetime management | References and synchronization |

## 13 · Remove, unbind and teardown order

In Linux 6.12 platform_driver.remove returns void; older examples differ. Stop accepting new requests, drain or cancel asynchronous activity, remove interfaces and quiesce hardware before resource release. Device lifetime and driver module lifetime are distinct. A successful unbind should leave other instances unaffected and no stale private references.

## 14 · Complete driver: elm_platform.c

Read the shipped Linux 6.12 example from the OF table through probe and remove. It validates lab_id, maintains a separate allocation per device and exposes a read-only sysfs attribute via sysfs_emit. There is no MMIO, IRQ or character device. Check each error path, the device group and alias metadata before compiling.

```c
// SPDX-License-Identifier: GPL-2.0
/* Linux 6.12 example; no hardware I/O. */
#include <linux/device.h>
#include <linux/module.h>
#include <linux/of.h>
#include <linux/platform_device.h>
#include <linux/property.h>
#include <linux/slab.h>
struct elm_state {
    u32 id;
};
static ssize_t lab_id_show(struct device *dev, struct device_attribute *attr,
                           char *buf)
{
    struct elm_state *s = dev_get_drvdata(dev);
    return sysfs_emit(buf, "%u\n", s->id);
}
static DEVICE_ATTR_RO(lab_id);
static struct attribute *elm_attrs[] = {
    &dev_attr_lab_id.attr, NULL,
};
ATTRIBUTE_GROUPS(elm);
static int elm_probe(struct platform_device *pdev)
{
    struct device *dev = &pdev->dev;
    struct elm_state *s;
    u32 id;
    int ret = device_property_read_u32(dev, "edu,lab-id", &id);
    if (ret)
        return dev_err_probe(dev, ret, "missing or invalid edu,lab-id\n");
    if (id > 99)
        return dev_err_probe(dev, -EINVAL, "lab-id outside 0..99\n");
    s = devm_kzalloc(dev, sizeof(*s), GFP_KERNEL);
    if (!s)
        return -ENOMEM;
    s->id = id;
    platform_set_drvdata(pdev, s);
    dev_info(dev, "probe id=%u\n", id);
    return 0;
}
static void elm_remove(struct platform_device *pdev)
{
    struct elm_state *s = platform_get_drvdata(pdev);
    dev_info(&pdev->dev, "remove id=%u\n", s->id);
}
static const struct of_device_id elm_match[] = {
    { .compatible = "edu,elm-platform" },
    { }
};
MODULE_DEVICE_TABLE(of, elm_match);
static struct platform_driver elm_driver = {
    .probe = elm_probe,
    .remove = elm_remove,
    .driver = {
        .name = "elm-platform",
        .of_match_table = elm_match,
        .dev_groups = elm_groups,
    },
};
module_platform_driver(elm_driver);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM platform driver learning fixture");
```

## 15 · Overlay with two valid and two invalid instances

Merge the supplied synthetic overlay into a verified bootable guest's original DTB, not the standalone overlay as a machine description. Two valid nodes have distinct lab IDs; one wrong compatible and one invalid property isolate matching and validation. Predict how many bind and which callbacks execute. No actual peripheral resources are claimed.

```dts
/dts-v1/;
/plugin/;
&{/} {
    elm-a {
        compatible = "edu,elm-platform";
        edu,lab-id = <7>;
    };
    elm-b {
        compatible = "edu,elm-platform";
        edu,lab-id = <42>;
    };
    elm-missing {
        compatible = "edu,elm-platform";
    };
    elm-wrong {
        compatible = "edu,not-elm-platform";
        edu,lab-id = <8>;
    };
};
```

```bash
# Host: BASE là DTB đúng machine guest, không phải fixture standalone T22.
test -f "$BASE"
work=$(mktemp -d)
dtc -@ -I dts -O dtb -o "$work/nodes.dtbo" nodes.dtso
fdtoverlay -i "$BASE" -o "$work/guest.dtb" "$work/nodes.dtbo"
dtc -I dtb -O dts "$work/guest.dtb" > "$work/merged.dts"
grep -A5 elm- "$work/merged.dts"
```

## 16 · Host model of matching and probe semantics

This malloc-based test double checks compatible, property presence, range, successful allocation and cleanup. It intentionally does not implement the Linux driver core, OF matching fallback, references or concurrency. Follow the assertions for two instances and injected failures; a passing model proves the policy only, not a kernel probe.

```c
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
struct node { const char *compatible; bool has_id; unsigned id; };
struct state { unsigned id; };
enum result { UNMATCHED, BAD_PROPERTY, NO_MEMORY, BOUND };
static unsigned live;
static enum result probe(struct node n, bool fail_alloc, struct state **out)
{
    if (strcmp(n.compatible, "edu,elm-platform"))
        return UNMATCHED;
    if (!n.has_id || n.id > 99)
        return BAD_PROPERTY;
    if (fail_alloc)
        return NO_MEMORY;
    struct state *s = malloc(sizeof *s);
    if (!s)
        return NO_MEMORY;
    s->id = n.id;
    ++live;
    *out = s;
    return BOUND;
}
static void remove_state(struct state **s)
{
    assert(*s && live);
    free(*s);
    *s = NULL;
    --live;
}
int main(void)
{
    struct state *a = NULL, *b = NULL, *bad = NULL;
    struct node na = {"edu,elm-platform", true, 7};
    struct node nb = {"edu,elm-platform", true, 42};
    assert(probe(na, false, &a) == BOUND);
    assert(probe(nb, false, &b) == BOUND);
    assert(a != b && a->id == 7 && b->id == 42 && live == 2);
    assert(probe((struct node){"other", true, 8}, false, &bad) == UNMATCHED);
    assert(probe((struct node){"edu,elm-platform", false, 0}, false, &bad) == BAD_PROPERTY);
    assert(probe((struct node){"edu,elm-platform", true, 100}, false, &bad) == BAD_PROPERTY);
    assert(probe(na, true, &bad) == NO_MEMORY && !bad && live == 2);
    remove_state(&a);
    assert(b->id == 42 && live == 1);
    remove_state(&b);
    assert(live == 0);
    puts("PASS: two instances, mismatch, property, allocation and detach model");
}
```

```makefile
ifneq ($(KERNELRELEASE),)
obj-m := elm_platform.o
else
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
KDIR ?= /lib/modules/$(shell uname -r)/build
.PHONY: check module clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
clean:
	rm -f model
endif
```

```bash
make check
make clean
```

## 17 · Build against the intended kernel

Use the Linux 6.12 guest's configured build tree, generated headers and symbol versions as required. Keep ARCH and CROSS_COMPILE consistent with the guest. Inspect .ko metadata and kernel release, then transfer only the compatible artifact. Never force-load an incompatible module or execute the lab on a production host.

```bash
# Host, trong labs/t23:
make module KDIR="$KDIR" ARCH=arm CROSS_COMPILE=arm-linux-gnueabihf-
file elm_platform.ko
modinfo elm_platform.ko
# Nếu target là native architecture, bỏ ARCH/CROSS_COMPILE theo config.
```

## 18 · Guest lab: observe matching and sysfs

Before loading the driver in the disposable guest, capture kernel release, live nodes and platform devices. After registration inspect the driver links, each lab_id attribute and probe diagnostics. Do not assume discovery order. Record actual output, including failed nodes, and distinguish absent device from a device whose probe failed.

```bash
uname -r
ls /sys/firmware/devicetree/base
ls /sys/bus/platform/devices
insmod ./elm_platform.ko
dmesg | tail -n 50
ls -l /sys/bus/platform/drivers/elm-platform
for p in /sys/bus/platform/devices/*; do
    if [ -f "$p/lab_id" ]; then
        printf '%s: ' "$p"
        cat "$p/lab_id"
        readlink "$p/of_node" || true
    fi
done
```

## 19 · Guest lab: unbind and remove

Capture each valid device's ID and driver link, then use the authorized guest procedure to unbind or unload. Check the remove logs and disappearance of attributes while the device object may remain. Rebind if supported and verify state is rebuilt. Remove only your lab driver; respect outstanding references.

```bash
# Guest only; module học tập, không có hardware state.
rmmod elm_platform
dmesg | tail -n 30
ls /sys/bus/platform/drivers
ls /sys/bus/platform/devices
```

## 20 · Debug: loaded module but no bound device

lsmod showing the module does not establish matching. Inspect the live compatible, parent status and platform device, compare modalias and driver table, then locate probe errors or deferred dependencies. A missing sysfs attribute is a symptom; determine whether publication was reached before blaming sysfs.

| Symptom | Check next |
| --- | --- |
| Live node missing | DTB and overlay (T22) |
| Node exists, device absent | Population and parent status |
| Device exists, driver absent | Registration/module/version |
| Driver present, not bound | Match/errno/defer |
| Bound, no interface | Publish path |
| Interface present, wrong I/O | Resources, sequencing, hardware |

## 21 · Review an actual driver

Trace identity, property validation, acquisition, initialization, publication, quiescence and release. For each operation identify ownership, context, possible blocking and failure. Ask who disables a clock when later IRQ setup fails and who drains pending work. Consider suspend and concurrent callbacks separately from probe-time cleanup.

## 22 · Independent multi-instance challenge

Add synthetic nodes with valid boundary ID 0, invalid 100 and a missing property; predict bound counts and diagnostic classes. Try duplicate valid IDs: the current contract checks range, not uniqueness. If uniqueness is a new requirement, design the synchronization and cleanup explicitly instead of assuming lab_id is global.

## 23 · Engineering mindset

Independent: trace ownership and predict the valid/invalid overlay results before running. Guided: reason device registration then driver matching then probe. AI-assisted: review an implementation for shared mutable globals, ERR_PTR misuse, unchecked mandatory properties and unbalanced enables; validate each claim by inspecting 6.12 headers and a controlled test.

## 24 · Interview and quiz

Explain platform versus I2C population, OF match table versus module alias, -EPROBE_DEFER versus -EINVAL, per-instance state and reverse cleanup. Describe how to prove a driver's probe never ran rather than failed. Review possible failures when interfaces become visible before private state is initialized.

## 25 · Technical handoff and summary

Provide kernel revision and build config, exact module hash, source and overlay identity, host results, positive/negative predictions and actual guest binding and remove logs when tested. Mark guest tests pending when unavailable. The primary invariant is independent device lifetimes, with no unmanaged callback accessing released resources.

## 26 · Official references and bridge

Read Linux v6.12 Platform Devices and Drivers, Driver Binding, Devres and Bus-Independent Device Accesses. Inspect include/linux/platform_device.h and drivers/base/platform.c for target signatures and matching. T24 makes the same driver an optional built-in or module through Kconfig and Kbuild, preserving the firmware contract.
