## Debugging là tìm nguyên nhân bằng bằng chứng

Khi chương trình trả sai, nhiệm vụ là xác định hợp đồng nào bị vi phạm đầu tiên. Dòng báo lỗi có thể cách nguyên nhân rất xa. Ví dụ use-after-free làm hỏng metadata allocator, mã chỉ crash khi gọi malloc về sau; sửa dòng malloc có thể che dấu vấn đề. Debugger cho phép nhận diện trạng thái, nhưng engineer phải hình thành giả thuyết và thiết kế phép đo.

### Phân loại lỗi

- Compile error: lỗi cú pháp, type hoặc declaration trước khi có object hợp lệ.
- Link error: symbol không giải quyết được, trùng định nghĩa hoặc library sai.
- Load error: kiến trúc, interpreter, shared library hoặc permission không phù hợp.
- Logic error: chương trình chạy nhưng không thực hiện đúng đặc tả.
- Runtime memory error: out-of-bounds, use-after-free, double free, use of uninitialized value.
- Resource leak: không trả memory, fd, thread hoặc lock theo lifetime.
- Concurrent/timing error: data race, deadlock, thiết bị hoặc scheduler không đáp ứng giả định thời gian.

Một lỗi có thể không crash. Một lần chạy thành công không chứng minh mọi đường thực thi đúng. Dùng oracle test để biến kết quả mong đợi thành kiểm chứng.

## Phân lớp lỗi theo thời điểm xảy ra

Tìm bug bắt đầu từ lớp vi phạm contract, không phải công cụ yêu thích. Service thu frame nói không có data có thể chưa chạy main, đang chờ read, đọc được nhưng parser reject, hoặc log buffer chưa flush. Đặt câu hỏi quan sát được: process tồn tại không, executable nào, exit status, stdout/stderr, syscall return nào, input bytes và state nào sai đầu tiên?

| Lớp lỗi | Dấu hiệu | Công cụ đầu tiên |
|---|---|---|
| Preprocess/compile | diagnostic, không tạo object | compiler stderr, flags, .i |
| Link | undefined/multiple symbol | nm, readelf -r, link command |
| Load/exec | sai machine/interpreter/library | file, readelf -h/-l/-d |
| Logic/API | return sai nhưng không crash | fixture có oracle, GDB |
| Memory/lifetime | OOB, UAF, invalid free, leak | ASan/UBSan, Memcheck, bt |
| I/O/resource | read block, fd leak, EAGAIN | strace, fd table, errno |
| Concurrent/timing | deadlock, lost update, timeout tải cao | thread backtrace, TSan/trace |
| Hardware | IRQ, voltage, bus không đúng | driver status, schematic, đo lab |

Một failure có thể nhiều lớp: parser OOB vì short read không kiểm (lỗi contract trước lỗi memory); deadlock vì callback giữ mutex chờ consumer cần cùng mutex. Tìm vi phạm đầu tiên, không chỉ instruction cuối crash. Compile error không cần GDB. Link thành công không chứng minh runtime ABI. GDB thấy SIGSEGV không tự biết source pointer.

## Scientific debugging: giả thuyết, phép đo và phản ví dụ

Bug report tốt mô tả input, version, expected, actual, điều kiện tái hiện và scope. Ví dụ frame 00 hợp lệ theo spec; decoder-broken trả -1 thay 0; input {0}, n=1. Đây hơn "heartbeat lỗi lúc chạy". Hai giả thuyết: parser không cho zero length hoặc caller mất input. Phép đo breakpoint decode đầu, in n và header; nếu n1/header0, giả thuyết caller bớt mạnh. Break tại return, xác định len==0 bị reject. Không sửa đồng thời parser, buffer và delay vì không biết biến nào gây khác.

```flow
Contract | Expected theo ABI/protocol, định ca biên.
Reproduce | Cố định version, input, command, env và actual.
Hypothesis | Nêu nguyên nhân có thể bác bỏ, không patch ngay.
Experiment | Thay một biến, quan sát state/return/boundary.
Fix + verify | Sửa nguyên nhân, test đỏ trước/xanh sau và regression.
Prevention | Invariant, test, instrumentation và điều chưa chứng minh.
```

Không nhầm observation và interpretation. Breakpoint hit decode với n=1,src[0]=0 là observation; caller hợp lệ lần này là suy luận; tất cả caller đúng không chứng minh. Lặp theo input/seed, log timestamp/status. Bug target cần compiler/ABI, build ID, kernel/driver versions, config và input ẩn riêng. Không upload core/log công ty cho AI. Reproduce tối giản RAM trước nếu có thể.

## Chuẩn bị binary và ca tái hiện

Đầu tiên giữ input tối thiểu vẫn tái hiện được lỗi. Ghi phiên bản source, compiler, target, flags, environment, seed, exit code và log có chọn lọc. Thay đổi từng yếu tố. Nếu chỉ chạy với -O2, giữ một binary -O2 có debug info và một binary -Og để so sánh, không vội tắt tối ưu rồi kết luận đã sửa.

