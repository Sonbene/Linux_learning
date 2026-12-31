## Bản chất của C trong Embedded Linux

Khi viết C, bạn đang mô tả phép toán trên các đối tượng và hợp đồng mà chương trình phải tôn trọng. Compiler chuyển mô tả ấy thành mã máy của một kiến trúc. Khác với ngôn ngữ có garbage collector, C cho phép bạn kiểm soát kích thước, vị trí tương đối, số lần sao chép và thời điểm giải phóng dữ liệu. Vì vậy C phù hợp với driver, thư viện giao tiếp thiết bị và các chương trình dùng ít bộ nhớ. Đổi lại, compiler không tự kiểm tra mọi địa chỉ hoặc mọi giới hạn mảng tại runtime.

### Từ source đến chương trình đang chạy

File .c và header đi qua preprocessor, compiler, assembler và linker. Binary ELF được kernel và loader ánh xạ vào không gian địa chỉ của tiến trình. CPU chạy các instruction, đọc/ghi dữ liệu qua địa chỉ. Chương trình phải tuân theo ABI của kiến trúc, chẳng hạn kích thước kiểu, alignment, cách truyền tham số và giá trị trả về. Bài T03 đi sâu vào toolchain; tuần này tập trung vào dữ liệu mà instruction thao tác.

Cảnh báo compiler là một lớp bảo vệ. Một thao tác có undefined behavior (UB) như truy cập ngoài mảng không có kết quả được C đảm bảo, kể cả khi bản debug luôn in giá trị bạn mong muốn. Tối ưu compiler có thể dựa trên giả định chương trình không có UB.

## C nhìn object, CPU nhìn dữ liệu, compiler nhìn hợp đồng

Để học C hệ thống, không nên bắt đầu bằng "con trỏ là một số 64 bit". C có mô hình abstract machine: object có type, size, lifetime và giá trị; expression tạo giá trị hoặc tham chiếu tới object. Compiler tạo instruction theo ABI. Hai biến source có thể dùng chung register khi lifetime không giao nhau, hoặc không tồn tại như ô RAM độc lập nếu compiler tối ưu. CPU cuối cùng thấy register, lệnh machine, địa chỉ và byte, không có khái niệm biến int trong source.

```flow
Source C | Chữ ký và invariant mô tả điều kiện hợp lệ của thao tác.
Compiler | Type checking, optimization dựa trên quy tắc C; UB không có kết quả được bảo đảm.
ABI và mã máy | Độ rộng kiểu, alignment, register/stack truyền tham số tùy target.
Virtual memory | Load/store truy cập address space; MMU bảo vệ theo trang, không theo từng object C.
Phần cứng | Cache, bus, RAM hoặc thiết bị thực hiện thao tác đã ánh xạ.
```

Một array 4 byte trong vùng heap có thể nằm cùng virtual page với nhiều object khác. Đọc phần tử thứ 5 là lỗi C, nhưng MMU có thể vẫn cho CPU truy cập page. Không có SIGSEGV không có nghĩa code hợp lệ. Ngược lại, pointer NULL hoặc address unmapped có thể fault. T05 dùng ASan để bắt lỗi bên trong page. T04 giải thích quyền page khác quyền lifetime.

### Ba mức bảo đảm

- Chuẩn C11: size của char là 1 byte C, CHAR_BIT tối thiểu 8; short/int/long có quan hệ kích thước nhưng không cố định số byte ở mọi ABI. UB khi signed overflow hoặc truy cập ngoài object.
- ABI Linux cụ thể: LP64 thường long và pointer 64 bit, int 32 bit. ILP32 thường int/long/pointer 32 bit. Xác nhận bằng compiler đang dùng.
- Protocol/device: quy định octet, byte order, độ dài và bit dành riêng. Protocol phải độc lập layout struct host nếu muốn chạy cả hai.

```bash
getconf LONG_BIT
cc --version
printf '' | cc -dM -E - | grep -E '__SIZEOF_(INT|LONG|POINTER)__|__CHAR_BIT__|__BYTE_ORDER__'
```

Đây là macro triển khai GCC/Clang phổ biến, không phải mọi compiler. cc -dM -E cho thấy target của compiler, không nhất thiết là CPU host khi cross-compile. Đo sizeof và _Alignof trên target tương ứng. Không hard-code sizeof(void*) trong protocol. Một API nhận size_t phù hợp kích thước memory local nhưng format file cần trường kích thước cố định, explicit byte order.

## Bit, byte, kiểu dữ liệu và phép tính

