## Vì sao cần một hàng đợi hữu hạn?

Cảm biến tạo mẫu đều, còn tác vụ ghi file thỉnh thoảng phải chờ. Một hàng đợi cho phép hai tốc độ khác nhau trong thời gian ngắn. Nếu tốc độ vào trung bình cao hơn tốc độ ra mãi, mọi dung lượng hữu hạn đều sẽ đầy. Trên MCU hoặc board ít RAM, cần biết chính xác lúc nào từ chối mẫu mới và ai ghi nhận việc mất mẫu.

Bài này dùng FIFO một luồng, lưu giá trị int và **từ chối phần tử mới khi đầy**. Từng hàm chạy trọn vẹn trước hàm kế. Thiết kế đó giúp kiểm tra logic trước khi bàn đến IRQ, thread và thứ tự bộ nhớ.

## Vẽ vòng, viết bất biến

Hãy vẽ 4 ô, ghi head ở chỗ sẽ ghi tiếp, tail ở chỗ sẽ lấy tiếp. Ban đầu cả hai bằng 0. Sau khi push A, B, C, D, head lại bằng 0. Nếu chỉ quan sát hai chỉ số, trạng thái này trông giống lúc rỗng.

Ta lưu thêm count. Trước và sau mỗi thao tác thành công, phải có `0 ≤ count ≤ CAP` và `head == (tail + count) % CAP` với CAP dương nhỏ như trong lab. Khi từ chối thao tác, giữ nguyên cả dữ liệu lẫn metadata. Một thiết kế phổ biến khác dành trống một ô để phân biệt đầy và rỗng, khi đó chỉ chứa N − 1 phần tử.

Thử pop A và B, rồi push E, F. Mảng vật lý là E F C D nhưng thứ tự logic bắt đầu tại tail là C D E F. Để gửi một block liên tục, có thể cần tách hai đoạn ở cuối mảng.

## Cài đặt và điều kiện biên

Ví dụ trích từ queue.c, caller cấp một struct đã zero-initialize và con trỏ out hợp lệ, tách biệt với queue. Giá trị trả về là trạng thái, nên có thể lưu cả mẫu bằng 0.

```c
int pop(struct queue *q, int *out) {
    if (!q->count) return 0;
    *out = q->a[q->tail];
    q->tail = (q->tail + 1) % CAP;
    q->count--;
    return 1;
}
```

Khi quấn vòng với CAP bằng 4, chỉ số 3 tiến về 0. Thay modulo bằng mask `& (CAP - 1)` chỉ tương đương với chỉ số không âm và CAP là lũy thừa của hai. Thử tính với CAP bằng 3 trước khi tối ưu. Compiler có thể tự chọn phép toán phù hợp.

## CPU, IRQ và tốc độ nhận mẫu

Nếu tốc độ 1.000 mẫu mỗi giây và consumer đứng tối đa 12 ms, trong mô hình đều sẽ đến khoảng 12 mẫu. Cần cộng lượng tồn ban đầu, burst, sai lệch lịch và biên an toàn. Nếu lưu con trỏ thay vì giá trị, tính thêm số buffer phải giữ đến khi consumer xong.

Một ISR và một thread cùng sửa count có thể làm mất một cập nhật vì thao tác đọc, sửa, ghi không nhất thiết nguyên tử. `volatile` không thiết lập quan hệ đồng bộ. Đọc tài liệu circular buffers của kernel để so sánh mô hình một producer, một consumer với biến head và tail được công bố theo thứ tự. Không đem thẳng code một luồng này vào driver.

## Từ header tới binary

Preprocessor đưa nội dung queue.h vào từng translation unit. Compiler tạo main.o và queue.o với layout nhìn thấy lúc dịch. Linker ghép symbol. Nó thường không kiểm tra hai object có cùng quan niệm về kích thước struct. Một object cũ có thể liên kết thành công với layout khác.

```makefile
CFLAGS := -std=c11 -Wall -Wextra -g -MMD -MP
obj := main.o queue.o
run: $(obj)
	$(CC) $(LDFLAGS) $^ -o $@
-include $(obj:.o=.d)
```

Recipe dùng Tab. Rule ngầm của GNU Make gọi compiler với CFLAGS để tạo .o từ .c. `-MMD` tạo dependency cho header ngoài hệ thống, `-MP` thêm target rỗng để giảm lỗi dependency cũ khi bỏ header. `-include` cho phép lần đầu chưa tồn tại .d. Đặt mục tiêu mặc định trước khi include.

## Bắt lỗi chỉ xảy ra khi build tăng dần

Tại t03, đọc main.c. Seed cố định tạo cùng chuỗi thao tác để so với mảng tham chiếu dịch trái khi pop. Trong bản này test kiểm tra cả trạng thái lẫn giá trị và invariant sau từng bước.

```bash
make clean check
cat main.d queue.d
touch queue.h
make -n check
make check
```

Dự kiến `1000 OK, wraps=103, capacity=4` trên bộ fixture gốc. Sau touch phải thấy lệnh biên dịch lại **cả hai** object. Nếu chỉ chạy binary, kiểm tra dependency thực tế và timestamp. Trên filesystem có độ phân giải thời gian thấp hãy đợi một giây trước touch.

Khi gặp tình huống clean build qua, incremental lỗi, lưu lại dry run và .d trước khi xóa dấu vết. Thay đổi CFLAGS cũng có thể cần rebuild, Make thường không tự theo dõi nội dung dòng lệnh. Không chạy binary cố tình trộn layout.

## Tóm tắt và bước tiếp theo

Độ đúng có hai phần. Vòng đệm phải giữ thứ tự FIFO sau nhiều vòng và binary phải phản ánh source hiện tại. Lưu log, seed, phiên bản compiler và diff. Bước sau là phân biệt địa chỉ ảo, RAM và thanh ghi ngoại vi trước khi theo dõi tín hiệu trên board.
