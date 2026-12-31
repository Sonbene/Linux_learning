## Nhìn từ sơ đồ khối board tới chương trình

Embedded Linux cần một CPU có thể thực thi mã, RAM cho code và dữ liệu đang dùng, bộ lưu trữ cho image, timer, interrupt controller, bus và ngoại vi. SoC gom nhiều khối đó vào chip. Board nối SoC với DRAM, flash, clock, PMIC, connector và linh kiện. Cảm biến hoặc LED nằm bên ngoài chip hoặc board. Schematic cho biết net nối thế nào; datasheet/Technical Reference Manual (TRM) mô tả cách mỗi khối hoạt động. Pinout và thanh ghi từ một revision không mặc định đúng với revision khác.

MCU thường tích hợp flash, SRAM, lõi CPU và ngoại vi để chạy firmware nhỏ. MPU/SoC ứng dụng thường hỗ trợ DRAM, MMU, cache và Linux đa tiến trình. Đây là đặc điểm điển hình, không phải ranh giới tuyệt đối. Linux có cấu hình no-MMU và nhiều MCU có memory protection unit. Điều quan trọng là xác định tài nguyên và khả năng cụ thể của target.

## Phân biệt MCU, MPU, SoC, board và kiến trúc instruction

MCU thường tích hợp core, SRAM, flash và peripheral cho firmware điều khiển. MPU trong ngữ cảnh chip vi xử lý thường có tài nguyên và MMU để chạy OS phức tạp, dùng DRAM ngoài. Từ MPU cũng có thể nghĩa Memory Protection Unit — cơ chế bảo vệ vùng, khác Memory Management Unit; xem tài liệu đang dùng. SoC tích hợp nhiều controller/IP (CPU, DMA, interrupt, display, NIC...), có thể chứa cả core MCU phụ. Board gắn SoC với nguồn, oscillator, DDR, flash, connector. Không suy ra board từ ISA ARM. Có Linux cho một số hệ không MMU với hạn chế; khóa học tập trung Linux MMU thông dụng.

| Lớp | Câu hỏi kỹ sư |
|---|---|
| ISA | CPU hiểu instruction nào, register nào, exception và privilege nào? |
| Microarchitecture | Pipeline/cache/branch prediction thực hiện ISA ra sao? |
| ABI | Binary truyền tham số, stack align, register save, data layout như thế nào? |
| SoC technical reference | Controller ở bus/address nào, clock/reset, register map gì? |
| Board schematic/datasheet | Pin đi đâu, mức nguồn, pull, signal active-low, revision? |
| Kernel + device tree | Resource được mô tả, driver bind, interface user space nào? |

Hai board cùng AArch64 có controller GPIO khác, address khác, pinmux khác. Binary user-space dùng syscall có thể tương thích nếu ABI/runtime phù hợp, driver viết theo register map board A không tự đúng ở board B. Khi debug, đầu tiên xác định exact SoC và revision board, dùng docs gốc. Device Tree mô tả resource, IRQ, compatible, pinctrl, clocks… theo binding; không phải bản datasheet hay code tự triển khai driver. Học sâu tuần DT sau.

## CPU thực sự chạy điều gì?

CPU thực thi instruction của một ISA như ARMv8-A, RISC-V hay x86-64. Compiler chuyển phép tính C thành instruction theo ISA và ABI. Các thanh ghi CPU giữ dữ liệu, địa chỉ, trạng thái và program counter. Mô hình fetch → decode → execute → writeback giúp hiểu chức năng, dù CPU thực có pipeline, song song và thực thi ngoài thứ tự.

Khi gọi hàm, ABI quy định tham số và giá trị trả về nằm ở thanh ghi hoặc stack như thế nào. Một syscall dùng quy ước khác với lời gọi hàm thường; CPU chuyển mức đặc quyền để kernel xử lý. Interrupt đến từ bên ngoài luồng instruction, exception thường phát sinh do thực thi (ví dụ page fault); cách đặt tên và entry phụ thuộc kiến trúc.

```bash
uname -m
lscpu
printf 'int add(int a,int b){return a+b;}\n' > add.c
cc -O2 -S add.c -o add.s
cat add.s
```

Trên x86-64 bạn có thể thấy lea hoặc add; AArch64 có thể thấy add w0,w0,w1. Không cố lấy đúng một listing làm quy luật. Hãy nhận diện tham số, phép tính và return. Compiler có thể chọn instruction khác nhưng vẫn giữ nghĩa.

## CPU từ instruction fetch đến load/store và exception

Vẽ chu kỳ khái niệm, không coi tất cả core chạy tuần tự từng pha. CPU fetch instruction tại PC theo ISA, decode, đọc register, thực thi arithmetic/load/store/branch, commit state. Pipeline, out-of-order và speculation có thể chồng nhiều pha; chỉ architectural state được cam kết theo ISA/memory model. PC thường trỏ instruction hiện tại/tiếp theo theo kiến trúc, SP theo stack convention; function call có thể lưu return address ở register hoặc stack, compiler quyết ABI.

```flow
Instruction fetch | PC chỉ địa chỉ instruction ảo; translation/check execute, instruction cache.
Decode + register read | Giải mã opcode, operand; chọn đơn vị ALU/load/store.
Address generation | Tính virtual address từ register+offset nếu memory operation.
Translate + permissions | TLB/page table xác định PA và quyền R/W/X/user.
Cache / interconnect | Ordinary memory đọc cache hoặc bus/DRAM; MMIO có attributes khác.
Retire / exception | Kết quả architectural hoặc fault/exception chuyển control theo ISA.
```

```c
int add_get(const int *p, int x)
{
    return *p + x;
}
```

Đoạn giả định p trỏ object int valid, tổng không signed overflow. Compiler có thể load từ p, cộng register truyền x và return. C không bảo đảm chính xác bao nhiêu instruction. Build trong directory tạm: cc -S -O0 sample.c -o sample-O0.s rồi -O2. So function body; xem objdump -dr trên .o, xác định target. Đừng học một assembly host x86 rồi áp tên register cho ARM. Dùng docs ISA và ABI tương ứng. volatile không biến ordinary RAM thành MMIO; accessor/attributes được giải ở sau.

