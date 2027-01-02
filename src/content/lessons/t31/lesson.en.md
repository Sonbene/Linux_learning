## 01 · From reset to a running operating system

At power-on there is no Linux shell, process, filesystem or guarantee that external RAM is usable. The CPU begins execution according to its architecture and SoC reset design. Boot is the process of establishing the dependencies that make the next program possible: valid memory, clocks, storage access, image identity and a documented CPU handoff. Not every system follows the same stage names.

## 02 · The mental model: contracts between programs

Think of successive boot programs as workers handing over prepared equipment. Each stage runs in its own environment, validates prerequisites and establishes a documented entry condition for the next. ROM may load a tiny stage, a small loader initializes DRAM, firmware establishes security or exception-level state, U-Boot selects the OS. A log marker proves only the point where it is emitted.

```flow
Reset | architecture/SoC-specific CPU entry
Boot ROM | select source and load or authenticate next stage
xPL | minimal setup, DDR when required, load larger program
Firmware and U-Boot proper | finish setup and choose image/parameters
Handoff | transfer control using architecture protocol
Linux | kernel and user space, covered in T32
```

## 03 · Reset, power and invisible prerequisites

Voltage rails, oscillators, reset lines, boot straps, fuses and security state may determine the first executable and supported boot modes. Reset vector and initial CPU state are architecture and SoC-specific; do not copy a memory address from another board. An absence of serial output does not distinguish a power issue, wrong boot source or unavailable console. Start from the documented revision and measurable prerequisites.

## 04 · Boot ROM and selection of a boot source

ROM is normally on-chip code that can use a limited set of boot media or download protocols. It locates and validates a vendor-defined image or container in a supported format. Its storage offsets, fallback policy and authentication behavior are chip-specific. ROM is neither a partition nor U-Boot itself. Consult the actual SoC boot chapter before deciding what an artifact means.

| Question | Evidence needed |
| --- | --- |
| Which source did ROM choose? | Boot straps, TRM, documented status/log |
| Which artifact did ROM accept? | Chip-specific format, size, offset and header |
| Does ROM authenticate? | Device policy, secure boot status and vendor docs |
| Does ROM log? | Debug/UART documentation, not absent text |
| Is another source tried? | Actual boot order and fallback conditions |

## 05 · SRAM versus external DDR

On-chip SRAM may be available before external DRAM timing is configured, but has limited capacity. Code, data, BSS, stack and temporary buffers all compete for that budget. DDR provides much larger working memory once controller and PHY are ready. A file that fits into SRAM does not necessarily have a runtime footprint that fits. Use linker/map evidence and the exact memory constraints.

```formula
Synthetic SRAM capacity :: 128 × 1024 = 131072 :: bytes
Non-code overhead :: (16 + 12 + 8) × 1024 = 36864 :: bytes for other runtime needs
Remaining code/data budget :: 131072 − 36864 = 94208 :: bytes
Chosen footprint :: 90 × 1024 = 92160 :: bytes
Remaining margin :: 94208 − 92160 = 2048 :: bytes before additional alignment requirements
```

## 06 · Linker scripts, VMA, LMA and startup

The linker assigns addresses to code, initialized data, BSS and other sections. VMA is the address used during execution, LMA is where section contents are loaded from. Startup code may copy initialized data, clear BSS and establish stack or relocation. Inspect ELF headers, sections and map output instead of assuming file size, load location and entry are identical.

```bash
# Đọc artifact ELF của một build riêng, không chạy trên board
file u-boot-spl
readelf -h u-boot-spl
readelf -l u-boot-spl
readelf -S u-boot-spl
size u-boot-spl
```

## 07 · SPL, TPL and VPL

A full U-Boot proper image may exceed the early SRAM budget or support unavailable drivers. U-Boot xPL variants split functionality so a small stage can satisfy ROM constraints and prepare later stages. SPL is secondary program loader; TPL and VPL support particular configurations and boot flows. These stages are optional and board-specific. Review the actual build configuration and image layout.

```flow
Limited SRAM | full loader may not fit
Build xPL | minimal features and drivers
DRAM setup | correctly configure controller and PHY
Load image | check header, range and policy
Jump | hand off to next stage
```

## 08 · DDR initialization and warm-only failures

The DRAM controller and PHY configure timing, signaling and training according to memory devices and board topology. A warm reset may preserve conditions that a cold start does not, hiding missing initialization. A brief successful read is not complete memory validation. Compare authorized cold and warm runs with identical artifacts; log stage markers and investigate power/clock/training before blaming the next image.

