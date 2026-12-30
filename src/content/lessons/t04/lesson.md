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

## Chốt tháng đầu

Nộp sơ đồ có phân biệt VA, địa chỉ vật lý và địa chỉ DMA, ba phép thử mask và bảng điện ghi rõ dữ kiện còn thiếu. Thử tự vẽ lại từ đầu sau một ngày. Khi sang T05, bạn sẽ dùng địa chỉ, symbol và vòng đời của từng đối tượng để tìm lý do một chương trình trả sai dù không crash.