```bash
cc -std=c11 -Wall -Wextra -Wpedantic -Og -g decoder.c -o decoder_dbg
file decoder_dbg
readelf -SW decoder_dbg
nm decoder_dbg
```

-g tạo debug information (thường DWARF). Symbol table giúp liên hệ địa chỉ với hàm/object; debug info hỗ trợ source line, type và biến. Binary stripped có thể chạy nhưng thiếu dữ kiện debug; bản phát hành nên lưu symbol tương ứng chính xác với build. Build ID có thể dùng để ghép file. Không dùng symbol của binary khác vì địa chỉ và instruction có thể đổi.

## Debug information, symbol và tối ưu

Compiler emit DWARF mapping instruction address ↔ source line, type/variable location, scope, call frame info. Symbol table cho tên function/object; dynamic symbol cho loader. Debug info không đồng nghĩa no optimization. -g thêm thông tin, -O0 giảm nhiều tối ưu, -Og debug-friendly, -O2 inline, eliminate dead code, allocate register, tail call. Expression C không 1:1 instruction. GDB next/step dựa line table; một line có nhiều instruction hoặc none. Optimized out nghĩa debugger không có value/location hợp lệ tại PC, không chứng minh NULL.

```bash
cd labs/t05
cc -std=c11 -Wall -Wextra -g3 -Og -fno-inline -DBUG_LAB decoder.c -o broken
cc -std=c11 -Wall -Wextra -g -O2 decoder.c -o fast
file broken fast
readelf -SW broken | grep -E 'debug|symtab'
readelf -sW broken | grep decode
readelf -n broken
objdump -d broken | head -60
sha256sum broken fast
```

-fno-inline ở fixture giúp hàm không biến mất vì inline, không cần mọi build. -g không sửa bug; debug layout/timing khác nên bug biến mất. Reproduce production flags; separate debug info nếu deploy stripped. Build ID/hash ghép đúng binary symbol; cùng tên không đủ. GDB source lạ thì kiểm source revision/executable. Nếu chưa tới main, readelf -lW interpreter, machine, loader path trên rootfs, permission; readelf -dW NEEDED, RPATH/RUNPATH. Không đặt LD_LIBRARY_PATH host bừa bãi trên target. Failure loader xảy ra trước parser.

## GDB căn bản: trạng thái, breakpoint, stepping

GDB có thể điều khiển tiến trình, xem thanh ghi, memory, source và stack frame. Dùng một binary lab tự sở hữu. Breakpoint làm chương trình dừng tại địa điểm; hardware breakpoint/watchpoint phụ thuộc target. Lệnh run khởi động lại chương trình; continue chạy tiếp; next bước qua lời gọi hàm ở mức source; step đi vào hàm nếu có thông tin; finish chạy tới khi hàm hiện tại return.

```bash
gdb -q ./decoder_dbg
```

Trong phiên GDB:

```text
break main
run
list
next
step
bt
info args
info locals
print n
finish
continue
quit
```

Đây là danh sách để dùng theo vị trí dừng, không phải script đảm bảo print n ở mọi frame. Chọn frame chứa n. bt hiển thị các frame đang hoạt động có thể unwind; info locals không đảm bảo mọi giá trị được khôi phục nếu tối ưu. Không dùng next/step một cách máy móc hàng nghìn lần. Đặt breakpoint tại ranh giới nơi invariant sai lần đầu.

### Quan sát memory và instruction

x/8bx ptr xem tối đa tám byte dưới dạng hex nếu vùng ptr hợp lệ; x/4ub ptr hiển thị bốn byte decimal unsigned. print/x flags cho giá trị hex, ptype expr cho kiểu. info registers xem register, disassemble tên_hàm xem instruction, layout/debug UI tùy GDB. So n với dữ liệu thực; không yêu cầu xem vượt vùng được phép đọc. watch var dừng khi giá trị thay đổi trong điều kiện hỗ trợ, giúp tìm lần ghi phá invariant; trên phần cứng số watchpoint có giới hạn.

Ví dụ một count tăng đột ngột lên 255 trong queue. Hãy breakpoint trước push/pop và watch count để tìm thao tác đầu tiên đưa nó ra ngoài 0..CAP. Backtrace lúc ấy cho biết caller. Nếu biến đã mất khỏi scope hoặc tối ưu hóa, watchpoint có thể không dùng được.

## GDB bên dưới: breakpoint, stepping, frames và CPU state

GDB điều khiển process (Linux thường ptrace) hoặc remote stub. Software breakpoint thường thay instruction bằng trap theo ISA, CPU tới đó kernel báo stop, debugger đọc register/memory. GDB quản lý original instruction, resume/step. Hardware breakpoint/watchpoint dùng debug register giới hạn, width/architecture khác. Chỉ fixture lab. Sandbox/board hardening có thể từ chối ptrace, không tắt security để ép thử.

```flow
break decode | Symbol/source line resolve đến machine location.
run | Tạo inferior với args/env fixture.
Trap/stop | Kernel/remote stub báo trạng thái, đọc thread/register.
Inspect | bt, frame, info args, locals, print, x.
Step/continue | Điều khiển instruction/source line; timing có thể đổi.
```

