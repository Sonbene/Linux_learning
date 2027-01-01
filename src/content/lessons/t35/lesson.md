## 1. Bài toán kỹ thuật và đích đến

T35 là đầu vào của P4. Một cảm biến nhiệt độ không chỉ là một file temp1_input. Từ điện trở pull-up, address, bus transaction, register encoding, adapter/client đến hwmon ABI, từng lớp có điều kiện hoạt động. Kỹ sư application nên tận dụng kernel driver chuẩn thay vì đọc trực tiếp register khi driver đã sở hữu thiết bị. Chương dùng TMP102 normal 12-bit làm ví dụ datasheet, không gán địa chỉ thật hoặc mức áp cho một board cụ thể. Mô hình C chỉ xử lý text fixture và raw word tổng hợp; không quét bus, không thực hiện I²C transaction trên hardware. Kiểm identity, range và freshness trước khi gửi sample sang P4.

Đầu ra của tuần: 10 fixture gồm 3 lỗi, có timestamp và cờ valid. HW cần mẫu thật và sơ đồ kết nối. Mục tiêu: Tích hợp cảm biến nhiệt dùng driver có sẵn. Chuẩn bị phần vào của P4. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: Nếu đã có driver, lý do gì để không đọc trực tiếp thanh ghi? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Phần model dùng giá trị tự tạo để luyện cách suy luận, không phải log, số đo hoặc driver thật.

### Hợp đồng đầu ra

- I2C open-drain, pull-up, address, ACK/NACK and timing
- I2C adapter/client, DT binding and bus transactions
- Register protocol, endian, scaling and datasheet limits
- hwmon subsystem, sysfs units and existing driver
- SPI/UART comparison, chip-select, mode, framing and trade-offs
- Bus errors, safe probe, waveform and simulated sensor fixture

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ I²C open-drain tới Bus error và physical evidence, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
I²C open-drain | SDA/SCL thường cần pull-up; output kéo thấp hoặc nhả line.
I²C address và ACK | Address 7-bit và bit R/W là khái niệm riêng.
I²C adapter và client | Controller là adapter, thiết bị có address là client.
Register protocol | Thanh ghi cảm biến là data format, không phải trực tiếp Celsius.
hwmon ABI | Kernel driver chuẩn cung cấp text nhiệt độ theo millidegree Celsius.
Sample validity | Tách last valid value, timestamp và trạng thái valid.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| I²C open-drain | SDA/SCL thường cần pull-up; output kéo thấp hoặc nhả line. | Đọc schematic, datasheet, đo chỉ trên board được phép; không đoán pull-up từ hình ảnh. |
| I²C address và ACK | Address 7-bit và bit R/W là khái niệm riêng. | So wiring/address và transaction log; không quét bus không được review. |
| I²C adapter và client | Controller là adapter, thiết bị có address là client. | Đọc i2c sysfs và tmp102.c, so parent/driver/compatible. |
| Register protocol | Thanh ghi cảm biến là data format, không phải trực tiếp Celsius. | Tính tay hai vector, test raw_steps, kiểm mode/endianness. |
| hwmon ABI | Kernel driver chuẩn cung cấp text nhiệt độ theo millidegree Celsius. | Kiểm name/parent, driver, attr unit, error; không bypass driver. |
| Sample validity | Tách last valid value, timestamp và trạng thái valid. | Test NULL, wrong identity, overflow, out-of-range và boundary. |
| SPI và UART | Ba bus có contract wiring/framing khác nhau. | Đọc datasheet timing và binding; đo trên fixture phù hợp, ghi clock/mode. |
| Bus error và physical evidence | Error ở user space là dấu vết, chưa xác định root cause bus. | So sysfs topology, return code, kernel logs và waveform nếu đo thật. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. I²C open-drain

### Hiểu từ trực quan

SDA/SCL thường cần pull-up; output kéo thấp hoặc nhả line.

Bus open-drain cho phép wired-AND, idle high nhờ pull-up. Rise time phụ thuộc điện trở/capacitance, mức áp và topology; quá mạnh gây sink current, quá yếu gây cạnh lên chậm. Controller và target cần tương thích level/timing.

