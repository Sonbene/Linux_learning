## 1. Bài toán kỹ thuật và đích đến

T04 đã học register model, T27 đã học pinmux bitfield; T34 đặt kiến thức đó vào bootloader và recovery. TRM không phải bảng các địa chỉ để thử ngẫu nhiên: mỗi register có quyền truy cập, width, reset value, reserved field và side effect. Một read-modify-write tưởng đúng có thể clear status không mong muốn. Nếu thay persistent environment hoặc image mà không có known-good, lỗi nhỏ có thể biến thành mất đường boot. Bài này chỉ dùng struct RAM với các offset giả tạo, không mapping physical address và không sử dụng command ghi memory trên phần cứng. Mục tiêu là hiểu bit semantics, validate offset/width, recovery có evidence và phân biệt byte với block.

Đầu ra của tuần: Test 8 vector bit, 2 lần khôi phục. Chỉ đụng RAM mô phỏng. Mục tiêu: Chuyển demo đụng thanh ghi thành kiểm tra an toàn và lặp lại. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: Khôi phục khi bootcmd tạm bị sai thế nào? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Phần model dùng giá trị tự tạo để luyện cách suy luận, không phải log, số đo hoặc driver thật.

### Hợp đồng đầu ra

- TRM, register map, RO/RW/W1C and safe access
- Read-only register model, masks and side effects
- Recovery plan, console, validated images and fallback
- U-Boot memory command semantics in sandbox only
- Persistent storage/environment risks and backup
- Model fault injection and recovery verification

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ Register map tới Recovery evidence, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
Register map | TRM định nghĩa offset, access width, field và side effect.
RO/RW/W1C | Quyền truy cập có nghĩa khác nhau với bit ghi.
SET/CLEAR alias | Alias ghi mask, không đọc hay ghi value toàn bộ register.
Alignment và width | Byte offset và bus operation phải hợp đồng.
Read side effect | Đọc cũng có thể làm thay đổi phần cứng.
Byte và block | Storage offset phải ghi đơn vị.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| Register map | TRM định nghĩa offset, access width, field và side effect. | So TRM/revision, table fields và unit test invalid offsets. |
| RO/RW/W1C | Quyền truy cập có nghĩa khác nhau với bit ghi. | Tính tay expected và kiểm state trước/sau, đối chiếu access field của TRM. |
| SET/CLEAR alias | Alias ghi mask, không đọc hay ghi value toàn bộ register. | So mask, original value và trạng thái sau, kiểm bit ngoài mask unchanged. |
| Alignment và width | Byte offset và bus operation phải hợp đồng. | Kiểm width/offset/bounds trước switch; negative fixture. |
| Read side effect | Đọc cũng có thể làm thay đổi phần cứng. | Tìm register semantics trong tài liệu; dùng snapshot do driver cung cấp nếu được. |
| Byte và block | Storage offset phải ghi đơn vị. | Kiểm metadata, hash và file ranges offline, không dùng thiết bị thật. |
| Persistent environment | State RAM và persistent storage có lifetime khác. | Lập recovery matrix: artifact identity, boot source, console, restore verification. |
| Recovery evidence | Khôi phục phải chứng minh lại marker và dữ liệu. | So log known-good và restored, hash, chức năng đích, ghi unresolved hardware layer. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. Register map

### Hiểu từ trực quan

TRM định nghĩa offset, access width, field và side effect.

Offset là byte displacement từ base được mô tả, không phải GPIO number; bus có thể yêu cầu alignment và access width. Reserved bits cần xử lý theo manual. SoC revision khác có thể đổi layout.

### Ví dụ và cơ chế thực thi

Model OE=0, DATA=4, SET=8, CLEAR=12, STATUS=16 là offsets tự tạo; width=4 byte, mask 0xff. Không dùng làm board address.

### Ngộ nhận cần bác bỏ

Offset trong fixture là địa chỉ thật.

### Dấu vết cần kiểm

So TRM/revision, table fields và unit test invalid offsets.

## 4. RO/RW/W1C

### Hiểu từ trực quan

Quyền truy cập có nghĩa khác nhau với bit ghi.

RO phản ánh state, ghi có thể ignored hoặc bus fault thực; RW lưu value; W1C ghi bit 1 để clear đúng status bit, ghi 0 bảo toàn. Một register thật có thể mixed semantics; không dùng generic RMW.

### Ví dụ và cơ chế thực thi

STATUS ban đầu 0x07, W1C write0x01 => 0x06; copy current=7 rồi OR1 ghi7 sẽ clear cả 3 flags.

### Ngộ nhận cần bác bỏ