Breakpoint hit nhiều lần; mỗi call n/pointer mới. next chạy line tiếp trong frame (thường qua call), step vào function, finish tới return, stepi/nexti instruction. Tối ưu có line jump. Dùng disassemble /m hoặc /s, info registers, x/i $pc khi source mapping khó. Không dựa số instruction ở máy khác.

### Backtrace đọc từ lỗi về caller

Frame0 gần PC dừng, frame1 caller, tiếp lên entry/thread wrapper. Chuyển frame1 info args/locals để thấy caller truyền gì. Frame pointer không luôn có, debugger dùng unwind info; stack corruption có thể khiến bt thiếu. info threads, thread apply all bt cho state nhiều thread. Snapshot mọi thread chờ không tự chứng minh deadlock nếu event loop đợi hợp lệ.

```bash
gdb -q -nx ./broken
# trong GDB:
# break decode
# run
# info args
# print n
# x/1xb src
# bt
# next
# finish
# continue
# quit
```

x/1xb src vì fixture n1 pointer valid. Không dump x/256xb khi length chưa biết; có thể đọc vùng khác, log private. print expression gọi function/gán có thể đổi state; ưu tiên inspection read-only. Watchpoint biến/object còn sống; hardware watchpoint báo thay đổi, giới hạn slot/size, software watchpoint chậm. Không watch pointer đã free rồi kết luận allocation cũ tồn tại.

## Mã nguồn decoder.c hoàn chỉnh — hai lỗi độc lập

Format khác T02: một length byte 0..4, exact payload. Heartbeat zero hợp lệ. BUG_LAB reject zero, LEAK_LAB bỏ free malformed. Build macro độc lập để thay một biến; không đổi protocol nhằm làm test cũ xanh.

```c
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

/* This lab format has one length byte, then 0..4 bytes of payload.
 * A zero-length payload is a valid heartbeat.
 */
static int decode(const uint8_t *src, size_t n)
{
    if (!src || n == 0) return -1;
    uint8_t *scratch = malloc(4);
    if (!scratch) return -2;
    if (src[0] > 4 || src[0] != n - 1) {
#ifndef LEAK_LAB
        free(scratch);
#endif
        return -1;
    }
    for (size_t i = 0; i < src[0]; ++i) scratch[i] = src[i+1];
    int len = src[0];
    free(scratch);
#ifdef BUG_LAB
    if (len == 0) return -1;
#endif
    return len;
}

int main(void)
{
    const uint8_t heartbeat[] = {0}, good[] = {2, 65, 66}, short_frame[] = {3, 65};
    int a = decode(heartbeat, sizeof heartbeat);
    int b = decode(good, sizeof good);
    int c = decode(short_frame, sizeof short_frame);
    printf("heartbeat=%d normal=%d short=%d\n", a, b, c);
    return (a != 0 || b != 2 || c != -1);
}
```

decode check !src||n==0 trước src[0]. malloc scratch4, fail -2. Validate len<=4 và len==n-1. Nhánh invalid free trước -1; LEAK_LAB cố bỏ free. Copy payload, lấy len, free. BUG_LAB reject len0 sau free, logic bug không leak case đó. Main heartbeat {0}, good {2,65,66}, short {3,65}. Expected 0,2,-1. BUG_LAB heartbeat=-1 exit1. LEAK_LAB output logic có thể đúng, memory leak ở invalid. Hai lớp test.

```formula
Độ dài fixture hợp lệ :: len = n − 1 :: Chỉ trừ sau khi đã biết n > 0; một byte đầu chứa length.
Heartbeat {0} :: n = 1; len = 0 :: Vẫn hợp lệ; không có payload.
Frame thiếu payload {3,65} :: n − 1 = 1 ≠ 3 :: Khai báo 3 byte, chỉ có 1; từ chối.
```

```bash
cc -std=c11 -g3 -Og -fno-inline -Wall -Wextra -DBUG_LAB decoder.c -o broken
./broken; printf 'status=%s\n' "$?"
cc -std=c11 -g3 -Og -fno-inline -Wall -Wextra decoder.c -o fixed
./fixed; printf 'status=%s\n' "$?"
gdb -q -nx -batch -x inspect.gdb ./broken
```

Broken heartbeat=-1 normal=2 short=-1, exit1. Fixed heartbeat=0 normal=2 short=-1, exit0. Batch script dừng decode, hiển thị n/header/bt; address/source line tùy build. Đọc script trong gói lab. GDB không cài/ptrace hạn chế thì ghi giới hạn, dùng guest. Không bịa log.

## Crash, signal và core dump

SIGSEGV thường phát sinh do access địa chỉ không hợp lệ hoặc quyền sai; SIGBUS có thể xảy ra do một số lỗi mapping/alignment tùy architecture; SIGABRT thường từ abort hoặc runtime chủ động chấm dứt. SIGKILL không thể bắt hoặc bỏ qua; một process bị giết do OOM có thể không có core. Shell có thể biểu diễn termination theo signal và status riêng, nên phân biệt exit code của chính chương trình với signal.