### Exception, interrupt, syscall và context switch

Exception là sự kiện làm CPU chuyển xử lý qua vector theo ISA. Page fault do memory access, illegal instruction hoặc trap syscall là ví dụ đồng bộ. Interrupt ngoại vi có thể không đồng bộ với instruction user. Kernel save state cần thiết, xử lý nguyên nhân, có thể resume hoặc schedule tác vụ khác. Interrupt controller route/mask/prioritize IRQ theo hardware; driver register handler và ack/clear theo thiết bị. Không phải interrupt nào cũng dẫn tới switch process, và syscall không phải một IRQ GPIO. Context switch thay tác vụ chạy, lưu/khôi phục state và có thể đổi address space; mode switch chỉ chuyển privilege. Nếu task ngủ chờ I/O, scheduler có thể chạy task khác; interrupt/wakeup chỉ làm task eligible, không đảm bảo lập tức được CPU.

## Hệ thống bộ nhớ và lý do cần MMU

Register rất nhanh nhưng ít. Cache L1/L2/L3 giữ bản sao block dữ liệu gần CPU, DRAM có dung lượng lớn hơn, flash lưu dữ liệu khi mất điện. Cache miss có thể khiến CPU chờ; các con số độ trễ phụ thuộc SoC. Một phép gán C có thể chỉ cập nhật register, cache hoặc dẫn tới access memory tùy compiler và hệ thống. CPU cache và Linux page cache là hai cơ chế khác nhau: page cache lưu dữ liệu file trong RAM, CPU cache lưu cache line phục vụ truy cập CPU.

MMU dịch địa chỉ ảo của tiến trình sang địa chỉ vật lý và kiểm tra quyền như read/write/execute. Nhờ thế mỗi ứng dụng có không gian địa chỉ riêng, kernel có thể quản lý mapping linh hoạt, chia sẻ thư viện và cô lập lỗi. MMU không biến mọi địa chỉ C thành vùng hợp lệ.

### Dịch địa chỉ bằng ví dụ trang 4 KiB

Giả sử thiết kế minh họa dùng trang 4096 byte (0x1000). VA 0x12345678 có page offset 0x678 và virtual page number 0x12345. Nếu page table ánh xạ page 0x12345 tới frame vật lý 0x9abcd, PA là 0x9abcd678. Offset trong trang giữ nguyên. Đây là ví dụ số giả định, không phải địa chỉ bạn được phép truy cập.

Linux có cấu trúc page table nhiều cấp, số cấp và page size tùy kiến trúc/cấu hình. TLB cache bản dịch. Khi thiếu TLB entry, hardware hoặc software tìm mapping phù hợp. Page fault có thể là một cơ chế bình thường của lazy allocation hoặc demand paging; kernel xem VMA, quyền và trạng thái trang để quyết định xử lý hay báo signal. Không đồng nhất TLB miss với page fault, hoặc page fault với crash.

Hãy vẽ hai tiến trình A và B cùng in p=0x12345678. Chúng có thể dùng frame khác nhau do page tables khác. File mapping shared có thể cố ý tham chiếu cùng dữ liệu. Quyền truy cập tùy mapping.

## Cache, DRAM, flash và memory hierarchy

CPU register nhỏ/nhanh; cache chứa bản sao memory lines gần core; DRAM chứa phần lớn dữ liệu đang chạy; flash giữ nội dung sau mất nguồn nhưng erase/program theo đặc tính khác RAM. Cache line là đơn vị transfer/coherence điển hình, kích thước đo theo platform. Không thể suy "cùng biến int" tương đương một transaction bus. Khi cache hit, CPU có thể không truy cập DRAM. Write-back cache giữ dirty data rồi đẩy sau. Cache coherence giữa CPU cores và ordering là hai vấn đề: coherence quản lý giá trị một location; ordering nói quan hệ quan sát các thao tác khác location. Memory barriers/locks/protocol cần dựa đúng memory model. Compiler barrier khác hardware barrier.

Ví dụ array contiguous 4096 byte: lặp theo thứ tự thường locality tốt hơn nhảy ngẫu nhiên, nhưng CPU prefetch, TLB, cache associativity, compiler, clock và DMA cạnh tranh bus đều ảnh hưởng. Không dùng benchmark laptop để chốt deadline trên board. Cache miss latency khác page fault: cache miss có thể lấy data từ cache tầng khác/DRAM, không nhất thiết vào kernel. TLB miss có thể hardware walk hoặc architecture xử lý theo cách riêng; không nhất thiết page fault.

### Flash, filesystem và boot

Firmware được nạp từ nguồn nonvolatile như SPI NOR, eMMC, NAND qua boot controller. Flash raw có erase/program/bit error/wear; block device eMMC/SSD có controller quản lý mapping và cache. Kernel có MTD subsystem cho loại raw flash thích hợp và block layer cho block device. Filesystem và storage stack chọn theo media. App write regular file không biết cell flash nào được ghi; fsync/driver/controller contract quyết định durability. Đừng dùng địa chỉ file trong process làm địa chỉ flash vật lý. T01 nói page cache, T04 phân biệt CPU cache là cache hardware (không phải page cache kernel).

## Virtual address, physical address, page table và TLB

Virtual address (VA) là địa chỉ CPU dùng trong ngữ cảnh address space. MMU lấy mapping chọn physical page frame, kiểm quyền, kết hợp page offset. Ví dụ page size 4096 (2^12) minh họa, VA 0x00403abc có page number 0x403, offset 0xabc. Nếu page table map page đó tới physical base 0x81234000 thì PA=0x81234abc. Đây là phép tính mô hình, không phải địa chỉ board. Page size có thể khác, huge pages có offset lớn hơn. Hai process có thể cùng VA nhưng mapping khác, hoặc map cùng physical shared page. Kernel cũng có mapping riêng; pointer kernel không thay thế DMA address.

