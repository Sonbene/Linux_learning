## Từ byte nhận được đến packet

Một cảm biến gửi hai byte chiều dài theo little-endian, tiếp theo là payload. Frame thí nghiệm chỉ chứa **đúng một packet**, không có padding, tối đa 4 byte payload, cho phép payload rỗng. Đây là hợp đồng do ta đặt cho lab. UART thật đưa ra một dòng byte có thể cắt giữa frame hoặc ghép nhiều frame.

Với dãy `03 00 41 00 42`, hai byte đầu nói rằng có 3 byte payload. Giá trị ở giữa là 0 vẫn là dữ liệu. Nếu thay độ dài bằng `strlen`, ta đã áp thêm một điều kiện mà giao thức chưa từng cam kết. Một chuỗi C còn cần NUL hợp lệ trong vùng bộ nhớ được phép đọc.

## Ai giữ vùng nhớ và giữ đến bao giờ?

Dùng hai câu hỏi khi đọc chữ ký hàm. Vùng nhớ còn tồn tại sau lúc hàm trả về không? Nếu còn, ai được phép thay đổi nó?

- Local tự động hết lifetime khi rời khối tương ứng. Trả về địa chỉ mảng local để caller đọc sau là sai. Hình dung stack dễ nhớ, nhưng chuẩn C không bắt buộc bố trí local vào stack.
- Đối tượng static tồn tại suốt thời gian thực thi. Hai lần gọi có thể cùng ghi một buffer static, làm mất kết quả của lần trước.
- Vùng cấp phát động tồn tại tới khi giải phóng hoặc bị thay thế bởi realloc thành công. Giao ước ownership phải nói ai gọi free và khi nào.
- Một view gồm con trỏ và chiều dài chỉ mượn dữ liệu. `const uint8_t *` chặn sửa qua lối truy cập này. Bên sở hữu vẫn có thể dùng một con trỏ khác để ghi.

Hãy mô tả view như tấm vé vào một kho hàng. Có vé chưa đảm bảo hàng vẫn ở đó. Ẩn dụ bỏ qua chi tiết biểu diễn con trỏ, alignment và đồng bộ bộ nhớ.

## Kiểm tra trước khi tính

Giữ kết quả syscall có dấu cho đến khi đã xử lý lỗi. Với độ dài hợp lệ, dùng `size_t`. Xét lời gọi có `src` trỏ tới ít nhất `n` byte đọc được và `out` trỏ tới một struct ghi được, tách biệt với nguồn.

```c
struct view { const uint8_t *data; size_t len; };

static int decode(const uint8_t *src, size_t n, struct view *out) {
    if (!src || !out || n < 2) return -1;
    size_t len = (size_t)src[0] | ((size_t)src[1] << 8);
    if (len > 4 || len != n - 2) return -1;
    *out = (struct view){src + 2, len};
    return 0;
}
```

`n < 2` loại frame thiếu header **trước** phép trừ. Số không dấu trừ dưới 0 sẽ quay vòng. Tách byte thấp và cao làm quy tắc endian độc lập với CPU. Ép trực tiếp sang `uint16_t *` còn có rủi ro alignment và quy tắc truy cập kiểu trong C. Khi len bằng 0, đừng dereference con trỏ một phần tử sau cùng.

Hàm chỉ gán output khi thành công. Nếu bỏ kiểm tra mã trả về, một view cũ có thể bị dùng nhầm. Sự hợp lệ của con trỏ với n byte là điều caller phải bảo đảm, kiểm tra NULL không chứng minh điều này.

## Bộ nhớ, bus và phần cứng

Ở mức máy, compiler có thể kết hợp hoặc sắp xếp lại các thao tác nếu hành vi quan sát được theo mô hình C vẫn hợp lệ. Cấm suy ra số lần truy cập bus chỉ từ số toán tử trong code. Ví dụ này đọc RAM thường. MMIO có access width, ordering và API riêng.

Trong luồng nhận DMA, driver và CPU phải chuyển quyền sử dụng buffer theo API của hệ thống. Đưa con trỏ vào queue không ngăn DMA ghi vòng tiếp theo. Copy sang vùng do consumer sở hữu tốn RAM và băng thông. Giữ zero-copy lại cần theo dõi slot cho đến khi bên cuối cùng trả quyền. `volatile` không tự cung cấp đồng bộ hoặc duy trì lifetime.

## Thí nghiệm có đối chứng

Chạy tại t02 sau khi ghi dự đoán về từng case.

```bash
cc -std=c11 -Wall -Wextra -g packet.c -o packet
./packet
cc -std=c11 -Wall -Wextra -g borrow.c -o borrow
./borrow
```

Bộ decoder trả độ dài 0, -1, 4, -1, 3, -1 theo thứ tự fixture và báo 6/6. Chương trình thứ hai giữ đồng thời view và bản sao. Sau khi bên nhận ghi đè byte đầu, dự kiến `view=58 copy=41 bytes=3` ở dạng hex cho hai byte. Cả hai vùng vẫn sống. Đây là lỗi về **độ mới của dữ liệu**, khác với đọc sau giải phóng.

## Điều tra kết quả lúc đúng lúc sai

Một hàm nhận `uint8_t buf[32]` trong danh sách tham số rồi dùng `sizeof buf` làm giới hạn. Trong ngữ cảnh này tham số được điều chỉnh thành con trỏ. Kích thước đo được là của con trỏ, có thể khác giữa host và target. Truyền độ dài rõ ràng, bật cảnh báo, đặt breakpoint ở nơi nhận và nơi tiêu thụ. So địa chỉ, số thứ tự frame và các byte hợp lệ ở cả hai nơi.

Một lần chạy sanitizer sạch chỉ bao phủ đường đi đã thực thi. Bổ sung test header thiếu, field đảo byte, payload rỗng, cực đại, quá dài và có NUL. Đọc source `include/linux/overflow.h` để nhận diện tư duy kiểm tra phép tính, giữ code user space độc lập với header nội bộ kernel.

## Tóm tắt và bước tiếp theo

Một packet hợp lệ cần đủ byte, đúng quy ước và vùng nhớ có chủ sở hữu. Tự viết lại hợp đồng đầu vào, đầu ra và trạng thái khi lỗi. Sang bài hàng đợi, quyết định lưu bản sao hay giữ quyền trên một slot.