## 09 · ARM64 firmware and exception levels

AArch64 supports exception levels with EL0 generally for applications, EL1 for OS kernels, EL2 for virtualization when present and EL3 for secure monitor on implementations that support it. TF-A may participate in platform-specific firmware handoffs. The loader must satisfy the target Linux boot protocol, not simply jump to an address. Inspect the actual platform configuration rather than assuming every board uses TF-A.

```flow
ROM or initial firmware | platform-specific entry
SPL and firmware | prepare DRAM and optional components
Secure monitor | TF-A BL31 on some ARM64 systems
Non-secure payload | platform-specific U-Boot or OS
Linux | architecture-defined CPU state
```

## 10 · U-Boot proper and initialization phases

Read U-Boot v2025.01 Board Initialisation Flow. Architecture startup and optional lowlevel_init handle minimum prerequisites. board_init_f usually runs before relocation, establishes initial stack/global data and prepares relocation; board_init_r continues after relocation with the full environment. Actual callbacks/configuration vary. Follow selected architecture and build guards before assuming a function ran.

```bash
# Trong checkout U-Boot do bạn chuẩn bị với tag đúng
git describe --tags --always
git grep -n 'board_init_f(' -- common/spl common/board_f.c
git grep -n 'board_init_r(' -- common/spl common/board_r.c
git grep -n 'board_boot_order' -- common/spl
```

## 11 · Environment and image selection

The U-Boot environment stores named variables for boot policy and command expansion. Compile-time or generated defaults, RAM state and persistent backend may differ. Inspect which environment supplied selected paths, arguments and boot order. Editing RAM state is not a durable change, and persistence is backend-specific. Keep the verified default and use only a disposable environment for experiments.

| Concept | Role | Not equivalent to |
| --- | --- | --- |
| RAM environment | Current session configuration | Persistent storage |
| Default environment | Build-provided values | All boards identical |
| Boot target | Candidate source or method | Guaranteed kernel execution |
| Boot command | Selection and handoff logic | ROM boot order |
| Menu or console | Diagnostics when available | Permission to modify production data |

## 12 · Storage, partitions and filesystems

A storage medium exposes data in an access protocol and addressing unit; a partition describes a region; a filesystem maps paths and directory metadata within a region. ROM may read a fixed position without any filesystem, whereas a later loader may find named images. Keep byte versus block units explicit and inspect artifact type and partition identity without modifying production media.

```formula
Start :: 2048 × 512 = 1048576 :: byte position in model file
Extent :: 8192 × 512 = 4194304 :: bytes
Exclusive end :: 1048576 + 4194304 = 5242880 :: bytes
```

## 13 · Standard boot and ordered candidates

U-Boot standard boot models a bootdev, bootmeth and resulting bootflow candidate. Older boards may instead use environment scripts or distro boot conventions. Discovery order, configuration and failures determine which valid candidate wins. Seeing a kernel file in storage says nothing about selection. Capture the chosen path, device, configuration and boot log for independent comparison with the intended release.

## 14 · Image metadata, FIT and verified boot

A raw image relies on an external convention for architecture, entry, size and compression. Legacy uImage has a header; FIT can describe multiple images/configurations, hashes and signatures. A hash detects corruption but is not authentication if the manifest can also be replaced. Signature verification must use trusted keys and enforced policy. Match the configuration to board revision; do not treat image parsing as health acceptance.

## 15 · UART console and physical limits

Serial output depends on UART clocks, mux, direction, wiring, line voltage, baud and the receiver. TTL/CMOS and RS-232 electrical levels are different; a connector alone does not establish safe voltage. Follow the schematic and approved adapter configuration. A missing banner can mean no execution or merely no output path. A readable marker is useful but not a complete hardware test.

## 16 · Read the boot log as evidence

Attach each marker to the precise source location and condition that emits it. A message immediately before DDR initialization establishes less than one after verified completion. Some stages are intentionally silent; missing lines remain unobserved, not proven failed. Record run identity, stage ordering, capture start, complete output and build provenance so mixed or replayed logs do not produce a false diagnosis.

| Fixture observation | Permitted conclusion | Unknown |
| --- | --- | --- |
| ROM and SPL | Two markers observed | DDR, proper and handoff |
| UBOOT with late capture | U-Boot marker observed | ROM/SPL logging |
| HANDOFF | Reached transfer request marker | Kernel execution |
| No marker | Insufficient evidence | Cannot assume ROM failed |
| Backwards stage in one run | Audit conflicting fixture | Reset or mixed capture |