### Ví dụ và cơ chế thực thi

Khi một device kéo SDA thấp, đường không thể lên high dù các device khác release. Không nối 5 V vào pin chưa kiểm mức điện.

### Ngộ nhận cần bác bỏ

I²C dùng push-pull giống UART.

### Dấu vết cần kiểm

Đọc schematic, datasheet, đo chỉ trên board được phép; không đoán pull-up từ hình ảnh.

## 4. I²C address và ACK

### Hiểu từ trực quan

Address 7-bit và bit R/W là khái niệm riêng.

START, address phase, ACK/NACK và data bytes được định nghĩa theo protocol. ACK là receiver kéo SDA thấp ở clock tương ứng; NACK có nhiều nguyên nhân như address sai/busy/end of read. Linux API sử dụng 7-bit address thông thường, không truyền byte đã shift nếu API yêu cầu address. TMP102 ADD0 chọn address theo wiring, tra datasheet.

### Ví dụ và cơ chế thực thi

Địa chỉ 7-bit giả 0x48, write address byte0x90, read0x91 trên wire; không coi 0x90 là Linux client address.

### Ngộ nhận cần bác bỏ

NACK luôn nghĩa chip hỏng.

### Dấu vết cần kiểm

So wiring/address và transaction log; không quét bus không được review.

## 5. I²C adapter và client

### Hiểu từ trực quan

Controller là adapter, thiết bị có address là client.

DT child node khai báo compatible/reg, adapter registration tạo bus; kernel matching driver tạo client binding. Linux bus numbering có thể đổi qua mux/reorder. Kernel driver dùng i2c_transfer hoặc SMBus helpers tùy device capability; caller kiểm return count/error.

### Ví dụ và cơ chế thực thi

/sys/bus/i2c/devices có adapter/client entries; hwmon xuất hiện khi driver đăng ký phù hợp. Không hardcode adapter number từ ảnh demo.

### Ngộ nhận cần bác bỏ

hwmonN đồng nghĩa I²C address N.

### Dấu vết cần kiểm

Đọc i2c sysfs và tmp102.c, so parent/driver/compatible.

## 6. Register protocol

### Hiểu từ trực quan

Thanh ghi cảm biến là data format, không phải trực tiếp Celsius.

TMP102 normal mode dùng signed 12-bit two's complement ở upper bits của hai byte; mỗi LSB 0.0625°C. Extended mode khác; phải biết mode. Endian của wire word và host khác; ghép byte theo datasheet trước shift/sign extension.

### Ví dụ và cơ chế thực thi

Raw 0x1900→0x190=400 steps→25°C. Raw 0xff00→0xff0=4080 unsigned, sign extend→-16 steps→-1°C.

### Ngộ nhận cần bác bỏ

Dùng unsigned raw rồi nhân Celsius là đúng cả âm.

### Dấu vết cần kiểm

Tính tay hai vector, test raw_steps, kiểm mode/endianness.

## 7. hwmon ABI

### Hiểu từ trực quan

Kernel driver chuẩn cung cấp text nhiệt độ theo millidegree Celsius.

temp1_input thường là số nguyên milli°C theo hwmon ABI. Sysfs attribute đọc một value, không stream sensor samples; driver có update interval/cache tùy implementation. Tìm device qua name và parent identity, xử lý lỗi đọc và unplug.

### Ví dụ và cơ chế thực thi

File có dòng 25000 tương ứng 25°C, dòng -1000 tương ứng -1°C, không tự nhân 1000 thêm.

### Ngộ nhận cần bác bỏ

hwmon0 luôn là sensor đúng, file value là Celsius trực tiếp.

### Dấu vết cần kiểm

Kiểm name/parent, driver, attr unit, error; không bypass driver.

## 8. Sample validity

### Hiểu từ trực quan

Tách last valid value, timestamp và trạng thái valid.

Adapter parse bounded text bằng strtol, end pointer, errno, miền product; model dùng range -40000..125000 m°C tự chọn. Age dùng monotonic timestamp, reject now lùi và age≥500ms. Khi read lỗi, không trả sample cũ như fresh.

### Ví dụ và cơ chế thực thi