```formula
Page size :: pow(2;12) = 4096 :: Byte, theo giả định page 4 KiB.
Page offset :: 0x00403abc mod 0x1000 = 0xabc :: Offset trong page; VA thuộc virtual page number 0x403.
Địa chỉ vật lý minh họa :: 0x81234000 + 0xabc = 0x81234abc :: Kết hợp physical frame base từ mapping giả định với offset.
```

```flow
Virtual address | Chia page index nhiều cấp và offset theo page size architecture.
TLB lookup | Nếu có translation còn hợp lệ, dùng translation + permission cached.
Page table walk | Khi miss, đọc các cấp page table (Linux mô hình PGD/P4D/PUD/PMD/PTE; cấp có thể folded).
PTE/leaf | Frame base + attributes: present, access, writable, execute… phụ thuộc ISA.
Translate | Physical frame base + offset; ordinary memory đi theo cache attributes.
Fault | Nếu thiếu mapping hoặc quyền không hợp lệ, exception vào kernel; resolve hợp lệ hoặc báo lỗi.
```

Kernel Linux dùng VMA để quản lý range VA có policy, page tables để thể hiện translation có hiệu lực. Không đồng nhất một VMA với một physical page. Mapping mới mmap có VMA trước, page có thể cấp lazy khi truy cập. TLB cache translation theo context; kernel cần invalidate phù hợp khi thay mapping hoặc permission. Việc đọc /proc/PID/maps hiển thị virtual range và permission, không cho physical frame, không xác định cache line hay memory bus. Không cần truy cập pagemap hoặc /dev/mem để học.

### Page fault không phải lúc nào là crash

Fault khi app chạm page anonymous mới có thể là demand allocation; khi write vào MAP_PRIVATE sau fork có thể là copy-on-write. Kernel xem VMA và fault type, nếu hợp lệ cấp/map data, cập nhật PTE và retry instruction. File mapping có thể nạp page từ file/page cache; major/minor fault accounting không đồng nghĩa tất cả I/O thực. Fault truy cập không hợp lệ hoặc vi phạm quyền (vd store read-only) có thể dẫn SIGSEGV; file mapping lỗi khác có thể SIGBUS. Đọc code kernel chung mô hình mm/memory.c và docs page tables, không giả chính xác path cho mọi architecture/flags. User space chỉ nên dùng mapping trong contract, không dựa "fault sẽ tự sửa".

### ASLR và permission

ASLR xáo trộn vị trí mapping theo config và binary (PIE, stack, libs...). Địa chỉ thay đổi không có nghĩa layout section sai. W^X/NX giúp giới hạn thực thi data; permissions trên VMA/PTE không biết local array bounds. R/W/X bit là thuộc tính mapping; mprotect đổi policy trên page-aligned range và cần TLB update. Một pointer có địa chỉ hợp lệ nhưng lifetime hết hạn vẫn lỗi C. Ngược lại một object đang sống trong mapping read-only không được ghi. Không disable ASLR/system security để test; đo relative offset hoặc symbol.

## Không gian địa chỉ và bố trí ELF lúc chạy

Khi kernel xử lý exec, binary ELF xác định program headers để tạo mapping; dynamic loader xử lý thư viện và relocation nếu cần. Các đoạn thường thấy gồm code RX, constant data R, data/BSS RW, stack, heap hoặc anonymous mapping và shared libraries. NX hỗ trợ ngăn instruction chạy trên vùng không có quyền execute. ASLR có thể thay vị trí mapping qua mỗi lần chạy.

Section dùng ở compiler/linker; segment dùng khi load; VMA mô tả vùng địa chỉ ảo được kernel quản lý. Không phải mỗi section tạo một mapping riêng. Biến local tối ưu có thể không nằm stack; malloc không đảm bảo nằm trong vùng /proc/pid/maps có nhãn [heap]. T04 lab bên dưới cho phép đối chiếu ELF và VMA.

## ELF section, program header, VMA và physical page là bốn việc khác nhau

ELF section phục vụ linker/debugger: .text code, .rodata const, .data initialized, .bss zero-init (SHT_NOBITS), .symtab/.debug… có thể không load runtime. Program header (segment PT_LOAD) nói kernel/loader load file range, memory size, flags, alignment. Một segment chứa nhiều section, hoặc section không thuộc load segment. BSS có thể khiến p_memsz > p_filesz, phần bổ sung zero-init theo loader convention, không phải toàn bộ .bss nằm nguyên bytes trên disk. Dynamic ELF có PT_INTERP, loader map shared libs, relocate; kernel thiết lập process stack, auxv... Không giả định mỗi section là một VMA riêng.

```flow
ELF sections | Input/linker organization, symbol/debug info.
Program headers | PT_LOAD mô tả file offset, VA, filesz, memsz, flags.
Kernel + loader | Map segments, zero phần cần, map interpreter/libs, relocate.
VMA | Kernel mô tả virtual ranges, permission, file backing.
Page tables | Map page frames khi needed; physical layout không phải ELF offsets.
```

```c
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>

static int initialized = 42;
static int zeroed;
static const char label[] = "SENSOR";

static int locate(const char *name, const void *p)
{
    char line[1024], perms[5];
    uintptr_t lo, hi, addr = (uintptr_t)p;
    FILE *maps = fopen("/proc/self/maps", "r");
    if (!maps) {
        perror("maps");
        return 1;
    }
    while (fgets(line, sizeof line, maps)) {
        if (sscanf(line, "%" SCNxPTR "-%" SCNxPTR " %4s", &lo, &hi, perms) == 3 &&
            lo <= addr && addr < hi) {
            printf("%s %p %s in %s", name, p, perms, line);
            return fclose(maps) != 0;
        }
    }
    fclose(maps);
    return 1;
}

int main(void)
{
    int local = 7;
    void *buf = malloc(64);
    if (!buf) return 1;
    int fail = locate("init", &initialized);
    fail |= locate("zero", &zeroed);
    fail |= locate("ro", label);
    fail |= locate("local", &local);
    fail |= locate("alloc", buf);
    free(buf);
    return fail;
}
```

