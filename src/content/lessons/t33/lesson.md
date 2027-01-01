## 1. Bài toán kỹ thuật và đích đến

T31–T32 giải thích đường boot; T33 đi vào một công việc nhỏ nhưng thường gặp trong BSP: thêm command chẩn đoán. Một command trong bootloader không phải chương trình chạy bằng execve trên Linux. U-Boot proper cung cấp command table và parser của chính nó, chạy trong môi trường firmware, có quyền truy cập nhiều tài nguyên của board. Sai một điều kiện argc hoặc viết nhầm thanh ghi có thể ảnh hưởng khả năng khởi động. Bởi vậy bài này giới hạn lệnh labinfo chỉ trả ID cố định từ hai bank giả lập, tuyệt đối không chạm địa chỉ phần cứng. Khi biết command infrastructure, bạn có thể đọc lệnh có sẵn, review patch nhỏ và dùng sandbox để rút ngắn vòng test. Mốc source U-Boot v2025.01; sandbox native là tầng giả lập generic code, không phải CPU/SoC thật.

Đầu ra của tuần: Patch nhỏ, help và bảng 5 kết quả đúng. Chạy trong sandbox, không flash. Mục tiêu: Thêm lệnh chỉ đọc có help và kiểm tra tham số. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: repeatable có thích hợp với lệnh gây thay đổi không? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Phần model dùng giá trị tự tạo để luyện cách suy luận, không phải log, số đo hoặc driver thật.

### Hợp đồng đầu ra

- U-Boot sandbox, Kconfig and command infrastructure
- U_BOOT_CMD, argc/argv, return code, help text
- Parsing, limits, error handling and read-only policies
- Environment variables, command expansion and tests
- Sandbox build, unit test and host environment
- Document command, test invalid arg and no hardware writes

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ U-Boot sandbox tới Command test, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
U-Boot sandbox | Build U-Boot như chương trình host để kiểm generic code, không mô phỏng đầy đủ silicon.
Command table | Macro đăng ký metadata và handler, không tạo syscall Linux.
argc và argv | argc tính cả tên command; argv là mảng token đã parse.
CMD_RET_USAGE | Return code là hợp đồng với CLI, không phải số tùy ý.
Command expansion | Shell/CLI phân tích token trước handler.
Kconfig và Kbuild command | Cấu hình, object và linker list phải đi cùng nhau.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| U-Boot sandbox | Build U-Boot như chương trình host để kiểm generic code, không mô phỏng đầy đủ silicon. | Đối chiếu arch/sandbox, config và version; test board riêng. |
| Command table | Macro đăng ký metadata và handler, không tạo syscall Linux. | Tìm U_BOOT_CMD trong source và object trong build, help labinfo trong sandbox. |
| argc và argv | argc tính cả tên command; argv là mảng token đã parse. | Test missing/excess và exact-match a,b, không chỉ happy path. |
| CMD_RET_USAGE | Return code là hợp đồng với CLI, không phải số tùy ý. | Đọc common/command.c, kiểm caller và script conditional trong sandbox. |
| Command expansion | Shell/CLI phân tích token trước handler. | Đọc usage/cmdline, dùng test trong sandbox không có board/storage. |
| Kconfig và Kbuild command | Cấu hình, object và linker list phải đi cùng nhau. | Kiểm defconfig, .config, build log và artifact path. |
| Read-only contract | Lệnh chẩn đoán phải xác định phạm vi side effect. | Test exact tokens và review không có raw hardware calls. |
| Command test | Test hành vi qua dispatcher và host model ở hai tầng. | Giữ log host riêng; guest sandbox integration pending nếu chưa build. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. U-Boot sandbox

### Hiểu từ trực quan

Build U-Boot như chương trình host để kiểm generic code, không mô phỏng đầy đủ silicon.

CONFIG_SANDBOX chọn arch/sandbox, các driver mô phỏng và host I/O. Source architecture-specific của target không chạy trong native sandbox; test logic generic CLI, driver model, parser, configuration. Phải build với host compiler và dependencies phù hợp, dùng output directory riêng.

### Ví dụ và cơ chế thực thi

make O=out sandbox_defconfig rồi make O=out -j2; out/u-boot là executable native nếu build đúng. Xem help và version, không kết nối image thật.