Một byte trong C gồm CHAR_BIT bit; Linux thông dụng dùng 8. Một byte không dấu có 256 giá trị từ 0 đến 255. Với biểu diễn nhị phân, mỗi bit ở vị trí k đóng góp 2^k khi bật. Ví dụ 0x35 = 00110101 = 32 + 16 + 4 + 1 = 53. Hex rất tiện khi đọc dữ liệu từ thiết bị vì hai chữ hex biểu diễn một byte 8 bit.

```formula
Trọng số bit k :: pow(2;k) :: Bit k bật thì đóng góp 2 mũ k.
Ví dụ byte 0x35 :: 32 + 16 + 4 + 1 = 53 :: 00110101₂: các bit 5, 4, 2, 0 bật.
Số giá trị của byte 8 bit :: pow(2;8) = 256 :: Miền unsigned từ 0 đến 255.
```

### Chọn kiểu dựa trên ý nghĩa

- int thường đủ cho bộ đếm nhỏ hoặc mã trả về. Không mặc định rằng int luôn có 32 bit.
- uint8_t, uint16_t, uint32_t trong stdint.h là kiểu số không dấu có độ rộng đúng nếu nền tảng cung cấp chúng; hữu ích với giao thức.
- size_t biểu diễn kích thước đối tượng và chỉ số mảng; sizeof trả về size_t. In bằng %zu.
- ssize_t trong POSIX biểu diễn số byte I/O hoặc -1 khi lỗi. Kiểm tra n < 0 trước khi chuyển sang size_t.
- uintptr_t (nếu có) là kiểu số nguyên không dấu có thể giữ biểu diễn con trỏ void round-trip. Nó không biến con trỏ thành địa chỉ vật lý.

Số không dấu tính theo modulo 2^N. Tràn signed integer trong phép cộng thông thường là UB. Ví dụ size_t n=0; n-1 tạo số rất lớn, khiến kiểm tra độ dài sai. Khi tính tổng dung lượng header và payload, kiểm tra payload <= SIZE_MAX - header trước khi cộng. Khi cấp phát count phần tử, kiểm tra count <= SIZE_MAX / sizeof *ptr trước khi nhân.

```formula
Điều kiện trước khi cộng :: payload ≤ SIZE_MAX − header :: Chỉ tính header + payload sau khi guard thành công.
Điều kiện trước khi nhân :: count ≤ ⌊frac(SIZE_MAX;sizeof_element)⌋ :: Chia nguyên, lấy sizeof *ptr làm mẫu số dương; guard trước khi cấp phát.
Unsigned N bit :: result = value mod pow(2;N) :: Mô hình toán của phép chuyển về miền unsigned; không áp dụng cho signed overflow.
```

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

## Binary, phép dịch bit và integer promotion trong decoder

Giả sử word RAM 0x35 (binary 00110101). Mask bit 3 là 0x08. Test bằng (word & mask) != 0; bật word | mask => 0x3d; tắt bit 2 bằng word & ~0x04 => 0x31 nếu lấy word ban đầu. XOR đảo bit, không phù hợp khi muốn đặt giá trị idempotent.

```c
#include <stdint.h>
uint32_t value = UINT32_C(0x35);
unsigned bit = 3;
if (bit < 32) {
    uint32_t mask = UINT32_C(1) << bit;
    value |= mask;     /* set */
    value &= ~mask;    /* clear */
}
```

Shift count phải trong miền hợp lệ của kiểu được promote. 1 là int, trên int 32 bit phép 1 << 31 khi kết quả không biểu diễn được trong signed int là UB. Dùng hằng không dấu đúng độ rộng và validate k trước shift. Dịch phải signed âm implementation-defined trong C11. Không dùng 1U << bit tùy tiện nếu định mask 64 bit. Mask không tự biến thành thao tác MMIO; register thật có access width, side effect và ordering ở T04.

### Tại sao hai uint8_t không cộng modulo 256 ngay?

Integer promotion xảy ra trước nhiều toán tử. Trên Linux int 32 bit, uint8_t thường promote thành int, vì int biểu diễn toàn bộ miền 0..255. Xét a=250,b=10: a+b là int 260; gán sang uint8_t mới còn 4. ~a thường ra int, nhiều bit cao bật. Để quan sát byte, cast về uint8_t rồi in kiểu phù hợp.

```c
uint8_t a = 250, b = 10;
int sum = a + b;               /* 260 on common Linux targets */
uint8_t narrow = (uint8_t)sum; /* 4 */
uint8_t inv = (uint8_t)~a;      /* 5 for 8-bit byte */
printf("%d %u %u\n", sum, (unsigned)narrow, (unsigned)inv);
```