RMW luôn giữ bit không liên quan.

### Dấu vết cần kiểm

Tính tay expected và kiểm state trước/sau, đối chiếu access field của TRM.

## 5. SET/CLEAR alias

### Hiểu từ trực quan

Alias ghi mask, không đọc hay ghi value toàn bộ register.

Hardware có thể cung cấp dedicated register SET/CLEAR để tránh read-modify-write ở shared register. Model DATA read-only; SET OR mask, CLEAR AND inverse. Không suy mọi SoC có alias hoặc atomicity giữa các bus masters.

### Ví dụ và cơ chế thực thi

DATA0x42, SET1→0x43, CLEAR2→0x41. Chỉ bit được chỉ định thay đổi.

### Ngộ nhận cần bác bỏ

Muốn đặt bit 0 thì ghi full data=1.

### Dấu vết cần kiểm

So mask, original value và trạng thái sau, kiểm bit ngoài mask unchanged.

## 6. Alignment và width

### Hiểu từ trực quan

Byte offset và bus operation phải hợp đồng.

Unaligned access có thể fault, split transaction hoặc khác behavior; 8/16/32-bit register không tương thích tùy hardware. C type không tự bảo đảm bus width, endianness hay ordering. Linux MMIO APIs khác RAM pointer, nhưng ở đây không thực hiện MMIO.

### Ví dụ và cơ chế thực thi

Model reject width2 và off3 trước khi mutation; off4 DATA read-only.

### Ngộ nhận cần bác bỏ

Nếu C cast build được thì access đúng.

### Dấu vết cần kiểm

Kiểm width/offset/bounds trước switch; negative fixture.

## 7. Read side effect

### Hiểu từ trực quan

Đọc cũng có thể làm thay đổi phần cứng.

Một số status clear-on-read, FIFO read pop, latch hoặc ACK. Debugger/tracer đọc sai thời điểm có thể làm mất sự kiện. TRM và driver ownership quyết định quyền đọc. Model read chỉ cho OE/DATA/STATUS, reject write-only SET/CLEAR.

### Ví dụ và cơ chế thực thi

read_reg SET trả -1; không tự đoán alias đọc về 0.

### Ngộ nhận cần bác bỏ

Read-only command luôn vô hại.

### Dấu vết cần kiểm

Tìm register semantics trong tài liệu; dùng snapshot do driver cung cấp nếu được.

## 8. Byte và block

### Hiểu từ trực quan

Storage offset phải ghi đơn vị.

Block number nhân logical block size; erase granularity, partition, filesystem và image size khác nhau. Dùng số nguyên đủ rộng kiểm overflow và end exclusive trước truy cập file. Không chuyển ví dụ thành lệnh ghi disk.

### Ví dụ và cơ chế thực thi

File giả block512, start8 => 4096 byte; length2 blocks=1024, end5120; không phải 8 byte.

### Ngộ nhận cần bác bỏ

Block 8 nghĩa byte8.

### Dấu vết cần kiểm

Kiểm metadata, hash và file ranges offline, không dùng thiết bị thật.

## 9. Persistent environment

### Hiểu từ trực quan

State RAM và persistent storage có lifetime khác.

U-Boot env in RAM khi sửa có thể mất qua restart; persistent update phụ thuộc backend/config, mất điện giữa ghi có hậu quả. A/B fallback, validated artifact và rescue path phải được thiết kế trước. Không thử saveenv/flash trên board production.

### Ví dụ và cơ chế thực thi

Fixture b được bad state rồi gán lại baseline, độc lập hai lần. Đây không phải phục hồi eMMC.

### Ngộ nhận cần bác bỏ

Đã reset struct thì flash thật rollback chắc chắn thành công.

### Dấu vết cần kiểm

Lập recovery matrix: artifact identity, boot source, console, restore verification.

## 10. Recovery evidence

### Hiểu từ trực quan

Khôi phục phải chứng minh lại marker và dữ liệu.

Lỗi bootloader có thể mất console hoặc access storage; cần đường recovery theo vendor, backup chính xác, board revision và verified images. Guest snapshot và offline fixture giúp học quy trình mà không mạo hiểm. Đừng coi boot prompt là đủ product ready.

### Ví dụ và cơ chế thực thi

Giữ baseline data0x42,status7; sau mutation restore, kiểm lại read DATA và state.

### Ngộ nhận cần bác bỏ

Chỉ chạy reset một lần thấy prompt thì toàn board đã recovered.

### Dấu vết cần kiểm