Code locate mở /proc/self/maps, đọc dòng start-end perms, convert pointer qua uintptr_t, tìm lo<=addr<hi. static int initialized=42 thường data; zeroed BSS; const label thường read-only mapping; local stack thường; malloc vùng heap/anonymous mapping tùy allocator/size. Không assert tên [heap] hay stack cho mọi toolchain. printf %p nhận pointer void-like; đoạn lab in địa chỉ và line của process mình, không submit log private. Target ASLR khác; chạy hai lần và so permissions/inclusion, không so address exact.

```bash
cd labs/t04
cc -std=c11 -Wall -Wextra -Werror -fPIE -pie -g maps.c -o maps
readelf -hW maps
readelf -SW maps
readelf -lW maps
nm -n maps | grep -E 'initialized|zeroed|label'
./maps
./maps
```

Đặt 5 rows tên object, VA, VMA r/w/x, backing/path; vẽ section→segment, so địa chỉ runtime với symbol offset (PIE cần base/relocations). Không lấy symbol offset làm physical. Với compiler tối ưu, variable có thể bị loại hoặc khác layout; fixture lấy địa chỉ đảm bảo object phù hợp, không dùng result để tổng quát mọi variable.

## Thí nghiệm thực: MAP_PRIVATE, fork và mprotect

pages.c dùng đúng Linux mmap, không truy cập MMIO. Mapping anonymous riêng với page size sysconf, byte đầu=42. Fork child 1 ghi 99; parent sau wait vẫn 42 vì private mapping có semantics tách write (Linux thường COW). Child 2 đặt RLIMIT_CORE local=0 rồi mprotect mapping read-only, thực hiện một store cố ý. Linux thường kết thúc child với SIGSEGV; parent kiểm wait status và byte cũ. Chạy trong VM lab, không sanitizer cho fixture cố ý fault, không chạy trên board sản xuất. Không đổi cấu hình system.

```c
#define _GNU_SOURCE
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <unistd.h>

static int wait_child(pid_t child, int *status)
{
    pid_t n;
    do { n = waitpid(child, status, 0); } while (n < 0 && errno == EINTR);
    return n == child ? 0 : -1;
}

int main(void)
{
    long page = sysconf(_SC_PAGESIZE);
    if (page <= 0) return 1;
    size_t len = (size_t)page;
    void *map = mmap(NULL, len, PROT_READ | PROT_WRITE,
                     MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (map == MAP_FAILED) { perror("mmap"); return 1; }
    volatile unsigned char *p = map; /* force the lab's actual load/store */
    p[0] = 42;
    int status, rc = 1;

    pid_t child = fork();
    if (child < 0) goto out;
    if (child == 0) {
        p[0] = 99;
        _exit(p[0] == 99 ? 0 : 5);
    }
    if (wait_child(child, &status) || !WIFEXITED(status) ||
        WEXITSTATUS(status) != 0 || p[0] != 42) goto out;
    printf("private mapping: parent=%u child changed its own byte\n", (unsigned)p[0]);

    child = fork();
    if (child < 0) goto out;
    if (child == 0) {
        struct rlimit no_core = {0, 0};
        if (setrlimit(RLIMIT_CORE, &no_core) != 0 ||
            mprotect(map, len, PROT_READ) != 0) _exit(6);
        /* This disposable child intentionally triggers a protection fault. */
        p[0] = 7;
        _exit(7);
    }
    if (wait_child(child, &status) || !WIFSIGNALED(status) ||
        WTERMSIG(status) != SIGSEGV || p[0] != 42) goto out;
    puts("read-only mapping: child SIGSEGV, parent unchanged");
    rc = 0;
out:
    if (munmap(map, len) != 0) rc = 1;
    return rc;
}
```

### Từng bước điều gì xảy ra?

- mmap(NULL,len,PROT_READ|PROT_WRITE,MAP_PRIVATE|MAP_ANONYMOUS,-1,0) yêu cầu range anonymous, chưa cam kết PA cố định. MAP_FAILED là sentinel, khác NULL.
- p[0]=42 là store ordinary memory; compiler volatile ở đây chỉ buộc access thí nghiệm, không synchronization hay MMIO.
- fork tạo child address space với private mapping semantics, Linux có thể chia page read-only COW tới write. Child ghi 99 rồi exit; parent waitpid EINTR retry, kiểm WIFEXITED trước WEXITSTATUS và byte 42. Không chứng minh PA hoặc đếm fault bằng test này.
- Child sau fork mprotect PROT_READ tác động mapping của nó. RLIMIT_CORE=0 tránh core file thông thường; core policy external handler tùy OS, chạy VM. Store vào protected page là intentional fault trong child; _exit(7) chỉ nếu không fault, test fail. Parent WIFSIGNALED + WTERMSIG(SIGSEGV), byte không đổi. munmap cleanup đúng length.
- Parent không thay permission global; dữ liệu private không phải shared memory IPC. Thread cùng process thì share VA, mprotect tác động process mappings, không riêng thread.

```bash
cc -std=c11 -Wall -Wextra -Werror pages.c -o pages
./pages
```

Expected:

```text
private mapping: parent=42 child changed its own byte
read-only mapping: child SIGSEGV, parent unchanged
```

Nếu wait status không như dự đoán, ghi page size, Linux environment, fork/mprotect failure, ptrace/signal policy. Không nới security. Thử biến thể riêng MAP_SHARED|MAP_ANONYMOUS với parent wait child trước đọc, dự đoán parent99, sửa check phù hợp; tạo process mới cho mỗi thử. Điều này cho thấy mapping type quyết sẻ chia, không phải con trỏ numeric. Không infer actual COW hardware path chỉ từ output, đọc man pages mmap/mprotect/fork.

