## 01 · Phát hành P1: chương trình chạy được chưa phải sản phẩm

T07 đã tạo collector nhận stream binary, kiểm length/checksum/sequence và xuất bản ghi. Test trên laptop chứng minh một số thuộc tính logic, không chứng minh binary đó chạy trên gateway ARM. T08 dạy công việc kỹ sư embedded phải làm trước khi bàn giao: biết CPU và ABI target, chọn compiler và sysroot đúng, kiểm ELF, dựng test runner độc lập, ghi manifest và tách kết quả từng môi trường. Mục tiêu không phải thuộc lệnh arm-linux-gnueabihf-gcc mà hiểu từng quyết định phía sau lệnh đó.

Một lỗi phổ biến: copy executable x86_64 vào Linux ARM, file có execute permission nhưng shell báo Exec format error. Một lỗi khác: binary đúng ARM và thực sự tồn tại nhưng shell nói No such file or directory. Có thể không phải path ứng dụng thiếu mà interpreter trong ELF không có trên root filesystem. Ta cần biết nhìn bằng chứng nào trước khi rebuild tất cả. Bài này là cầu nối qua kernel/rootfs ở T09. Dùng mã T07 nguyên vẹn; chỉ thay compiler và điều kiện build để tránh đánh đồng thay code với thay môi trường.

```flow
Source | collector.c và abi.c; đặc tả wire độc lập target.
Toolchain | Compiler, assembler, linker và target headers/libraries từ sysroot.
ELF | Header, machine, program headers, interpreter, dynamic dependencies.
Target | Kernel hỗ trợ ISA/ABI; loader và libc tương thích trong rootfs.
Test | Host, QEMU user (nếu có), system guest và board ghi riêng.
Release | Source, version, toolchain, checksums, test log và giới hạn chưa kiểm.
```

## 02 · Host, build machine và target

### Ba vai trò

Khi xây chính compiler, build là máy xây compiler, host là máy chạy compiler đã xây, target là kiến trúc compiler sinh mã. Ở đây ta không xây GCC; dùng cross toolchain chạy trên x86_64 Linux và sinh ELF ARM32/64. Executable compiler phải chạy được trên host; output có thể không chạy trực tiếp. GCC driver là program host, nhưng assembler/linker nhận instruction và relocation ARM. Front-end phân tích C, backend dùng register set, instruction và calling convention target. Headers lấy type/prototype phù hợp, libc.a hoặc libc.so cho ARM, không phải libc host.

Build-time generator (ví dụ tạo bảng CRC) phải compile host; tool cuối chạy board compile target. Dùng HOSTCC và CC hoặc hai project riêng; nếu mọi thứ dùng CC, make có thể cố chạy ARM generator trên laptop. Configure test có thể compile thành công nhưng fail khi chạy vì output ELF khác ISA; khi cross configure, dùng đúng chế độ cross, SDK và feature checks, không suy feature từ host. Kbuild T09 cũng phân biệt HOSTCC và compiler target. Nên vẽ hai cột mỗi command: program đang chạy trên đâu và file output dành cho đâu.

## 03 · ISA, architecture, microarchitecture, ABI

ISA định nghĩa instruction, registers và behavior CPU. ARMv7-A và AArch64 có execution states và instruction encoding khác. Hai core cùng ARMv7-A có thể chạy code chung với ISA phù hợp, nhưng cache, performance và optional extensions khác. Linux ARM32 không có nghĩa mọi chip ARM chạy binary đó. Cortex-M thuộc profile khác, firmware bare metal không dùng Linux userspace syscalls trực tiếp.

ABI là hợp đồng nhị phân giữa các phần compile riêng: width và alignment của type, layout struct, register/stack truyền arguments, cách trả value, syscall ABI, relocation, dynamic loader. Hai function link với nhau phải thống nhất ABI. ARM hard-float procedure call có thể truyền float qua VFP registers theo quy ước; soft-float calling convention truyền khác. softfp có thể dùng VFP instructions nhưng giữ soft-float calling convention. Cùng ISA vẫn có thể khác ABI. Không đồng nhất FPU support với calling convention.

Trên Linux x86_64 thường LP64: long và pointer 64 bit, int 32 bit. ARM32 EABI thường ILP32: int, long và pointer 32 bit. AArch64 GNU/Linux phổ biến LP64. C không hứa mọi layout y hệt. T02 đã giải thích alignment; T07 encode sequence rõ hai octet, không fwrite struct native. Nhờ vậy file fixture dùng chung. Một pointer từ bản ghi không thể mang sang address space khác; nó chỉ có ý nghĩa trong mapping và lifetime của process nguồn.

## 04 · Compiler triplet và định danh SDK

Tên target thường gồm machine-vendor-os-environment, số phần tùy toolchain. Đây là identifier, không phải phép đo phần cứng.

