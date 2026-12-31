## 01 · Kernel có thể tái tạo: vì sao cần guest riêng?

T08 đã có P1 và biết vì sao ứng dụng cùng architecture vẫn có thể chạy sai rootfs. Bước tiếp theo là sở hữu Linux target do mình build, hiểu hardware model, kernel, DTB, root filesystem, toolchain và build tree. Không nạp module lên laptop, Android hay board đang vận hành. VM riêng có thể bỏ và tạo lại cho phép thử driver trong môi trường có kiểm soát. Mục tiêu: boot tới shell ba lần, xác minh uname -r và /proc/cmdline, chạy P1 bằng SDK cùng guest, giữ đúng KDIR cho T10. Không cần phần cứng vật lý.

Image tải ngẫu nhiên có thể cho shell nhưng không cho source/config/compiler đã sinh kernel; khi .ko invalid module format, khó phân biệt source lỗi hay tree sai. Ta chọn Buildroot pin release/commit và Linux 6.12.y làm baseline. QEMU VExpress-A9 là board ARM32 ảo có DT, UART console và SD, không phải board thật. Lệnh boot phải đối chiếu README của bản đã chọn, không coi template là log đã chạy. Build đầu có thể tốn nhiều giờ, host cần đủ disk/RAM/network. Có thể thêm tuần đệm để build và test thật, đừng giả lập kết quả.

```flow
Host | Git, make, compiler, Buildroot, QEMU chạy trên máy phát triển.
Kconfig / Kbuild | Chọn capability, sinh target objects, vmlinux, image, DTB và module.
Rootfs | BusyBox/init, libc/loader, /dev, /proc, /sys và P1.
QEMU system | ARM CPU, RAM, MMIO, IRQ, SD model và serial console ảo.
Guest kernel | Boot, init drivers, mount root, exec PID 1.
Evidence | Serial log, uname, cmdline, hash artifact và KDIR đúng build.
```

## 02 · Host, guest hardware và guest operating system

### Mô hình trực quan

QEMU process chạy trên host Linux. Bên trong process đó, QEMU mô phỏng registers CPU, guest physical memory và thiết bị. Guest kernel dùng MMU của kiến trúc mô phỏng quản guest virtual address. Guest physical address không phải địa chỉ host pointer; QEMU giữ mapping riêng. Khi app gọi syscall, CPU ảo trap vào guest kernel, khác QEMU user mode T08 (dịch syscall tới host). VM có kernel release, module table, scheduler, PID 1, rootfs riêng. Module guest không trở thành module host.

VExpress-A9 chọn machine model và CPU ARMv7-A, DT mô tả resource cho kernel. Không phải DT tự khám phá mọi hardware; driver dùng description và subsystem. Timing IRQ, serial, cache và DMA model không nhất thiết giống silicon. Lab chỉ boot, protocol và lifecycle. Board thật cần bootloader, power, clock, pinctrl, storage, DTB đúng revision. Không copy DT QEMU sang board thật.

Khi error, xác định lớp: QEMU không mở file là host path; panic mount root là guest driver/filesystem; login prompt thiếu có thể console/init; collector not found là ABI/loader; .ko invalid format là kernel/module build. Tách host stderr và serial. Đừng sửa driver khi QEMU chưa đọc image. Không attach host physical disk vào lab ảo.

## 03 · Cấu trúc Linux source và quan hệ với build tree

init/main.c chứa high-level boot path; arch/arm chứa arch/machine code; mm memory, fs VFS/filesystems, drivers subsystem; kernel/module/main.c module loader; include/linux internal, include/uapi cho interface user space. scripts/Makefiles điều phối build. UAPI tương đối ổn định, internal ABI không bảo đảm across builds. Đọc source theo tag Linux 6.12, không theo dòng số cũ.

Clone kernel chưa phải prepared build tree. Kconfig tạo .config, Kbuild tạo generated headers, architecture offsets, release, objects, Module.symvers và vmlinux. Với O= riêng, source dir khác output dir. KDIR cho external module là kernel build/output tree đã chuẩn bị. /usr/include/linux trên host là UAPI headers dùng để compile ứng dụng, không đủ module. Distro /lib/modules/<release>/build thường trỏ headers/build tree phù hợp kernel distro, nhưng host không phải guest. Em sẽ build module bằng cross compiler trên host với tree Buildroot, chỉ transfer .ko vào guest. Không cần compiler/kernel source trong rootfs nhỏ.

