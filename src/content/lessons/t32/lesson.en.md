## 01 · A U-Boot prompt is not a running kernel

T31 establishes the pre-kernel environment. A bootloader prompt can confirm some firmware execution and storage access, but Linux still needs a compatible image, valid memory placements and the architecture-defined CPU handoff. Even a kernel banner says nothing yet about root filesystem or init success. Distinguish last observed checkpoint from the next unobserved operation.

## 02 · A product tree rather than a single image

Firmware, bootloader, kernel, DTB, modules, rootfs and optional initramfs serve different consumers. U-Boot selects images and checks their metadata; Linux consumes the hardware description and root data; userspace expects matching binaries, interpreter and libraries. A coherent release must satisfy every interface. Reuse T25 manifest identity so mismatched artifacts cannot masquerade as a kernel bug.

```flow
Bootloader | choose image, DTB, initramfs and parameters
CPU handoff | entry, registers and state
Kernel entry | setup, memory, scheduler and drivers
Root | initramfs init or block mount
PID 1 | exec init, establish userspace
Services | device and product readiness
```

## 03 · Image formats: ELF, zImage, Image, uImage and FIT

vmlinux is usually an ELF symbol-bearing kernel artifact useful for analysis. ARM32 zImage commonly contains a decompressor; AArch64 Image is a flat boot image with defined header. uImage adds a legacy wrapper, while FIT can package components and configurations. Their consumers and address assumptions differ. Consult the selected architecture and boot command instead of renaming arbitrary files.

| Artifact | Common meaning | Verify |
| --- | --- | --- |
| vmlinux | ELF link/debug output | Architecture, symbols and build |
| ARM32 zImage | Boot image with decompressor | bootz support and protocol |
| ARM64 Image | Flat boot artifact | Header, features and placement |
| Legacy uImage | Header plus payload | Type, load/entry and checksum |
| FIT | Container/configurations | Selected configuration, hash/signature and policy |
| DTB | Flattened Device Tree | Model, compatible, reservations and chosen |

## 04 · Boot commands and their argument contracts

bootz targets zImage, booti targets AArch64 Image and supported compressed variants, and bootm handles supported legacy/FIT formats depending on configuration. Read the exact U-Boot command syntax, including the placeholder for no initrd when specifying a DTB. The apparent success of an image load does not prove the selected boot command understands that format.

```bash
# Chỉ đọc trợ giúp trong U-Boot console của QEMU/guest đã được phép
help bootz
help booti
help bootm
help fdt
bdinfo
printenv bootargs kernel_addr_r fdt_addr_r ramdisk_addr_r
```

## 05 · ARM32 versus AArch64 handoff

The ARM32 Linux boot protocol specifies register and machine conditions including r0 zero, r1 machine type per protocol and r2 physical boot-data pointer. The AArch64 protocol uses x0 for DTB physical address and x1–x3 zero with required CPU state. Consult the target booting document for MMU, cache, interrupts and exception-level details. These are handoff contracts, not generic C function calls.

```flow
Loader data | image, DTB and optional initramfs
Machine state | architecture, EL, MMU/cache and interrupts
Entry registers | boot data pointer according to protocol
Kernel head code | header and CPU/memory setup
Kernel C | start_kernel and subsystem init
```

## 06 · Device Tree handoff and the live tree

The DTB describes hardware and boot information. Firmware may update /chosen, bootargs, initrd locations and memory information before passing it to the kernel. Linux validates and unflattens the blob. Keep the build DTB, boot-selected and transformed FDT, and live OF data distinct; inspect an independent marker and relevant nodes, rather than assuming a staged file is the runtime tree.

```bash
# Host: kiểm artifact được tạo cho guest, không dùng sudo
file Image board.dtb
sha256sum Image board.dtb
# Nếu device-tree-compiler đã cài
fdtget board.dtb / compatible
dtc -I dtb -O dts -o decoded.dts board.dtb
```

## 07 · Memory layout: load, entry and runtime extent

An image can be loaded at one address, copied or decompressed elsewhere and begin execution at an entry offset. Compressed size may be much smaller than runtime size. Include DTB, initramfs, kernel output, reservations and loader working areas when planning non-overlapping intervals. Validate memory map and architecture-specific constraints, not only whether the initial files fit in RAM.