## Bus, peripheral và memory-mapped I/O

CPU cần giao tiếp với ngoại vi thông qua interconnect, chẳng hạn bus nội bộ SoC và cầu tới controller. Memory-mapped I/O (MMIO) đặt thanh ghi thiết bị vào các vùng địa chỉ dành cho thiết bị. Đọc/ghi có thể tạo tác dụng phụ: đọc FIFO lấy một phần tử, ghi control khởi động hoạt động, ghi status xử lý cờ. RAM thông thường không có hợp đồng này.

Tài liệu TRM thường cung cấp register base, byte offset, access width, field bit, reset value và quyền RO/RW/WO. Ví dụ giả định có base P, DATA offset 0x10, bit 3 chọn một chức năng; địa chỉ register là P+0x10, mask là 1<<3. Base, offset và bit là ba đại lượng riêng. Chỉ dùng số thật sau khi xác định chính xác revision và quyền sở hữu thiết bị.

```formula
Địa chỉ register :: P + 0x10 :: P là register base giả định; offset tính theo byte.
Mask chọn bit 3 :: pow(2;3) = 8 = 0x08 :: Trong C: 1U << 3. Đây là toán học, không phải lệnh ghi phần cứng.
```

### Quy tắc truy cập thanh ghi

- RW: đọc/ghi theo mô tả; read-modify-write có thể cần lock nếu nhiều context dùng cùng register.
- RO: chỉ đọc, một số field vẫn có side effect.
- WO: chỉ ghi lệnh, đọc có thể vô nghĩa.
- W1C: ghi 1 để xóa đúng cờ được chỉ định, ghi 0 giữ nguyên theo hợp đồng. Nếu status có hai bit đang 1 và muốn xóa một, ghi lại toàn bộ status có thể xóa cả hai.
- SET/CLEAR register: thường nhận mask đặt/xóa bit mà không phải đọc toàn bộ giá trị.

Không thử /dev/mem hoặc ghi trực tiếp vào địa chỉ đoán. Trong Linux driver cần yêu cầu tài nguyên, map vùng I/O và dùng accessor chính thức như readl/writel theo thiết bị. Token __iomem không phải pointer RAM dùng với memcpy tùy ý. Memory type và ordering có thể khác cacheable RAM.

## MMIO: địa chỉ trên bus không phải con trỏ C thường

Memory-mapped I/O dành vùng physical address cho thiết bị thay vì DRAM. Khi CPU phát transaction tới region đó, interconnect route controller, đọc/ghi register theo width/alignment/endian/attributes. Register có thể thay đổi theo event hardware, đọc clear flag, write-one-to-clear, reserved bits, write-only hoặc set/clear aliases. Một store byte vào register 32-bit có thể không được phép. Datasheet là hợp đồng. Không dùng giả địa chỉ cứng trên board đang chạy.

```flow
Device Tree / platform resource | Kernel driver nhận resource base/size, clock/reset, IRQ theo binding.
Map resource | ioremap hoặc managed accessor mapping với attributes device; xử lý lỗi/reservation.
Register offset | Kiểm offset, alignment, width; base mapped + offset, không cast raw physical.
readl/writel hoặc API phù hợp | Access semantics/order/endian theo platform và API; không memcpy ordinary.
Controller hardware | Register update/side effect; signal, FIFO, DMA hoặc IRQ theo contract.
```

Kernel driver điển hình lấy devm_platform_ioremap_resource(pdev, index), kiểm IS_ERR, PTR_ERR; pointer __iomem đánh dấu address space cho sparse. readl()/writel() là accessor phổ biến 32-bit little-endian, ioread32be hoặc API khác khi thiết bị yêu cầu. readl_relaxed/writel_relaxed có ordering yếu hơn ở mặt nhất định, dùng đúng docs. MMIO writes có thể posted; đọc register an toàn phù hợp trên cùng device có thể flush theo bus/spec, không đọc tùy tiện. Không lấy void* ordinary cast để memcpy register. GPIO/pinctrl, regmap và subsystem thường tốt hơn tự map controller. Chưa implement driver phần cứng ở T04; học contract trước.

### RW, RO, W1C và read-modify-write

Giả register STATUS 0b1011, W1C bits: ghi 0b0010 để clear bit1, bit0/3 giữ nguyên; ghi 0b1011 sẽ clear cả 3. Code readl rồi OR mask rồi writel tưởng set bit nhưng W1C có thể xóa event khác. Với RW config register, RMW thường read, modify only mask, write; phải chống concurrent writer và biết reserved bits. Hardware tự update status có thể race dù mutex khóa các thread CPU. Set/clear alias register cho phép chỉ ghi mask cần, tránh RMW (theo spec), không đồng nghĩa mọi device đều có alias. RO không ghi, WO không đọc, read-to-clear phải lưu kết quả một lần. Mô hình bank.c chỉ RAM, SET/CLEAR do ta định nghĩa.

```c
#include <inttypes.h>
#include <stdio.h>

enum { SET = 0x10, CLEAR = 0x14 };

/* A software model in RAM. Offsets are bytes; no device is mapped. */
static int apply(uint32_t *state, unsigned off, unsigned bit)
{
    if (!state || bit >= 32 || (off != SET && off != CLEAR))
        return -1;
    uint32_t mask = UINT32_C(1) << bit;
    if (off == SET) *state |= mask;
    else *state &= ~mask;
    return 0;
}

int main(void)
{
    uint32_t data = 0;
    const unsigned bits[] = {0, 15, 31};
    const uint32_t want[] = {1, 0x8001, UINT32_C(0x80008001)};
    for (size_t i = 0; i < 3; i++) {
        if (apply(&data, SET, bits[i]) || data != want[i]) return 1;
        printf("bit=%u state=%08" PRIx32 "\n", bits[i], data);
    }
    if (apply(&data, CLEAR, 15) || data != UINT32_C(0x80000001)) return 1;
    if (apply(&data, SET, 31) || data != UINT32_C(0x80000001)) return 1;
    if (apply(&data, SET, 32) != -1 || apply(&data, 0x11, 0) != -1 ||
        apply(&data, 0x18, 0) != -1 || data != UINT32_C(0x80000001)) return 1;
    printf("final=%08" PRIx32 " invalid=3\n", data);
    return 0;
}
```