### Ngộ nhận cần bác bỏ

Sandbox PASS chứng minh mọi board chạy.

### Dấu vết cần kiểm

Đối chiếu arch/sandbox, config và version; test board riêng.

## 4. Command table

### Hiểu từ trực quan

Macro đăng ký metadata và handler, không tạo syscall Linux.

include/command.h chứa struct cmd_tbl. U_BOOT_CMD tạo mục tương ứng trong linker list; command lookup tìm tên, kiểm maxargs, gọi callback và xử lý return. Kconfig bật một tính năng nhưng cmd/Makefile phải liên kết object; nếu không, macro trong file không xuất hiện ở binary.

### Ví dụ và cơ chế thực thi

labinfo có name, maxargs 2, repeatable 1, do_labinfo, usage, help. Static symbol handler vẫn được linker list tham chiếu.

### Ngộ nhận cần bác bỏ

Chỉ thêm prototype thì command tự xuất hiện.

### Dấu vết cần kiểm

Tìm U_BOOT_CMD trong source và object trong build, help labinfo trong sandbox.

## 5. argc và argv

### Hiểu từ trực quan

argc tính cả tên command; argv là mảng token đã parse.

Callback nhận struct cmd_tbl pointer, flag, argc và char *const argv[]. argc=2 nghĩa argv[0] là labinfo, argv[1] là bank. Không dereference argv[1] trước kiểm argc. Đối số có thể được parser expansion trước handler; validation phải kiểm nội dung cuối.

### Ví dụ và cơ chế thực thi

labinfo a có argc2; labinfo có argc1; labinfo a b có argc3. maxargs giới hạn trên, handler vẫn kiểm đúng count.

### Ngộ nhận cần bác bỏ

maxargs=2 nghĩa hai đối số sau command.

### Dấu vết cần kiểm

Test missing/excess và exact-match a,b, không chỉ happy path.

## 6. CMD_RET_USAGE

### Hiểu từ trực quan

Return code là hợp đồng với CLI, không phải số tùy ý.

CMD_RET_SUCCESS biểu thị thành công; CMD_RET_FAILURE cho lỗi; CMD_RET_USAGE để báo sai cách dùng và in usage theo dispatcher. Không mặc định errno âm tương đương code này. Hàm không cập nhật output khi input sai trong model; U-Boot command in result chỉ sau validation.

### Ví dụ và cơ chế thực thi

labinfo c trả FAILURE; labinfo thiếu bank trả USAGE; a trả SUCCESS và in ID 101.

### Ngộ nhận cần bác bỏ

In chữ lỗi rồi trả success vì người dùng đọc được.

### Dấu vết cần kiểm

Đọc common/command.c, kiểm caller và script conditional trong sandbox.

## 7. Command expansion

### Hiểu từ trực quan

Shell/CLI phân tích token trước handler.

U-Boot proper có parser simple/hush tùy config. Biến environment, quote, separator và expansion không nhất thiết như Bash; return status được dùng để điều khiển script tùy cú pháp. Dữ liệu input sau expansion vẫn là input cần validate. Không đưa dữ liệu không tin cậy vào command string ghép nối.

### Ví dụ và cơ chế thực thi

printenv bank đọc biến, env set trong sandbox chỉ mô phỏng RAM nếu không lưu; kiểm help theo binary. Bài lab không cần biến env để chạy.

### Ngộ nhận cần bác bỏ

U-Boot CLI hỗ trợ mọi lệnh Bash và quoting giống hệt.

### Dấu vết cần kiểm

Đọc usage/cmdline, dùng test trong sandbox không có board/storage.

## 8. Kconfig và Kbuild command

### Hiểu từ trực quan

Cấu hình, object và linker list phải đi cùng nhau.

Ví dụ local patch sandbox có thể thêm obj-$(CONFIG_SANDBOX) += labinfo.o vào cmd/Makefile chỉ trong checkout lab. Nếu muốn upstream, tạo option CMD_LABINFO phụ thuộc phù hợp, help rõ và test. Không thêm global object vào target khi chỉ dành tutorial.

### Ví dụ và cơ chế thực thi

