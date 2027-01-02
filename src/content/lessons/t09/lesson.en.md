## 01 · A reproducible kernel: why use a separate guest?

T08 established target ABI and release discipline. Now create a controlled ARM guest with a known kernel, root filesystem, device description, SDK and preserved build tree. A module must be built for that kernel's configuration and ABI, not whichever Linux happens to be running on the laptop.

```flow
Buildroot configuration | Pin machine, toolchain, kernel and packages.
Kernel build | Produce configured kernel and retained build artifacts.
Rootfs | Assemble guest userspace and P1 overlay.
QEMU system | Boot the intended modeled machine.
Evidence | Capture kernel release, command line and guest probe.
Module KDIR | Preserve the matching full configured build tree.
```

Use a disposable VM/snapshot for kernel modules, never load teaching modules on a production host.

## 02 · Host, guest hardware model and guest OS

QEMU is a process on the host. In system mode it models guest CPU, memory and devices; the guest kernel manages guest virtual and physical memory. Guest physical addresses are not host pointers. The host kernel provides resources to QEMU, while the guest kernel handles guest system calls.

In user mode no separate guest kernel is booted. Identify the environment with the actual guest console and uname, not the architecture of a binary launched by an emulator.

## 03 · Linux source tree versus build tree

The source tree contains architecture code, kernel core, memory management, VFS, drivers, internal headers, UAPI and build scripts. The build tree contains configuration, generated architecture/configuration headers, objects, linked vmlinux, boot artifacts and module metadata. An out-of-tree build can separate source and output.

Refer to the tagged source for mechanism study. For external module compilation retain the matching configured build tree and toolchain. A source archive or generic headers alone may omit generated information required for module compatibility.

## 04 · Kconfig and the dependency graph

Kconfig symbols have types such as bool, tristate, string and integer. A tristate y selects built-in support, m a loadable module and n disabled; dependencies constrain valid choices. Not every symbol supports modules. CONFIG_MODULES controls module support, and module unload support is a separate option.

```flow
Kconfig definitions | Declare types, defaults and dependencies.
Configuration UI | Choose a valid combination.
.config | Record the selected symbol values.
Generated headers | Expose configuration to compiled code.
Kbuild | Select objects for built-in or module outputs.
Kernel artifact | Reflect that exact configuration.
```

Record actual .config files rather than trusting a menu screenshot.

## 05 · Kbuild and compiler selection

ARCH selects the kernel architecture directory, e.g. arm for ARM32 or arm64 for AArch64. CROSS_COMPILE is normally the tool prefix, including its trailing hyphen, not a path ending in gcc. HOSTCC builds host utilities; target compiler builds guest kernel code.

Use the chosen Buildroot toolchain and correct build-tree location. Verify the compiler triple and output artifacts. Changing config, compiler or source can require rebuilding; retain a manifest linking them.

```bash
# Khi đã có source và toolchain đúng, minh họa standalone:
# make -C "$KSRC" O="$KOUT" ARCH=arm CROSS_COMPILE="$PREFIX" multi_v7_defconfig
# make -C "$KSRC" O="$KOUT" ARCH=arm CROSS_COMPILE="$PREFIX" zImage dtbs modules
# make -s -C "$KOUT" ARCH=arm CROSS_COMPILE="$PREFIX" kernelrelease
```

## 06 · vmlinux, Image, zImage, bzImage, DTB and modules

| Artifact | Purpose |
|---|---|
| vmlinux | Linked ELF kernel; symbols/debug data depending on config |
| Image | Architecture-specific raw kernel image |
| zImage | Common compressed ARM boot image |
| bzImage | x86 boot format, not simply a generic gzip file |
| DTB | Compiled device description |
| .ko | Loadable module artifact |

Use the boot format expected by the selected architecture and QEMU machine. File names alone do not identify bitness or source revision. Preserve vmlinux for debugging even when booting a different image format.

## 07 · Boot chain and start_kernel

On real hardware reset enters platform-specific ROM/boot code; early firmware or bootloader initializes hardware and loads the kernel, DTB and optional initramfs under a boot protocol. QEMU direct -kernel loading can bypass these physical stages while supplying a modeled machine.

```flow
Boot entry | Establish architecture-defined initial state.
Architecture setup | Initialize machine-specific state and memory information.
start_kernel | Initialize core kernel facilities and drivers.
Root preparation | Unpack initramfs or mount the root device.
PID 1 | Execute the chosen initial userspace program.
```

Compare kernel banner and command line with intended artifacts. A successful boot does not verify the physical bootloader or board timing.

## 08 · Root filesystem, initramfs and PID 1