| Ví dụ | Ý nghĩa thường gặp | Lưu ý |
|---|---|---|
| x86_64-linux-gnu | Linux x86_64 GNU | Host |
| arm-linux-gnueabihf | ARM32 Linux EABI hard-float | Rootfs phải cùng ABI |
| aarch64-linux-gnu | AArch64 Linux GNU | Không dùng cho ARM32-only |
| arm-none-eabi | Bare metal ARM EABI | Không phải Linux app toolchain |
| ...-linux-musl... | Linux với musl | Loader/libc khác glibc |

Đừng suy từ filename nếu có wrapper/symlink. GCC -dumpmachine xác nhận configured target, --version ghi version, -print-sysroot cho biết sysroot. Một SDK Buildroot có thể đặt prefix arm-buildroot-linux-gnueabihf; tìm tên compiler thực tế. Kbuild CROSS_COMPILE thường là prefix có dấu gạch cuối; app Makefile CC là tên executable đầy đủ. Không truyền CROSS_COMPILE=...gcc khiến Kbuild nối gcc nữa. Không dùng CC chỉ có prefix không có gcc.

```bash
cc -dumpmachine
cc --version
cc -print-sysroot
cc -print-search-dirs
# Nếu compiler đã cài, đúng target chọn:
arm-linux-gnueabihf-gcc -dumpmachine
arm-linux-gnueabihf-gcc -print-sysroot
```

Multilib và flag -march/-mabi có thể đổi ABI hoặc ISA variant. Triplet không thể ghi mọi option; readelf artifact cuối mới là bằng chứng. Nếu compiler mặc định CPU cũ, optimization không chắc dùng extensions mong đợi. Nếu tune/arch quá mới, program có thể exec rồi SIGILL trên CPU cũ. Tra docs CPU và SDK trước khi chọn.

## 05 · Compiler và linker hoạt động thế nào?

Preprocessor mở #include và macro theo target include path, compiler sinh assembly, assembler tạo relocatable ELF, linker giải quyết symbol và tạo executable. Với stdio.h, declaration printf chỉ cho compiler prototype; thực thi từ libc target. Trộn header host và library target có thể compile nhưng mismatch ABI. Link thiếu library có undefined reference; sai architecture object thường linker reject.

```bash
# Chạy từ labs/t08, sử dụng directory tạm riêng
tmp=$(mktemp -d)
cc -E ../t07/collector.c -o "$tmp/collector.i"
cc -S -O2 ../t07/collector.c -o "$tmp/collector.s"
cc -c -O2 ../t07/collector.c -o "$tmp/collector.o"
cc "$tmp/collector.o" -o "$tmp/collector"
file "$tmp/collector.o" "$tmp/collector"
readelf -h "$tmp/collector.o"
```

Object thường ET_REL, executable PIE có thể ET_DYN. Không suy ET_DYN luôn là library: role và program headers quyết định thêm. Khi chỉ -c chưa biết interpreter. Để link, compiler driver thêm crt startup objects, libgcc, libc và default dynamic interpreter theo specs; gọi ld trần cần tự xử lý. -L thêm thư mục tìm lúc link, -lfoo chọn library. Với archive static, thứ tự object/library có thể quan trọng vì linker trích members theo unresolved symbols. Dynamic link có DT_NEEDED theo option/link semantics. -Wl,option chuyển option tới linker. "cannot find -lfoo" ở link-time không giống loader runtime báo thiếu shared library.

## 06 · Sysroot: cây filesystem của bộ công cụ

Sysroot chứa target headers, startup objects, libraries và metadata phục vụ compile/link. Nó không nhất thiết boot được; SDK có .h, linker script, .a mà target image nhỏ có thể bỏ. Compiler configured search roots; -print-sysroot có thể rỗng hoặc mặc định / tùy cách build. --sysroot=DIR đổi logical root của paths toolchain hỗ trợ, không phải PATH. Nếu cross-build mà dùng -I/usr/include hoặc -L/usr/lib trên laptop, có thể kéo nhầm host vào target.

```flow
Headers | stdint.h, sys/types.h và feature macros xác định interface compile.
Startup | crt objects, linker scripts và libgcc theo toolchain.
Libraries | libc/libm/dependency đúng architecture và ABI.
Link | Resolve symbols, ghi interpreter và NEEDED.
Runtime rootfs | Loader và shared objects tương thích, không cần headers.
```

Với pkg-config, dùng PKG_CONFIG_SYSROOT_DIR và PKG_CONFIG_LIBDIR target, tránh PKG_CONFIG_PATH host. Một số .pc chứa absolute prefix cần SDK wrapper xử lý. Kiểm output --cflags --libs và compiler verbose. Không thêm host path tùy tiện để che lỗi header not found. Buildroot output/host chứa host tools và SDK, staging thường trỏ sysroot; target là rootfs staging, images là image build. Đọc layout actual version. Không copy SDK toàn bộ lên board.