Sau build so out/u-boot, version, help, clean output; thử remove object rule trong bản copy để chứng minh không có command.

### Ngộ nhận cần bác bỏ

Sửa command.c không cần rebuild binary.

### Dấu vết cần kiểm

Kiểm defconfig, .config, build log và artifact path.

## 9. Read-only contract

### Hiểu từ trực quan

Lệnh chẩn đoán phải xác định phạm vi side effect.

Read-only về thiết bị không nhất thiết không side effect (đọc một số register có clear-on-read). Fixture trả constant bank ID, không mở storage, không đọc địa chỉ tùy ý, không mutate environment. Repeatable phù hợp lệnh vô hại, không dành cho lệnh ghi.

### Ví dụ và cơ chế thực thi

Khi nhập a0, strcmp không khớp; không chọn bank mặc định. Hai bank a/b có ID độc lập không phải địa chỉ.

### Ngộ nhận cần bác bỏ

Chuỗi bắt đầu a thì dùng bank a; read-only luôn an toàn.

### Dấu vết cần kiểm

Test exact tokens và review không có raw hardware calls.

## 10. Command test

### Hiểu từ trực quan

Test hành vi qua dispatcher và host model ở hai tầng.

Host parser unit kiểm điều kiện argc/token và preserve output, không kiểm linker list thật hay CLI. Sandbox integration cần build đúng source, chạy help, success, error và xét return/usage. Test mỗi input bằng executable mới hoặc script có trạng thái kiểm rõ.

### Ví dụ và cơ chế thực thi

C model cho a=101, b=202, invalid a0 giữ output, missing/excess giữ output. Sandbox build riêng nếu đủ toolchain.

### Ngộ nhận cần bác bỏ

Host test PASS thì U_BOOT_CMD ABI đã chạy.

### Dấu vết cần kiểm

Giữ log host riêng; guest sandbox integration pending nếu chưa build.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Số token hợp lệ :: argc = 1 + 1 = 2 :: tên command và bank
Bank A :: id = 101 :: constant mô hình
```

```formula
Bank B :: id = 202 :: constant mô hình
Lỗi sau bank B :: id = 202 :: output không đổi khi reject
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| labinfo a | OK và ID 101 | a0 cũng được chấp nhận vì prefix. |
| labinfo b | OK và ID 202 | Cả hai ID phải giống vì chung handler. |
| labinfo thiếu bank | USAGE | maxargs tự bắt cả thiếu đối số. |
| labinfo a b | USAGE trong model | argv[1] hợp lệ là đủ, bỏ phần dư. |
| labinfo a0 | FAIL, output cũ không đổi | Chọn bank mặc định cho unknown. |
| Command không xuất hiện trong help | Kiểm object/config/build identity | Đổi parser trước khi kiểm build. |
| Return success nhưng tool báo lỗi text | Contract sai cần sửa | In error là đủ. |
| Host test pass nhưng sandbox chưa build | Chỉ claim host model | Board release đã được xác nhận. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: labinfo a

### Prediction

Giả sử chỉ có điều kiện này: labinfo a. Kết quả dự kiến: OK và ID 101. Để giải thích phải truy lại khái niệm U-Boot sandbox, không chỉ nhớ đáp án. Exact token a được chọn sau argc2; không có tác động ngoài model.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: a0 cũng được chấp nhận vì prefix.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So strcmp toàn chuỗi, test a0 và a.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So strcmp toàn chuỗi, test a0 và a.

## 14. Tình huống 2: labinfo b

### Prediction

Giả sử chỉ có điều kiện này: labinfo b. Kết quả dự kiến: OK và ID 202. Để giải thích phải truy lại khái niệm Command table, không chỉ nhớ đáp án. Hai constant distinct, không đọc register thật.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Cả hai ID phải giống vì chung handler.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Kiểm output của từng bank và table mapping.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Kiểm output của từng bank và table mapping.

## 15. Tình huống 3: labinfo thiếu bank

### Prediction

Giả sử chỉ có điều kiện này: labinfo thiếu bank. Kết quả dự kiến: USAGE. Để giải thích phải truy lại khái niệm argc và argv, không chỉ nhớ đáp án. argc1 không được đọc argv[1].

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: maxargs tự bắt cả thiếu đối số.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Gọi case argc1 trong host, đọc return path.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Gọi case argc1 trong host, đọc return path.