## 17 · Lab one: a synthetic marker contract

The C evidence parser accepts run-specific markers for ROM, SPL, DDR, UBOOT and HANDOFF in modeled order. It tracks observed stage bits, latest observation and rejection count. Later markers may appear without earlier ones; those earlier stages remain unobserved. Reject malformed text, wrong run IDs and backwards stages before updating state. This fixture is not a universal boot-log parser.

## 18 · Complete C source and build

Read the exact distributed model and Makefile below. Trace parser input, allowed stage names, run identity, bit updates and rejected messages. The program operates on fixed synthetic strings in normal host memory, without loading firmware or accessing hardware. Predict the state for every test case before compiling and compare the actual process exit status and output with the independent assertions.

```c
/* Synthetic evidence parser: deliberately NOT a ROM/U-Boot log parser. */
#include <assert.h>
#include <errno.h>
#include <limits.h>
#include <stdlib.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>

enum stage { ROM, SPL, DDR, UBOOT, HANDOFF, COUNT };
static const char *const names[] = {"ROM", "SPL", "DDR", "UBOOT", "HANDOFF"};
enum result { ACCEPT, MALFORMED, OTHER_RUN, REGRESSION };

struct evidence {
    unsigned run;
    unsigned seen;
    int last;
    unsigned rejected;
};

static struct evidence start(unsigned run)
{
    return (struct evidence){ .run = run, .last = -1 };
}

static enum result feed(struct evidence *e, const char *line)
{
    const char *prefix = "ELM run=";
    const char *tag = " stage=";
    char *tail;
    if (strncmp(line, prefix, strlen(prefix)) != 0 ||
        line[strlen(prefix)] < '0' || line[strlen(prefix)] > '9') {
        e->rejected++;
        return MALFORMED;
    }
    errno = 0;
    unsigned long run = strtoul(line + strlen(prefix), &tail, 10);
    if (errno == ERANGE || run > UINT_MAX ||
        strncmp(tail, tag, strlen(tag)) != 0) {
        e->rejected++;
        return MALFORMED;
    }
    const char *token = tail + strlen(tag);
    if (run != e->run) {
        e->rejected++;
        return OTHER_RUN;
    }
    int s = -1;
    for (int i = 0; i < COUNT; ++i)
        if (!strcmp(token, names[i])) s = i;
    if (s < 0) {
        e->rejected++;
        return MALFORMED;
    }
    if (s < e->last) {
        e->rejected++;
        return REGRESSION;
    }
    e->seen |= 1u << (unsigned)s;
    e->last = s;
    return ACCEPT;
}

static bool observed(const struct evidence *e, enum stage s)
{
    return (e->seen & (1u << (unsigned)s)) != 0;
}

static void report(const struct evidence *e)
{
    printf("run=%u last=%s rejected=%u\n", e->run,
           e->last < 0 ? "UNKNOWN" : names[e->last], e->rejected);
    for (int s = 0; s < COUNT; ++s)
        printf("  %s=%s\n", names[s],
               observed(e, (enum stage)s) ? "observed" : "unobserved");
}

int main(void)
{
    struct evidence a = start(7);
    assert(feed(&a, "ELM run=7 stage=ROM") == ACCEPT);
    assert(feed(&a, "ELM run=7 stage=SPL") == ACCEPT);
    assert(feed(&a, "DDR failed!") == MALFORMED);
    assert(a.last == SPL && !observed(&a, DDR));
    assert(feed(&a, "ELM run=8 stage=UBOOT") == OTHER_RUN);
    assert(feed(&a, "ELM run=7 stage=ROM") == REGRESSION);
    assert(feed(&a, "ELM run=7 stage=DDR junk") == MALFORMED);
    report(&a);

    struct evidence b = start(8);
    assert(feed(&b, "ELM run=8 stage=UBOOT") == ACCEPT);
    assert(feed(&b, "ELM run=8 stage=UBOOT") == ACCEPT);
    assert(feed(&b, "ELM run=8 stage=HANDOFF") == ACCEPT);
    assert(!observed(&b, ROM) && !observed(&b, SPL));
    assert(!observed(&b, DDR) && b.last == HANDOFF);
    report(&b);

    struct evidence c = start(9);
    assert(feed(&c, "ELM run=9 stage=KERNEL") == MALFORMED);
    assert(c.last == -1 && c.seen == 0);
    assert(feed(&c, "ELM run=-1 stage=ROM") == MALFORMED);
    assert(feed(&c, "ELM run=9999999999999999999999999999999 stage=ROM") == MALFORMED);
    report(&c);
    puts("PASS: capture gaps, run boundary and misleading marker rejection");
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
clean:
	rm -f model
```

