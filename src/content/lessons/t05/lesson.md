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

## Chuẩn bị binary và ca tái hiện

Đầu tiên giữ input tối thiểu vẫn tái hiện được lỗi. Ghi phiên bản source, compiler, target, flags, environment, seed, exit code và log có chọn lọc. Thay đổi từng yếu tố. Nếu chỉ chạy với -O2, giữ một binary -O2 có debug info và một binary -Og để so sánh, không vội tắt tối ưu rồi kết luận đã sửa.

```bash
cc -std=c11 -Wall -Wextra -Wpedantic -Og -g decoder.c -o decoder_dbg
file decoder_dbg
readelf -SW decoder_dbg
nm decoder_dbg
```

-g tạo debug information (thường DWARF). Symbol table giúp liên hệ địa chỉ với hàm/object; debug info hỗ trợ source line, type và biến. Binary stripped có thể chạy nhưng thiếu dữ kiện debug; bản phát hành nên lưu symbol tương ứng chính xác với build. Build ID có thể dùng để ghép file. Không dùng symbol của binary khác vì địa chỉ và instruction có thể đổi.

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

## Crash, signal và core dump

SIGSEGV thường phát sinh do access địa chỉ không hợp lệ hoặc quyền sai; SIGBUS có thể xảy ra do một số lỗi mapping/alignment tùy architecture; SIGABRT thường từ abort hoặc runtime chủ động chấm dứt. SIGKILL không thể bắt hoặc bỏ qua; một process bị giết do OOM có thể không có core. Shell có thể biểu diễn termination theo signal và status riêng, nên phân biệt exit code của chính chương trình với signal.

Core dump lưu trạng thái của tiến trình ở một thời điểm nếu chính sách cho phép. Dùng gdb ./decoder_dbg core-file với đúng binary. bt, frame, register và memory giúp khảo sát, nhưng core không chứa lịch sử instruction đầy đủ. Kiểm tra ulimit -c, cấu hình core_pattern hoặc dịch vụ thu dump trong môi trường lab. Không bật dump bừa bãi trên thiết bị chứa key hoặc dữ liệu sản xuất; core có thể chứa toàn bộ nội dung nhạy cảm.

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

## Debug trên target và giới hạn phép đo

Host có thể tái hiện parser độc lập thiết bị. Target cung cấp đặc tính CPU, driver, timing và phần cứng thật. Khi dùng gdbserver trên target được phép, chuẩn bị đúng binary, thư viện và symbol ở host, dùng channel được kiểm soát; debugger kết nối, điều khiển tiến trình từ xa qua remote protocol. Không mở debug port ra Internet, vì debug cho phép điều khiển rất sâu. Với kernel sau này, dùng guest có serial console, symbol vmlinux đúng build và trace theo loại lỗi.

Breakpoint có thể làm luồng chậm, khiến FIFO tràn hoặc watchdog kích hoạt. Nếu bug biến mất khi debug, chuyển sang log/trace có overhead thấp và test deterministic. Khi đo timing, dùng cấu hình tương đương sản phẩm và ghi giới hạn. Một báo cáo debug tốt gồm: kỳ vọng, hiện tượng, input, giả thuyết có khả năng bị bác bỏ, phép đo phân biệt, root cause, sửa tối thiểu và regression test. Hãy áp dụng workflow vào hai lỗi rất khác nhau của decoder trong lab.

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

## Từ triệu chứng tới test hồi quy

Nộp hai bản ghi riêng. Với heartbeat, chỉ ra điểm đầu tiên vi phạm giao thức. Với leak, nối đường cấp phát tới đường lỗi không giải phóng rồi chạy lại cùng input. Cân nhắc kiểm tra độ dài trước khi cấp phát nếu đặc tả cho phép thay đổi thứ tự ưu tiên lỗi. Sang T06, hãy hỏi vì sao một buffer thiếu byte dù producer đã gửi đủ cả frame.