## 04 · Kconfig và dependency graph

Kconfig khai báo symbol, kiểu bool/tristate/string/int và điều kiện phụ thuộc. Tristate y compile built-in, m module, n disabled (dòng # CONFIG_FOO is not set). Không phải symbol nào đều tristate; dependency có thể buộc lựa chọn. CONFIG_MODULES=y mới hỗ trợ loadable module; MODULE_UNLOAD=y để unload T10; MODVERSIONS tùy policy và ảnh hưởng CRC. Không bật/tắt security host để thử module; lab guest riêng phải được cấu hình đúng. Một driver root filesystem cần built-in nếu mount direct root: SD controller m và module nằm trên chính SD chưa mount là dependency circular, trừ khi initramfs có module và early userspace lo load.

make defconfig cho starting config theo architecture, menuconfig interactive, olddefconfig nhận cấu hình cũ và defaults symbol mới, savedefconfig rút gọn theo defaults version hiện tại. Lưu full .config và minimal defconfig/fragment cho reproducibility. Đổi source version thì dependency/default có thể khác, không suy cùng defconfig chắc cùng .config. Diff config rồi review. Tránh copy host x86 config sang ARM. Cấu hình compile ảnh hưởng code paths và ABI chứ không chỉ feature UI.

```flow
Kconfig files | Định nghĩa symbol, types và dependencies.
Defconfig | Chọn baseline theo board/architecture.
Menuconfig | Điều chỉnh capability theo nhu cầu lab.
.config | Kết quả y/m/n và giá trị cụ thể.
Generated headers | C macro và Make variables giúp build chọn source.
Kbuild | obj-y link built-in, obj-m tạo module nếu tùy config.
```

## 05 · Kbuild và lựa chọn compiler

Makefile cấp cao dùng ARCH và config. `ARCH=arm` chọn ARM32, `ARCH=arm64` chọn AArch64; x86 có alias theo build. `CROSS_COMPILE` là prefix toolchain có dấu gạch cuối, không kèm gcc. `HOSTCC` compile tool chạy trên host, target CC tạo code guest. Kernel không link libc user space; generated config, flags, ABI và compiler phải đồng bộ. Buildroot điều phối cả kernel và userspace.

`O=/path/output` tạo out-of-tree output. Nếu dùng O= thì các lần make sau phải cùng O hoặc make từ output dir thích hợp. Có thể source chung nhưng output arm-debug và arm-release khác config. Không chạy mrproper trên tree module còn cần; sẽ mất generated files/.config. Lưu artifact trước clean. make kernelrelease theo đúng ARCH/CROSS_COMPILE/KDIR; release gồm version, localversion, SCM suffix và config, không chỉ tag.

```bash
# Khi đã có source và toolchain đúng, minh họa standalone:
# make -C "$KSRC" O="$KOUT" ARCH=arm CROSS_COMPILE="$PREFIX" multi_v7_defconfig
# make -C "$KSRC" O="$KOUT" ARCH=arm CROSS_COMPILE="$PREFIX" zImage dtbs modules
# make -s -C "$KOUT" ARCH=arm CROSS_COMPILE="$PREFIX" kernelrelease
```

Đây chưa tạo rootfs. Buildroot defconfig tích hợp kernel config, toolchain, DT và filesystem. Khi build kernel riêng phải tự tạo rootfs tương thích và module installation. Không sudo make vì workspace permission; root không làm compiler tốt hơn. Build process cần host tools như dtc hoặc config UI tùy release; đọc README/requirements thay vì cài bừa.

## 06 · Kernel artifacts: vmlinux, Image, zImage, bzImage và DTB

vmlinux là ELF kernel linked, symbol/sections phục vụ debug (debug info tùy config), không luôn trực tiếp bootable format. ARM32 thường zImage compressed kernel kèm decompression stub; ARM64 thường Image raw binary theo boot protocol; x86 bzImage có protocol x86, không chỉ là gzip. QEMU machine boot contract xác định format. file/readelf dùng cho vmlinux và .ko; không mong readelf hiểu raw zImage. vmlinux có symbol giúp GDB tra function và address, nhưng KASLR/relocation có thể đổi runtime addresses; không dùng symbol từ build khác.

DTB là flattened device tree binary từ DTS/DTSI qua dtc, chứa compatible, reg, interrupt, memory, chosen, phandle. Không phải kernel code. VExpress dùng vexpress-v2p-ca9.dtb nếu README xác nhận. Linux mới tổ chức DTS theo vendor subdir, tên output có thể basename. Chọn artifact actual trong output/images và hash cùng kernel. Sai DTB có thể thiếu console/storage driver probe dù kernel image đúng.

| Artifact | Vai trò |
|---|---|
| vmlinux | ELF symbol/debug |
| zImage/Image/bzImage | Boot artifact theo architecture |
| .dtb | Board/device description |
| .ko | Kernel relocatable module |
| rootfs.ext2 | Block filesystem chứa userspace |
| .config, Module.symvers | Build metadata và symbol info |

## 07 · Boot chain và start_kernel

Hardware thật bắt đầu reset, boot ROM, có thể SPL/U-Boot tùy SoC. Bootloader init memory cần thiết, load kernel/DTB/initramfs và truyền boot args đúng protocol. QEMU -kernel trực tiếp nạp kernel và chuẩn bị CPU state với machine model, bỏ qua bootloader thật trong lab. Không coi boot QEMU như test U-Boot; T31–32 học riêng.

```flow
QEMU direct boot | Machine model chuẩn bị CPU/RAM và load artifacts.
Early arch setup | CPU mode, memory mapping, DT info tùy architecture.
start_kernel | Khởi scheduler, memory, IRQ, VFS, clocks và hệ con.
kernel init | Built-in initcalls, driver probe, chuẩn bị root filesystem.
PID 1 | Exec init, pseudo FS, services và console/login.
```

Đọc init/main.c đúng tag, tìm start_kernel, rest_init, kernel_init và kernel_init_freeable. Trình tự thực có async initcalls/thread; sơ đồ là mental model. Early log có thể không hiện vì console driver chưa init; earlycon phụ thuộc platform/config. Kernel printk ghi ring buffer và lọc console level. Không thấy chữ chưa chắc kernel không chạy; có thể sai console port, -serial backend hoặc DT. QEMU stderr host có thể báo trước guest entry. Giữ known-good artifact, thay mỗi lần một variable.

## 08 · Root filesystem, initramfs và PID 1

Root filesystem chứa /bin, /sbin, /lib, /etc, thư mục mount /proc /sys /dev, app. ext2 image là representation block của cây filesystem. initramfs thường là cpio archive unpack thành rootfs memory, khác legacy initrd RAM disk block. Kernel có thể chạy /init trong initramfs rồi chuyển real root, hoặc mount root= trực tiếp. VExpress thường SD rootfs.ext2 root=/dev/mmcblk0 theo README actual. rootwait đợi root device xuất hiện; nếu driver sai, có thể chờ vô hạn. Không dùng rootwait chữa mọi lỗi SD.

Kernel cần driver filesystem và storage built-in cho direct root; nếu initramfs có module có thể load trước. /init hoặc /sbin/init executable và ELF interpreter/libs phải đúng, như T08. "No working init found" có thể path, permission, architecture, missing interp. PID 1 quản reaping và startup; BusyBox init dùng config như /etc/inittab, khác systemd. Shell init=/bin/sh có thể không mount pseudo FS và chưa chạy services, không đồng nghĩa boot đầy đủ. Không đổi boot parameters trên production.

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

/proc và sysfs là pseudo filesystem, không chứa bản copy source Linux. Nếu thiếu mount, cat /proc/cmdline fail không chứng minh kernel chưa boot; kiểm init. Guest prompt/hostname riêng giúp tránh gõ lệnh guest nhầm host. Không public cmdline/log nếu có thông tin nhạy cảm.

## 09 · Serial console và dữ liệu quan sát

QEMU UART model gắn host backend. -serial stdio đưa serial ra terminal, -nographic có thể multiplex monitor và serial; phối bừa hai option có thể conflict stdio. console=ttyAMA0,115200 thường chọn PL011 VExpress, nhưng xác minh README/DT/config. Virtual baud không đo physical signal. Kernel console và init getty độc lập: thấy kernel log nhưng không login có thể getty port mismatch. -display none tắt graphical window; input/serial vẫn qua terminal. QEMU monitor có thể khác theo version, tra help của bản dùng.

Ghi serial log từ launch, kèm host start time nếu cần, command và hashes. script util-linux hoặc log backend phù hợp; nếu pipe tee, Bash pipefail hoặc kiểm QEMU exit riêng, tránh lấy status tee. Kernel timestamps thường since boot, không phải wall-clock. "Starting kernel" không chứng minh PID1 đã exec. Marker quan trọng: Linux banner/release, mount root, init/login, uname/cmdline và P1 output. Ba lần boot same artifact là repeatability, không ba build độc lập. Giữ evidence đã redact trong notebook, không gửi logs chưa kiểm dữ liệu ra GitHub.

## 10 · Chọn Buildroot revision và Linux 6.12.y

Buildroot dùng Make/Kconfig dựng cross toolchain, kernel, packages và filesystem image. Không phải package manager target; thay package thường rebuild image. Chọn release/tag từ official upstream, ghi commit và verify nguồn. Tìm qemu_arm_vexpress_defconfig, đọc board/qemu/arm-vexpress/readme.txt của đúng tag. Default kernel version có thể khác 6.12 tùy release. Chọn revision có support 6.12.y hoặc cấu hình patch level 6.12.y phù hợp; verify source hash, patch/config compatibility. Không bypass hash check khi mismatch. Không bịa một revision cụ thể đã chạy nếu chưa kiểm.

```bash
# Trong checkout Buildroot đã pin:
git rev-parse HEAD
make list-defconfigs | grep qemu_arm_vexpress
cat board/qemu/arm-vexpress/readme.txt
make qemu_arm_vexpress_defconfig
grep -E '^BR2_(arm|LINUX_KERNEL.*VERSION|LINUX_KERNEL.*DTS|TARGET_ROOTFS)' .config
make menuconfig
```

Menu Kernel kiểm version và config. ARM32/Cortex-A9 theo defconfig, rootfs ext2 SD theo README. Có thể khác image name/version, điều chỉnh có lý do. Toolchain và libc chọn cùng output; Buildroot internal hoặc external SDK theo config. Đọc manual release về host dependencies, download và disk. Không chạy script tải từ mạng không rõ nguồn. Nếu branch mặc định không tương thích patch set với 6.12, chọn release thích hợp hoặc sửa config có căn cứ, không ép version rồi lờ warning.

## 11 · Build kernel đầy đủ, lưu KDIR

```bash
# Buildroot root; cấu hình mô-đun và unload:
make linux-menuconfig
# CONFIG_MODULES=y, CONFIG_MODULE_UNLOAD=y; ghi MODVERSIONS
make
ls -lh output/images
find output/build -maxdepth 1 -type d -name 'linux-*'
ls output/host/bin/*-gcc
```

linux-menuconfig có thể tải source/build dependencies. Cấu hình kernel serial/SD/filesystem cho root và modules. Save rồi make. Ghi Buildroot .config, kernel output/build/linux-.../.config, full source commit/version, toolchain. Để clean rebuild dùng linux-update-defconfig hoặc config fragment theo Buildroot manual, không chỉ giữ transient .config. Không clean tree còn cần T10. output/images có kernel, DTB, rootfs, tùy tag có start-qemu.sh; inspect actual. KDIR là directory Linux đã build, không phải output/images hay output/host.

Full build tạo Module.symvers (export info/CRC), generated release/config và vmlinux. Modules.order, modules.builtin giúp phân biệt loadable và built-in. modules_prepare chuẩn bị headers nhưng không thay full build nếu MODVERSIONS. Tree và toolchain giữ ở host. Guest không cần compiler; .ko cross-built sau. Đừng lấy UAPI headers từ SDK thay KDIR. Khi cần rebuild sau config đổi, kernel image và .ko làm cùng set artifacts, không giữ version cũ rồi copy module mới.

## 12 · Boot QEMU ARM32 VExpress với snapshot

README đúng release là chuẩn. Ví dụ phổ biến vexpress-a9 dùng zImage, vexpress-v2p-ca9.dtb, rootfs.ext2 SD, ttyAMA0. Chỉ chạy khi các file thực tồn tại và README match. -snapshot dùng temporary disk writes, original image không bị sửa theo cơ chế snapshot. Nếu muốn dữ liệu persist, dùng copy riêng và không snapshot. Không attach host physical /dev/sdX. Không forward network không cần. QEMU chạy user host, không cần sudo.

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

Nếu tag README dùng options khác, thay theo nó và ghi lại. Guest poweroff đúng cách; nếu machine không hỗ trợ, sync guest rồi dừng QEMU process lab đã xác định, không kill process khác. Tắt network vì lab overlay không cần transfer trực tiếp. Boot lần hai same known artifact, so uname, root mount, PID1. Lần ba tái dựng command từ manifest. Snapshot không tự snapshot mọi external state (ví dụ network), nên không suy isolation tuyệt đối. Dùng host VM riêng nếu cần thêm boundary.

## 13 · Tích hợp P1 bằng rootfs overlay

Dùng output/host compiler của Buildroot chứ không giả định Debian cross GCC tương thích libc. Chọn actual executable, -dumpmachine, sysroot và version. LABS là absolute path mã tải từ web. CC_TARGET là absolute path gcc ARM32 đã kiểm. Tạo overlay usr/bin chứa collector, guest_probe và smoke-p1. Buildroot menu System configuration BR2_ROOTFS_OVERLAY thêm đường dẫn (giữ overlay khác nếu có). Không mount sửa image thật trên host, không cấu hình network chỉ để copy files. Dùng BusyBox applets mktemp/cmp/grep, /bin/sh. Nếu thiếu bật config đúng hoặc chạy smoke manual.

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

Không chạy template nếu variables chưa set. Giữ overlay workspace bền vững trong release (mktemp chỉ minh họa). Rebuild rootfs theo Buildroot. Nếu guest không thấy app, inspect config/overlay image version, nếu not found dù file tồn tại kiểm loader T08. Buildroot có toolchain/rootfs đồng bộ nhưng user có thể nhầm CC_TARGET. Kiểm file machine/interp và hash trước boot.

## 14 · C probe: xác minh đang chạy ở đâu

guest_probe.c lấy uname, sysconf, PID và /proc/cmdline. Output context chạy, không trực tiếp đọc kernel internal. Pointer size thuộc ABI executable, có thể khác kernel width với compat. Page size phụ thuộc config/arch, không hardcode 4096. PID thay mỗi lần. Host test không chứng minh ARM guest; chạy cùng source host, rồi cross build target phù hợp và ghi actual environment.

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

Guest ARM32 kỳ vọng pointer=4 với ABI thông dụng, uname machine armv7l hoặc giá trị actual, release 6.12.y và suffix build. Nếu x86_64 có thể nhầm host terminal hoặc emulator khác. /proc/cmdline phải khớp boot options thật (console/root), nếu fopen fail kiểm mount. Không bịa PID/timestamp. Không chia sẻ cmdline nguyên bản nếu chứa info riêng. Program giữ error handling fopen/ferror/fclose và stdout flush; stdout có thể block nếu sink lỗi, lab console nhỏ. uname lấy kernel context, không nói compiler version; cần manifest T08 riêng.

## 15 · Kiểm P1 trong guest: smoke và giới hạn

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

Script probe context trước. Ghi binary A NUL B bằng printf octal vào private temp file; cmp output exact, log accepted 1/status0. Truncated prefix phải status3 và stdout rỗng. Chỉ hai ca quick smoke, không thay 10k oracle T08. BusyBox ash thường hỗ trợ trap EXIT, kiểm applets. Nếu chạy host và PASS, chỉ chứng minh host, chưa guest. Trong guest lưu hash artifact, uname, actual ABI, serial logs đã sanitize. Nếu P1 not found, kiểm loader; nếu status3 ngoài expected, so wire hex và parser. Không thay timeout ngẫu nhiên.

Cần dùng bản T07 không bị chỉnh theo guest lúc debug. Cùng test oracle giữa môi trường giúp biết thay đổi nào gây khác. T09 mục tiêu P1 chạy guest, không UART physical; nếu guest chưa boot, vẫn có thể hoàn thành phần host and gate, ghi pending. Đừng đánh đồng QEMU system chạy app với target hardware verified.

## 16 · Kernelrelease, vermagic và symbol versioning

uname -r trả kernel running release. make kernelrelease trả release tree với LOCALVERSION, SCM state/config. .ko chứa .modinfo vermagic và metadata. Loader kiểm architecture và compatibility, vermagic thường gồm release, SMP/preempt/module unload/modversions và dấu hiệu architecture; format tùy version/config. Nếu mismatch dừng, rebuild đúng KDIR hoặc boot image đúng. Không force load. Cùng uname string chưa đủ: patch set, config, ABI, compiler và symbol CRC có thể khác. Không tự đặt version string giống để lách kiểm.

Module.symvers ghi exported symbols, CRC, export type, namespace/provider. MODPOST kiểm external references. CONFIG_MODVERSIONS=y dùng CRC nhằm kiểm exported symbol type info; modules_prepare không sinh đầy đủ Module.symvers, full kernel build cần thiết (Linux kbuild docs). CRC không bảo đảm mọi behavioral compatibility. Nếu thiếu symbol export, module không load đúng. Signature policy/keys có thể reject unsigned; dùng guest teaching policy riêng do em kiểm soát, không tắt protection host. Ghi kernel evidence thay warning text một mình.

## 17 · Release gate: script kiểm điều kiện cơ bản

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

Script nhận GUEST_RELEASE từ guest actual, KDIR target và make args. Kiểm .config, release khớp, MODULES/UNLOAD enabled và Module.symvers nonempty khi MODVERSIONS. Không dùng uname -r host làm guest. Gate chỉ cơ bản, thêm compiler/source/config artifact hashes; không khẳng định ABI identity. Nếu make -C KDIR fail, prepare/build tree đúng, không tạo config fake để bypass. Mock fixture dùng riêng để test nhánh script, không phải kernel.

```bash
# Host sau boot, đặt GUEST_RELEASE/KDIR/PREFIX từ actual:
sh check_release.sh "$GUEST_RELEASE" "$KDIR" ARCH=arm CROSS_COMPILE="$PREFIX"
test -s "$KDIR/vmlinux"
grep -E '^CONFIG_MODULES=|^CONFIG_MODULE_UNLOAD=|^CONFIG_MODVERSIONS=' "$KDIR/.config"
```

Lưu hash .config, vmlinux, Module.symvers nếu có, và kernel image QEMU nhận. Release đồng nhất nhưng KDIR path "linux-6.12.x" có thể nhiều bản copy khác; dùng absolute path đã xác nhận và record tree provenance. Module T10/T11 build bằng same CROSS_COMPILE. Module loader không dùng dynamic loader libc như ELF app.

## 18 · Manifest tái tạo build

Ghi Buildroot tag/commit, Linux source version/commit/hash, Buildroot .config, kernel .config, fragments, compiler version/triplet, binutils, host tools, QEMU version, boot command, hashes kernel/DTB/rootfs/vmlinux/Module.symvers/P1. Gói artifacts giữ local không commit binary lớn vào repo học. Sanitize config/log trước share. KBUILD_BUILD_TIMESTAMP, KBUILD_BUILD_USER/HOST, debug prefix maps có thể cần để byte-reproducible (kernel docs). Không pin date giả nếu không cần, không publish keys. Test repeatability boot khác reproducible image bytes.

```bash
qemu-system-arm --version
sha256sum output/images/zImage output/images/vexpress-v2p-ca9.dtb output/images/rootfs.ext2
sha256sum "$KDIR/.config" "$KDIR/vmlinux"
# Nếu có Module.symvers, lưu checksum của file thực.
```

Snapshot base image giữ hash, copy writable disk có thể đổi sau boot; ghi pre/post hash riêng. Buildroot archive source và dependencies cũng cần pinned hashes, offline rebuild khó nếu thiếu download cache; không copy private cache ra public. Từ manifest một người đọc biết image nào boot và KDIR nào dùng. Không chỉ giữ screenshot login prompt. Để test ba boot, dùng cùng base artifact and command, ghi từng result. Nếu muốn chứng minh clean build reproducible phải build độc lập từ same inputs, compare bytes; chưa yêu cầu runtime phần cứng.

## 19 · Debug: wrong image, DTB, root parameter

Giả sử launcher copy trỏ output cũ. QEMU "could not load kernel" là host I/O trước boot: test -r, cwd và file format. Nếu boot ra release khác, image stale. Nếu kernel banner đúng nhưng rootwait, kiểm MMC/SD driver built-in, DTB, root= và filesystem support. Nếu log không ra, kiểm -serial backend, console=, PL011 config và DT. Nếu root mount nhưng init fail, kiểm architecture/libc, path mode. Mỗi bước chỉ đổi một variable và giữ known-good setup. Cố tình dùng nonexistent kernel path trong bản sao command, QEMU dự kiến fail sớm; restore và verify hash, không làm hỏng image.

| Layer | Dấu hiệu | Điều tra |
|---|---|---|
| QEMU host | Không mở image | Path, permission, format |
| Early kernel | Không log/wrong version | Console, image, DTB |
| Storage | Không root | driver builtin, root=, fs |
| PID 1 | No init | executable, loader, library |
| P1 | Exec error | ELF/SDK/overlay |
| Module | invalid format | release, vermagic, config |

Không thử root device physical host, không panic host. Nếu guest treo, dừng riêng VM lab theo procedure. Không gộp log của hai boot. Nếu P1 overlay mới không thấy trong guest, check rootfs actual pathname/hash QEMU load, không assume make output fresh. Log marker là loại thường gặp, không phải log đã đo. Mỗi giả thuyết phải có phép đo có thể bác bỏ.

## 20 · Debug: module build không khớp guest

Developer make module với KDIR=/lib/modules/$(uname -r)/build trên host, rồi transfer .ko vào ARM guest. Artifact x86_64 hoặc release host nên fail. Inspect file/readelf, modinfo, guest uname, .config, SDK. Nếu MODVERSIONS=y nhưng modules_prepare không có Module.symvers, MODPOST có thể báo lỗi và runtime mismatch; full build đúng. Không force-vermagic, không tắt signature host. Nếu vermagic giống nhưng unknown symbol, xem exported symbol, dependency/namespace, config và actual error dmesg. T10 học lifecycle, T11 character device; environment mismatch cần giải quyết trước. Chỉ dùng đúng .ko artifact đã hash từ host, không file .ko tải từ mạng.

Một lỗi khác: module built ARM64 trong khi guest ARM32, ELF class sai rõ ràng. Đổi compiler không đủ nếu ARCH=arm64 và generated headers vẫn arm64; dùng output tree đúng architecture. Module signing error khác ABI mismatch; policy được quyết định ở guest. Không làm thay đổi host kernel hoặc bảo mật hệ thống vì một lab.

## 21 · Đọc kernel source và phần cứng

Linux 6.12 init/main.c tìm setup_arch, start_kernel, rest_init, kernel_init_freeable; xem nơi free init memory và exec init. Đọc các comments về ordering, context và early dependencies. kernel/module/main.c tìm load_module, layout/mapping, arch relocation, call init. T10 tiếp tục đọc lifecycle. Không paste nguyên source upstream; tự vẽ luồng. Từ QEMU machine kernel dùng DT reg/IRQ, driver match. Lab không viết MMIO, mô hình RAM module đủ kiểm lifecycle. T04 đã học accessor/ordering, T21 học DT binding, T31 bootloader. Trên board thật pinctrl/clock/power/resource có thể lỗi dù kernel và module build đúng. Không coi guest PASS chứng minh hardware. Hãy ghi riêng điều em biết từ source, điều quan sát serial, điều chưa xác minh.

## 22 · Engineering Mindset – tư duy kỹ sư

AI nói "qemu-arm chạy ELF tức là boot ARM kernel, headers host đủ vì cùng Linux, modules_prepare luôn đủ." Phản biện bằng QEMU user/system, kernelrelease, config, machine ELF, Module.symvers và source docs. AI có thể đưa boot command với root=/dev/vda dù VExpress dùng SD; kiểm README exact revision và từng option. Chỉ tạo failure trên VM riêng có snapshot, không sửa production. Nếu build lâu ghi log thật và phần còn nợ. Hỏi AI nêu assumption, tài liệu/tag và phép kiểm trước sửa; không upload private config/source. Senior engineer muốn thấy command repeatable, artifacts known, serial marker và root cause layer. Không phải biết mọi flag ngay, mà biết cách tra và verify.

## 23 · Sáu buổi và tiêu chí hoàn thành

Buổi 1 pin Buildroot, đọc defconfig và README, vẽ boot chain. Buổi 2 chọn Linux 6.12.y, MODULES/UNLOAD, root driver, build. Buổi 3 boot snapshot, ghi serial/uname/cmdline/PID1 và hash. Buổi 4 cross-build P1/probe overlay, chạy smoke guest, ghi ABI. Buổi 5 KDIR gate, manifest, wrong image failure ở launcher copy và restore. Buổi 6 boot ba lần, review source, challenge/quiz/interview. Nếu build lâu thêm tuần đệm. Không QEMU/SDK thì chạy host probe và gate mock, ghi chưa có guest test. T10 dùng đúng KDIR để build .ko và thử init/unload; không nạp gì trên host. Tóm tắt: tự chỉ artifact sinh ở đâu, QEMU load gì, kernel init/mount và exec PID1, vì sao release string chưa đủ ABI, host khác guest. Phân biệt bằng chứng chạy thật với template.

## 24 · Worked example: root driver và module dependency circular

Hãy tự xây một bảng dependency trước khi dùng menuconfig. Giả sử rootfs.ext2 nằm trên guest SD disk, kernel có driver SD controller, MMC core và filesystem ext2/ext4. Driver controller phát hiện host, xử lý request khởi tạo card, block layer expose device mmcblk0, VFS chọn filesystem driver, đọc superblock, tạo root mount. Nếu MMC core built-in nhưng controller m, kernel chưa load được file .ko từ root vì block device chưa xuất hiện. Nếu controller y nhưng filesystem driver m, block device có rồi nhưng VFS không có implementation cần để mount. Có initramfs chứa các module và dependency cùng version thì early /init có thể nạp trước, rồi mount real root. Direct rootfs chọn built-in cho cả chain.

Trên guest đã boot đúng, em không cần đổi config ngay. Lấy .config của KDIR và liệt kê các symbol relevant theo driver platform. Xem /proc/filesystems, /proc/partitions, /proc/mounts và dmesg của guest. Đối chiếu DT compatible và driver source; kernel có thể dùng ext4 driver để mount ext2 tương thích tùy config. Không mặc định tên driver chỉ từ extension file. Nếu em thấy root device tên khác so README, kiểm actual command/DT và version. Không suy rootwait làm kernel tự load module filesystem từ nơi chưa mount.

```flow
Controller probe | DT khớp driver builtin, nhận resource và thiết lập bus.
Block device | MMC driver đưa block device lên kernel, root device có thể resolve.
Filesystem | Driver đọc superblock và metadata, VFS tạo mount.
Root mount | Kernel tìm init trong filesystem hoặc initramfs chuyển root.
PID 1 | Loader/libs phù hợp, init start services và getty.
```

Lập bảng giả định: cả controller/filesystem y -> có thể mount nếu đúng hardware/root path; controller m -> không có block device trước mount; filesystem m -> thấy block nhưng thiếu filesystem trước mount; initramfs có đủ modules -> có thể khắc phục cả hai nếu init script đúng. Đây là model để dự đoán chứ không phải log. Không thử cấu hình hỏng trên hardware thật; nếu làm trong snapshot, có known-good image để quay lại. Đọc boot log marker đầu tiên không xuất hiện rồi tìm trách nhiệm tương ứng. Một câu hỏi phỏng vấn tốt: vì sao source code root filesystem driver đã nằm trong kernel tree nhưng vẫn không dùng được? Vì config/build/link và thời điểm module availability quyết định capability runtime. Đây cũng là mô hình tư duy resource dependency sẽ dùng ở T10.