Runtime rootfs và SDK phải cùng version/ABI. Ví dụ Debian ARM glibc và Buildroot musl có loader khác. Nếu target rootfs tạo từ SDK B, đừng giả định binary từ SDK A chạy đúng chỉ vì cùng ARM32. T09 dùng SDK cùng image guest. Package dependencies ở link-time bao gồm development files; runtime chỉ cần shared libs và data cần thiết. Library có thể phụ thuộc library khác; DT_NEEDED của app không liệt kê toàn bộ transitive dependencies hay dynamic dlopen.

## 07 · Static và dynamic linking: cơ chế và trade-off

Static link lấy object từ archive đưa vào executable, giảm sự phụ thuộc shared loader/libraries cho binary cơ bản nhưng tăng size, update security fix cần rebuild. Một số behavior libc static vẫn cần runtime data hay thành phần hệ thống; không gọi static hoàn toàn self-contained mọi mặt. Dynamic loader map shared libs, relocate khi startup, có thể chia sẻ code pages giữa processes và update library tương thích. Nó yêu cầu rootfs phù hợp. Cả hai vẫn gọi kernel syscalls; static Linux executable không biến thành firmware bare metal.

Các flag -static, -shared, -pie khác mục đích. -static cần archive phù hợp SDK, không luôn sẵn. -shared tạo shared object; PIE executable có thể dynamic. Không né mọi lỗi bằng static vì ISA, kernel minimum, ABI và optional instructions vẫn ràng buộc. Với embedded image, cân nhắc size flash, RAM, update, license và test. P1 không đặt static mặc định vì cần học loader. Nếu thử static, dùng OUT=out-static LDFLAGS=-static (SDK có archive) và kiểm file/readelf/runner riêng. Không thay flags trên cùng OUT mà tưởng make tự rebuild.

Hãy đo hai artifact bằng size hoặc ls, nhưng đừng kết luận RAM usage chỉ từ file size: mapping segments, page sharing, demand paging và actual workload khác. Nếu đo PSS/RSS, ghi môi trường và thời điểm. T05 đã giải thích RSS. Static có thể hợp cho công cụ rescue riêng, dynamic hợp distro có libc shared; chọn theo requirement chứ không theo một khẩu hiệu.

## 08 · ELF header: nhận diện bằng chứng thực tế

e_ident chứa magic 7f 45 4c 46, class, data encoding, ABI fields. e_machine cho architecture, e_type cho loại ELF, e_entry cho entry; offsets tới program/section headers. ELF32 EM_ARM khác ELF64 EM_AARCH64. Với ARM, readelf -A có thể báo attributes như CPU architecture và Tag_ABI_VFP_args. e_machine không mô tả mọi instruction sử dụng. file tóm tắt, readelf cho fields trực tiếp.

```bash
file out-host/collector
readelf -hW out-host/collector
readelf -lW out-host/collector
readelf -dW out-host/collector
readelf -AW out-host/collector
```

readelf phân tích bytes trên host, không chạy target. Tránh ldd với executable không tin cậy; một số implementation/history có thể chạy interpreter. Dùng readelf -d để biết dependency trực tiếp, nhưng cần kiểm thêm dependency bắc cầu và runtime loading. Lấy PT_INTERP để so rootfs. Không dựa filename hoặc extension; Linux executable không cần .exe. Câu hỏi: e_machine có cho biết glibc hay musl không? Không; cần loader/dependency và ABI/version evidence. ABI C không thể suy từ mỗi ELF class.

## 09 · PT_LOAD, PT_INTERP và execve

Section headers phục vụ linker/debug, program headers chỉ cách map segments. PT_LOAD mô tả file offset, virtual address, file size, mem size, permissions; memsz > filesz thường liên quan zero-initialized area. PT_INTERP chứa đường dẫn interpreter NUL-terminated. Linux execve xác định binary format, kiểm ELF/architecture, map program segments, setup initial stack/auxiliary vector. Nếu dynamic, kernel mở/map interpreter và trao control tới loader entry. Loader ở user space map shared libs, relocation, TLS/init và chuyển control qua runtime startup tới main. Kernel không resolve printf bằng libc host.

```flow
execve(path) | Path lookup, permission, kiểm header và format.
PT_LOAD | Map segments, chuẩn bị address space, stack và auxv.
PT_INTERP | Kernel mở interpreter trong filesystem target.
Loader | Tìm NEEDED, map libraries, relocate và chuẩn bị runtime.
_start | Runtime chuyển argc/argv/environment tới main.
```