apply kiểm bit<32 trước shift, chỉ offset SET(0x10) và CLEAR(0x14), update state unsigned32. main kiểm set bit0→1, bit15→0x8001, bit31→0x80008001; clear bit15→0x80000001; set bit31 lần nữa unchanged (idempotent). Invalid bit32 và offsets 0x11/0x18 không đổi. Đây là model logic, không có real register width/bus/order. Khi port sang driver thật phải lấy resource, spec và accessors; không thay state bằng địa chỉ số.

## DMA, ordering và quyền sở hữu buffer

DMA controller/thiết bị có thể trao đổi dữ liệu với bộ nhớ mà CPU không copy từng byte. CPU chuẩn bị descriptor, driver map buffer với DMA API và chuyển ownership, thiết bị làm việc, rồi báo hoàn thành theo cơ chế của nó. Địa chỉ DMA có thể khác cả VA và PA CPU vì IOMMU và địa chỉ bus.

Cache coherency nói về khả năng các agent nhìn thấy dữ liệu nhất quán. Ordering nói về thứ tự quan sát access. Với streaming DMA, driver phải tuân theo map/unmap hoặc sync API theo hướng truyền và ownership; với coherent allocation, vẫn có thể cần barrier để công bố descriptor trước cờ valid. Một volatile pointer không sinh đủ những điều kiện này. Bài T02 về lifetime và T03 về queue rất quan trọng: không tái sử dụng buffer khi thiết bị vẫn đang sở hữu.

## DMA: ba loại địa chỉ và ownership qua CPU/device

DMA controller hoặc peripheral có khả năng bus master truyền dữ liệu giữa thiết bị và memory mà CPU không copy từng byte. CPU thiết lập descriptor/map, báo hardware, tiếp tục việc khác, nhận completion/IRQ/poll. DMA address do Linux DMA API trả về, có thể là bus address hoặc IOVA qua IOMMU. Không giả physical=DMA, không truyền raw CPU VA cho device. IOMMU map/restrict device address space, khác CPU MMU. DMA mapping còn phụ thuộc dma_mask, scatter/gather, bounce buffer và alignment.

```flow
CPU buffer | Owner CPU khởi tạo descriptor/data; mapping theo hướng DMA.
DMA API | dma_map_single hoặc dma_alloc_coherent tùy lifetime; kiểm mapping error, lấy dma_addr_t.
Publish / start | Thiết lập device descriptor, barrier/accessor theo spec trước doorbell.
Device owns data | CPU không tự đọc/ghi streaming buffer khi device sở hữu; cache sync theo API.
Completion | IRQ/status báo theo spec; driver xác nhận transfer status.
Return to CPU | Unmap hoặc sync for CPU, xử lý bytes rồi reuse/sync for device theo contract.
```

Coherent mapping giúp hai bên thấy update mà không manual cache flush cho mapping đó, nhưng không tự đảm bảo thứ tự store descriptor fields trước valid flag. Streaming mappings hướng DMA_TO_DEVICE/FROM_DEVICE/BIDIRECTIONAL, ownership transfer bằng map/unmap hoặc dma_sync_* theo API khi reuse. Cache line sharing/alignment quan trọng trên non-coherent architecture. dma_mapping_error kiểm failure, không giả 0 là error. Memory allocator và mapping type phải theo Linux DMA API; không dma_map_single arbitrary stack/vmalloc pointer. Không viết code DMA thật khi thiếu device specs. Xem Linux 6.12 DMA API HOWTO.

Ví dụ NIC RX: device fill RX slot, ghi completion theo spec; driver đảm bảo sync/ordering và length đúng, chuyển ownership sang network stack hoặc copy, trả slot chỉ khi consumer xong. Nếu user-space decoder giữ view sau khi slot tái sử dụng, data đổi như T02. Lỗi mất mẫu có thể là queue full (T03), length/ownership (T02), DMA sync hay hardware error; thiết kế phép đo phân biệt. Test RAM chỉ chứng minh logic, không proof cache coherency.

## Từ bit đến điện áp

Digital output controller điều khiển pad thông qua pinmux và pin configuration. GPIO mode chọn chức năng GPIO, direction chọn input/output, pull-up/down quy định xu hướng lúc nguồn lái yếu, drive strength có tác động khả năng lái. Logic 0/1 không phải lúc nào cũng bằng đúng 0 V hoặc một điện áp cố định; datasheet cung cấp ngưỡng VIH/VIL, mức VOH/VOL và giới hạn dòng.

Output push-pull có thể lái cả hai mức. Open-drain thường chỉ kéo thấp, mức cao cần pull-up phù hợp, chẳng hạn bus I2C. Input floating có thể cho giá trị không ổn định. Active-low diễn tả ý nghĩa kích hoạt ở mức thấp. Một LED nối về VCC qua điện trở có thể bật khi GPIO kéo thấp; nối kiểu khác có thể active-high. Khi đo, cần biết GND tham chiếu, miền điện áp, pinmux, hướng, cực tính và mức cho phép. Không dùng tùy tiện chân 5 V với logic 1.8 V/3.3 V hoặc nối mạch chưa xác minh.

Bài này chưa cần board. Hãy vẽ sơ đồ logic CPU → bus → controller → pad → mạch. Các ví dụ tiếp theo so sánh bằng chứng từ ELF, RAM register model và sơ đồ điện. T17 trở đi mới thực hành API GPIO trên môi trường phù hợp.

## Từ GPIO controller đến pin, nguồn và LED