Không cast để che warning. Nếu sum là length, narrow mất thông tin và có thể tạo under-allocation. Nếu sum là sequence counter modulo do protocol yêu cầu, wrap có thể đúng nhưng ghi điều kiện. Khi kết hợp signed/unsigned, usual arithmetic conversions có thể chuyển -1 thành số rất lớn. Giữ ssize_t từ read, kiểm n < 0 trước khi chuyển size_t, sau đó mới validate count.

### Cộng/trừ trước hay kiểm trước?

Có header 2, n là length thật sự, len do bytes header khai báo. Không viết if(n-2 < len) khi chưa kiểm n>=2. Nếu n=1, size_t quay vòng. Không cấp phát count * sizeof *p khi count đến từ input mà chưa kiểm nhân.

```c
if (count > SIZE_MAX / sizeof *p) return ERROR;
size_t bytes = count * sizeof *p;
if (payload > SIZE_MAX - header) return ERROR;
size_t total = header + payload;
```

Đoạn giả định p có kiểu object sizeof hợp lệ và ERROR là mã caller. Guard đặt trước arithmetic có thể tràn. Trường hợp len âm kiểm khi signed. Đối chiếu include/linux/overflow.h của kernel để xem tư duy guard; không copy API nội bộ sang app. Một implementation chỉ kiểm total <= cap sau khi total wrap chưa đủ. Dùng test giá trị 0, 1, MAX, MAX-1 trong phép tính thuần; không thử cấp phát SIZE_MAX byte thật.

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

## Pointer arithmetic, array decay và one-past-end từng bước

Xét uint32_t a[4] = {10,20,30,40}; a trong phần lớn expression chuyển thành &a[0]. p=a, p+1 không phải cộng một byte: trỏ phần tử uint32_t thứ hai. C kiểm hợp lệ theo cùng array object. p+4 là one-past, có thể tạo và so sánh/dùng khoảng cách trong array nhưng không dereference. p+5 vừa tạo đã không hợp lệ. Không dựa vào physical adjacent để đi qua hai allocation. Pointer subtraction chỉ có nghĩa trong cùng array (kể cả one-past), nếu kết quả biểu diễn được ptrdiff_t. Dùng index + length và size_t khi tính capacity.

| Expression (a[4]) | Ý nghĩa |
|---|---|
| sizeof a | tổng bốn phần tử (thường 16 byte) |
| sizeof a[0] | độ rộng một phần tử |
| a + 2 | trỏ tới a[2] |
| *(a + 2) | đọc a[2], 30 |
| a + 4 | one-past, không được đọc/ghi |
| &a | pointer-to-array, uint32_t (*)[4]; bước +1 là cả mảng |
| sizeof p | size pointer, không phải size array |

```c
static size_t sum_bytes(const uint8_t *p, size_t n)
{
    size_t s = 0;
    for (size_t i = 0; i < n; ++i)
        s += p[i];
    return s;
}
/* caller: uint8_t b[] = {1,2,3,4};
 * sum_bytes(b, sizeof b) -> 10 */
```

Ví dụ tổng nhỏ; với input rất lớn size_t sum có thể wrap, API thực cần kiểu/guard phù hợp. const uint8_t p[32] trong parameter được điều chỉnh thành pointer, không mang runtime length. Bên caller có sizeof b khi b thật là array; khi array đã decay, compiler không có kích thước hữu dụng tổng quát. VLA parameter hoặc static bound có quy tắc riêng nhưng caller vẫn phải cung cấp vùng hợp lệ, không sinh kiểm tra runtime tự động.

### Pointer-to-pointer và output parameter

Muốn hàm sửa biến con trỏ của caller, truyền địa chỉ biến đó. void create(char *p){p=malloc(...);} chỉ sửa bản sao parameter, có thể leak; create(char **out) có thể gán *out. Quy định out ghi được và đang sở hữu gì. Trong replace(struct packet *p,...), truyền pointer tới struct giúp gán cả pair data/len. NULL check chỉ bắt NULL, không chứng minh object tồn tại, alignment đúng hoặc vùng đủ bytes. if(ptr) không bảo vệ use-after-free.

Tham số const uint8_t *src, size_t n là hợp đồng: n byte được phép đọc ổn định trong thời gian hàm sử dụng. State không phụ thuộc số pointer in ra. Driver map buffer, DMA và callback giữ pointer cho lần sau cần quy định lifetime rõ.

## Object representation, alignment và alias

Mỗi object có representation là chuỗi byte. C cho phép quan sát representation qua unsigned char; không có nghĩa một địa chỉ byte bất kỳ tạo object uint32_t hoặc struct hợp lệ. Địa chỉ phải đủ alignment, object/capacity/lifetime phù hợp và access type tuân thủ effective type. C11 6.5 là điểm tra strict aliasing. Lỗi có thể rõ khi tối ưu; compiler giả định các kiểu không alias ngoài ngoại lệ.