| Region | Start | Exclusive end | Size |
| --- | --- | --- | --- |
| Synthetic RAM | 0x10000000 | 0x18000000 | 128 MiB |
| Compressed | 0x11000000 | 0x11400000 | 4 MiB |
| Output | 0x12000000 | 0x13000000 | 16 MiB |
| DTB | 0x13000000 | 0x13010000 | 64 KiB |
| Initramfs | 0x14000000 | 0x14800000 | 8 MiB |
| Reserved | 0x17f00000 | 0x18000000 | 1 MiB |

## 08 · Half-open intervals and overflow guards

Represent each nonempty region as [start,end), where end is exclusive. Adjacent intervals are disjoint when one end equals the other start. Check size and overflow before calculating end, then require each interval contained in RAM and every pair disjoint under the model contract. This does not encode every real decompressor's permitted overlap or architecture alignment rule.

```formula
Exclusive end :: hi = lo + size :: compute after validating size
Safe addition :: size ≤ UINT64_MAX − lo :: lo is uint64
Adjacent intervals :: endA = startB :: no overlap
Overlap test :: max(startA;startB) < min(endA;endB) :: both intervals must be valid
Output range :: 0x12000000 + 0x01000000 = 0x13000000 :: exclusive last boundary
```

```formula
Overlap length :: 0x13000000 − 0x12fff000 = 4096 :: 4096 bytes overlapping at output end
RAM size :: 128 × 1024 × 1024 = 134217728 :: bytes
DTB size :: 64 × 1024 = 65536 :: bytes
```

## 09 · Kernel entry, decompression and start_kernel

Architecture entry code prepares execution conditions; in many ARM32 zImage cases a decompressor precedes the kernel proper. AArch64 Image follows its documented entry requirements. Assembly entry and setup establish the initial environment before start_kernel initializes core subsystems. The precise sequence varies by architecture and config; trace actual code and don't infer a kernel failure only from no console.

## 10 · Console, earlycon and stdout-path

Kernel console selection (console=) depends on a registered console driver and device name. earlycon may enable early messages before normal console registration; /chosen/stdout-path can contribute depending on configuration. Correct physical UART wiring does not guarantee matching console settings. A silent kernel might be executing; inspect config, arguments, DT and a known-good output path.

| Symptom | Hypothesis | Evidence |
| --- | --- | --- |
| Starting kernel then silence | Handoff, early fault or console | Image, DT and protocol, known console |
| Early log then silence | Console switch, hang or reset | Last marker, timestamps and config |
| Kernel log but no login | PID1/getty/service/config | proc and init logs |
| Garbled text | UART parameters, clock or adapter | Correct capture settings |
| Bad console but kernel running | Other or no console | Independent observation |

## 11 · Boot arguments and chosen properties

Command-line parameters are parsed by kernel and early userspace components. root= identifies the intended root device for a conventional kernel mount; rootfstype, rootflags and ro/rw influence mounting. rootwait can wait for device discovery, not manufacture missing storage drivers. Verify the actual bootargs and /proc/cmdline when available. Avoid applying unrelated board arguments to the lab.

## 12 · Rootfs, initrd and initramfs

Linux always has an initial rootfs, typically ramfs/tmpfs according to config. An initramfs cpio archive is unpacked into it and may include /init; it can be built-in or supplied by firmware, with supported compression. Traditional initrd is a different initial block filesystem mechanism. Early userspace can load modules and switch root; inspect archive contents and executable dependencies.

```flow
Initial rootfs | initial filesystem
Unpack archive | files, directories, modes and symlinks
Init in initramfs | kernel attempts to exec it as PID 1
Early userspace | prepare storage, modules and root selection as appropriate
Switch root | transition to intended root and exec target init
```

## 13 · Root device dependencies and the module paradox

Mounting a block root requires a working storage path and filesystem support. If the essential driver exists only as a module inside the inaccessible rootfs, loading it requires mounting the root that depends on the driver. Resolve this through built-in support or a functioning initramfs carrying matching modules and firmware. Waiting longer cannot fix a missing prerequisite.