Core dump lưu trạng thái của tiến trình ở một thời điểm nếu chính sách cho phép. Dùng gdb ./decoder_dbg core-file với đúng binary. bt, frame, register và memory giúp khảo sát, nhưng core không chứa lịch sử instruction đầy đủ. Kiểm tra ulimit -c, cấu hình core_pattern hoặc dịch vụ thu dump trong môi trường lab. Không bật dump bừa bãi trên thiết bị chứa key hoặc dữ liệu sản xuất; core có thể chứa toàn bộ nội dung nhạy cảm.

## Từ CPU exception đến signal và crash report

CPU gặp invalid access (T04), kernel xử lý page fault; nếu không resolve theo VMA/protection, thường gửi SIGSEGV. SIGBUS với mapping file beyond valid backing hoặc alignment tùy ISA; SIGFPE có thể arithmetic trap, SIGABRT do abort/assert. Signal default/ignore/handler (SIGKILL/SIGSTOP không catch). Crash là kết quả cuối, root cause có thể trước rất lâu; overwrite return address gây fault ngoài parser.

Core dump snapshot state khi default core action và policy cho phép, chứa heap/stack/secrets/paths/input. Không bật core production; dùng VM fixture. RLIMIT_CORE, filesystem permission/space, core_pattern và systemd-coredump có thể tạo artifact hoặc chuyển handler. Không coi core file luôn có. Chỉ đọc ulimit -c, cat /proc/sys/kernel/core_pattern. Không đổi global core_pattern. T04 pages.c đặt core limit0 cho child; external pipe handler policy tùy OS, chạy guest riêng.

```bash
# Chỉ khi có core fixture của mình và exact executable:
gdb -q -nx ./broken ./core.debug-fixture
# bt full
# info threads
# thread apply all bt
```

Minh họa, không giả file core tồn tại; BUG_LAB trả lỗi không crash. Core không phải process sống, không continue state cũ. Frame args có thể optimized out, library symbols thiếu. Lấy instruction fault, address/signal/access type nếu có, đi ngược nơi cấp/ghi pointer và testcase. Không ignore SIGSEGV để chạy tiếp.

## Bộ nhớ: các lớp công cụ bổ sung nhau

### AddressSanitizer và UndefinedBehaviorSanitizer

```bash
cc -g -O1 -fno-omit-frame-pointer -fsanitize=address,undefined \
    decoder.c -o decoder_san
./decoder_san
```

ASan thêm instrumentation để phát hiện nhiều access ngoài vùng và use-after-free. UBSan kiểm tra một số hành vi không xác định như signed overflow hoặc phép shift sai. Báo cáo thường chứa loại lỗi, stack trace, địa chỉ và thông tin vùng cấp phát. Đọc báo cáo lỗi đầu tiên trước khi phân tích hàng loạt hậu quả. Công cụ không bao phủ mọi UB, mọi thread interleaving hoặc mọi ca chạy; ASan còn có overhead RAM/time.

### Valgrind Memcheck

Memcheck theo dõi truy cập hợp lệ, giá trị chưa được khởi tạo trong những tình huống có thể báo và các khối cấp phát. Chạy binary thường có -g, không ghép bản ASan để suy ra so sánh. Dùng --leak-check=full --show-leak-kinds=all theo mục tiêu. Definitely lost nghĩa là không tìm thấy đường tham chiếu phù hợp tới block; indirectly lost có thể là con nằm trong cấu trúc đã mất root. Still reachable còn đường tham chiếu; kiểm tra chính sách lifetime. Không xem mọi cảnh báo framework là lỗi cùng loại. Valgrind hỗ trợ target cụ thể và có overhead đáng kể.

### strace, log và tài nguyên ngoài heap

strace quan sát syscall và kết quả, phù hợp với file permission, errno, fd leak, process hoặc I/O chậm; nó không thấy mọi lời gọi hàm C hoặc cache hit. Log tại ranh giới đầu vào/đầu ra, dùng sequence id, length, return status và thời gian monotonic nếu đo thời lượng. /proc/PID/fd có thể giúp xem số fd; /proc/PID/status giúp quan sát memory/process nhưng RSS không phải số byte leak (allocator, shared memory, cache đều ảnh hưởng).

## ASan, UBSan và Memcheck hoạt động ở lớp nào?

AddressSanitizer thêm instrumentation lúc compile, runtime shadow memory, redzone quanh allocation/object và quarantine cho một số freed memory. Instrumented access vi phạm policy tạo report heap-buffer-overflow/use-after-free, stack allocation/free/access. Không bắt mọi lỗi: logic, race, MMIO, valid memory data cũ; uninstrumented code và platform limitation. UBSan thêm check một số UB đã bật như signed overflow, shift/alignment, không toàn bộ. Build -fsanitize=address,undefined -g -fno-omit-frame-pointer. Report đầu trước.