Ví dụ wire[5]={1,0x34,0x12,0,0}; cast sang struct gồm uint8_t type và uint32_t value không an toàn: ABI phổ biến chèn 3 byte padding trước value, total 8, có thể đọc quá 5 byte. Alignment input chỉ cam kết cho uint8_t array; endian host có thể khác wire. memcpy(&v,src,sizeof v) cho object representation uint32_t với đủ byte tránh unaligned cast, nhưng v vẫn theo endian host. Parser explicit byte-shift phù hợp protocol cố định.

```c
static uint32_t load_le32(const uint8_t *b)
{
    return (uint32_t)b[0] |
           ((uint32_t)b[1] << 8) |
           ((uint32_t)b[2] << 16) |
           ((uint32_t)b[3] << 24);
}
```

Hàm yêu cầu b đủ 4 byte; convert uint32_t trước shift tránh signed shift cao. Validate length trước. Với b={0x78,0x56,0x34,0x12}, result=0x12345678 trên cả little/big endian host thích hợp. Encode đối xứng out[i]=(uint8_t)(value >> (8*i)) cho i=0..3. Không serialize padding chưa khởi tạo — có thể truyền dữ liệu không mong muốn. Frame format cần version, giới hạn và bytes rõ.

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

## Lifetime không phải scope: vẽ trạng thái trước khi free

Scope là nơi tên variable được dùng; storage duration nói thời gian object tồn tại. Pointer local có scope kết thúc nhưng allocation có thể còn đến free; bỏ mất handle không chuyển quyền gây leak. Global có static storage duration nhưng scope/linkage khác: static ở file scope giới hạn linkage, không immutable. Thread-local (C11 _Thread_local) có lifetime theo thread. VLA tự động có lifetime theo phạm vi; không dùng stack lớn theo length mạng trên embedded ít RAM.

```flow
Uninitialized handle | Không đọc/dereference pointer chưa được gán; thiết lập empty state.
Allocated + owned | Một bên chịu trách nhiệm release đúng một lần; kiểm malloc.
Borrowed view | Bên khác dùng object theo duration/permission, không free.
Transfer / replacement | Owner mới nhận quyền; old views hết hiệu lực khi allocation bị thay hoặc release.
Released | Không dereference, không free lần hai, không dùng địa chỉ cũ làm identity.
```

Set pointer=NULL sau free tránh cleanup lặp qua handle ấy, không sửa alias khác. Nếu callback giữ pointer mà caller free trước callback, lỗi lifetime dù cùng thread. Khi queue gửi buffer, chọn copy, transfer hoặc shared reference-count/lifetime. T03 copy value; DMA driver cần protocol khác.

### Malloc, calloc, realloc

malloc(n) cấp vùng n byte (khi thành công) có alignment thích hợp cho kiểu fundamental, không mặc định zero. calloc(count,size) khởi tạo bytes zero, libc kiểm tích. Không dùng malloc(0) làm empty packet: data=NULL,len=0. free(NULL) hợp lệ. free(pointer interior), double free hoặc free pointer không do allocation family tương ứng cấp đều sai.

Libc thường quản lý heap/mmap và metadata riêng, tái sử dụng vùng đã free; không giả định mỗi malloc gọi syscall hoặc mỗi free giảm RSS. Linux overcommit có thể cấp phát ảo thành công trước khi mọi page thực được cấp. Vẫn phải kiểm malloc. Trên embedded, xem memory limits, fragmentation, latency; pool cố định có thể tốt hơn nếu kích thước và số buffer biết trước.

```c
/* reserve cho unsigned char buffer, new_cap > 0. */
if (new_cap > 0) {
    void *tmp = realloc(buf, new_cap);
    if (!tmp) {
        /* buf cũ vẫn thuộc owner; trả lỗi hoặc giữ nguyên */
    } else {
        buf = tmp;
        capacity = new_cap;
        /* mọi borrowed view cũ phải được tạo lại */
    }
}
```

Không viết buf=realloc(buf,n) làm mất handle khi fail. Không dùng pointer cũ sau realloc thành công kể cả nếu địa chỉ số giống. Nếu giữ offset thay vì pointer vào trong buffer, có thể dựng view lại sau khi validate offset+len trong capacity mới. Khi shrink, invalid view vượt biên. Không dùng size zero làm free bằng realloc vì semantics thay đổi giữa chuẩn/implementation.

## Hợp đồng error unwind và commit cuối cùng

Decoder cần phân biệt BAD_FRAME và NO_MEMORY để caller chọn chính sách. Nếu thay state đang giữ packet trước khi biết mọi bước thành công, failure mất dữ liệu tốt. Pattern prepare, validate, allocate/copy, commit. Chỉ commit khi không còn thao tác có thể fail cần rollback. Nhiều thread vẫn cần đồng bộ; assignment struct không atomic mặc định. Bài này owner độc quyền.