Pinmux chọn chức năng pad (GPIO, UART, SPI...). Direction chọn input/output, output latch điều khiển mức logic khi được drive; pinctrl có pull/bias/drive strength theo SoC. Clock/reset và power domain phải đúng. GPIO active-low là quy ước logical asserted=physical low; Linux gpiod_set_value(desc,1) theo logical polarity, raw API khác; nếu GPIO có thể sleep dùng cansleep accessor phù hợp context. Một pin không trực tiếp là "số GPIO toàn hệ": controller line offset, Device Tree specifier, connector pin khác nhau. Không suy từ số chân in trên board thành register bit.

Schematic ví dụ lý tưởng: VDD→resistor→LED anode→cathode→output sink. Khi output low, dòng chạy nếu voltage/current phù hợp (active-low). Output high gần VDD thì LED tắt. Nếu dùng kiểu source: output→R→LED→GND, high ON. Điện áp thực, resistor/rating, pin current limits, LED forward voltage, polarity và board revision phải từ datasheet. Ví dụ tính sơ bộ (3.3V-2.0V)/330Ω≈3.9 mA là giả định, không phải chỉ dẫn dùng pin cụ thể. Không coi LED giống mọi board hay dùng kết quả này thay spec/đo.

```flow
Application | Gửi logical on/off qua interface subsystem hợp lệ.
GPIO descriptor | Polarity, ownership, direction và context.
Controller | Pinmux/clock/reset, latch, drive configuration, pad.
Board wiring | Net, resistor, anode/cathode, voltage domain; đọc schematic đúng revision.
Điện áp + dòng | Đo bằng dụng cụ/cách nối đúng spec khi có board lab; không suy output từ log software.
```

### Debug trên giấy trước khi cấp nguồn

Vẽ pin label→net→controller line→pinctrl state→polarity. Từ schematic tìm resistor/LED revision, tra datasheet forward current/voltage, absolute maximum vs recommended operating. Không có board thì ghi "chưa đo". Đọc gpioinfo (libgpiod nếu có) để biết line được claim và label, không drive line đang dùng. Không unbind driver, đổi pinmux hoặc chạm MMIO để xem "nó có lên không". Trên board lab riêng chọn subsystem/API và test được reviewer duyệt.

## Đèn không sáng dù test đã xanh

Giả sử phần mềm đặt bit 15, đọc biến trạng thái thấy `0x00008000`, nhưng đèn trên bo vẫn tối. Bạn sẽ xem lại phép dịch bit hay xin sơ đồ mạch? Trước tiên, hỏi **con số ấy đến từ đâu**. Một biến trong RAM, một thanh ghi giữ lệnh xuất và một mẫu đo điện áp ở pad trả lời ba câu hỏi khác nhau.

Vẽ hai hệ thống. Với MCU đơn giản, CPU, SRAM, flash và ngoại vi có thể cùng nằm trên một chip, firmware dùng bản đồ địa chỉ nhà sản xuất công bố. Với MPU chạy Linux có MMU, vẽ thêm DRAM, đường liên kết tới ngoại vi, kernel và hai tiến trình. Đây là hai cấu hình điển hình. Tên MCU hay MPU tự nó không xác định mọi tính năng. MPU ở ví dụ này là microprocessor unit, có tài liệu khác dùng cùng chữ cho memory protection unit.

## Theo một lần CPU đọc bộ nhớ

Trong chương trình Linux của bài, con trỏ hợp lệ trỏ tới một đối tượng tại **địa chỉ ảo** trong tiến trình. Khi CPU thực hiện tải dữ liệu, MMU tra bản dịch cùng quyền truy cập. TLB lưu các bản dịch đã dùng. Nếu không tìm thấy trong TLB, hệ thống có thể lấy bản dịch từ bảng trang mà không cần báo lỗi cho ứng dụng.

Nếu trang chưa hiện diện, kernel có thể xử lý page fault, chẳng hạn cấp trang cho vùng hợp lệ rồi tiếp tục lệnh. Nếu vùng không hợp lệ hoặc truy cập trái quyền, tiến trình có thể nhận SIGSEGV. Hai tiến trình có thể dùng cùng con số địa chỉ ảo cho hai trang vật lý khác nhau. Hai vùng ảo cũng có thể chia sẻ dữ liệu.

Trên SoC, cần hỏi cả **ai phát giao dịch**. Địa chỉ thiết bị dùng khi DMA có thể được IOMMU dịch, hoặc đi qua cửa sổ bus. Không suy ra địa chỉ DMA từ giá trị in bằng `%p`. Trong driver, dùng DMA API với đúng thiết bị và kiểm tra kết quả mapping.

## Ba cách nhìn cùng một biến

Trong `maps.c`, dự đoán nơi ở của biến có giá trị đầu, biến tĩnh khởi tạo ngầm bằng 0, chuỗi hằng, biến tự động lấy địa chỉ và buffer được cấp phát.

```bash
cc -std=c11 -Wall -Wextra -g -fPIE -pie maps.c -o maps
readelf -SW maps
readelf -lW maps
./maps
./maps
```

**Section** giúp tổ chức dữ liệu khi biên dịch và liên kết. Thường gặp `.data`, `.bss`, `.rodata`. Section kiểu NOBITS như .bss có thể cần chỗ lúc chạy dù phần dữ liệu tương ứng không chiếm từng ấy byte trong file.

**Program header** mô tả các segment. Với PT_LOAD, so FileSiz và MemSiz. Phần tăng thêm được khởi tạo bằng 0. Một segment có thể chứa nhiều section. Loader còn phải tôn trọng căn trang và quyền bảo vệ.

**Mapping** trong `/proc/self/maps` là khoảng địa chỉ ảo hiện tại. Lab dự kiến in năm dòng bắt đầu bằng init, zero, ro, local, alloc. Dùng `lo ≤ địa chỉ < hi` để kiểm tra. Ký tự p trong rw-p biểu thị private, không có nghĩa physical. PIE cùng ASLR có thể làm địa chỉ đổi giữa các lần chạy. Không buộc malloc phải hiện dưới nhãn [heap]. Đọc maps trong chính chương trình giúp tránh nhìn nhầm bản đồ của lệnh cat.