Memcheck chạy binary dưới Valgrind instrumentation, theo dõi addressability/definedness, invalid access, uninitialized value ảnh hưởng control/output, leak classification. Chậm trên nhiều workload, không đo hardware timing. Definitely lost không còn pointer tới block; indirectly lost chỉ reachable qua block lost; possibly lost pointer interior; still reachable còn reference (xem lifecycle, không mặc định bug). Leak detection LSan/ASan tùy platform; Memcheck dùng full + exit code policy.

| Dấu vết | Nên làm |
|---|---|
| invalid read 1 byte | object/capacity, access, n/index |
| heap-use-after-free | allocation/free/use stacks, owner |
| definitely lost 4 bytes | path allocate thiếu release |
| uninitialised conditional | tìm source chưa init |
| UBSan shift out of range | promoted type, validate count |
| sanitizer sạch nhưng data sai | contract, sequence, oracle, concurrency |

```bash
cc -std=c11 -g -O1 -fno-omit-frame-pointer \
  -fsanitize=address,undefined decoder.c -o asan-fixed
./asan-fixed
cc -std=c11 -g -O0 -DLEAK_LAB decoder.c -o leaky
cc -std=c11 -g -O0 decoder.c -o clean
valgrind --leak-check=full --show-leak-kinds=definite \
  --errors-for-leak-kinds=definite --error-exitcode=77 ./leaky
valgrind --leak-check=full --show-leak-kinds=definite \
  --errors-for-leak-kinds=definite --error-exitcode=77 ./clean
```

Nếu Valgrind có sẵn, LEAK_LAB dự kiến definitely lost 4 byte, exit77; clean không definite leak. Build riêng, không Memcheck trên ASan binary. Address/stack khác; không copy predicted log làm thật. Nếu host thiếu, ghi SKIP. ASAN_OPTIONS=detect_leaks=0 ở container hạn chế LSan chỉ kiểm address/UB, không leak. Không tắt sanitizer để green bug.

## Error unwind: trạng thái tài nguyên là state machine

Program cấp header, mở stream, cấp payload, ghi. Fail ở bất kỳ bước, giải phóng đúng resource đã có theo thứ tự ngược. Free(NULL) hợp lệ, fclose(NULL) không. Không close fd của FILE* rồi fclose lại; fclose flush/close. Check write/flush/fclose. Ownership stream thuộc FILE* sau tmpfile. Process đa luồng fd có thể reuse sau close, không dùng fcntl(fd) để khẳng định resource cũ trong production; fixture single-thread dùng điều kiện đó.

```flow
Empty | header=NULL, fp=NULL, payload=NULL, outcome lỗi mặc định.
Acquire header | Thành công ghi ownership; fail cleanup không có gì.
Acquire stream | Stream sở hữu fd; fail release header.
Acquire payload | Đã đủ ba resources; fail close stream/free header.
Do work | Ghi/flush kiểm kết quả; success khi đủ.
Unwind | free payload, fclose, free header; giữ status.
```

```c
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum outcome { SUCCESS, INJECTED, REAL_ERROR };
struct evidence { int alloc, freed, opened, closed; };

static enum outcome transaction(unsigned fail_after, struct evidence *e)
{
    unsigned char *header = NULL, *payload = NULL;
    FILE *fp = NULL;
    int fd = -1;
    enum outcome result = REAL_ERROR;
    header = malloc(2);
    if (!header) goto out;
    ++e->alloc;
    if (fail_after == 1) { result = INJECTED; goto out; }
    fp = tmpfile();
    if (!fp) goto out;
    ++e->opened;
    fd = fileno(fp);
    if (fd < 0) goto out;
    if (fail_after == 2) { result = INJECTED; goto out; }
    payload = malloc(4);
    if (!payload) goto out;
    ++e->alloc;
    if (fail_after == 3) { result = INJECTED; goto out; }
    memcpy(header, "H1", 2);
    memcpy(payload, "DATA", 4);
    if (fwrite(header, 1, 2, fp) != 2 ||
        fwrite(payload, 1, 4, fp) != 4 || fflush(fp) == EOF)
        goto out;
    result = SUCCESS;
out:
    if (payload) { free(payload); ++e->freed; }
    if (fp) {
        if (fclose(fp) == EOF) result = REAL_ERROR;
        else ++e->closed;
        /* Single-threaded fixture: no other open could reuse fd here. */
        if (fd >= 0 && (fcntl(fd, F_GETFD) != -1 || errno != EBADF))
            result = REAL_ERROR;
    }
    if (header) { free(header); ++e->freed; }
    return result;
}
int main(void)
{
    for (unsigned step = 0; step <= 3; ++step) {
        struct evidence e = {0};
        enum outcome r = transaction(step, &e);
        if (r != (step ? INJECTED : SUCCESS) ||
            e.alloc != e.freed || e.opened != e.closed)
            return 1;
        printf("step=%u state=%s allocations=%d/%d streams=%d/%d\n",
               step, step ? "injected" : "success",
               e.alloc, e.freed, e.opened, e.closed);
    }
    return 0;
}
```