Old packet 3 byte; frame mới hợp lệ nhưng malloc fail. Kết quả tốt: pointer, len và data giữ nguyên; caller retry hoặc drop mới. Nếu free old trước allocate, state mất dữ liệu, có thể use-after-free ở consumer. Nếu malloc thành công nhưng copy nhầm vào old pointer, overflow. Dùng failure injection thay vì ép máy hết RAM thật. Nếu lỗi do input, không nên retry mãi; nếu no memory, chính sách có thể backpressure/drop/error theo yêu cầu.

## Chuỗi C và dữ liệu dạng binary

Một C string có ký tự NUL kết thúc trong vùng đọc hợp lệ. strlen đếm tới NUL, không tính ký tự ấy; sizeof trên mảng literal thường tính cả NUL. Mảng byte nhận từ UART không nhất thiết có NUL hoặc được mã hóa văn bản. Để copy binary, dùng memcpy nếu vùng không chồng lấn, memmove khi có thể chồng lấn. Kiểm tra capacity trước. printf("%s", buf) cần string hợp lệ; để quan sát byte bất kỳ, lặp theo length và in hex.

Ví dụ char msg[4] = {'A', 0, 'B', 0}; sizeof msg bằng 4, strlen(msg) bằng 1. Một decoder gọi strlen thay cho số byte nhận được sẽ bỏ mất B. Đây là lỗi hợp đồng, không nhất thiết là lỗi bộ nhớ.

## String và binary: đo từng byte, không đo qua printf

Sensor gửi 03 00 41 00 42. Header length=3, payload A,NUL,B. Nếu copy 3 byte sang char buf[3] rồi in %s, mất B; nếu không có NUL trong ba byte còn có thể đọc quá vùng. strlen yêu cầu NUL trong vùng hợp lệ. sizeof biết size object trong ngữ cảnh thích hợp; không biết bytes nhận từ syscall. Buffer có capacity, valid byte length và logical length protocol/string.

| Đối tượng | Capacity | Valid bytes | Ý nghĩa |
|---|---:|---:|---|
| frame[8] nhận 5 byte | 8 | 5 | 3 byte cuối có thể cũ |
| payload view | 3 byte mượn | 3 | 41 00 42 |
| C string "A" | ít nhất 2 | 2 gồm NUL | strlen=1 |
| frame mới {0,0} | 2 | 2 | payload rỗng hợp lệ |

```c
static void dump(const uint8_t *p, size_t n)
{
    for (size_t i = 0; i < n; ++i)
        printf("%02x%s", (unsigned)p[i], i + 1 == n ? "\n" : " ");
    if (!n) puts("(empty)");
}
```

dump không đọc byte khi n=0, giả định mọi byte khác hợp lệ. Nếu cần string từ n byte, kiểm n < capacity trước buf[n]='\0'; xác định input cho phép NUL giữa không. snprintf trả số ký tự đáng lẽ được viết nếu đủ buffer (không tính NUL), nên kiểm return âm và >= capacity khi capacity dương. Đừng thay read length bằng strlen vì log giống text.

### memcpy và memmove dưới góc độ overlap

memcpy(dst,src,n) yêu cầu vùng không overlap và đủ n byte hợp lệ; overlap UB. memmove cho phép overlap với semantics như copy qua vùng tạm. Dùng để dồn prefix chưa parse. b={A,B,C,D}; memmove(b,b+1,3) cho B C D D; phần tử cuối không tự clear, giảm logical length xuống 3. Copy không update biến len hay transfer owner. Không truyền NULL cho memcpy với lý do n=0; dùng nhánh if(n) để không dựa giả định argument hợp lệ. Không dùng memmove với MMIO.

## Struct, alignment, padding và endian

Một struct gom nhiều object theo thứ tự khai báo. Compiler có thể chèn padding giữa field và cuối struct để đáp ứng alignment. Trên hệ ABI thông dụng, struct gồm uint8_t tag rồi uint32_t value thường có sizeof bằng 8, không phải 5. Hãy đo sizeof, _Alignof và offsetof trong stddef.h trên host và target. Không serialize nguyên struct bằng write nếu format cần tương thích đa nền tảng; padding, endian, version đều có thể khác.

### Byte order

Giá trị 16 bit 0x1234 lưu trong bộ nhớ little-endian là 34 12, big-endian là 12 34. CPU có byte order của mình; giao thức ấn định byte order riêng. Muốn decode hai byte little-endian b[0]=0x34, b[1]=0x12, dùng (uint16_t)((uint16_t)b[0] | ((uint16_t)b[1] << 8)). Cách này xác định quy tắc theo dữ liệu, không phụ thuộc thứ tự byte của máy, và không yêu cầu alignment 16 bit của buffer đầu vào.