The root filesystem provides /bin, /sbin, /lib, /etc, applications and mount locations. An ext2 image is a block filesystem representation; an initramfs is commonly a cpio archive unpacked into an in-memory root. An earlier userspace init can load modules and prepare the final root before switching to it.

A direct root device without initramfs requires the necessary storage and filesystem support before root can be mounted. PID 1 is the first userspace process and has special lifecycle responsibilities. Distinguish the kernel's root mount from login/service startup.

```bash
# Chỉ trong guest sau boot:
uname -r
uname -m
cat /proc/cmdline
ls -l /sbin/init
ps
cat /proc/mounts
ls /sys
```

## 09 · Serial console and observation

The QEMU UART model sends output to a selected host backend. Serial console selection in the guest command line must match the modeled hardware and driver. VExpress commonly uses PL011/ttyAMA0 with the documented configuration, but verify against the actual machine and README.

Kernel console output and a userspace login getty are separate: kernel messages can appear without a login prompt. Capture serial logs, kernel release and boot arguments to determine the last successful stage.

## 10 · Select Buildroot revision and Linux 6.12.y

Buildroot assembles a toolchain, packages, kernel and root filesystem image using configuration and Make rules. Pin an official release/tag and record source identity; choose the VExpress defconfig and read the matching README. Configure the 6.12.y kernel version supported by the chosen build setup.

Do not assume a generic command or defconfig from a different release is correct. Verify that the requested kernel version, toolchain and machine all agree. If dependencies or access are unavailable, document the unexecuted stage rather than fabricating outputs.

```bash
# Trong checkout Buildroot đã pin:
git rev-parse HEAD
make list-defconfigs | grep qemu_arm_vexpress
cat board/qemu/arm-vexpress/readme.txt
make qemu_arm_vexpress_defconfig
grep -E '^BR2_(arm|LINUX_KERNEL.*VERSION|LINUX_KERNEL.*DTS|TARGET_ROOTFS)' .config
make menuconfig
```

## 11 · Full kernel build and retain KDIR

Use the matching configuration flow to enable needed module support, serial console, storage and root filesystem facilities. Build the complete kernel and root filesystem, not just a separate source tree. Preserve Buildroot .config, kernel .config, generated headers, kernelrelease, Module.symvers and actual compiler path.

A successful modules_prepare can create some prerequisites, but it is not a substitute for a full build when symbol versioning requires Module.symvers. Keep artifacts tied to the exact running guest and verify versions before loading.

```bash
# Buildroot root; cấu hình mô-đun và unload:
make linux-menuconfig
# CONFIG_MODULES=y, CONFIG_MODULE_UNLOAD=y; ghi MODVERSIONS
make
ls -lh output/images
find output/build -maxdepth 1 -type d -name 'linux-*'
ls output/host/bin/*-gcc
```

## 12 · Boot QEMU ARM32 VExpress with a snapshot

Follow the README of the exact Buildroot revision. The example VExpress configuration commonly uses zImage, vexpress-v2p-ca9.dtb and a rootfs.ext2 SD image with serial console. Confirm every path exists, matches the selected image and uses the intended machine.

Use the snapshot option according to the documented QEMU behavior to avoid modifying the original disk image through ordinary guest writes. Do not attach a production host disk. Compare the observed boot banner, uname, command line and root device.

```bash
# Buildroot root, kiểm README trước
test -r output/images/zImage
test -r output/images/vexpress-v2p-ca9.dtb
test -r output/images/rootfs.ext2
qemu-system-arm -M vexpress-a9 -smp 1 -m 256 \
  -kernel output/images/zImage \
  -dtb output/images/vexpress-v2p-ca9.dtb \
  -drive file=output/images/rootfs.ext2,if=sd,format=raw \
  -append 'console=ttyAMA0,115200 rootwait root=/dev/mmcblk0' \
  -display none -serial stdio -snapshot -nic none
```

## 13 · Integrate P1 using a rootfs overlay

Build the collector with the actual Buildroot SDK compiler, not an unrelated distribution compiler. Query its triple, sysroot and version and inspect the resulting ELF. A rootfs overlay supplies additional files at defined locations when Buildroot assembles the image.

Place the P1 program and private test fixture in the overlay, rebuild the image and boot the intended guest. Confirm the artifact hash and runtime libraries; a native host executable cannot be assumed to work in ARM32 userspace.