fail_after=0 bình thường hoặc 1/2/3 inject sau acquire. enum INJECTED cho test biết đúng nhánh, REAL_ERROR nếu malloc/tmpfile/fileno/write/fflush/fclose thật fail. Counters tăng khi acquire/release; free không trả status, counter test branch không proof mọi allocation. fcntl F_GETFD sau fclose -1/EBADF trong fixture không có fd reuse. tmpfile riêng auto unlink theo implementation; không fsync vì test lifecycle, không durability.

```bash
cc -std=c11 -Wall -Wextra -Werror -g unwind.c -o unwind
./unwind
```

Expected:

```text
step=0 state=success allocations=2/2 streams=1/1
step=1 state=injected allocations=1/1 streams=0/0
step=2 state=injected allocations=1/1 streams=1/1
step=3 state=injected allocations=2/2 streams=1/1
```

Thêm fail trước allocation và sau write; check counters. Inject allocator function như T02, không ép hết RAM thật. Review AI nói return ngay nếu malloc payload fail, kernel thu hồi cuối process: service chạy dài leak tăng, không đáp ứng lifecycle. Test missing destructor đỏ trước fix.

## Hợp đồng cleanup trên từng đường lỗi

Rà việc lấy và trả tài nguyên theo thứ tự ngược. Mỗi hàm có thể thất bại ở bất cứ bước acquisition nào; test cả lỗi từng bước, sử dụng mô hình tài nguyên. Ví dụ sau dùng malloc và FILE trong một hàm có đường cleanup chung.

```c
#include <stdio.h>
#include <stdlib.h>
int write_sample(const char *path) {
    int rc = -1;
    unsigned char *buf = malloc(4);
    FILE *f = NULL;
    if (!buf) return -1;
    f = fopen(path, "wb");
    if (!f) goto out;
    buf[0]=1; buf[1]=2; buf[2]=3; buf[3]=4;
    if (fwrite(buf, 1, 4, f) == 4) rc = 0;
out:
    if (f && fclose(f) == EOF) rc = -1;
    free(buf);
    return rc;
}
```

Caller chịu trách nhiệm truyền path hợp lệ trong thư mục lab. fwrite thành công chưa chắc dữ liệu đã ghi ra thiết bị; fclose cũng có thể báo lỗi flush. Hàm luôn free sau malloc thành công và fclose khi fopen thành công. Nếu cần crash durability, phải thiết kế thêm sync và rename ở T06/P1. Kiểm tra mỗi goto/return có đúng invariant ownership không.

## strace, /proc, logs và bằng chứng syscall

strace quan sát syscall args/return/signal tại boundary, không mọi function C (strlen, parser, stdio buffer). libc có thể openat thay open, pread64 khác tên theo ISA. Trace không là register log. Logic decoder bug có thể chỉ thấy exit_group(1), write log, không thấy branch len0. App đứng, read/poll/futex khoanh block, rồi GDB stack/thread.

```bash
strace -f -yy -o unwind.trace -e trace=openat,close,write,read,fcntl,unlink ./unwind
grep -E 'EBADF|close\(|write\(' unwind.trace | tail -15
```

Output không cố định; tmpfile có thể O_TMPFILE. -f theo process con/thread, -yy thông tin fd tùy version. Chỉ trace binary mình build; log path/data private. -e lọc dựa hypothesis, có thể bỏ syscall quan trọng. GDB/strace cần ptrace, nếu blocked dùng VM, không bypass security.

### RSS và fd leak không giống heap leak

/proc/PID/status VmRSS/VmSize snapshot, khác PSS/smaps/accounting; allocator giữ freed chunks, cache/shared mapping. RSS tăng không tự proof leak, ổn định không proof sạch. Đo workload cố định, resource live count, heap profiler, Memcheck và process lifecycle. Fd leak kiểm /proc/PID/fd ở process lab; library/service có thể mở hợp lệ. Nếu request1000 mỗi lần +1 fd đến EMFILE, trace open/close và failure path. Không retry close mù.

## Debug trên target và giới hạn phép đo

Host có thể tái hiện parser độc lập thiết bị. Target cung cấp đặc tính CPU, driver, timing và phần cứng thật. Khi dùng gdbserver trên target được phép, chuẩn bị đúng binary, thư viện và symbol ở host, dùng channel được kiểm soát; debugger kết nối, điều khiển tiến trình từ xa qua remote protocol. Không mở debug port ra Internet, vì debug cho phép điều khiển rất sâu. Với kernel sau này, dùng guest có serial console, symbol vmlinux đúng build và trace theo loại lỗi.

Breakpoint có thể làm luồng chậm, khiến FIFO tràn hoặc watchdog kích hoạt. Nếu bug biến mất khi debug, chuyển sang log/trace có overhead thấp và test deterministic. Khi đo timing, dùng cấu hình tương đương sản phẩm và ghi giới hạn. Một báo cáo debug tốt gồm: kỳ vọng, hiện tượng, input, giả thuyết có khả năng bị bác bỏ, phép đo phân biệt, root cause, sửa tối thiểu và regression test. Hãy áp dụng workflow vào hai lỗi rất khác nhau của decoder trong lab.