So log known-good và restored, hash, chức năng đích, ghi unresolved hardware layer.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
SET :: 0x42 OR 0x01 = 0x43 :: bit0 lên 1
CLEAR :: 0x43 AND NOT 0x02 = 0x41 :: bit1 được xóa
```

```formula
W1C :: 0x07 AND NOT 0x01 = 0x06 :: chỉ clear bit0
Block start :: 8 × 512 = 4096 :: byte
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| DATA=0x42, SET mask1 | DATA=0x43 | Ghi data=1 trực tiếp là tương đương. |
| STATUS=7, W1C write1 | STATUS=6 | Ghi current value 7 để giữ status. |
| DATA=0x43, CLEAR2 | DATA=0x41 | XOR mọi bit ngoài mask. |
| Width2 hoặc offset3 | Reject, state unchanged | Access width tự chuyển do compiler. |
| Ghi DATA offset4 | Reject | Ghi data trực tiếp để nhanh. |
| Read SET | Reject | Trả 0 mặc định. |
| Mô hình block8, size512 | Byte offset4096 | Offset8 byte. |
| Reset model hai lần | Khôi phục baseline fixture | Khẳng định đã cứu board. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: DATA=0x42, SET mask1

### Prediction

Giả sử chỉ có điều kiện này: DATA=0x42, SET mask1. Kết quả dự kiến: DATA=0x43. Để giải thích phải truy lại khái niệm Register map, không chỉ nhớ đáp án. OR bit0, giữ bit khác; exact write mask.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Ghi data=1 trực tiếp là tương đương.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Tính bitwise OR và kiểm expected 0x43.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Tính bitwise OR và kiểm expected 0x43.

## 14. Tình huống 2: STATUS=7, W1C write1

### Prediction

Giả sử chỉ có điều kiện này: STATUS=7, W1C write1. Kết quả dự kiến: STATUS=6. Để giải thích phải truy lại khái niệm RO/RW/W1C, không chỉ nhớ đáp án. Bit đã ghi 1 clear, 0 giữ.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Ghi current value 7 để giữ status.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So 7 & ~1 với 7 & ~7.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So 7 & ~1 với 7 & ~7.

## 15. Tình huống 3: DATA=0x43, CLEAR2

### Prediction

Giả sử chỉ có điều kiện này: DATA=0x43, CLEAR2. Kết quả dự kiến: DATA=0x41. Để giải thích phải truy lại khái niệm SET/CLEAR alias, không chỉ nhớ đáp án. Clear bit1, bit0 và bit6 giữ.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: XOR mọi bit ngoài mask.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Kiểm kết quả nhị phân.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Kiểm kết quả nhị phân.

## 16. Tình huống 4: Width2 hoặc offset3

### Prediction

Giả sử chỉ có điều kiện này: Width2 hoặc offset3. Kết quả dự kiến: Reject, state unchanged. Để giải thích phải truy lại khái niệm Alignment và width, không chỉ nhớ đáp án. Fixture yêu cầu 4-byte aligned.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Access width tự chuyển do compiler.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Negative cases check trước mutation.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Negative cases check trước mutation.

## 17. Tình huống 5: Ghi DATA offset4

### Prediction

Giả sử chỉ có điều kiện này: Ghi DATA offset4. Kết quả dự kiến: Reject. Để giải thích phải truy lại khái niệm Read side effect, không chỉ nhớ đáp án. DATA RO trong model; SET/CLEAR là đường ghi được định nghĩa.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Ghi data trực tiếp để nhanh.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Verify error và original data.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Verify error và original data.

## 18. Tình huống 6: Read SET

### Prediction

Giả sử chỉ có điều kiện này: Read SET. Kết quả dự kiến: Reject. Để giải thích phải truy lại khái niệm Byte và block, không chỉ nhớ đáp án. SET là write-only alias, không có readable data contract.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Trả 0 mặc định.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. read_reg chỉ ba offsets cho phép.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. read_reg chỉ ba offsets cho phép.

## 19. Tình huống 7: Mô hình block8, size512

### Prediction

Giả sử chỉ có điều kiện này: Mô hình block8, size512. Kết quả dự kiến: Byte offset4096. Để giải thích phải truy lại khái niệm Persistent environment, không chỉ nhớ đáp án. Convert units và bounds trước arithmetic.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Offset8 byte.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Tính offset/length/end riêng.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Tính offset/length/end riêng.

## 20. Tình huống 8: Reset model hai lần

### Prediction

