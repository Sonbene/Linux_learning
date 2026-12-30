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