## 16. Tình huống 4: labinfo a b

### Prediction

Giả sử chỉ có điều kiện này: labinfo a b. Kết quả dự kiến: USAGE trong model. Để giải thích phải truy lại khái niệm CMD_RET_USAGE, không chỉ nhớ đáp án. argc3 vượt contract; dispatcher upstream cũng có thể chặn trước handler.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: argv[1] hợp lệ là đủ, bỏ phần dư.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So help, maxargs và test excess đúng layer.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So help, maxargs và test excess đúng layer.

## 17. Tình huống 5: labinfo a0

### Prediction

Giả sử chỉ có điều kiện này: labinfo a0. Kết quả dự kiến: FAIL, output cũ không đổi. Để giải thích phải truy lại khái niệm Command expansion, không chỉ nhớ đáp án. strcmp exact, không fallback im lặng.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Chọn bank mặc định cho unknown.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Prestate 202 rồi kiểm unchanged sau lỗi.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Prestate 202 rồi kiểm unchanged sau lỗi.

## 18. Tình huống 6: Command không xuất hiện trong help

### Prediction

Giả sử chỉ có điều kiện này: Command không xuất hiện trong help. Kết quả dự kiến: Kiểm object/config/build identity. Để giải thích phải truy lại khái niệm Kconfig và Kbuild command, không chỉ nhớ đáp án. Macro chỉ tồn tại khi file được compile và link; chạy binary khác cũng có thể gây lỗi.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Đổi parser trước khi kiểm build.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Xem .config, Makefile và artifact hash.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Xem .config, Makefile và artifact hash.

## 19. Tình huống 7: Return success nhưng tool báo lỗi text

### Prediction

Giả sử chỉ có điều kiện này: Return success nhưng tool báo lỗi text. Kết quả dự kiến: Contract sai cần sửa. Để giải thích phải truy lại khái niệm Read-only contract, không chỉ nhớ đáp án. Script conditional phụ thuộc return; text không thay status.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: In error là đủ.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test caller như một script trong sandbox.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test caller như một script trong sandbox.

## 20. Tình huống 8: Host test pass nhưng sandbox chưa build

### Prediction

Giả sử chỉ có điều kiện này: Host test pass nhưng sandbox chưa build. Kết quả dự kiến: Chỉ claim host model. Để giải thích phải truy lại khái niệm Command test, không chỉ nhớ đáp án. Handler ABI, linker list và config chưa được thực thi.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Board release đã được xác nhận.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Build sandbox v2025.01, help và năm đối số, ghi actual nếu có.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Build sandbox v2025.01, help và năm đối số, ghi actual nếu có.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
/* Host model, not the U-Boot command ABI. */
#include <assert.h>
#include <stdio.h>
#include <string.h>

enum result { OK, USAGE, FAIL };
struct bank { const char *name; unsigned id; };
static const struct bank banks[] = { {"a", 101}, {"b", 202} };

static enum result lookup(int argc, const char *const argv[], unsigned *out)
{
    if (argc != 2 || !argv || !argv[0] || !argv[1] || !out)
        return USAGE;
    for (size_t i = 0; i < sizeof(banks)/sizeof(banks[0]); ++i) {
        if (!strcmp(argv[1], banks[i].name)) {
            *out = banks[i].id;
            return OK;
        }
    }
    return FAIL;
}

int main(void)
{
    const char *const a[] = {"labinfo", "a"};
    const char *const b[] = {"labinfo", "b"};
    const char *const invalid[] = {"labinfo", "a0"};
    const char *const too_many[] = {"labinfo", "a", "b"};
    const char *const missing[] = {"labinfo"};
    unsigned val = 999;
    assert(lookup(2,a,&val)==OK && val==101);
    assert(lookup(2,b,&val)==OK && val==202);
    assert(lookup(2,invalid,&val)==FAIL && val==202);
    assert(lookup(3,too_many,&val)==USAGE && val==202);
    assert(lookup(1,missing,&val)==USAGE && val==202);
    puts("PASS: a=101, b=202; invalid, excess and missing rejected");
}
```

### labinfo.c


```c
/* U-Boot v2025.01 sandbox-only teaching command. Build in sandbox checkout. */
#include <command.h>
#include <stdio.h>
#include <linux/string.h>

