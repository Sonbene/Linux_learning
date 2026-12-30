## Vì sao ghi được mà đọc lại rỗng?

Bạn vừa thêm bước lưu mẫu ADC vào file tạm. Log báo `write` thành công, nhưng bước kiểm tra tức thì lại nhận 0 byte. Đồng nghiệp nghi thẻ nhớ chậm. Trước khi thay phần cứng, hãy vẽ hai thứ riêng biệt trên giấy, **dữ liệu đang nằm trong file** và **vị trí bắt đầu lần đọc tiếp theo**. Nếu chúng là hai biến khác nhau, ta có thể thay đổi một biến mà vẫn giữ nguyên biến kia.

Buổi đầu không cần board hay quyền root. Dùng Ubuntu, WSL2 hoặc máy ảo Linux với thư mục làm việc riêng. Trong shell, `pwd` cho biết thư mục hiện tại, `ls -la` liệt kê cả tên ẩn, `cd ..` đi lên một cấp. Đường dẫn bắt đầu bằng `/` tính từ gốc của cây thư mục đang thấy. Đường dẫn tương đối trong ví dụ được tính từ thư mục làm việc của tiến trình.

## Ba lớp cần phân biệt

Hãy tưởng tượng cuốn sổ, tấm đánh dấu trang và số thẻ mượn. Ví dụ này lý giải vị trí đọc, nhưng bỏ qua quyền, cache và các kiểu đối tượng đặc biệt.

1. **Tên** được tra qua cây thư mục. `unlink` gỡ một tên. Nếu không còn hard link, tệp đang mở vẫn có thể được sử dụng cho đến khi các tham chiếu liên quan được thả.
2. **Open file description** là trạng thái một lần mở thành công. Trên Linux, `struct file` của VFS giữ trạng thái như `f_pos` và các file status flags. Hai lệnh `open` thành công riêng biệt tạo hai trạng thái mở, kể cả khi cùng trỏ tới một inode.
3. **File descriptor** là số nguyên cục bộ trong bảng descriptor của tiến trình. `dup` cấp số mới tham chiếu cùng trạng thái mở. Cờ close-on-exec thuộc descriptor. Đóng một fd không tự đóng fd khác.

Khi đọc source Linux, mở `fs/read_write.c`, tìm `ksys_read`, lần theo cách lấy file từ fd, cách đưa vị trí cho `vfs_read` rồi cập nhật lại. Các tên nội bộ có thể đổi theo phiên bản. Đọc hợp đồng ở man-pages trước khi kết luận từ một nhánh mã.

## Dự đoán theo từng byte

Đoạn dưới trích logic thí nghiệm với regular file mới có quyền đọc ghi, chưa dùng append. Giả sử các thao tác thành công và ghi đủ 4 byte. Hãy tự lập ba cột cho kết quả trả về, độ dài file và offset.

```c
char buf[5] = {0};
ssize_t w = write(fd, "ABCD", 4);
ssize_t n = read(fd, buf, 4);
```

Offset ban đầu là 0. Ghi 4 byte đặt A, B, C, D tại các vị trí 0, 1, 2, 3. Offset tiến tới 4. Lần đọc yêu cầu tối đa 4 byte **từ vị trí 4**. Ở cuối regular file, số byte trả về là 0, offset giữ nguyên. File vẫn dài 4. `EOF` ở đây là một kết quả quan sát, file có thể dài hơn ở lần đọc sau.

- `n > 0` cho biết chính xác bao nhiêu byte hợp lệ. Đọc ngắn vẫn có thể thành công.
- `n == 0` với count dương trong ca này báo hết dữ liệu. Với count bằng 0, có thể nhận 0 ngay ở đầu file. Pipe hay thiết bị ký tự có hợp đồng khác.
- `n == -1` cần kiểm tra `errno` ngay. Không dùng giá trị errno cũ để giải thích một lần đọc thành công. Giữ kết quả bằng `ssize_t` trước khi chuyển sang kiểu không dấu.

## Từ lời gọi C đến phần cứng

Wrapper của libc đưa tham số qua ABI syscall. CPU chuyển vào kernel theo cơ chế kiến trúc. Kernel kiểm tra fd, kiểu truy cập và bộ đệm người dùng rồi điều phối qua VFS đến thao tác của filesystem. Một read thông thường có thể lấy dữ liệu từ page cache, nên một dòng trace không chứng minh controller đã đọc flash.

Trên board, write trả đủ cũng chưa đảm bảo dữ liệu bền qua mất điện. Đồng bộ dữ liệu, đặc tính filesystem và thiết kế nguồn là bài toán khác. `fsync` không đưa file offset về đầu. Với UART, mô hình seek thường không áp dụng, hãy tra driver và cấu hình termios trước.

## Đọc dấu vết như kỹ sư

Trong thư mục t01 của gói thực hành, đọc `offset.c` trước. Bộ test cố tình bắt đầu ở trạng thái đỏ.

```bash
make
./offset
make observe
```

Kết quả dự kiến của chương trình gốc trong điều kiện bình thường là `w=4 n=0 data=[]`. Bản observe in thêm `offset=0`, `offset=4`, `offset=4` trên stderr. Khi so log, lưu ý stdout và stderr có thể được đệm khác nhau.

Với `make trace`, tìm fd do đường dẫn `sample-…` trả về, chỉ theo dõi số đó trong khoảng mở đến đóng. Đừng nhầm các lần read của dynamic loader với read của ứng dụng. Nếu strace bị hạn chế, đo bằng `lseek(fd, 0, SEEK_CUR)` và ghi rõ giới hạn.

## Chọn cách sửa và kiểm thử

Với luồng tuần tự trên file seek được, có thể di chuyển vị trí rồi đọc. Khi muốn đọc tại vị trí riêng mà không đổi con trỏ chung, xem `pread`. Với reader dùng fd được nhân bản, việc tách `lseek` và `read` tạo khoảng xen kẽ cho tác vụ khác. Hãy cho biết ai sở hữu vị trí trước khi chọn.

**Tình huống debug.** Test chữ ABCD đã xanh nhưng bản ghi có byte 0 chỉ hiện A. Đừng sửa storage vội. Ghi lại `n`, so từng byte hợp lệ theo hex và kiểm tra đường định dạng. `%s` kể cả khi giới hạn độ dài vẫn dừng ở NUL. Để kiểm tra nhị phân, so số byte rồi dùng `memcmp` trong phạm vi hợp lệ.

## Tóm tắt và bước tiếp theo

Tự vẽ hai lần mở và một lần dup. Giải thích vì sao cùng nội dung lại có hai vị trí. Giữ trace trước và sau, ghi chính xác điều nó chứng minh. Sang bài 2, dùng chính số byte thực sự nhận được làm giới hạn của bộ giải mã packet.