Giả sử chỉ có điều kiện này: Reset model hai lần. Kết quả dự kiến: Khôi phục baseline fixture. Để giải thích phải truy lại khái niệm Recovery evidence, không chỉ nhớ đáp án. Restore struct known-good, kiểm actual value; không phải storage.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Khẳng định đã cứu board.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Ghi scope, baseline hash/marker và guest recovery riêng.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Ghi scope, baseline hash/marker và guest recovery riêng.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
/* RAM-only synthetic register bank; no physical addresses. */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>

enum { OE=0, DATA=4, SET=8, CLEAR=12, STATUS=16 };
struct bank { uint32_t oe, data, status; };
static const uint32_t valid = UINT32_C(0xff);
static int write_reg(struct bank *b, unsigned off, unsigned width, uint32_t v)
{
    if (width != 4 || (off & 3) || (v & ~valid)) return -1;
    switch(off) {
    case OE: b->oe = v; break;
    case SET: b->data |= v; break;
    case CLEAR: b->data &= ~v; break;
    case STATUS: b->status &= ~v; break; /* W1C */
    default: return -1; /* DATA is read-only */
    }
    return 0;
}
static int read_reg(const struct bank *b, unsigned off, uint32_t *v)
{
    switch(off) {
    case OE: *v=b->oe; return 0;
    case DATA: *v=b->data; return 0;
    case STATUS: *v=b->status; return 0;
    default: return -1; /* write-only aliases */
    }
}
int main(void)
{
    const struct bank baseline = {0xff, 0x42, 0x07};
    struct bank b=baseline;
    uint32_t v=0;
    assert(write_reg(&b,SET,4,0x01)==0 && b.data==0x43);
    assert(write_reg(&b,CLEAR,4,0x02)==0 && b.data==0x41);
    assert(write_reg(&b,STATUS,4,0x01)==0 && b.status==0x06);
    assert(write_reg(&b,DATA,4,0)==-1 && b.data==0x41);
    assert(write_reg(&b,SET,2,0)==-1);
    assert(write_reg(&b,3,4,1)==-1);
    assert(write_reg(&b,SET,4,0x100)==-1);
    assert(read_reg(&b,SET,&v)==-1);
    b=baseline; assert(b.data==0x42 && b.status==7);
    b=baseline; assert(read_reg(&b,DATA,&v)==0 && v==0x42);
    puts("PASS: SET/CLEAR, W1C, RO, width, offset, mask, alias, two restores");
}
```

### Makefile


```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
clean:
	rm -f model
```





```bash
cd labs/t34
make check
```

Kết quả theo oracle: PASS: SET/CLEAR, W1C, RO, width, offset, mask, alias, two restores. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

write_reg kiểm width, offset alignment và valid mask trước switch. Không có pointer đến địa chỉ vật lý; các field struct là RAM bình thường. OE là RW trong fixture, DATA RO, SET/CLEAR aliases, STATUS W1C. read_reg reject alias. main khởi tạo baseline, ba thao tác thành công và năm negative; sau đó gán baseline hai lần, đọc lại. Model không mô phỏng ordering, barrier, device side effect khác hay bus fault. Review những nơi return trước mutation; đây là hợp đồng có thể kiểm bằng assertion.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Đổi STATUS clear thành assignment trong copy; test W1C phải fail. Khôi phục, thêm test reserved bit và invalid width giữ state.



```flow
Contract | TRM định nghĩa offset, access width, field và side effect.
Implementation | Alias ghi mask, không đọc hay ghi value toàn bộ register.
State | Byte offset và bus operation phải hợp đồng.
Verification | Storage offset phải ghi đơn vị.
Regression | Negative test trong bản copy, chạy lại oracle độc lập
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| DATA=0x42, SET mask1 | DATA=0x43 | Tính bitwise OR và kiểm expected 0x43. |
| STATUS=7, W1C write1 | STATUS=6 | So 7 & ~1 với 7 & ~7. |
| DATA=0x43, CLEAR2 | DATA=0x41 | Kiểm kết quả nhị phân. |
| Width2 hoặc offset3 | Reject, state unchanged | Negative cases check trước mutation. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Đọc U-Boot v2025.01 cmd/mem.c và tài liệu memory command để hiểu syntax/count/width, không thực thi lệnh memory write trên board thật. Đọc TRM của thiết bị được phép nếu có nhưng chỉ điền table offline. Với VM riêng, tạo snapshot/known-good và restore bằng cơ chế VM; kiểm marker, hash file đã chọn và giới hạn. Không ghi persistent environment hoặc flash. Nếu thiếu VM, thực hiện hai lần restore struct trong model và vẽ recovery/acceptance plan.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Vẽ bank RAM giả lập với OE, SET và CLEAR. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Định nghĩa byte offset, access width và bit write-one. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Tự viết model với mảng local có kiểm tra giới hạn. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Mô phỏng thay một bit và chứng minh không đổi bit kia. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Nhận diện lỗi byte/block trên file ảnh nháp bằng phép tính. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Boot lại VM từ bản trước, kiểm tra marker. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: Reset model hai lần. Một đồng nghiệp đưa ra lời giải nhanh: Khẳng định đã cứu board.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Restore struct known-good, kiểm actual value; không phải storage.