## Host debugger, remote target và đo timing

gdbserver trên target, GDB host có symbol và ISA support (gdb-multiarch/toolchain GDB). Protocol trao register/memory/stop state; exact target build ID với unstripped symbols. Sysroot target cho library symbols. Dùng VM riêng và loopback/kênh xác thực giới hạn; gdbserver không server internet an toàn, không bind public. Minh họa cùng môi trường: gdbserver 127.0.0.1:2345 ./decoder, GDB target remote 127.0.0.1:2345. Remote network path cần authorization; không claim đã chạy. Chỉ debug process của mình.

Breakpoint dừng process có thể watchdog/deadline miss, sensor overflow. ASan/Valgrind overhead. Hardware register read có side effects. Đo latency monotonic clock, traces phù hợp, production-like build, workload cố định, lặp và báo distribution/điều kiện. Bug timing cần logging nhẹ, sequence/counters, trace bounded, concurrency review. Kernel có dmesg/ftrace/dynamic debug/perf/lockdep/KASAN theo config, khác ASan user space. Chưa bật production.

## Hai lỗi cùng ẩn sau một chữ “OK”

Một chương trình giám sát nhận gói có byte đầu là số byte payload, tối đa 4. Trong giao thức nhỏ riêng của lab này, `{0}` là heartbeat hợp lệ. `{2, 65, 66}` mang hai byte. `{3, 65}` bị thiếu. Viết kết quả của từng ca trước khi xem decoder.c. Đừng mang giả định về header từ T02 sang đây.

Tại sao heartbeat có ích? Nó cho phép đầu kia báo còn hoạt động khi chưa có số đo. Một bản build từ chối heartbeat. Một bản khác cho cả ba kết quả đúng nhưng quên giải phóng vùng tạm khi nhận gói thiếu. Hãy tách hai câu hỏi **giá trị trả về có đúng không** và **ai còn sở hữu tài nguyên trên mỗi đường ra**.

## Cố định bằng chứng

Giữ lại phiên bản source, cờ build, input ngắn nhất và exit status. Cùng mã nguồn có thể sinh các binary khác nhau do macro. Trong thư mục t05, tạo ba file riêng. Chạy từng lệnh bằng shell Linux thông thường.

```bash
cc -Og -g -fno-inline -DBUG_LAB decoder.c -o broken
cc -Og -g -fno-inline decoder.c -o fixed
cc -O2 -g decoder.c -o fast
./broken
echo $?
./fixed
./fast
```

Kỳ vọng broken in `heartbeat=-1 normal=2 short=-1` và trả 1. Hai bản còn lại in `heartbeat=0 normal=2 short=-1` và trả 0 nếu cấp phát thành công. Chỉ thay macro lỗi khi so broken với fixed. So fixed với fast là một thử nghiệm về tối ưu với các cờ khác, đừng gộp hai kết luận.

## Bên trong một lần dừng

`-g` thêm thông tin để debugger liên hệ địa chỉ lệnh, dòng nguồn và các biến. `-Og` giữ một số tối ưu phù hợp debug. `-fno-inline` giúp theo ranh giới các hàm ví dụ. Khi tối ưu, biến có thể ở thanh ghi, đã được thay bằng hằng hoặc không còn nơi lưu mà debugger phục hồi được. Dòng nguồn và lệnh máy không có quan hệ một một.

Khi GDB dừng tại breakpoint, xem luồng được chọn. Frame 0 là ngữ cảnh hiện tại của luồng ấy, frame 1 thường là caller. Backtrace được dựng bằng thông tin unwind và trạng thái thanh ghi, không phải bản ghi tất cả các lệnh từng chạy. Ngay cả khi chương trình sai ở decode, dữ liệu có thể đã thiếu từ trước khi vào hàm.

```bash
gdb -q -nx -batch -x inspect.gdb ./broken > debug.log
cat debug.log
```

Đọc inspect.gdb. `bt full` hiện chuỗi frame cùng biến cục bộ có thể đọc được. `frame 0` chọn ngữ cảnh. `info args` cho biết src và n. `x/1ub src` đọc một byte dạng thập phân không dấu trong bộ nhớ của chương trình mẫu. Ở lần gọi đầu mong đợi n bằng 1 và byte đó bằng 0. Chưa đi qua dòng gán thì chưa được tin giá trị local. Dùng `next` trong phiên tương tác để đi qua dòng, kiểm chứng lại rồi dùng `finish` xem giá trị trả về.

## Tìm nhánh đầu tiên vi phạm hợp đồng

Xét đoạn rút gọn sau, sau khi biết src hợp lệ với n byte. Trả -1 cho frame sai và -2 khi hết bộ nhớ. Đâu là ranh giới giữa hai nghĩa khác nhau của “rỗng”?

```c
if (!src || n == 0) return -1;
uint8_t *scratch = malloc(4);
if (!scratch) return -2;
if (src[0] > 4 || src[0] != n - 1) {
    free(scratch);
    return -1;
}
```