## Địa chỉ thanh ghi và số thứ tự bit

Mô hình RAM của `bank.c` quy ước SET ở byte offset 0x10, CLEAR ở 0x14, mỗi lệnh nhận một mask 32 bit. Offset là khoảng cách đến thanh ghi. Bit chọn chức năng bên trong giá trị ghi. Với mảng uint32_t trên Linux dùng byte 8 bit, offset 0x10 ứng với chỉ số 4.

```c
if (!state || bit >= 32 || (off != SET && off != CLEAR))
    return -1;
uint32_t mask = UINT32_C(1) << bit;
if (off == SET) *state |= mask;
else *state &= ~mask;
```

Ở đây state là biến thường của mô hình một luồng. Dịch 1 không dấu sau khi kiểm tra biên giúp tạo cả bit 31 trên host có int 32 bit. Thử thay bit 15 bằng 14 trong bản sao rồi dự đoán test đầu tiên thất bại. Đổi thứ tự byte khi truyền không làm thay đổi ý nghĩa bit 0 của giá trị số.

## Vì sao driver cần API riêng?

Thanh ghi SET có thể quy định ghi 1 để đặt bit, ghi 0 để giữ nguyên, và không hỗ trợ đọc. Khi ấy driver ghi đúng mask theo tài liệu thiết bị. Không bê phép đọc, OR, ghi của biến state sang địa chỉ lệnh. Với thanh ghi trạng thái kiểu write-one-to-clear, ghi lại các bit 1 vừa đọc còn có thể xóa nhiều sự kiện ngoài ý muốn.

Ở Linux 6.12, mở arch/arm/mm/ioremap.c và tìm các nhánh kiểm tra loại vùng nhớ và thiết lập ánh xạ. Đọc thêm tài liệu device I/O. Driver có quyền quản lý tài nguyên nhận token `__iomem` qua API phù hợp, rồi chọn accessor như `readl` hoặc `writel` theo bề rộng, thứ tự byte và yêu cầu của thiết bị. Một số bus có posted write. Chỉ dùng phép đọc xác nhận ở thanh ghi được tài liệu cho phép. `volatile` không cấp mapping, khóa, hay bảo đảm thiết bị đã hoàn tất giao dịch.

## Điều tra đường từ controller ra LED

Trên giấy, vẽ đường nguồn qua điện trở và LED về pad giả định có thể kéo xuống thấp. Nếu có dòng theo chiều thuận khi kéo thấp, đèn là active-low. Trạng thái logic bật khi đó ứng với mức vật lý thấp. Kiểm tra lớp API đã áp dụng đảo mức chưa trước khi thêm phép đảo vào ứng dụng.

Phân tách hai giả thuyết. Nếu bảng bit sai ở bit 31 nhưng đúng ở bit 0, xem kiểu toán hạng và giới hạn dịch. Nếu mô hình đúng, chưa có căn cứ kết luận về pad. Lần theo tên net, pinmux, hướng, nguồn bank, GND, cực tính và giới hạn dòng trong schematic, TRM và datasheet đúng revision. Header có thể chứa chân nguồn và tín hiệu ở nhiều miền điện áp. Tuần này chỉ kiểm tra trên giấy và RAM.

## Ca debug phân lớp: model register đúng, phần cứng vẫn không đáp ứng

Giả lập bank.c PASS. Trên board chưa đọc được LED — model chỉ test arithmetic và offset giả. Tách giả thuyết: app sai logical polarity; GPIO line/mux/clock sai; controller resource/offset sai; wiring/power/LED khác; driver context/ownership. Kiểm logs và API return, identify device/binding/claim, schematic/revision; đối chiếu expected logical vs physical. Đo điện áp ở debug board khi được phép và đủ điều kiện; nếu logic output đổi mà LED không, kiểm net/LED/nguồn. Nếu không đổi, điều tra controller/pinmux. Không ghi register dựa vào memory model và không kết luận phần cứng hỏng khi chưa đo. Với DMA data cũ, trace sequence, mapping direction, completion, ownership trước khi sửa cache. Giải thích "coherent" không đồng nghĩa ordered.

## Sáu buổi học chuẩn kỹ sư phần cứng-phần mềm

1. Vẽ MCU/MPU/SoC/board và CPU fetch/decode/load/store/exception. Đọc architecture manual của target khi biết model.
2. Tính VA page index/offset/PA giả định, phân biệt TLB miss, cache miss, fault; đọc kernel page table docs. Chạy pages.c trong VM.
3. Chạy maps.c, readelf/nm, nhìn section→segment→VMA; so hai lần ASLR, không đoán PA.
4. Đọc Linux device-io, chạy bank.c, tính mask từng bit và W1C. Review AI dùng *(volatile pointer physical) trên Linux.
5. Đọc DMA API HOWTO; vẽ CPU→DMA address→device→completion→CPU, nêu ownership và ordering. Đừng đổi board.
6. Vẽ LED schematic giả định, phân tích polarity, current assumptions, lập checklist kiểm log/mux/điện áp; làm quiz và nêu rõ bằng chứng nào SIM, guest, board.

Chỉ tự đánh giá đạt khi giải thích đúng boundary, không chỉ thuộc các từ MMU/DMA. T05 bổ sung cách lấy bằng chứng chương trình bị crash và lỗi C. T11 chuyển từ user interface đến driver.

## Chốt tháng đầu

Nộp sơ đồ có phân biệt VA, địa chỉ vật lý và địa chỉ DMA, ba phép thử mask và bảng điện ghi rõ dữ kiện còn thiếu. Thử tự vẽ lại từ đầu sau một ngày. Khi sang T05, bạn sẽ dùng địa chỉ, symbol và vòng đời của từng đối tượng để tìm lý do một chương trình trả sai dù không crash.