```bash
test -x "$CC_TARGET" && test -f "$LABS/t07/collector.c"
OVERLAY=$(mktemp -d)
mkdir -p "$OVERLAY/usr/bin"
"$CC_TARGET" -std=c11 -O2 -Wall -Wextra -Werror \
  "$LABS/t07/collector.c" -o "$OVERLAY/usr/bin/collector"
"$CC_TARGET" -std=c11 -O2 -Wall -Wextra -Werror \
  "$LABS/t09/guest_probe.c" -o "$OVERLAY/usr/bin/guest_probe"
install -m 755 "$LABS/t09/smoke.sh" "$OVERLAY/usr/bin/smoke-p1"
file "$OVERLAY/usr/bin/collector"
readelf -lW "$OVERLAY/usr/bin/collector"
printf 'overlay=%s\n' "$OVERLAY"
# Thêm absolute path overlay vào menuconfig, make và kiểm images.
```

## 14 · C probe: verify the actual execution environment

The guest_probe.c example reports uname information, sysconf values, process identity and boot command line when accessible. A pointer's size characterizes the running executable's ABI, which may differ from kernel bitness under compatibility modes. Page size is a runtime property; do not hard-code 4096.

Compare the actual probe output with the manifest and intended guest. The probe does not inspect physical hardware timing or internal kernel state.

```c
#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <string.h>
#include <sys/utsname.h>
#include <unistd.h>
int main(void)
{
    struct utsname u;
    if (uname(&u) < 0) { perror("uname"); return 1; }
    printf("kernel=%s machine=%s\n", u.release, u.machine);
    printf("pid=%ld pagesize=%ld pointer=%zu\n",
           (long)getpid(), sysconf(_SC_PAGESIZE), sizeof(void *));
    FILE *f = fopen("/proc/cmdline", "r");
    if (!f) { perror("/proc/cmdline"); return 2; }
    char line[256];
    fputs("cmdline=", stdout);
    while (fgets(line, sizeof line, f))
        if (fputs(line, stdout) == EOF) { fclose(f); return 3; }
    int err = ferror(f);
    if (fclose(f) == EOF || err || fflush(stdout) == EOF) return 3;
    return 0;
}
```

## 15 · Smoke-test P1 in the guest and state its limits

Run the context probe before the collector. The supplied smoke test writes a known binary payload A NUL B, compares exact output and validates a truncated prefix's failure behavior. Record exit status, stdout and stderr separately.

These small cases establish selected guest user-space execution and protocol behavior; they do not replace T08's 10,000-record oracle, real UART testing or long-duration qualification. If the guest cannot boot, do not claim the smoke test passed.

```bash
#!/bin/sh
# Execute in lab guest, with collector/probe in PATH.
set -eu
guest_probe
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
printf '\245\003\000\000A\000B\172' > "$tmp/input"
collector 3000 < "$tmp/input" > "$tmp/out" 2> "$tmp/log"
printf '0 3 410042\n' > "$tmp/expected"
cmp "$tmp/out" "$tmp/expected"
grep -Fx 'accepted=1 status=0' "$tmp/log"
printf '\245\003\000' > "$tmp/truncated"
rc=0
collector 3000 < "$tmp/truncated" > "$tmp/out" 2> "$tmp/log" || rc=$?
test "$rc" -eq 3
test ! -s "$tmp/out"
grep -Fx 'accepted=0 status=3' "$tmp/log"
echo 'PASS: P1 smoke in current environment'
```

## 16 · Kernelrelease, vermagic and symbol versioning

uname -r reports the running kernel release. make kernelrelease reports the configured build tree's release, including relevant local version inputs. Module .modinfo includes vermagic and other metadata; inspect architecture and release before loading.

With CONFIG_MODVERSIONS, exported symbol CRC information matters; matching release text is necessary but not sufficient to prove compatibility. Configuration, toolchain, source, module-signing policy and other loader checks also matter. Never use forced loading to bypass a mismatch.

## 17 · Release gate: check basic prerequisites

The script accepts the running guest release, KDIR and matching build arguments. It verifies configuration, kernelrelease, required module/unload settings and nonempty Module.symvers when versioning is enabled. Use the guest's actual release value, not uname from the development host.

A gate can reject known incorrect inputs early. It cannot certify all kernel ABI/security conditions or prove module runtime safety. Record its observed output and confirm the resulting module's architecture and metadata separately.

```bash
#!/bin/sh
# Compare observed guest uname -r (argument 1) to actual prepared build tree.
set -eu
if [ "$#" -lt 2 ]; then
    echo "usage: $0 GUEST_RELEASE KDIR [make args...]" >&2
    exit 2
fi
guest=$1
kdir=$2
shift 2
test -r "$kdir/.config" || { echo "missing .config" >&2; exit 2; }
built=$(make -s --no-print-directory -C "$kdir" "$@" kernelrelease)
printf 'guest=%s\nbuild=%s\n' "$guest" "$built"
if [ "$guest" != "$built" ]; then
    echo "FAIL: release mismatch" >&2
    exit 1
fi
grep -q '^CONFIG_MODULES=y$' "$kdir/.config" || {
    echo "FAIL: modules disabled" >&2; exit 1;
}
grep -q '^CONFIG_MODULE_UNLOAD=y$' "$kdir/.config" || {
    echo "FAIL: module unloading disabled" >&2; exit 1;
}
if grep -q '^CONFIG_MODVERSIONS=y$' "$kdir/.config" && [ ! -s "$kdir/Module.symvers" ]; then
    echo "FAIL: MODVERSIONS needs full-build Module.symvers" >&2; exit 1
fi
echo "PASS: basic release/config gate (not proof of ABI identity)"
```

