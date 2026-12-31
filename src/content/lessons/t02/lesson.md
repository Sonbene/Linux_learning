## Bản chất của C trong Embedded Linux

Khi viết C, bạn đang mô tả phép toán trên các đối tượng và hợp đồng mà chương trình phải tôn trọng. Compiler chuyển mô tả ấy thành mã máy của một kiến trúc. Khác với ngôn ngữ có garbage collector, C cho phép bạn kiểm soát kích thước, vị trí tương đối, số lần sao chép và thời điểm giải phóng dữ liệu. Vì vậy C phù hợp với driver, thư viện giao tiếp thiết bị và các chương trình dùng ít bộ nhớ. Đổi lại, compiler không tự kiểm tra mọi địa chỉ hoặc mọi giới hạn mảng tại runtime.

### Từ source đến chương trình đang chạy

File .c và header đi qua preprocessor, compiler, assembler và linker. Binary ELF được kernel và loader ánh xạ vào không gian địa chỉ của tiến trình. CPU chạy các instruction, đọc/ghi dữ liệu qua địa chỉ. Chương trình phải tuân theo ABI của kiến trúc, chẳng hạn kích thước kiểu, alignment, cách truyền tham số và giá trị trả về. Bài T03 đi sâu vào toolchain; tuần này tập trung vào dữ liệu mà instruction thao tác.

Cảnh báo compiler là một lớp bảo vệ. Một thao tác có undefined behavior (UB) như truy cập ngoài mảng không có kết quả được C đảm bảo, kể cả khi bản debug luôn in giá trị bạn mong muốn. Tối ưu compiler có thể dựa trên giả định chương trình không có UB.

## Bit, byte, kiểu dữ liệu và phép tính

Một byte trong C gồm CHAR_BIT bit; Linux thông dụng dùng 8. Một byte không dấu có 256 giá trị từ 0 đến 255. Với biểu diễn nhị phân, mỗi bit ở vị trí k đóng góp 2^k khi bật. Ví dụ 0x35 = 00110101 = 32 + 16 + 4 + 1 = 53. Hex rất tiện khi đọc dữ liệu từ thiết bị vì hai chữ hex biểu diễn một byte 8 bit.

### Chọn kiểu dựa trên ý nghĩa

- int thường đủ cho bộ đếm nhỏ hoặc mã trả về. Không mặc định rằng int luôn có 32 bit.
- uint8_t, uint16_t, uint32_t trong stdint.h là kiểu số không dấu có độ rộng đúng nếu nền tảng cung cấp chúng; hữu ích với giao thức.
- size_t biểu diễn kích thước đối tượng và chỉ số mảng; sizeof trả về size_t. In bằng %zu.
- ssize_t trong POSIX biểu diễn số byte I/O hoặc -1 khi lỗi. Kiểm tra n < 0 trước khi chuyển sang size_t.
- uintptr_t (nếu có) là kiểu số nguyên không dấu có thể giữ biểu diễn con trỏ void round-trip. Nó không biến con trỏ thành địa chỉ vật lý.

Số không dấu tính theo modulo 2^N. Tràn signed integer trong phép cộng thông thường là UB. Ví dụ size_t n=0; n-1 tạo số rất lớn, khiến kiểm tra độ dài sai. Khi tính tổng dung lượng header và payload, kiểm tra payload <= SIZE_MAX - header trước khi cộng. Khi cấp phát count phần tử, kiểm tra count <= SIZE_MAX / sizeof *ptr trước khi nhân.

### Phép bit và phép logic

```c
uint32_t flags = UINT32_C(0x08);
uint32_t mask = UINT32_C(1) << 3;
int enabled = (flags & mask) != 0;
flags |= UINT32_C(1) << 1;   /* set bit 1 */
flags &= ~mask;             /* clear bit 3 */
flags ^= UINT32_C(1) << 0;   /* toggle bit 0 */
```