Nếu interpreter thiếu, execve có thể trả ENOENT dù collector tồn tại. Nếu interpreter có nhưng thiếu lib.so, loader chạy và báo lỗi. Nếu architecture/format chưa được hỗ trợ, có thể ENOEXEC. Permission hoặc mount noexec gây EACCES. SIGILL sau exec có thể là instruction không được hỗ trợ hay control flow bug. Đọc Linux 6.12 fs/binfmt_elf.c, load_elf_binary để thấy header/interpreter handling. Không thay loader path để ép chạy ABI khác. Bao giờ nhìn errno và actual layout trước.

## 10 · Dynamic loader, library search và symbol versions

DT_NEEDED thường ghi tên thư viện hoặc path. glibc loader tìm theo RPATH/RUNPATH, LD_LIBRARY_PATH (hạn chế ở secure execution), cache/default dirs và điều kiện chi tiết. RPATH và RUNPATH khác ở precedence/phạm vi transitive; musl khác. Đừng đặt LD_LIBRARY_PATH như patch vĩnh viễn; package layout có thể dùng RUNPATH tương đối '$ORIGIN' được quote đúng. Symlink SONAME trỏ actual library tương thích, không tùy tiện đổi tiền tố host/target. Kiểm readelf -d library để thấy dependencies.

```bash
readelf --version-info out-host/collector
readelf -dW out-host/collector | grep -E 'NEEDED|RUNPATH|RPATH'
readelf -lW out-host/collector | grep -i interpreter
```

glibc binary có thể yêu cầu GLIBC_2.x symbol version chưa export trong rootfs cũ dù tên libc.so.6 giống. Lỗi version not found khác thiếu file. Rebuild đúng SDK của rootfs hoặc cập nhật rootfs như một hệ thống, không symlink library khác ABI để vượt lỗi. Ví dụ PT_INTERP x86_64 glibc thường /lib64/ld-linux-x86-64.so.2, ARM hardfloat /lib/ld-linux-armhf.so.3, AArch64 glibc /lib/ld-linux-aarch64.so.1. Đây chỉ là ví dụ, không hardcode mọi hệ. Musl khác. Hãy đọc từ artifact.

## 11 · Thí nghiệm ABI: đo layout một struct

Mã abi.c sau đo sizeof và offsetof, copy uint32_t vào unsigned char để xem object representation hợp lệ. Giả định Linux có CHAR_BIT=8 và uint32_t. Output chỉ có ý nghĩa trên machine đã chạy, không dùng dự đoán như log thực. Trước khi build, dự đoán x86_64 LP64 và ARM32 ILP32, vẽ padding sau kind. Tại sao compiler cần alignment cho struct array?

```c
#include <stdint.h>
#include <stdio.h>
#include <stddef.h>
#include <string.h>

struct record { uint8_t kind; uint32_t seq; void *owner; };
int main(void)
{
    uint32_t word = UINT32_C(0x01020304);
    unsigned char bytes[sizeof word];
    memcpy(bytes, &word, sizeof bytes);
    printf("pointer=%zu long=%zu size_t=%zu\n",
           sizeof(void *), sizeof(long), sizeof(size_t));
    printf("record=%zu seq_offset=%zu owner_offset=%zu\n",
           sizeof(struct record), offsetof(struct record, seq),
           offsetof(struct record, owner));
    printf("object bytes=%02x %02x %02x %02x\n",
           (unsigned)bytes[0], (unsigned)bytes[1],
           (unsigned)bytes[2], (unsigned)bytes[3]);
    return 0;
}
```

Host x86_64 LP64 thông dụng: pointer=8 long=8 size_t=8, record=16 seq_offset=4 owner_offset=8, bytes 04 03 02 01. ARM32 EABI ILP32 thông dụng: pointer=4 long=4 size_t=4, record=12 seq_offset=4 owner_offset=8, little endian bytes giống. Đây là kỳ vọng theo ABI; test thực tế vẫn cần. Padding có thể chứa phần representation không xác định; không truyền cả struct ra ngoài. __attribute__((packed)) không giải quyết endian hoặc pointer lifetime, còn tạo alignment concern. P1 dùng serialization từng octet nên oracle giống dù layout khác. So sánh bằng cùng payload test, không dùng raw struct memcmp giữa hai kiến trúc.

```formula
LP64 — kích thước record dự kiến :: 8 + 8 = 16 :: 8 byte đầu chứa dữ liệu và padding; owner pointer 8 byte ở offset 8.
ILP32 — kích thước record dự kiến :: 8 + 4 = 12 :: Owner pointer 4 byte ở offset 8; cần đo sizeof/offsetof trên target.
```

Nếu sau này firmware gửi uint32_t timestamp, phải chọn wire order và width rồi dùng shift/mask. C types size_t và long thích hợp cho host-native API nhưng không phù hợp wire. Với mapped register layout, đặc tả hardware khác protocol, phải dùng accessor/width và kernel APIs chứ không copy ABI từ userspace vào MMIO.

## 12 · QEMU user mode và system mode