```bash
# Đọc file config của build đã chuẩn bị
grep -E '^(CONFIG_VIRTIO|CONFIG_VIRTIO_MMIO|CONFIG_VIRTIO_BLK|CONFIG_EXT4_FS|CONFIG_DEVTMPFS|CONFIG_BLK_DEV_INITRD)=' .config
```

## 14 · Separate device discovery from filesystem recognition

The conventional root-mount path resolves root identity, waits when configured, opens a block device and selects a supported filesystem. A device may be visible but contain the wrong partition, format or damaged image. Unknown-block and mount errors need layered diagnosis of driver, naming, partition and filesystem. Follow init/do_mounts.c in the exact kernel version and inspect early logs.

| Failure | Check | Lab remediation |
| --- | --- | --- |
| Device absent | Storage probe/config and bus | Check built-in support or initramfs |
| Wrong partition/device | Image metadata and topology | Use correct root identity |
| Unsupported filesystem | Config and image type | Provide driver or correct image |
| Damaged filesystem | Audit read-only copy | Use known-good artifact |
| Mounted but init fails | ELF, permission, interpreter and files | Check root contents and ABI |

## 15 · PID 1 and the user-space transition

Kernel initialization ultimately tries the configured init or fallback paths. A successful exec changes the address space and executable of PID 1, rather than spawning an ordinary child for init. The presence of /init or /sbin/init is insufficient if architecture, interpreter, permissions or libraries are wrong. PID 1 also has special process-management and shutdown responsibilities.

```bash
# Host: đọc artifact đã extract; thay path bằng rootfs copy của bạn
file rootfs/sbin/init
readelf -l rootfs/bin/busybox
ls -l rootfs/sbin/init rootfs/bin/sh
```

## 16 · Boot evidence and timeline

A loader's Starting kernel line usually precedes entry, a Linux version marker establishes kernel output, a root-mounted diagnostic gives another checkpoint and a marker executed by init confirms userspace. A service-ready marker has its own acceptance contract. Preserve run ID, exact artifact/config and complete log. Missing console output is not automatically proof of missing execution.

```flow
Handoff message | loader reached transfer preparation
KERNEL evidence | verified kernel marker
ROOT_MOUNT evidence | expected filesystem mounted
EXEC_INIT evidence | according to exact marker contract
PID1 evidence | init actually runs
READY evidence | independent service acceptance
```

## 17 · Lab one: offline interval audit

The C model represents named spans with start and size, validates nonzero size and overflow-safe exclusive end, checks containment in a synthetic RAM window and tests pairwise disjointness. Predict valid adjacency and intentionally overlapping ranges before running. It uses ordinary host arithmetic, not physical memory access or a complete architecture-specific boot placement algorithm.

## 18 · Complete C range-audit source

The supplied code is intentionally bounded to synthetic physical-address intervals represented as unsigned integers. Read the end, containment, disjoint and audit helpers in call order, then map each assertion to a documented invariant. Reject invalid spans before comparison, and check all pairs rather than merely sorted starts. Record actual build and execution evidence separately from expected output.