## 19 · Walkthrough: marker state and invariants

For run 7 initialize no observed stage and last = -1. ROM and SPL set their corresponding bits. A noncontract DDR failure message does not count as a stage; a different run and backward ROM after SPL are rejected. The latest observed checkpoint never regresses and invalid input never advances it. Explain how missing stages differ from a failed stage and why duplicate evidence is not independent proof.

```formula
Initial state :: seen = 0 :: no accepted markers
ROM :: seen = 1 :: set bit zero
SPL :: seen = 1 + 2 = 3 :: set bit one, preserve ROM
Different run :: seen = 3 :: run seven state unchanged
UBOOT in run eight :: seen = 8 :: separate instance sees bit three
HANDOFF in run eight :: seen = 8 + 16 = 24 :: set bit four without inventing earlier bits
```

## 20 · Run the model and negative cases

Expected fixture output includes run 7 last SPL with four rejects, run 8 last HANDOFF with no rejects and earlier ROM/SPL/DDR unobserved, and run 9 UNKNOWN with three rejects. Compare actual stdout rather than pasting predictions as logs. Mutate one malformed input in a copy and predict which assertion detects it. No observed hardware boot is claimed.

```bash
cd labs/t31
make check
# Khi làm thí nghiệm, sao chép thư mục trước rồi sửa đúng một dòng.
```

## 21 · Lab two: QEMU firmware versus direct kernel

Use an authorized disposable QEMU AArch64 environment, matching U-Boot v2025.01 qemu_arm64 build if available, and a known bootable kernel/rootfs system. Compare entry through U-Boot proper with direct kernel loading, documenting different handoffs. Neither reproduces a physical SoC Boot ROM, actual DDR training or secure storage. If tools/artifacts are absent, record the guest test as pending.

```bash
# Trong checkout U-Boot v2025.01 đã chuẩn bị, toolchain AArch64
make O=out qemu_arm64_defconfig
make O=out CROSS_COMPILE=aarch64-linux-gnu- -j2
sha256sum out/u-boot.bin
# QEMU virt dùng firmware image compatible, không attach storage thật
timeout 30s qemu-system-aarch64 -M virt -cpu cortex-a57 -m 512 \
  -display none -serial stdio -monitor none -no-reboot -bios out/u-boot.bin
```

## 22 · Lab three: trace source and artifacts

Inspect U-Boot v2025.01 Board Initialisation Flow and SPL boot documentation. Trace board_init_f, board_init_r, board_boot_order and relevant xPL configuration through real callers/build guards. Identify the produced artifacts, compiled features and map information, then connect them to markers. Build paths alone do not establish which image ROM or a later stage actually selected.

## 23 · Debug: SPL banner but no full prompt

A visible SPL banner proves that execution reached its print site, not that DDR succeeded. Conversely the missing U-Boot banner does not establish ROM failure. Form hypotheses for memory initialization, image loading/verification, relocation and console state. Check the last exact marker, matching image/build identity and known-good cold/warm comparisons; alter one variable at a time in the disposable lab.

```flow
Baseline | known-good log and matching revision/hash
Last marker | locate actual emit site
Hypotheses | DDR, image, verification, handoff, console or reset
One variable | change one guest or fixture condition
Validation | observe post-event and destination marker
Rollback | return to known-good artifact and report limits
```

## 24 · Engineering mindset

Independent: draw the boot chain and memory prerequisites from memory, then verify against source; predict model rejection cases. Guided: trace reset, first executable, SRAM, DDR, later artifact and handoff in order. AI-assisted: challenge advice treating all ARM boards as MLO-based or guessing ROM offsets, and demand the exact vendor boot contract, build evidence and safe experiment.

## 25 · Interview and knowledge checkpoint

Explain why Linux cannot simply execute at every reset, why SPL may need to fit SRAM, how file size differs from runtime footprint and how image metadata guides selection. Discuss exception levels and console limitations. Distinguish a marker before an operation from one after verified success, specify two hypotheses for a warm-only boot, and propose evidence to separate them.

## 26 · Summary and bridge to kernel handoff

Boot is a chain of prepared execution environments: reset, ROM, small loader, memory initialization, optional firmware and full bootloader. Keep platform-specific details and generic principles separate. Use U-Boot v2025.01 initialization and xPL documentation, SoC TRM and Linux boot protocol as references. T32 follows the selected image through kernel entry, root mount and PID 1.