```flow
Symptom | Reset model hai lần
Hypothesis | Khẳng định đã cứu board.
Contract | Khôi phục baseline fixture
Discriminator | Ghi scope, baseline hash/marker và guest recovery riêng.
Regression | Đổi STATUS clear thành assignment trong copy; test W1C phải fail. Khôi phục, thêm test reserved bit và invalid width giữ state.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Thêm tám vector mask có bit 0/7/reserved, kiểm invalid read/write, hai restore và bảng byte/block; giải thích vì sao không được dùng fixture address thật.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Offset trong fixture là địa chỉ thật. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua So TRM/revision, table fields và unit test invalid offsets.. Sau đó review thêm giả định cuối chương: Chỉ chạy reset một lần thấy prompt thì toàn board đã recovered. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích Register map bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Offset là byte displacement từ base được mô tả, không phải GPIO number; bus có thể yêu cầu alignment và access width. Reserved bits cần xử lý theo manual. SoC revision khác có thể đổi layout.
2. Giải thích RO/RW/W1C bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: RO phản ánh state, ghi có thể ignored hoặc bus fault thực; RW lưu value; W1C ghi bit 1 để clear đúng status bit, ghi 0 bảo toàn. Một register thật có thể mixed semantics; không dùng generic RMW.
3. Giải thích SET/CLEAR alias bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Hardware có thể cung cấp dedicated register SET/CLEAR để tránh read-modify-write ở shared register. Model DATA read-only; SET OR mask, CLEAR AND inverse. Không suy mọi SoC có alias hoặc atomicity giữa các bus masters.
4. Giải thích Alignment và width bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Unaligned access có thể fault, split transaction hoặc khác behavior; 8/16/32-bit register không tương thích tùy hardware. C type không tự bảo đảm bus width, endianness hay ordering. Linux MMIO APIs khác RAM pointer, nhưng ở đây không thực hiện MMIO.
5. Giải thích Read side effect bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Một số status clear-on-read, FIFO read pop, latch hoặc ACK. Debugger/tracer đọc sai thời điểm có thể làm mất sự kiện. TRM và driver ownership quyết định quyền đọc. Model read chỉ cho OE/DATA/STATUS, reject write-only SET/CLEAR.
6. Giải thích Byte và block bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Block number nhân logical block size; erase granularity, partition, filesystem và image size khác nhau. Dùng số nguyên đủ rộng kiểm overflow và end exclusive trước truy cập file. Không chuyển ví dụ thành lệnh ghi disk.
7. Giải thích Persistent environment bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: U-Boot env in RAM khi sửa có thể mất qua restart; persistent update phụ thuộc backend/config, mất điện giữa ghi có hậu quả. A/B fallback, validated artifact và rescue path phải được thiết kế trước. Không thử saveenv/flash trên board production.
8. Giải thích Recovery evidence bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Lỗi bootloader có thể mất console hoặc access storage; cần đường recovery theo vendor, backup chính xác, board revision và verified images. Guest snapshot và offline fixture giúp học quy trình mà không mạo hiểm. Đừng coi boot prompt là đủ product ready.

### Checklist kiến thức

- TRM, register map, RO/RW/W1C and safe access
- Read-only register model, masks and side effects
- Recovery plan, console, validated images and fallback
- U-Boot memory command semantics in sandbox only
- Persistent storage/environment risks and backup
- Model fault injection and recovery verification

### Tóm tắt

Register map: TRM định nghĩa offset, access width, field và side effect.; RO/RW/W1C: Quyền truy cập có nghĩa khác nhau với bit ghi.; SET/CLEAR alias: Alias ghi mask, không đọc hay ghi value toàn bộ register.; Alignment và width: Byte offset và bus operation phải hợp đồng.; Read side effect: Đọc cũng có thể làm thay đổi phần cứng.; Byte và block: Storage offset phải ghi đơn vị.; Persistent environment: State RAM và persistent storage có lifetime khác.; Recovery evidence: Khôi phục phải chứng minh lại marker và dữ liệu..

Bước tiếp theo: Cảm biến I²C và hwmon. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