static int do_labinfo(struct cmd_tbl *cmdtp, int flag, int argc, char *const argv[])
{
    unsigned int id;
    (void)cmdtp;
    (void)flag;
    if (argc != 2)
        return CMD_RET_USAGE;
    if (!strcmp(argv[1], "a"))
        id = 101;
    else if (!strcmp(argv[1], "b"))
        id = 202;
    else
        return CMD_RET_FAILURE;
    printf("bank=%s id=%u\n", argv[1], id);
    return CMD_RET_SUCCESS;
}
U_BOOT_CMD(labinfo, 2, 1, do_labinfo,
           "show fixed teaching-bank ID",
           "a|b - select one simulated bank");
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
cd labs/t33
make check
```

Kết quả theo oracle: PASS: a=101, b=202; invalid, excess and missing rejected. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

lookup kiểm count và pointer trước khi đọc; loop chỉ so hai tên, ghi *out đúng sau match. main giữ output 999 rồi 101, 202, sau lỗi vẫn 202. labinfo.c là adapter U-Boot độc lập dùng callback ABI v2025.01 và CMD_RET_*; không phải cùng binary với model. Khi review, check argc trước strcmp và không merge host enum với U-Boot enum. Hợp đồng success chỉ một dòng bank/id. Đọc include/command.h, common/command.c và cmd/Makefile; so table entries và caller. Bài này không thực hiện một lệnh ghi memory hay environment persistent.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Đổi strcmp exact thành kiểm prefix trong bản copy: case a0 phải fail assertion; khôi phục và kiểm cả a/b/argc.



```flow
Contract | Build U-Boot như chương trình host để kiểm generic code, không mô phỏng đầy đủ silicon.
Implementation | argc tính cả tên command; argv là mảng token đã parse.
State | Return code là hợp đồng với CLI, không phải số tùy ý.
Verification | Cấu hình, object và linker list phải đi cùng nhau.
Regression | Negative test trong bản copy, chạy lại oracle độc lập
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| labinfo a | OK và ID 101 | So strcmp toàn chuỗi, test a0 và a. |
| labinfo b | OK và ID 202 | Kiểm output của từng bank và table mapping. |
| labinfo thiếu bank | USAGE | Gọi case argc1 trong host, đọc return path. |
| labinfo a b | USAGE trong model | So help, maxargs và test excess đúng layer. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Trong checkout U-Boot v2025.01 dùng riêng, make O=out sandbox_defconfig và make O=out -j2. Copy file labinfo.c vào cmd/ của bản copy, thêm obj-$(CONFIG_SANDBOX) += labinfo.o vào cmd/Makefile trong bản copy rồi build; chạy out/u-boot -c "help labinfo" và out/u-boot -c "labinfo a". Thử b, a0, thiếu, thừa, xem return theo CLI. Không copy patch vào BSP production. Nếu build dependency thiếu, giữ host test và source audit. Các bước không được gọi saveenv, flash, md/mw trên board. So source include/command.h và common/command.c đúng tag.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Build sandbox, lưu version và help của một command có sẵn. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Đọc khai báo command và xem maxargs. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Thêm labinfo in ID cố định và usage. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Tự viết parser cho lựa chọn bank mô phỏng. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Thử thiếu, thừa và đối số ngoài miền. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Viết lại command từ mô tả, lưu patch tách biệt. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: Host test pass nhưng sandbox chưa build. Một đồng nghiệp đưa ra lời giải nhanh: Board release đã được xác nhận.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Handler ABI, linker list và config chưa được thực thi.