QEMU user chạy binary user space ISA khác, dịch instruction và syscall interface sang host kernel có adaptations. Nó hữu ích để test ELF target với library target. qemu-arm -L dùng prefix interpreter/library theo QEMU, không phải VM rootfs isolation đầy đủ. Nó không boot kernel guest, không test module hay IRQ, không đo performance hardware. Chạy binary tự build, không dùng sysroot lạ.

QEMU system mô phỏng CPU, memory và model thiết bị, boot kernel guest thật cùng rootfs. Cùng architecture host có thể dùng acceleration như KVM tùy support; khác ISA thường software emulation. Guest có serial console, mount, driver/module nhưng vẫn khác board thật về timing, DMA, wiring. T09 chọn ARM32 VExpress system emulation. Hai chế độ có command khác, không chạy qemu-arm để boot zImage.

```flow
Host native | ELF host dùng kernel và lib host.
QEMU user | Dịch target instruction, dùng host kernel, prefix loader target.
QEMU system | Guest kernel và rootfs trên virtual machine.
Hardware | Peripheral thật, timing, điện, clock và workload đo thật.
```

Nếu host 10k frame đúng, chứng minh logic/host integration. Nếu qemu-arm chạy đúng, thêm evidence ISA/ABI/loader trong emulator. Nếu guest boot và collector chạy, kiểm tương thích guest kernel+rootfs. Nếu board thu UART thật thì thêm bằng chứng đường truyền trong điều kiện đo. Không viết "đã test ARM hardware" khi chỉ test QEMU user.

## 13 · Makefile P1: một source, nhiều output

T08 compile trực tiếp source T07 và abi.c. OUT phân biệt variant, CC override, CFLAGS/LDFLAGS/LDLIBS theo SDK. Không duplicate parser. Phony check/inspect/clean là thao tác, không tên file. Order-only prerequisite tạo directory không bắt rebuild chỉ vì timestamp của dir đổi.

```makefile
CC ?= cc
OUT ?= out
CFLAGS ?= -O2 -g
WARN = -std=c11 -Wall -Wextra -Wpedantic -Werror
.PHONY: all check inspect clean
all: $(OUT)/collector $(OUT)/abi
$(OUT):
	mkdir -p "$@"
$(OUT)/collector: ../t07/collector.c | $(OUT)
	$(CC) $(CPPFLAGS) $(CFLAGS) $(WARN) $(LDFLAGS) $< $(LDLIBS) -o $@
$(OUT)/abi: abi.c | $(OUT)
	$(CC) $(CPPFLAGS) $(CFLAGS) $(WARN) $(LDFLAGS) $< $(LDLIBS) -o $@
check: all
	python3 ../t07/test_collector.py "$(OUT)/collector" 10000
	"$(OUT)/abi"
inspect: all
	file "$(OUT)/collector"
	readelf -h -l -d -W "$(OUT)/collector"
clean:
	rm -f "$(OUT)/collector" "$(OUT)/abi"
```

```bash
cd labs/t08
make OUT=out-host check
make OUT=out-host inspect
CC=cc sh manifest.sh out-host
```

Check chạy 10.000 frame mỗi chunk 1,7,64, so từng byte oracle T07 và lỗi. Đây là ba run 10.000 frame, không chỉ đếm. Inspect đọc file/readelf. Khi cross compiler, make check sẽ cố chạy native; dùng all inspect và runner QEMU hoặc guest. Khi đổi compiler/flags, dùng OUT mới hoặc clean đúng OUT. Make không tự biết CC command line đổi nếu source timestamp không đổi. CC ?= cc tương tác built-in CC của Make và command-line override. Không cần sudo để build.

## 14 · Chọn cross toolchain và build ARM32 hoặc ARM64

T09 dự định ARM32 VExpress; nếu board khác thì chọn theo SDK chính thức. Ví dụ có distro arm-linux-gnueabihf-gcc. Bản build này dùng libs SDK distro, không cam kết chạy trên rootfs Buildroot khác. Sau T09 rebuild bằng SDK cùng image. Với AArch64 dùng OUT khác, không thử chạy trên ARM32 guest.

```bash
command -v arm-linux-gnueabihf-gcc
arm-linux-gnueabihf-gcc -dumpmachine
arm-linux-gnueabihf-gcc -print-sysroot
make CC=arm-linux-gnueabihf-gcc OUT=out-arm all inspect
CC=arm-linux-gnueabihf-gcc sh manifest.sh out-arm
# Khi qemu-arm và sysroot thực tế sẵn sàng:
# python3 ../t07/test_collector.py out-arm/collector 10000 qemu-arm -L "$SYSROOT"
```