Bắt đầu 0x08, enabled bằng 1, sau ba thao tác flags là 0x0a, 0x02, 0x03. & xử lý từng bit, && kiểm tra điều kiện và có short-circuit. Dịch một số không âm số vị trí hợp lệ với độ rộng toán hạng sau promotion. Với mask 32 bit, giới hạn chỉ số dưới 32.

## Con trỏ, mảng và giới hạn vùng nhớ

Một đối tượng có kiểu, kích thước và lifetime. Con trỏ giữ giá trị cho phép truy cập một đối tượng phù hợp; nó không tự mang số phần tử của mảng. Toán tử & lấy địa chỉ, * dereference. p + 1 dịch tới phần tử tiếp theo của kiểu p trỏ tới, không nhất thiết tăng một byte.

```c
#include <stdio.h>
#include <stdint.h>
static void inspect(const uint16_t *p, size_t n) {
    for (size_t i = 0; i < n; ++i)
        printf("%zu: %u\n", i, (unsigned)p[i]);
}
int main(void) {
    uint16_t a[] = {10, 20, 30};
    printf("bytes=%zu elements=%zu\n",
           sizeof a, sizeof a / sizeof a[0]);
    inspect(a, sizeof a / sizeof a[0]);
    return 0;
}
```

Dự kiến bytes=6 elements=3 và ba dòng 0: 10, 1: 20, 2: 30 trên Linux 8-bit byte. Ở caller, a là đối tượng mảng; khi truyền vào inspect, biểu thức a chuyển thành con trỏ phần tử đầu. Bên trong inspect, sizeof p trả kích thước con trỏ. Do đó không thể suy ra n ở callee. a[2] hợp lệ; a+3 là con trỏ one-past có thể dùng làm mốc, không được đọc * (a+3). So sánh thứ tự hoặc trừ con trỏ phải thuộc cùng mảng theo điều kiện của chuẩn.

Null pointer thể hiện không trỏ tới đối tượng, tránh dereference. Con trỏ chưa khởi tạo, dangling sau free hoặc sau khi đối tượng local hết lifetime cũng không dùng được. Gán NULL sau free giúp với biến đó, nhưng không sửa được mọi alias khác.

## Vòng đời, phạm vi tên và cách cấp phát

Ba khái niệm thường bị nhầm lẫn: scope là nơi có thể gọi tên biến; lifetime là thời gian đối tượng tồn tại; ownership là hợp đồng phần mềm nói ai chịu trách nhiệm duy trì và giải phóng. Ownership không phải một keyword C.

- Automatic storage: thường ở stack hoặc thanh ghi; khởi tạo lại mỗi lần vào block, lifetime kết thúc khi rời block. Không lưu pointer local ra ngoài để đọc sau.
- Static storage: tồn tại toàn thời gian thực thi; object global hoặc static local thường vào .data/.bss.
- Allocated storage: dùng malloc/calloc/realloc/free. Heap là mô hình triển khai quen thuộc; allocator có thể dùng nhiều mapping khác nhau.

### Thiết kế hàm có sở hữu rõ ràng

```c
#include <stdlib.h>
#include <string.h>

int clone_bytes(const unsigned char *src, size_t n,
                unsigned char **out) {
    if (!out || (!src && n)) return -1;
    unsigned char *p = malloc(n ? n : 1);
    if (!p) return -2;
    if (n) memcpy(p, src, n);
    *out = p;
    return 0;
}
```

Caller cung cấp out hợp lệ, riêng với vùng src và bảo đảm src có n byte đọc được khi n > 0. Chỉ khi thành công, caller nhận ownership p và phải free đúng một lần. Với n=0, cấp phát một byte để hợp đồng không phụ thuộc malloc(0). Nếu out trước đó đang giữ tài nguyên, caller phải xử lý trước khi thay. calloc tạo vùng các byte bằng 0; với struct, đừng suy ra rằng mọi kiểu con trỏ hoặc floating point trên mọi nền tảng luôn có biểu diễn zero byte đúng. realloc có thể dời vùng nhớ: dùng con trỏ tạm, khi thất bại với size dương pointer cũ vẫn còn hợp lệ. Mọi alias của object cũ phải được xem xét khi thành công.