Model at100ms, now599→fresh, 600→stale; 99→invalid backward. Unknown identity hoặc malformed text reject.

### Ngộ nhận cần bác bỏ

Giữ giá trị cũ rồi reset timestamp mỗi lần read fail.

### Dấu vết cần kiểm

Test NULL, wrong identity, overflow, out-of-range và boundary.

## 9. SPI và UART

### Hiểu từ trực quan

Ba bus có contract wiring/framing khác nhau.

SPI thường dùng clock, MOSI/MISO và chip select; CPOL/CPHA quyết định mode, không có address/ACK tiêu chuẩn như I²C, full duplex tùy thiết bị. UART asynchronous dùng baud, frame start/stop; không có shared clock. Chọn theo throughput, pin count, topology và peripheral.

### Ví dụ và cơ chế thực thi

Một SPI sensor được chọn bằng CS, I²C address và pull-up, UART console dùng baud. Không chuyển driver giữa bus chỉ bằng đổi tên.

### Ngộ nhận cần bác bỏ

SPI mode có thể đoán từ baud UART.

### Dấu vết cần kiểm

Đọc datasheet timing và binding; đo trên fixture phù hợp, ghi clock/mode.

## 10. Bus error và physical evidence

### Hiểu từ trực quan

Error ở user space là dấu vết, chưa xác định root cause bus.

NACK trong transaction có thể thành errno driver tùy controller; ENOENT khi open temp1_input nghĩa path không tồn tại, không nhất thiết bus NACK. EIO/timeout, missing driver, PM, power và stale cache cần phân tầng.

### Ví dụ và cơ chế thực thi

Nếu hwmon number đổi sau reboot, tìm name/parent thay vì hardcode; nếu actual bus error, log driver/controller và instrument.

### Ngộ nhận cần bác bỏ

ENOENT chắc chắn là sensor NACK.

### Dấu vết cần kiểm

So sysfs topology, return code, kernel logs và waveform nếu đo thật.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Address write byte :: 0x48 × 2 = 0x90 :: trên wire, không phải client ID
Signed raw :: 4080 − 4096 = −16 :: 12 bit normal
```

```formula
Temperature :: −16 × 0.0625 = −1 :: Celsius
Freshness :: 600 − 100 = 500 :: ms, stale
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| Raw 0x1900 normal mode | 400 steps, 25°C | 0x1900 là 6400°C. |
| Raw 0xff00 normal mode | -16 steps, -1°C | Giá trị âm là 4080 steps dương. |
| temp1_input 25000 newline | 25000 m°C, 25°C | Đọc 25000°C. |
| Identity wrong hoặc file mất | Invalid sample | Dùng lại timestamp hiện tại như fresh. |
| Timestamp100, now599/600 | Fresh tại599, stale tại600 | Fresh đến inclusive500. |
| Text 25C hoặc overflow | Reject | strtol đọc 25 nên thành công. |
| I²C NACK | Kiểm transaction và nguyên nhân | Quét/gửi mọi address để tìm ngay. |
| hwmon0 thay đổi sau restart | Discover theo stable identity | Hardcode hwmon0 vẫn luôn đúng. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: Raw 0x1900 normal mode

### Prediction

Giả sử chỉ có điều kiện này: Raw 0x1900 normal mode. Kết quả dự kiến: 400 steps, 25°C. Để giải thích phải truy lại khái niệm I²C open-drain, không chỉ nhớ đáp án. Shift 4 và sign extend 12-bit, mỗi step 0.0625°C.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: 0x1900 là 6400°C.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test raw_steps và tính scale.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test raw_steps và tính scale.

## 14. Tình huống 2: Raw 0xff00 normal mode

### Prediction

Giả sử chỉ có điều kiện này: Raw 0xff00 normal mode. Kết quả dự kiến: -16 steps, -1°C. Để giải thích phải truy lại khái niệm I²C address và ACK, không chỉ nhớ đáp án. 0xff0 sign bit1; trừ 4096.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Giá trị âm là 4080 steps dương.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test negative sign.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test negative sign.

## 15. Tình huống 3: temp1_input 25000 newline

### Prediction