```c
/* Offline range audit: synthetic physical ranges, not board addresses. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <inttypes.h>
#include <stdio.h>
#include <limits.h>

struct span {
    const char *name;
    uint64_t lo;
    uint64_t size;
};

static bool end(struct span s, uint64_t *hi)
{
    if (s.size == 0 || s.size > UINT64_MAX - s.lo)
        return false;
    *hi = s.lo + s.size;
    return true;
}

/* Half-open intervals. Invalid intervals are rejected before comparison. */
static bool disjoint(struct span a, struct span b)
{
    uint64_t ae, be;
    return end(a, &ae) && end(b, &be) &&
           (ae <= b.lo || be <= a.lo);
}

static bool contained(struct span outer, struct span inner)
{
    uint64_t oe, ie;
    return end(outer, &oe) && end(inner, &ie) &&
           inner.lo >= outer.lo && ie <= oe;
}

static bool audit(struct span ram, const struct span *a, size_t n)
{
    for (size_t i = 0; i < n; ++i) {
        if (!contained(ram, a[i])) return false;
        for (size_t j = 0; j < i; ++j)
            if (!disjoint(a[i], a[j])) return false;
    }
    return true;
}

int main(void)
{
    const struct span ram = {"RAM", 0x10000000, 0x08000000};
    const struct span pass[] = {
        {"compressed", 0x11000000, 0x00400000},
        {"output",     0x12000000, 0x01000000},
        {"dtb",        0x13000000, 0x00010000},
        {"initramfs",  0x14000000, 0x00800000},
        {"reserved",   0x17f00000, 0x00100000},
    };
    assert(audit(ram, pass, sizeof(pass) / sizeof(pass[0])));
    assert(disjoint(pass[1], pass[2])); /* touch, not overlap */

    struct span overwrite = {"bad-dtb", 0x12fff000, 0x10000};
    assert(!disjoint(pass[1], overwrite));
    struct span outside = {"outside", 0x17ffffff, 2};
    assert(!contained(ram, outside));
    struct span wrap = {"wrap", UINT64_MAX - 3, 8};
    uint64_t hi;
    assert(!end(wrap, &hi));
    struct span empty = {"empty", 0x13000000, 0};
    assert(!end(empty, &hi));

    for (size_t i = 0; i < sizeof(pass) / sizeof(pass[0]); ++i) {
        assert(end(pass[i], &hi));
        printf("%-12s [0x%08" PRIx64 ", 0x%08" PRIx64 ")\n",
               pass[i].name, pass[i].lo, hi);
    }
    puts("PASS: adjacency, overlap, bounds, wrap, empty spans");
    return 0;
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
	python3 diagnose.py
clean:
	rm -f model
```

## 19 · Walkthrough and model output

The compressed region beginning at 0x11000000 with size 0x400000 ends exclusively at 0x11400000 inside the fixture RAM. The output region ends at 0x13000000, exactly the DTB start, so the two are adjacent and valid. A less-than instead of less-than-or-equal guard rejects legal adjacency. Test overlap, zero length, overflow and outside-RAM independently.

```bash
cd labs/t32
make check
```

## 20 · Lab two: classify root and init evidence

The Python classifier consumes documented synthetic HANDOFF, KERNEL, ROOT_MOUNT, EXEC_INIT and PID1 markers with explicitly tagged fault states. It is not a general parser of arbitrary boot logs. Validate stage progression and run identity, keep unobserved states separate and reject contradictory or malformed evidence. Compare known positive and negative fixtures, then explain which layer remains unverified.

```python
"""Synthetic log classifier. Tagged fixtures, not arbitrary real kernel logs."""
from dataclasses import dataclass

@dataclass(frozen=True)
class Result:
    last: str
    issue: str

def classify(lines):
    accepted = ("HANDOFF", "KERNEL", "ROOT_MOUNT", "EXEC_INIT", "PID1")
    rank = {name: i for i, name in enumerate(accepted)}
    last = "UNKNOWN"
    issue = "NO_MARKER"
    for raw in lines:
        line = raw.strip()
        if line in accepted:
            if last != "UNKNOWN" and rank[line] < rank[last]:
                return Result(last, "OUT_OF_ORDER")
            last = line
            issue = "NONE"
        elif line == "ROOT_ERROR":
            return Result(last, "ROOT_ERROR")
        elif line == "INIT_EXEC_ERROR":
            return Result(last, "INIT_EXEC_ERROR")
        elif line == "CONSOLE_UNKNOWN":
            return Result(last, "CONSOLE_UNKNOWN")
        elif line:
            return Result(last, "UNRECOGNIZED")
    return Result(last, issue)

def test():
    cases = [
        ([], ("UNKNOWN", "NO_MARKER")),
        (["HANDOFF", "CONSOLE_UNKNOWN"], ("HANDOFF", "CONSOLE_UNKNOWN")),
        (["HANDOFF", "KERNEL", "ROOT_ERROR"], ("KERNEL", "ROOT_ERROR")),
        (["KERNEL", "ROOT_MOUNT", "INIT_EXEC_ERROR"], ("ROOT_MOUNT", "INIT_EXEC_ERROR")),
        (["KERNEL", "ROOT_MOUNT", "EXEC_INIT", "PID1"], ("PID1", "NONE")),
        (["ROOT_MOUNT", "KERNEL"], ("ROOT_MOUNT", "OUT_OF_ORDER")),
        (["starting kernel someday"], ("UNKNOWN", "UNRECOGNIZED")),
        (["PID1"], ("PID1", "NONE")),
    ]
    for markers, expected in cases:
        actual = classify(markers)
        assert (actual.last, actual.issue) == expected, (markers, actual)
        print(f"{actual.last}: {actual.issue}")
    print("PASS: eight synthetic boot scenarios")

if __name__ == "__main__":
    test()
```