Cast pointer byte sang struct * có thể vi phạm alignment, quy tắc kiểu và kích thước vùng. Attribute packed có tác động compiler cụ thể và không tự sửa endian. Thiết kế parser theo từng field, kiểm tra đủ byte trước khi đọc.

## Struct ABI: tính offset, tail padding và data contract

Trên ABI ví dụ alignment uint32_t=4, uint16_t=2:

```c
struct sample {
    uint8_t tag;
    uint32_t value;
    uint16_t flags;
};
```

Offset tag=0; 1..3 padding; value 4..7; flags 8..9; cuối có thể 2 byte padding để sizeof=12, alignment=4. Hai phần tử array phải bắt đầu đúng alignment. Reorder value, flags, tag thường sizeof=8. Với 1024 record, 12 KiB vs 8 KiB, nhưng đừng đổi public ABI đã phát hành chỉ để tối ưu. Đo sizeof, _Alignof, offsetof; C không cam kết số trên mọi target.

```c
printf("sizeof=%zu align=%zu value=%zu flags=%zu\n",
       sizeof(struct sample), _Alignof(struct sample),
       offsetof(struct sample, value),
       offsetof(struct sample, flags));
```

Cần stdio.h, stdint.h, stddef.h. Layout do compiler+ABI; không dùng làm format file/network. Nếu protocol 7 byte tag1+value4+flags2, ghi từng trường với endian quy ước. Attribute packed của GCC không chuẩn C, có thể tạo unaligned field; địa chỉ field truyền sang API khác vẫn rủi ro. Bit-field có allocation order implementation-defined, access width/side effects; dùng masks, shifts explicit.

## Từ kiểu của pointer tới hợp đồng API

const uint8_t *p nghĩa là qua p không được sửa byte; bản thân p có thể trỏ sang nơi khác. uint8_t *const p nghĩa là p không được gán lại, byte vẫn ghi được. const ở cả hai vị trí áp cả hai ràng buộc. const không tạo bản sao bất biến nếu còn alias ghi.

volatile yêu cầu các truy cập volatile được thực hiện theo quy tắc triển khai, có ích trong một số tình huống truy cập phần cứng. Nó không làm ++ thành atomic, không tạo mutex, không cung cấp barrier thích hợp cho DMA và không bảo vệ lifetime. Với luồng bình thường, dùng cơ chế synchronization hợp lệ; driver dùng accessor và API kernel. Học viên cần phân biệt hợp đồng ngôn ngữ, hợp đồng ABI và hợp đồng thiết bị.

## Const, volatile, atomic và dữ liệu thay đổi bất ngờ

const ràng buộc truy cập qua kiểu; nếu object gốc writable, alias khác có thể thay đổi. Trỏ object khai báo const rồi cast ghi là lỗi. volatile yêu cầu access cụ thể theo quy tắc triển khai; không là mutex, không làm read-modify-write thành một atomic operation, không đảm bảo order hai CPU và không tạo ownership. C11 atomics (_Atomic, stdatomic.h) có atomicity và ordering theo concurrent C. Mutex tạo critical section nhưng chỉ hiệu quả nếu mọi bên tuân cùng lock.

DMA viết buffer không đồng nghĩa khai báo volatile pointer làm CPU thấy đúng data. Cache coherence, dma_sync, ownership và device ordering phụ thuộc Linux API/architecture. Thread A ghi buffer mà B đọc khi không synchronization là data race UB; volatile không sửa. T03 cho ví dụ mutex, T04 device accessor. Bài này owner độc quyền và caller giữ src ổn định tới return.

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

## Mã nguồn đầy đủ packet.c: parser chỉ mượn dữ liệu

```c
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

struct view { const uint8_t *data; size_t len; };

/* On success borrow from src. One frame, no trailing bytes. */
static int decode(const uint8_t *src, size_t n, struct view *out) {
    if (!src || !out || n < 2) return -1;
    size_t len = (size_t)src[0] | ((size_t)src[1] << 8);
    if (len > 4 || len != n - 2) return -1;
    *out = (struct view){src + 2, len};
    return 0;
}
int main(void) {
    const struct { uint8_t bytes[7]; size_t size; int expected; } cases[] = {
        {{0,0},2,0}, {{2},1,-1}, {{4,0,1,2,3,4},6,4},
        {{5,0,1,2,3,4,5},7,-1}, {{3,0,65,0,66},5,3}, {{0,1},2,-1}
    };
    size_t ok = 0;
    for (size_t i=0; i<sizeof cases / sizeof cases[0]; ++i) {
        struct view v = {0};
        int rc = decode(cases[i].bytes, cases[i].size, &v);
        int actual = rc == 0 ? (int)v.len : -1;
        printf("case %zu: %d\n", i+1, actual);
        if (actual != cases[i].expected) continue;
        if (!rc && (v.data != cases[i].bytes+2 ||
                    memcmp(v.data,cases[i].bytes+2,v.len))) continue;
        ++ok;
    }
    printf("%zu/6\n",ok);
    return ok == 6 ? 0 : 1;
}
```