SYSROOT phải được xác định, không chạy template chưa điền. Compiler có thể trả / vì distro đặt cross-libraries tại /usr/arm-linux-gnueabihf; kiểm prefix root phù hợp PT_INTERP thực. Nếu SDK không cài, ghi target-build pending, không giả tạo readelf output. ARM64 compiler thường aarch64-linux-gnu-gcc, qemu-aarch64 user mode đúng variant. Chọn -mcpu theo board thật; Cortex-A9 không chạy AArch64. Kbuild ARCH=arm là tên kiến trúc kernel, khác target triplet. T09 chọn kernel arch và compiler prefix đồng bộ. Chạy readelf -A cho ARM32, xem class/machine và loader.

## 15 · Manifest, checksum và traceability

Manifest trả lời binary sinh từ source nào, compiler nào, flags nào, file bytes nào. SHA-256 định danh bytes, không tự chứng minh provenance hay security. Nếu attacker thay cả hash và binary, verify vẫn pass; phân phối critical cần chữ ký/provenance trusted. Script ghi compiler, sysroot, ELF info và SHA256SUMS. Thao tác kiểm bằng path relative trong output dir. Lưu source commit và command build ở release note; script không tự ghi tất cả flags.

```bash
#!/bin/sh
# Invoke from labs/t08; record relative artifact names for verification.
set -eu
out=${1:-out}
cc=${CC:-cc}
(
    printf 'compiler='
    "$cc" -dumpmachine
    "$cc" --version | sed -n '1p'
    printf 'sysroot='
    "$cc" -print-sysroot
    printf '\n'
    file "$out/collector"
    readelf -h -l -d -W "$out/collector"
) > "$out/build-info.txt"
(cd "$out" && sha256sum collector abi build-info.txt > SHA256SUMS)
(cd "$out" && sha256sum -c SHA256SUMS)
```

Kiểm hash sau transfer. Hai bản build từ cùng source nhưng khác compiler, path, timestamp có thể khác hash. Tìm diff bằng readelf build-id/debug sections; không mặc định lỗi logic. Cùng hash chứng minh byte identity trong thực tế, vẫn cần runtime test. build-info có path cá nhân, không đưa ra public nếu chưa sanitize và sinh lại hash. SOURCE_DATE_EPOCH và prefix-map giúp một số tool, không đảm bảo mọi pipeline. Gói source labs.zip không chứa binary host hoặc target; em build phù hợp môi trường.

## 16 · Reproducible build khác có hướng dẫn lặp lại

Mức mạnh của reproducible: cùng source và mọi inputs xác định, output byte-for-byte giống. Repeatable procedure: đồng nghiệp dựng lại chức năng bằng hướng dẫn, hash có thể khác nếu môi trường khác. T08 đầu tiên repeatable, thử hai build cùng inputs. Nguồn khác biệt gồm __DATE__/__TIME__, debug absolute paths, build ID, thứ tự archive, timestamp, locale, dependency version. Toolchain -ffile-prefix-map và -fdebug-prefix-map hỗ trợ chuẩn hóa, kiểm version actual. Không ép hash giống bằng sửa ELF. So chức năng và file identity là hai kiểm tra độc lập.

```bash
make OUT=out-repeat-a all
make OUT=out-repeat-b all
sha256sum out-repeat-a/collector out-repeat-b/collector
cmp out-repeat-a/collector out-repeat-b/collector
```

Nếu cmp khác thì giữ hai artifact; so readelf -n và sections, ghi tool versions, kiểm input commit và flags. Muốn mạnh hơn build từ hai checkout độc lập same commit cùng SDK pinned, chuẩn hóa paths/timestamps. Tag Git không pin dependency tải từ mạng; SDK, source archive và image cần version/hash. Release engineering không chỉ làm code compile mà bảo đảm có thể reproduce lỗi trên artifact khách hàng dùng.

## 17 · Ma trận test và giới hạn từng lớp

| Môi trường | Đo | Chưa chứng minh |
|---|---|---|
| Host | 10k oracle, malformed, timeout, PTY | ARM ISA/loader |
| Cross inspection | ELF class/machine, interpreter, NEEDED | Runtime |
| QEMU user | Target ELF + sysroot | Guest kernel, hardware |
| System guest | Boot, kernel/rootfs, collector | Dây, timing thật |
| Board | Signal, driver, workload trên board | Các variant khác |

10.000 frame đúng output phát hiện mất/trùng/đảo thứ tự, chưa kiểm wrap 16 bit. Thử count 70.000 nếu môi trường đủ; encoder modulo 65536 và oracle. Seed cố định tái hiện lỗi, thay seed có chủ đích mở rộng. Truncation, malformed length/checksum, sequence gap và no-data timeout là ca bắt buộc. Cùng oracle native và QEMU, so semantic data thay vì struct size. PTY test riêng. Nếu performance đo cả Python runner, IPC và sink, không quy toàn bộ thời gian cho parser. Đo -O0/-O2 sau correctness, lưu version, CPU, command, input hash, thời gian và sample count.

## 18 · Debug: file tồn tại nhưng shell báo not found