```flow
Symptom | Host test pass nhưng sandbox chưa build
Hypothesis | Board release đã được xác nhận.
Contract | Chỉ claim host model
Discriminator | Build sandbox v2025.01, help và năm đối số, ghi actual nếu có.
Regression | Đổi strcmp exact thành kiểm prefix trong bản copy: case a0 phải fail assertion; khôi phục và kiểm cả a/b/argc.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Viết lại parser bank chỉ đọc từ mô tả, thêm uppercase, empty và overlong input tests; ghi usage/failure/success, giữ output không đổi nếu lỗi.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Sandbox PASS chứng minh mọi board chạy. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Đối chiếu arch/sandbox, config và version; test board riêng.. Sau đó review thêm giả định cuối chương: Host test PASS thì U_BOOT_CMD ABI đã chạy. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích U-Boot sandbox bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: CONFIG_SANDBOX chọn arch/sandbox, các driver mô phỏng và host I/O. Source architecture-specific của target không chạy trong native sandbox; test logic generic CLI, driver model, parser, configuration. Phải build với host compiler và dependencies phù hợp, dùng output directory riêng.
2. Giải thích Command table bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: include/command.h chứa struct cmd_tbl. U_BOOT_CMD tạo mục tương ứng trong linker list; command lookup tìm tên, kiểm maxargs, gọi callback và xử lý return. Kconfig bật một tính năng nhưng cmd/Makefile phải liên kết object; nếu không, macro trong file không xuất hiện ở binary.
3. Giải thích argc và argv bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Callback nhận struct cmd_tbl pointer, flag, argc và char *const argv[]. argc=2 nghĩa argv[0] là labinfo, argv[1] là bank. Không dereference argv[1] trước kiểm argc. Đối số có thể được parser expansion trước handler; validation phải kiểm nội dung cuối.
4. Giải thích CMD_RET_USAGE bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: CMD_RET_SUCCESS biểu thị thành công; CMD_RET_FAILURE cho lỗi; CMD_RET_USAGE để báo sai cách dùng và in usage theo dispatcher. Không mặc định errno âm tương đương code này. Hàm không cập nhật output khi input sai trong model; U-Boot command in result chỉ sau validation.
5. Giải thích Command expansion bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: U-Boot proper có parser simple/hush tùy config. Biến environment, quote, separator và expansion không nhất thiết như Bash; return status được dùng để điều khiển script tùy cú pháp. Dữ liệu input sau expansion vẫn là input cần validate. Không đưa dữ liệu không tin cậy vào command string ghép nối.
6. Giải thích Kconfig và Kbuild command bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Ví dụ local patch sandbox có thể thêm obj-$(CONFIG_SANDBOX) += labinfo.o vào cmd/Makefile chỉ trong checkout lab. Nếu muốn upstream, tạo option CMD_LABINFO phụ thuộc phù hợp, help rõ và test. Không thêm global object vào target khi chỉ dành tutorial.
7. Giải thích Read-only contract bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Read-only về thiết bị không nhất thiết không side effect (đọc một số register có clear-on-read). Fixture trả constant bank ID, không mở storage, không đọc địa chỉ tùy ý, không mutate environment. Repeatable phù hợp lệnh vô hại, không dành cho lệnh ghi.
8. Giải thích Command test bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Host parser unit kiểm điều kiện argc/token và preserve output, không kiểm linker list thật hay CLI. Sandbox integration cần build đúng source, chạy help, success, error và xét return/usage. Test mỗi input bằng executable mới hoặc script có trạng thái kiểm rõ.

### Checklist kiến thức

- U-Boot sandbox, Kconfig and command infrastructure
- U_BOOT_CMD, argc/argv, return code, help text
- Parsing, limits, error handling and read-only policies
- Environment variables, command expansion and tests
- Sandbox build, unit test and host environment
- Document command, test invalid arg and no hardware writes

### Tóm tắt

U-Boot sandbox: Build U-Boot như chương trình host để kiểm generic code, không mô phỏng đầy đủ silicon.; Command table: Macro đăng ký metadata và handler, không tạo syscall Linux.; argc và argv: argc tính cả tên command; argv là mảng token đã parse.; CMD_RET_USAGE: Return code là hợp đồng với CLI, không phải số tùy ý.; Command expansion: Shell/CLI phân tích token trước handler.; Kconfig và Kbuild command: Cấu hình, object và linker list phải đi cùng nhau.; Read-only contract: Lệnh chẩn đoán phải xác định phạm vi side effect.; Command test: Test hành vi qua dispatcher và host model ở hai tầng..

Bước tiếp theo: Mô hình thanh ghi và recovery. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