Header hai byte little-endian, tối đa 4 payload, không trailing byte. out tồn tại và tách src; success mới gán view. Sáu trường hợp: {0,0} len=0, đúng n-2; n=1 dừng trước src[1]; len=4 đúng biên; len=5 vượt cap dù đủ bytes; len3 có NUL giữa hợp lệ; {0,1} len=256 không phù hợp n=2. Oracle kiểm độ dài, vị trí pointer, bytes. Để chứng minh test không luôn xanh, sửa bản sao bỏ guard len>4; case4 đỏ rồi hoàn nguyên. Không chạy cố tình UB thiếu header ngoài sanitizer/VM.

## Thiết kế bản copy sở hữu độc lập thay cho view

Khi receiver tái sử dụng RX buffer, data đã parse có thể overwritten dù mọi con trỏ hợp lệ. Chọn API rõ: struct packet owns allocation, empty len0/dataNULL. replace có transaction-like behavior một thread: lỗi giữ old state; success copy mới rồi release old. Truyền allocator reject để inject failure không tiêu RAM thật.

```c
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum result { OK, BAD_FRAME, NO_MEMORY };
struct packet { uint8_t *data; size_t len; };
typedef void *(*allocator)(size_t);

/* p initialized and exclusively owned; src has n readable bytes.
 * On error p is unchanged; success owns a copy (or an empty packet).
 * allocate returns new malloc-compatible storage or NULL, does not
 * modify p or src. Callers cannot keep old aliases across success.
 */
static enum result replace(struct packet *p, const uint8_t *src,
                           size_t n, allocator allocate)
{
    if (!p || !src || !allocate || n < 2) return BAD_FRAME;
    size_t len = (size_t)src[0] | ((size_t)src[1] << 8);
    if (len > 4 || len != n - 2) return BAD_FRAME;
    uint8_t *next = NULL;
    if (len) {
        next = allocate(len);
        if (!next) return NO_MEMORY;
        memcpy(next, src + 2, len);
    }
    free(p->data);
    *p = (struct packet){next, len};
    return OK;
}

static void destroy(struct packet *p)
{
    free(p->data);
    *p = (struct packet){0};
}
static void *reject(size_t n) { (void)n; return NULL; }

int main(void)
{
    struct packet p = {0};
    uint8_t frame[] = {3, 0, 'A', 0, 'B'};
    const uint8_t invalid[] = {3, 0, 'X'}, empty[] = {0, 0};
    int rc = 1;

    if (replace(&p, frame, sizeof frame, malloc) != OK ||
        p.len != 3 || memcmp(p.data, frame + 2, 3)) goto out;
    frame[2] = 'X';
    if (p.data[0] != 'A') goto out;
    uint8_t *old = p.data;
    if (replace(&p, invalid, sizeof invalid, malloc) != BAD_FRAME ||
        p.data != old || p.len != 3) goto out;
    if (replace(&p, frame, sizeof frame, reject) != NO_MEMORY ||
        p.data != old || p.len != 3 || p.data[0] != 'A') goto out;
    printf("owned=%02x %02x %02x; errors kept old value\n",
           (unsigned)p.data[0], (unsigned)p.data[1], (unsigned)p.data[2]);
    if (replace(&p, empty, sizeof empty, malloc) != OK ||
        p.len != 0 || p.data != NULL) goto out;
    puts("empty packet: OK");
    rc = 0;
out:
    destroy(&p);
    destroy(&p);
    return rc;
}
```

### Đi theo từng line và trạng thái

```flow
Validate header | Pointer theo contract, n>=2 trước truy cập; decode từ từng byte.
Validate length | cap=4; exact n-2; reject không chạm p.
Prepare next | Empty => NULL; len dương allocate đúng len; fail giữ old data.
Copy | memcpy binary payload trước free; allocator cấp memory mới không overlap src.
Commit | free old rồi gán pair next,len; alias cũ hết hạn; owner sở hữu next.
Destroy | free rồi gán empty; gọi lần hai hợp lệ vì NULL.
```