Giả sử chỉ có điều kiện này: temp1_input 25000 newline. Kết quả dự kiến: 25000 m°C, 25°C. Để giải thích phải truy lại khái niệm I²C adapter và client, không chỉ nhớ đáp án. ABI text milliunits, product adapter không double scale.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Đọc 25000°C.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So hwmon docs và parse test.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So hwmon docs và parse test.

## 16. Tình huống 4: Identity wrong hoặc file mất

### Prediction

Giả sử chỉ có điều kiện này: Identity wrong hoặc file mất. Kết quả dự kiến: Invalid sample. Để giải thích phải truy lại khái niệm Register protocol, không chỉ nhớ đáp án. Không biết dữ liệu đúng sensor hoặc read thất bại.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Dùng lại timestamp hiện tại như fresh.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test wrong id, NULL.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test wrong id, NULL.

## 17. Tình huống 5: Timestamp100, now599/600

### Prediction

Giả sử chỉ có điều kiện này: Timestamp100, now599/600. Kết quả dự kiến: Fresh tại599, stale tại600. Để giải thích phải truy lại khái niệm hwmon ABI, không chỉ nhớ đáp án. Age499 <500, age500 tới biên.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Fresh đến inclusive500.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Assert cả hai biên.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Assert cả hai biên.

## 18. Tình huống 6: Text 25C hoặc overflow

### Prediction

Giả sử chỉ có điều kiện này: Text 25C hoặc overflow. Kết quả dự kiến: Reject. Để giải thích phải truy lại khái niệm Sample validity, không chỉ nhớ đáp án. End pointer/errno phát hiện sai; không accepted prefix.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: strtol đọc 25 nên thành công.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test suffix và errno.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test suffix và errno.

## 19. Tình huống 7: I²C NACK

### Prediction

Giả sử chỉ có điều kiện này: I²C NACK. Kết quả dự kiến: Kiểm transaction và nguyên nhân. Để giải thích phải truy lại khái niệm SPI và UART, không chỉ nhớ đáp án. NACK không đồng nghĩa ENOENT; bus address, timing, power, device state khác.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Quét/gửi mọi address để tìm ngay.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Đọc logs, wiring, datasheet, không probe tùy ý.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Đọc logs, wiring, datasheet, không probe tùy ý.

## 20. Tình huống 8: hwmon0 thay đổi sau restart

### Prediction