```bash
# Host sau boot, đặt GUEST_RELEASE/KDIR/PREFIX từ actual:
sh check_release.sh "$GUEST_RELEASE" "$KDIR" ARCH=arm CROSS_COMPILE="$PREFIX"
test -s "$KDIR/vmlinux"
grep -E '^CONFIG_MODULES=|^CONFIG_MODULE_UNLOAD=|^CONFIG_MODVERSIONS=' "$KDIR/.config"
```

## 18 · Manifest for a reproducible build

Record Buildroot revision and config, kernel source revision/version and config, toolchain triple/version, QEMU version, boot command, hashes of kernel/DTB/rootfs/vmlinux/Module.symvers/P1 and relevant build arguments. Include the actual guest probe and test results.

Preserve a matching build tree or repeatable reconstruction procedure. Distinguish a hash of an image from the release banner of a booted guest; both help detect stale artifacts.

```bash
qemu-system-arm --version
sha256sum output/images/zImage output/images/vexpress-v2p-ca9.dtb output/images/rootfs.ext2
sha256sum "$KDIR/.config" "$KDIR/vmlinux"
# Nếu có Module.symvers, lưu checksum của file thực.
```

## 19 · Debug mismatched image, DTB or root parameter

| Symptom | First check |
|---|---|
| QEMU cannot load kernel | Host path, readability, selected file |
| Unexpected release banner | Artifact hash and launcher paths |
| No console | Machine, DTB, console option and serial backend |
| rootwait | Root parameter, built-in storage driver, device availability |
| Root mount failure | Filesystem support and image |
| Kernel booted but no login | PID 1, init configuration and getty |

Determine the earliest missing evidence. Do not randomly change root parameters, DTB and image simultaneously.

## 20 · Debug a module built for the wrong kernel

A module compiled against /lib/modules/$(uname -r)/build on an x86-64 host cannot be assumed to load into an ARM guest. Inspect ELF machine, vermagic, guest release, .config and actual SDK. If symbol versioning is enabled, check the matching full build artifacts.

A loader rejection before init is different from an init function returning a failure after acquiring resources. Do not attempt to overcome incompatibility by force. Rebuild against the intended guest's KDIR.

## 21 · Read kernel source and relate it to hardware

In Linux 6.12 inspect init/main.c around start_kernel, setup_arch, rest_init and later kernel initialization; follow where the first userspace program is launched. Study arch/arm machine setup and the module-loader source for the selected version.

Use source to explain ordering and dependencies, not as a substitute for the target's documentation. A simulated machine can exercise Linux mechanisms, but its device behavior need not match a physical board.

## 22 · Engineering Mindset

Challenge the claims that running qemu-arm proves an ARM kernel boot, host headers are enough because both systems use Linux, or modules_prepare generates all required symbol metadata. Design evidence for each: actual guest uname, ELF inspection, KDIR release/config and Module.symvers.

Predict which failed dependency would stop a direct root mount. Identify what your boot logs prove and what remains unknown on a physical target.

## 23 · Six sessions and completion criteria

1. Pin Buildroot and read the matching machine README.
2. Configure Linux, build the kernel/rootfs and retain artifacts.
3. Boot a snapshot and capture serial/context evidence.
4. Cross-build the collector/probe, integrate overlay and run guest smoke.
5. Run the release gate and verify manifest and metadata.
6. Review boot dependencies and record actual versus pending outcomes.

## 24 · Worked example: circular dependency between root driver and module

Assume the root image is on a modeled SD device. The kernel needs the controller driver, MMC/block path and filesystem support to mount it. If the only copy of the required driver is a module stored on that unmounted root, the kernel cannot read the module to mount the filesystem.

```flow
Root image | Contains userspace and possible modules.
Needed driver | Required before the root device can be accessed.
Circular dependency | Module is inaccessible until root is mounted.
Resolution A | Build required early drivers into kernel.
Resolution B | Include necessary modules/tools in an appropriate initramfs.
```

Map dependencies before changing Kconfig. Capture the boot error and verify the corrected path in the disposable guest.