p={0} tạo empty bằng initializer C, không dựa memset representation con trỏ. Call đầu nhận A 00 B. frame[2]='X' sửa nguồn không đổi p.data. Frame invalid BAD_FRAME; allocator reject trả NO_MEMORY, old pointer và data giữ nguyên. old pointer chỉ so khi allocation còn sống; không dùng sau replace thành công. Empty frame giải phóng old. Cleanup idempotent cho cùng handle, không cho phép duplicate owner. Test kiểm từng nhánh.

```bash
cd labs/t02
cc -std=c11 -Wall -Wextra -Werror owned_packet.c -o owned_packet
./owned_packet
cc -std=c11 -Wall -Wextra -g -fno-omit-frame-pointer \
  -fsanitize=address,undefined owned_packet.c -o owned_check
./owned_check
```

Đầu ra dự kiến:

```text
owned=41 00 42; errors kept old value
empty packet: OK
```

Sanitizer chỉ kiểm ca đã chạy. Thêm frame >cap, old empty, replacement hợp lệ thứ hai, destroy sau lỗi. Nếu src nằm trong allocation old, copy trước free tránh UAF khi contract n byte hợp lệ và allocator không thay state. Không suy luận đa luồng an toàn. Zero-copy cần giữ RX slot và release API; giảm heap churn dùng inline storage 4 byte + len.

| Thiết kế | Lifetime | Chi phí | Trường hợp |
|---|---|---|---|
| borrowed view | nguồn sống, ổn định | không copy | parse đồng bộ |
| allocated copy | tới destroy/replace | allocate + copy | size biến đổi, lưu độc lập |
| inline fixed buffer | lifetime struct | copy hữu hạn, không heap | cap nhỏ biết trước |

Chọn theo size cực đại, số frame đồng thời, deadline và ownership. Khi nhiều packet sống, budget RAM gồm object, data, allocator overhead. Đo trên target. Không heap chỉ vì trông linh hoạt.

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

## Debug walkthrough: data mất sau khi RX vòng lại

Thread đọc UART vào rx[64], parse trả pointer, lưu pointer+len trong queue. Log ngay parse đúng; consumer sau vài ms nhận byte khác. Hai giả thuyết: parser endian sai hoặc producer ghi đè buffer trước consumer. Phép đo: sequence ID, length, vài byte ở hai thời điểm và ownership; không chỉ địa chỉ. Dùng borrow.c mô phỏng nguồn còn sống bị sửa, không gây UB.

- Nếu sai ngay khi parse, kiểm raw header, n thật, mask/shift, alignment. Nếu đúng lúc parse rồi đổi sau nguồn update, thử copy độc lập như owned_packet.c.
- Nếu copy sửa, trace ai cấp, reuse, trả slot, synchronization. Không kết luận DMA lỗi khi tái hiện được RAM một thread.
- Kiểm boundary, byte 0, rỗng, count ngắn. Sanitizer sạch vẫn có thể lỗi nội dung vì memory hợp lệ bị update.
- Review AI nói gắn const vào view để byte không đổi, cast struct packed. const không chặn owner; packed không sửa endian/lifetime.
- Regression: view thay khi owner mutate; owned giữ cũ; reject không free old; destroy dọn đầy đủ. Hardware cần kiểm driver state/docs subsystem, test RAM không chứng minh ordering.

## Sáu buổi học và tự kiểm chứng

1. Tính hex và promotion, chọn kiểu len/count/error/register. Viết guards và phản ví dụ guard đặt sau.
2. Vẽ pointer, array, one-past, scope/lifetime; đọc C11 N1570 6.2.4, 6.3.2.1, 6.5 và 6.5.6. Giải thích NULL check không chứng minh n bytes.
3. Đo sizeof, align, offsetof và endian. Encode/decode binary không struct cast.
4. Chạy packet.c và borrow.c, đoán sáu case. Xác định khi view hết hạn, log hex và length.
5. Chạy owned_packet.c, inject allocator fail, tự viết bản inline buffer caller sở hữu. So commit/rollback, đo size.
6. Review implementation AI, test oracle, quiz/flashcard. Giải thích pointer không mang ownership, uint8_t không bảo đảm arithmetic 8 bit, lifetime khác permission page.

Nếu chưa nói được ai free mỗi buffer, chưa chuyển queue. Với Linux kernel, API cấp phát khác theo context nhưng tư duy validate, ownership, lifetime, unwind và invariant giữ nguyên.

## Tóm tắt và bước tiếp theo

Một packet hợp lệ cần đủ byte, đúng quy ước và vùng nhớ có chủ sở hữu. Tự viết lại hợp đồng đầu vào, đầu ra và trạng thái khi lỗi. Sang bài hàng đợi, quyết định lưu bản sao hay giữ quyền trên một slot.