## Chuỗi C và dữ liệu dạng binary

Một C string có ký tự NUL kết thúc trong vùng đọc hợp lệ. strlen đếm tới NUL, không tính ký tự ấy; sizeof trên mảng literal thường tính cả NUL. Mảng byte nhận từ UART không nhất thiết có NUL hoặc được mã hóa văn bản. Để copy binary, dùng memcpy nếu vùng không chồng lấn, memmove khi có thể chồng lấn. Kiểm tra capacity trước. printf("%s", buf) cần string hợp lệ; để quan sát byte bất kỳ, lặp theo length và in hex.

Ví dụ char msg[4] = {'A', 0, 'B', 0}; sizeof msg bằng 4, strlen(msg) bằng 1. Một decoder gọi strlen thay cho số byte nhận được sẽ bỏ mất B. Đây là lỗi hợp đồng, không nhất thiết là lỗi bộ nhớ.

## Struct, alignment, padding và endian

Một struct gom nhiều object theo thứ tự khai báo. Compiler có thể chèn padding giữa field và cuối struct để đáp ứng alignment. Trên hệ ABI thông dụng, struct gồm uint8_t tag rồi uint32_t value thường có sizeof bằng 8, không phải 5. Hãy đo sizeof, _Alignof và offsetof trong stddef.h trên host và target. Không serialize nguyên struct bằng write nếu format cần tương thích đa nền tảng; padding, endian, version đều có thể khác.

### Byte order

Giá trị 16 bit 0x1234 lưu trong bộ nhớ little-endian là 34 12, big-endian là 12 34. CPU có byte order của mình; giao thức ấn định byte order riêng. Muốn decode hai byte little-endian b[0]=0x34, b[1]=0x12, dùng (uint16_t)((uint16_t)b[0] | ((uint16_t)b[1] << 8)). Cách này xác định quy tắc theo dữ liệu, không phụ thuộc thứ tự byte của máy, và không yêu cầu alignment 16 bit của buffer đầu vào.

Cast pointer byte sang struct * có thể vi phạm alignment, quy tắc kiểu và kích thước vùng. Attribute packed có tác động compiler cụ thể và không tự sửa endian. Thiết kế parser theo từng field, kiểm tra đủ byte trước khi đọc.

## Từ kiểu của pointer tới hợp đồng API

const uint8_t *p nghĩa là qua p không được sửa byte; bản thân p có thể trỏ sang nơi khác. uint8_t *const p nghĩa là p không được gán lại, byte vẫn ghi được. const ở cả hai vị trí áp cả hai ràng buộc. const không tạo bản sao bất biến nếu còn alias ghi.

volatile yêu cầu các truy cập volatile được thực hiện theo quy tắc triển khai, có ích trong một số tình huống truy cập phần cứng. Nó không làm ++ thành atomic, không tạo mutex, không cung cấp barrier thích hợp cho DMA và không bảo vệ lifetime. Với luồng bình thường, dùng cơ chế synchronization hợp lệ; driver dùng accessor và API kernel. Học viên cần phân biệt hợp đồng ngôn ngữ, hợp đồng ABI và hợp đồng thiết bị.

## Phương pháp đọc hàm C và xây test

Khi gặp API mới, ghi lại đủ năm điểm: dữ liệu đầu vào và kích thước, điều kiện trước, đầu ra/trạng thái khi lỗi, quyền sở hữu, và giả định đồng thời. Đọc header rồi đọc implementation. Thử dữ liệu nhỏ nhất, lớn nhất, ngoài giới hạn, rỗng, byte 0 giữa nội dung, và trường độ dài không khớp. Bật -Wall -Wextra và sau đó sanitizer trong cấu hình lab.

Bạn đã có các công cụ để phân tích decoder sau: đếm byte chính xác, biểu diễn kiểu đúng, kiểm tra boundary trước truy cập, và viết hợp đồng lifetime. Hãy thử giải thích từng dòng trước khi chạy.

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