## 21 · Lab three: direct QEMU boot and controlled change

Use a known-booting QEMU AArch64 virt setup with matching Image, PL011 console and an initramfs containing a valid executable /init. A separate ext4 root requires appropriate virtio and filesystem support. Establish a baseline, change only one safe guest argument or artifact in a disposable copy, capture log and restore baseline. Record pending work if the environment is absent.

```bash
# A: direct kernel + initramfs. Dùng artifact đúng kiến trúc và format.
sha256sum Image rootfs.cpio.gz
timeout 30s qemu-system-aarch64 -M virt -cpu cortex-a57 -m 512 \
  -display none -serial stdio -monitor none -no-reboot \
  -kernel Image -initrd rootfs.cpio.gz -append 'console=ttyAMA0 rdinit=/init'
```

```bash
# B: chỉ trong guest tùy biến đã có rootfs.ext4 và kernel thích hợp
sha256sum Image rootfs.ext4
timeout 30s qemu-system-aarch64 -M virt -cpu cortex-a57 -m 512 \
  -display none -serial stdio -monitor none -no-reboot \
  -kernel Image \
  -drive if=none,id=root,file=rootfs.ext4,format=raw,readonly=on \
  -device virtio-blk-device,drive=root \
  -append 'console=ttyAMA0 root=/dev/vda rootfstype=ext4 ro rootwait'
```

## 22 · Debug: similar silence, different layers

For Starting kernel with no subsequent output, investigate image/architecture, layout, entry and console. For a kernel banner followed by a root failure, investigate discovery, identity, filesystem and dependency packaging. For mounted root but failed init, inspect executable format, interpreter and dependencies. Direct kernel boot may narrow the handoff hypothesis; it does not prove the U-Boot path works.

## 23 · Targeted source reading

Follow architecture entry and relevant boot protocol into init/main.c, command-line setup and init/do_mounts.c, then init execution. Identify callers, config guards and the lifetime of __init code rather than relying on a matching symbol name. Use Linux v6.12 source and docs corresponding to your guest. Keep build-time symbols, runtime log positions and target identity linked.

```bash
# Checkout Linux v6.12 đã chuẩn bị
git describe --tags --always
git grep -n 'start_kernel(' -- init arch/arm arch/arm64
git grep -n 'prepare_namespace' -- init
git grep -n 'run_init_process' -- init/main.c
git grep -n 'rootwait' -- init
# Checkout U-Boot v2025.01: đối chiếu command và config tương ứng
git grep -n 'U_BOOT_CMD' -- cmd/bootz.c cmd/booti.c cmd/bootm.c
```

## 24 · Engineering mindset

Independent: explain image versus vmlinux, valid DDR versus valid DTB placement, root module dependency and executable init failures without AI. Guided: follow handoff, kernel entry, console, root discovery/mount and exec in order. AI-assisted: test suggestions to fix every root failure with rootwait or reuse arbitrary memory addresses against the actual model and official boot protocol.

## 25 · Technical interview and checklist

Explain why a readable U-Boot prompt is insufficient, how ARM32 r2 and AArch64 x0 hand off DT, why overlap is checked with half-open intervals, and how initrd differs from initramfs. Explain rootwait limitations and why an existing init file may fail exec. Deliver source/artifact identity, model output and guest logs only if observed.

## 26 · Summary and next steps

T32 completes the reset-to-userspace mental model: select compatible artifacts, check memory and architecture handoff, establish kernel console and dependencies, mount root, execute PID 1 and verify service readiness. Consult U-Boot boot commands, Linux v6.12 booting, initramfs and kernel parameter documentation. T33 adds a small read-only U-Boot command within the sandbox.