Giả thuyết 1 path/cwd sai, 2 interpreter ELF thiếu, 3 script shebang interpreter thiếu. Với binary đã xác minh ELF, điều tra:
```bash
pwd
ls -l ./collector
file ./collector
readelf -hW ./collector
readelf -lW ./collector | grep -i interpreter
readelf -dW ./collector
uname -m
```

Rootfs nhỏ có thể thiếu file/readelf; inspect trên host với artifact hash khớp. PT_INTERP là path trong target, kiểm ls actual path guest. x86_64 trên ARM có thể ENOEXEC. ARM glibc trên rootfs musl, đúng e_machine vẫn thiếu loader. Sửa build dùng SDK đúng rootfs, không chmod 777, không symlink musl thành glibc, không copy /lib host. Nếu NEEDED thiếu, thêm package tương thích vào image hoặc rebuild. Nếu loader version symbol lỗi, kiểm readelf --version-info, so target libs. Nếu exec thành công mà output sai, quay về oracle/trace. Đừng sửa parser để giải quyết loader.

strace -e execve trong guest nếu cài tool có thể cho errno; BusyBox wording khác nhau. Giữ đúng binary và log; không coi text thông báo là chẩn đoán cuối. Kiểm executable permission và mount noexec mới dùng chmod khi thực sự permission sai trên file lab. Nếu hardware policy cấm exec, không tìm cách bypass; chọn sandbox phù hợp.

## 19 · Debug: nhầm compiler và stale output

Em chạy make OUT=out CC=cc rồi make OUT=out CC=arm-linux-gnueabihf-gcc. Make báo nothing to be done vì không thấy source đổi, binary vẫn x86_64. Chọn out-arm mới. CI kiểm e_machine sau build để bắt nhầm. Exit code 0 của Make chỉ nghĩa targets được thỏa mãn theo dependency graph, không chứng minh compiler đã thực sự chạy lần này. Review Makefile nếu có generator/build flags quan trọng: thêm file config stamp hoặc tách output. Dùng make -n và log command, không suy từ terminal màu xanh.

Nếu linker báo file in wrong format, kiểm object/library member architecture. Nếu header not found, tìm SDK đúng chứ không thêm host include. Dùng compiler -v -E -x c /dev/null để xem include search; -### hiển thị program/flags mà không chạy compile. crt1.o missing có thể SDK incomplete. Đọc README SDK, toolchain environment script. Nếu output đúng class nhưng syscall fail, kiểm guest libc/kernel capabilities. Một response AI gợi ý tăng timeout hoặc thêm root permission có thể che lỗi; root cause là ABI/build provenance.

## 20 · Release candidate P1: tài liệu đủ để bàn giao

Tạo directory release riêng. Có đặc tả P1, mã T07/T08, version commit, build host/target, expected output/exit status, compiler triplet/version/sysroot, hash artifacts, ma trận test actual, known limitations (idle chỉ input; checksum yếu; queue hữu hạn; không UART thật) và smoke test. Hai collector host/target phải ở thư mục tên rõ, tránh ghi đè. Gửi source và binary theo quyền dự án; không log private, không credential. Release tag source chỉ sau review, không phải dấu chứng nhận.

```bash
# Trong checkout riêng của người học:
git status --short
git rev-parse HEAD
# Sau khi các điều kiện đã kiểm, có thể tạo tag cá nhân:
# git tag -a p1-v0.1.0 -m "P1 host tested; target guest pending"
```

Không gắn tag chung khi chưa có quyền. T08 yêu cầu ghi target-run pending nếu chưa có guest. Nếu changed protocol cần version/compatibility, regression test mới, release note. Nếu hash không khớp khi nhận binary, dừng launch và lấy artifact đúng. Không đánh dấu test passed chỉ vì build completed.

## 21 · Đọc source Linux và tài liệu kỹ thuật

Mở man execve về errno; Linux 6.12 fs/binfmt_elf.c tìm load_elf_binary, elf_check_arch, PT_INTERP và start_thread. Không cần nhớ số dòng, source thay theo tag. Vẽ luồng loader kernel tới user loader: phần nào mapping, phần nào symbol resolution, phần nào main. Đọc man ld.so để hiểu library search; GCC Directory Options và Link Options để hiểu sysroot/include/link; QEMU user/system docs; Buildroot manual phần SDK/images. So mỗi command với artifact thật. .ko ở T10 lại ET_REL relocatable do kernel module loader xử lý, không PT_INTERP/main libc. Không compile module bằng gcc module.c -o module.

Nếu kernel có khả năng hỗ trợ compat ABI, không suy mọi ELF class khác đều reject: host kernel architecture và config quyết định. Distro x86_64 có thể chạy ELF32 khi hỗ trợ và loader đủ. ARM64 có thể hỗ trợ AArch32 tùy hardware/kernel config. T09 VExpress ARM32 không hỗ trợ AArch64. Không giả định QEMU user giống kernel target. Hãy phân loại nguồn bằng chứng trước khi trả lời phỏng vấn.