Giả sử chỉ có điều kiện này: hwmon0 thay đổi sau restart. Kết quả dự kiến: Discover theo stable identity. Để giải thích phải truy lại khái niệm Bus error và physical evidence, không chỉ nhớ đáp án. Enumeration dynamic, parent/name cho topology phù hợp; handle ambiguity.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Hardcode hwmon0 vẫn luôn đúng.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Inventory read-only, kiểm unique match; fallback explicit invalid.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Inventory read-only, kiểm unique match; fallback explicit invalid.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
/* Offline contract: bounded hwmon text, stable identity, monotonic freshness. */
#include <assert.h>
#include <errno.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct sample { int64_t milli; uint64_t when; bool valid; };
static bool decode(const char *id, const char *text, uint64_t now, struct sample *s)
{
    *s=(struct sample){.when=now};
    if (!id || strcmp(id,"tmp102@fixture0") || !text || !*text) return false;
    char *end;
    errno=0;
    long v=strtol(text,&end,10);
    if (end==text || errno || strcmp(end,"\n") || v < -40000 || v > 125000)
        return false; /* product fixture limit, not driver datasheet limits */
    s->milli=v; s->valid=true;
    return true;
}
static bool fresh(struct sample s,uint64_t now)
{
    return s.valid && now>=s.when && now-s.when<500;
}
/* TMP102 12-bit normal mode, two's-complement, upper 12 bits. */
static int raw_steps(uint16_t raw)
{
    unsigned u=raw>>4;
    return (u & 0x800u) ? (int)u-4096 : (int)u;
}
int main(void)
{
    struct sample s;
    assert(raw_steps(0x1900)==400); /* 25 C */
    assert(raw_steps(0xff00)==-16); /* -1 C */
    assert(decode("tmp102@fixture0","25000\n",100,&s) && s.milli==25000);
    assert(fresh(s,599) && !fresh(s,600) && !fresh(s,99));
    assert(decode("tmp102@fixture0","-1000\n",101,&s) && s.milli==-1000);
    assert(!decode("wrong","25000\n",102,&s) && !s.valid);
    assert(!decode("tmp102@fixture0",NULL,103,&s) && !s.valid);
    assert(!decode("tmp102@fixture0","25C\n",104,&s) && !s.valid);
    assert(!decode("tmp102@fixture0","9999999999999999999999\n",105,&s));
    assert(!decode("tmp102@fixture0","130000\n",106,&s));
    assert(!decode("tmp102@fixture0","\n",107,&s));
    puts("PASS: signed raw conversion, identity, strict text/range and freshness");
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
cd labs/t35
make check
```

Kết quả theo oracle: PASS: signed raw conversion, identity, strict text/range and freshness. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

decode reset sample struct với timestamp và valid=false trước validation; identity cần exact tmp102@fixture0, text strtol và trailing newline, errno/range. strtol cho phép leading whitespace và sign, nên đây là contract text đơn giản chứ không phải strict lexical grammar tuyệt đối. raw_steps shift upper12 và signed conversion bằng subtraction tránh phụ thuộc signed shift. fresh kiểm valid, now>=when trước subtraction. main có positive/negative vectors và boundary; không query bus thật. Trong adapter thật, bounded read loop, NUL termination, multiple devices, errno và monotonic time cần thêm tests.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Bỏ phép trừ 4096 trong copy, negative raw test phải fail; bỏ expiry >=500 hoặc identity check, test biên/wrong ID phải fail.



```flow
Contract | SDA/SCL thường cần pull-up; output kéo thấp hoặc nhả line.
Implementation | Controller là adapter, thiết bị có address là client.
State | Thanh ghi cảm biến là data format, không phải trực tiếp Celsius.
Verification | Tách last valid value, timestamp và trạng thái valid.
Regression | Negative test trong bản copy, chạy lại oracle độc lập
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| Raw 0x1900 normal mode | 400 steps, 25°C | Test raw_steps và tính scale. |
| Raw 0xff00 normal mode | -16 steps, -1°C | Test negative sign. |
| temp1_input 25000 newline | 25000 m°C, 25°C | So hwmon docs và parse test. |
| Identity wrong hoặc file mất | Invalid sample | Test wrong id, NULL. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Đọc TMP102 datasheet và drivers/hwmon/tmp102.c; xem normal/extended mode, address ADD0. Đọc kernel hwmon sysfs-interface và i2c protocol. Inventory guest/board đã được phép bằng ls /sys/class/hwmon, đọc name và symlink parent, chỉ đọc temp1_input của đúng device; nếu không có board dùng fixture. Không dùng i2cdetect bừa, không gọi raw register access khi driver đã bound. Ghi stable identity, actual read/errno, driver version, timestamp và limitations. So SPI/UART datasheets bằng sơ đồ pin và protocol.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Đọc pin ADD0, pull-up, mức áp module và địa chỉ 7 bit. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Dựng fixture temperature theo ABI millidegree Celsius. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Kiểm tra bus, client và driver bằng sysfs nếu có board. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Viết adapter tìm hwmon theo name và parent, xử lý mất mẫu. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Giả lập ENOENT, giá trị sai và dữ liệu cũ, đo timeout. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Giải thích sự khác nhau NACK và file không tồn tại. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: hwmon0 thay đổi sau restart. Một đồng nghiệp đưa ra lời giải nhanh: Hardcode hwmon0 vẫn luôn đúng.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Enumeration dynamic, parent/name cho topology phù hợp; handle ambiguity.



```flow
Symptom | hwmon0 thay đổi sau restart
Hypothesis | Hardcode hwmon0 vẫn luôn đúng.
Contract | Discover theo stable identity
Discriminator | Inventory read-only, kiểm unique match; fallback explicit invalid.
Regression | Bỏ phép trừ 4096 trong copy, negative raw test phải fail; bỏ expiry >=500 hoặc identity check, test biên/wrong ID phải fail.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Viết thêm fixtures duplicate identity, read interrupted/error, whitespace và stale sample; định nghĩa monotonic timestamp và valid flag, không ghi thiết bị.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

I²C dùng push-pull giống UART. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Đọc schematic, datasheet, đo chỉ trên board được phép; không đoán pull-up từ hình ảnh.. Sau đó review thêm giả định cuối chương: ENOENT chắc chắn là sensor NACK. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích I²C open-drain bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Bus open-drain cho phép wired-AND, idle high nhờ pull-up. Rise time phụ thuộc điện trở/capacitance, mức áp và topology; quá mạnh gây sink current, quá yếu gây cạnh lên chậm. Controller và target cần tương thích level/timing.
2. Giải thích I²C address và ACK bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: START, address phase, ACK/NACK và data bytes được định nghĩa theo protocol. ACK là receiver kéo SDA thấp ở clock tương ứng; NACK có nhiều nguyên nhân như address sai/busy/end of read. Linux API sử dụng 7-bit address thông thường, không truyền byte đã shift nếu API yêu cầu address. TMP102 ADD0 chọn address theo wiring, tra datasheet.
3. Giải thích I²C adapter và client bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: DT child node khai báo compatible/reg, adapter registration tạo bus; kernel matching driver tạo client binding. Linux bus numbering có thể đổi qua mux/reorder. Kernel driver dùng i2c_transfer hoặc SMBus helpers tùy device capability; caller kiểm return count/error.
4. Giải thích Register protocol bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: TMP102 normal mode dùng signed 12-bit two's complement ở upper bits của hai byte; mỗi LSB 0.0625°C. Extended mode khác; phải biết mode. Endian của wire word và host khác; ghép byte theo datasheet trước shift/sign extension.
5. Giải thích hwmon ABI bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: temp1_input thường là số nguyên milli°C theo hwmon ABI. Sysfs attribute đọc một value, không stream sensor samples; driver có update interval/cache tùy implementation. Tìm device qua name và parent identity, xử lý lỗi đọc và unplug.
6. Giải thích Sample validity bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Adapter parse bounded text bằng strtol, end pointer, errno, miền product; model dùng range -40000..125000 m°C tự chọn. Age dùng monotonic timestamp, reject now lùi và age≥500ms. Khi read lỗi, không trả sample cũ như fresh.
7. Giải thích SPI và UART bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: SPI thường dùng clock, MOSI/MISO và chip select; CPOL/CPHA quyết định mode, không có address/ACK tiêu chuẩn như I²C, full duplex tùy thiết bị. UART asynchronous dùng baud, frame start/stop; không có shared clock. Chọn theo throughput, pin count, topology và peripheral.
8. Giải thích Bus error và physical evidence bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: NACK trong transaction có thể thành errno driver tùy controller; ENOENT khi open temp1_input nghĩa path không tồn tại, không nhất thiết bus NACK. EIO/timeout, missing driver, PM, power và stale cache cần phân tầng.

### Checklist kiến thức

- I2C open-drain, pull-up, address, ACK/NACK and timing
- I2C adapter/client, DT binding and bus transactions
- Register protocol, endian, scaling and datasheet limits
- hwmon subsystem, sysfs units and existing driver
- SPI/UART comparison, chip-select, mode, framing and trade-offs
- Bus errors, safe probe, waveform and simulated sensor fixture

### Tóm tắt

I²C open-drain: SDA/SCL thường cần pull-up; output kéo thấp hoặc nhả line.; I²C address và ACK: Address 7-bit và bit R/W là khái niệm riêng.; I²C adapter và client: Controller là adapter, thiết bị có address là client.; Register protocol: Thanh ghi cảm biến là data format, không phải trực tiếp Celsius.; hwmon ABI: Kernel driver chuẩn cung cấp text nhiệt độ theo millidegree Celsius.; Sample validity: Tách last valid value, timestamp và trạng thái valid.; SPI và UART: Ba bus có contract wiring/framing khác nhau.; Bus error và physical evidence: Error ở user space là dấu vết, chưa xác định root cause bus..

Bước tiếp theo: P4 • thiết bị giám sát. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