n bằng 0 tức thiếu cả header. Với n bằng 1 và header bằng 0, so sánh độ dài hợp lệ và vòng copy chạy 0 lần. Bản BUG_LAB lại loại trường hợp này sau khi đã giải phóng. Đổi kiểm tra thành luôn chấp nhận n bằng 1 cũng sai vì `{1}` còn thiếu payload. Giữ ca phản ví dụ ấy trong bộ test.

## Lỗi còn lại nằm trên đường trả sớm

Vẽ ba dòng cho mỗi ca. Dòng thứ nhất đánh dấu lúc malloc thành công. Dòng thứ hai liệt kê ai giữ địa chỉ. Dòng cuối ghi nơi free hoặc chuyển quyền. Khi LEAK_LAB được định nghĩa, nhánh độ dài sai bỏ qua free. Con trỏ local mất hiệu lực khi hàm trả về, vùng cấp phát vẫn tồn tại. Không có lời gọi đọc sai địa chỉ nào bắt buộc phải xảy ra.

Memcheck theo dõi cấp phát và tham chiếu trong lần chạy. Với bản `-O0` và gói thiếu của ví dụ, dự kiến một block 4 byte **definitely lost**. Stack cấp phát chỉ nơi tạo block. Để thấy nơi đánh mất nó, cần rà đường return. **Still reachable** nghĩa là công cụ tìm thấy đường tham chiếu còn lại, cần đối chiếu với chính sách sống của chương trình. Đừng kết luận chỉ từ tên nhóm.

## Chọn công cụ và môi trường

Chạy Valgrind trên binary thường có debug symbols. Tạo riêng binary dùng AddressSanitizer và UndefinedBehaviorSanitizer. ASan chèn kiểm tra truy cập bộ nhớ vào code khi biên dịch. Phát hiện leak còn phụ thuộc LeakSanitizer và nền tảng. Một lượt sạch chỉ chứng minh những đường đã chạy trong cấu hình đó. Không chạy binary ASan dưới Memcheck để so trực tiếp.

Trên board, dừng CPU có thể làm đầy FIFO UART hoặc hết hạn watchdog. Ghi lại một input tổng hợp tương đương trên host để tái hiện lỗi thuần parser. Nếu lỗi phụ thuộc thời gian, so thêm log có mốc đồng hồ ở target. Không dùng thời gian đo dưới debugger làm số liệu độ trễ sản phẩm.

## Đọc dấu vết đã lưu

Ghép debug.log với đúng binary và source. Nếu có core từ môi trường lab được phép, core chỉ giữ một số trạng thái ở thời điểm dump. Đọc đường xử lý `do_coredump` trong Linux 6.12 để thấy có kiểm tra chính sách và định dạng. Không phải mọi crash đều để lại file core. Bài thực hành chỉ cần backtrace của mẫu. Giữ log và dump cục bộ vì chúng có thể chứa dữ liệu bộ nhớ.

Nếu debugger không được phép khởi động tiến trình con, ghi rõ giới hạn và dùng VM cá nhân hỗ trợ công cụ. Chưa có trace thì để trống kết quả quan sát. Không gán giá trị dự đoán cho log.

## Sáu buổi học và hồ sơ Root Cause Analysis

Buổi1 bug report heartbeat, phân lớp compile/link/load/runtime. Hash/build flags/input. Buổi2 GDB break decode, frame0/caller, args, header, next/finish, optimized build; giải thích trap. Buổi3 signal/core, T04 pages.c, đọc core policy, không share dump. Buổi4 hai macro độc lập, ASan/UBSan/Memcheck nếu có, phân report, ghi availability. Buổi5 unwind.c inject từng acquire, thêm test, strace nếu được. Buổi6 RCA, quiz và review AI.

RCA: timeline input→validate→allocate→release, expected/actual, hypothesis A/B, phép đo loại trừ, dòng vi phạm đầu tiên, sửa contract, regression, prevention, điều chưa kiểm. BUG_LAB len0 valid nhưng branch reject; sửa branch không đổi spec. LEAK_LAB malformed frame thiếu free; test failure path không dựa status logic. AI đề xuất thêm NUL/strlen scratch: chỉ ra binary format/read bounds, test {0} và payload NUL. Chưa xin patch trước reproduce.

Đạt khi tự chọn công cụ theo câu hỏi, phân biệt logic/memory/syscall/hardware, xác định state/lifetime trước sửa, test đỏ→xanh và nói giới hạn bằng chứng. T06 dùng strace/VFS đọc short I/O và nonblocking.

## Từ triệu chứng tới test hồi quy

Nộp hai bản ghi riêng. Với heartbeat, chỉ ra điểm đầu tiên vi phạm giao thức. Với leak, nối đường cấp phát tới đường lỗi không giải phóng rồi chạy lại cùng input. Cân nhắc kiểm tra độ dài trước khi cấp phát nếu đặc tả cho phép thay đổi thứ tự ưu tiên lỗi. Sang T06, hãy hỏi vì sao một buffer thiếu byte dù producer đã gửi đủ cả frame.