## 22 · Engineering Mindset – tư duy kỹ sư

AI có thể nói "file tồn tại mà not found thì chmod +x, dùng static và copy thư viện host là xong". Review từng mệnh đề theo execve errno, e_machine, PT_INTERP, NEEDED, symbol version. Tạo bảng giả thuyết, observable và bước phân biệt. Tại sao dùng --sysroot thay -I/usr/include? Tại sao compiler prefix không đồng nghĩa CPU physical? Tại sao abi.c layout khác nhưng collector output giống? Tại sao QEMU user không test module? Tạo phản ví dụ stale build khi AI viết Makefile không tách OUT. Yêu cầu AI giải thích target image assumptions, sau đó tự kiểm compiler version/file/readelf. Không upload SDK, artifact công ty hoặc path nhạy cảm.

Senior engineer sẽ hỏi traceability, rollback, dependency update, test failure path, reproducibility, điều chưa chứng minh. Nếu toolchain không có, ghi thiếu gì và chuẩn bị SDK. Nếu driver hardware chưa có, đừng dựng log giả. Phân tách source correctness, build correctness và runtime compatibility. Từ khóa "chạy được trên máy tôi" chỉ có nghĩa nếu đưa environment và data.

## 23 · Sáu buổi và tiêu chí trước T09

Buổi một vẽ host/build/target và ABI, chạy abi host, dự đoán ARM. Buổi hai đọc ELF header/program headers, phân loại ENOEXEC/ENOENT/EACCES. Buổi ba chọn SDK/sysroot cross-build, lưu manifest và inspect. Buổi bốn làm runner 10k/error matrix. Buổi năm QEMU user nếu có, debug stale output và interpreter. Buổi sáu release note, challenge, quiz, phỏng vấn. Nếu thiếu SDK, hoàn thành phần host, đánh dấu target chờ, không bịa số liệu. Kết quả cần đạt là tự xác định artifact architecture và loader, giải thích tại sao không chạy, biết test nào còn nợ. T09 dựng full-system guest bằng đúng toolchain/rootfs, chạy P1 smoke, giữ kernel build tree cho module. Ghi artifacts và commands trong notebook để tự lặp sau vài ngày.

## 24 · Thực nghiệm ENOENT do interpreter, không cần cross compiler

Có thể làm phép kiểm đối chứng ngay trên x86_64 Linux sử dụng GNU-compatible linker. Compile abi.c hai lần, một lần mặc định và một lần chỉ thay PT_INTERP thành đường dẫn không tồn tại trong lab. Không sửa loader đang dùng của hệ thống, không cần root. Đây là ca lỗi chủ động: cùng code C và cùng architecture, khác một metadata link-time. Nhìn shell message và exit status rồi giải thích theo đường execve. Không dùng file lỗi cho công việc thật.

```bash
tmp=$(mktemp -d)
cc abi.c -o "$tmp/normal"
test ! -e "$tmp/nonexistent-loader" || exit 1
cc abi.c -Wl,--dynamic-linker="$tmp/nonexistent-loader" -o "$tmp/broken"
file "$tmp/normal" "$tmp/broken"
readelf -lW "$tmp/normal" | grep -i interpreter
readelf -lW "$tmp/broken" | grep -i interpreter
"$tmp/normal"
"$tmp/broken"
echo "status=$?"
```

Nếu linker hỗ trợ option và binary dynamic, broken có ELF header cùng e_machine nhưng PT_INTERP khác; chương trình không đến main mặc dù file có execute permission. Shell có thể dùng từ "required file not found", "not found" hoặc wording khác. Nếu host mặc định static hoặc compiler option không tạo PT_INTERP, thí nghiệm không hợp điều kiện và cần ghi lý do. Muốn tách errno chắc hơn, dùng chương trình Python subprocess.run và bắt FileNotFoundError; một regular file path đã test tồn tại mà execve báo ENOENT là evidence cho interpreter path đã đọc. Không cần thay đổi thư viện hệ thống. Tự dựng lại bằng default link để confirm normal chạy. So sánh file header và program headers, chỉ ra thay đổi PT_INTERP chứ không phải source. Sau đó áp dụng lập luận lên ARM artifact cross-build thiếu loader trong rootfs. Đây là ví dụ về cách làm failure injection ở user space trước khi chuyển sang module init failure T10.

Một thử nghiệm khác: build hai variant tối ưu -O0 và -O2 trong OUT khác nhau, chạy cùng oracle 10k. Nếu kết quả khác ở dữ liệu, tìm undefined behavior trước khi đổ lỗi compiler. Dù byte hash khác, code có thể đều đúng theo contract. Nhận xét optimization từ số liệu workload và architecture; không suy đoán vào user space chạy target thực khi chưa đo.
