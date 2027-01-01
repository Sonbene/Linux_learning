## 1. Bài toán kỹ thuật và đích đến

T37 dạy đọc dấu vết sự cố kernel như một kỹ sư. Thay vì thấy Oops rồi đoán ngay lỗi null pointer, cần phân tích exception, PC, task/context, call trace, build và nguyên nhân gây access lỗi. Một call trace là ảnh tại thời điểm thu, không phải toàn bộ causal history. Mã kernel có thể bị tối ưu, inline, module relocate và địa chỉ KASLR. Chương dùng synthetic identity fixture và chương trình C user-space có debug info, không gây kernel panic, không thử crash máy. Nếu có trace hợp lệ của guest riêng, làm symbolization offline với đúng image; nếu không dùng ví dụ mô hình.

Đầu ra của tuần: Hai frame quy về đúng source, loại một build sai và có RCA ngắn. Mục tiêu: Nối cảnh báo kernel về đúng hàm, caller và commit mà không cần gây crash. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: Tại sao cần giữ .ko chưa strip và đúng vmlinux? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Phần model dùng giá trị tự tạo để luyện cách suy luận, không phải log, số đo hoặc driver thật.

### Hợp đồng đầu ra

- Kernel Oops, panic, WARN and taint meanings
- Call trace, registers, stack and architecture
- Symbol + offset, vmlinux, modules and exact build
- KASLR, addr2line/decode_stacktrace and symbol mismatch
- Log collection, pstore and crash capture limits
- Read existing safe trace, identify cause hypothesis and test

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ Oops, WARN, panic tới Crash capture và RCA, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
Oops, WARN, panic | Mức độ và hậu quả khác nhau; không phải mọi trace đều panic.
PC, LR và register | PC là vị trí thực thi, register dump phản ánh machine state.
Call trace | Stack unwind cho biết các frame có thể lần theo, không phải complete history.
Symbol + offset | Offset trong symbol khác địa chỉ absolute và source line.
vmlinux và module | Debug cần exact unstripped artifact tương ứng.
KASLR và normalization | Runtime absolute address có thể được relocate.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| Oops, WARN, panic | Mức độ và hậu quả khác nhau; không phải mọi trace đều panic. | Đọc bug-hunting và kernel params, ghi first fault và config. |
| PC, LR và register | PC là vị trí thực thi, register dump phản ánh machine state. | So architecture, instruction disassembly, exception type và exact build. |
| Call trace | Stack unwind cho biết các frame có thể lần theo, không phải complete history. | Đọc source caller/callee, trace context, state ownership và unwind confidence. |
| Symbol + offset | Offset trong symbol khác địa chỉ absolute và source line. | Check build ID, module/architecture, size, offset và symbol table. |
| vmlinux và module | Debug cần exact unstripped artifact tương ứng. | So sha256, readelf -n, build identity và object/module path. |
| KASLR và normalization | Runtime absolute address có thể được relocate. | Đọc scripts/decode_stacktrace.sh và verify known frame, tránh xuất địa chỉ runtime riêng. |
| Taint và log provenance | Taint flag là context chẩn đoán, không trực tiếp là nguyên nhân. | So docs từng flag, first occurrence, kernel version và reproduction. |
| Crash capture và RCA | Capture bị mất hoặc symbol mismatch tạo kết luận giả. | Tìm first error, exact build, reproduce an toàn và regression test; ghi missing capture. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. Oops, WARN, panic

### Hiểu từ trực quan

Mức độ và hậu quả khác nhau; không phải mọi trace đều panic.

Oops là báo lỗi nghiêm trọng khi kernel gặp exception hoặc bug; kernel có thể tiếp tục tùy context/policy nhưng state không còn đáng tin. WARN ghi cảnh báo và trace tùy implementation, panic dừng kernel theo policy. panic_on_oops/panic_on_warn có thể thay đổi behavior.

### Ví dụ và cơ chế thực thi

Đọc first error/exception trước Call Trace, phân biệt cảnh báo invariant với fault. Không cố tái hiện bằng crash trên host.

### Ngộ nhận cần bác bỏ

Oops luôn có thể bỏ qua nếu hệ vẫn chạy.

### Dấu vết cần kiểm

Đọc bug-hunting và kernel params, ghi first fault và config.

## 4. PC, LR và register

### Hiểu từ trực quan

PC là vị trí thực thi, register dump phản ánh machine state.

ARM/AArch64 có PC, LR hoặc ELR và exception registers tùy log/context. x86 có IP và regs riêng. Fault address khác PC: instruction fault ở một location, access vào address khác. Stack pointer và task giúp xác định context.

### Ví dụ và cơ chế thực thi

Ví dụ giả PC reader+0x20, fault address 0: có thể dereference null nhưng phải đọc instruction/register và caller, không kết luận chỉ từ 0.

### Ngộ nhận cần bác bỏ

Fault address luôn là địa chỉ hàm lỗi.

### Dấu vết cần kiểm

So architecture, instruction disassembly, exception type và exact build.

## 5. Call trace

### Hiểu từ trực quan

Stack unwind cho biết các frame có thể lần theo, không phải complete history.

Compiler optimization/inlining, frame pointers, unwinder và stack corruption ảnh hưởng trace. Return address thường gần caller sau call; symbol offset giúp tìm source range. Interrupt context có thể xen vào. Một frame có dấu không chắc chắn cần giữ thông tin.

### Ví dụ và cơ chế thực thi

Synthetic reader+0x20/0x80 và worker+0x40/0x120 là hai frames cần map theo symbol fixture A.

### Ngộ nhận cần bác bỏ

Frame cuối chắc chắn là root cause.

### Dấu vết cần kiểm

Đọc source caller/callee, trace context, state ownership và unwind confidence.

## 6. Symbol + offset

### Hiểu từ trực quan

Offset trong symbol khác địa chỉ absolute và source line.

symbol+offset/size thường biểu thị offset byte từ start symbol và kích thước symbol được báo. Cần offset<size và matching identity; source mapping qua DWARF có thể ra nhiều inline frames. Một offset hợp lệ chưa chứng minh build đúng.

### Ví dụ và cơ chế thực thi

reader size0x80, offset0x20 hợp lệ, 0x80 ngoài range. worker0x40/0x120 hợp lệ.

### Ngộ nhận cần bác bỏ

Cùng tên hàm đủ để map mọi binary.

### Dấu vết cần kiểm

Check build ID, module/architecture, size, offset và symbol table.

## 7. vmlinux và module

### Hiểu từ trực quan

Debug cần exact unstripped artifact tương ứng.

vmlinux ELF chứa symbols/DWARF nếu config phù hợp; compressed boot Image không thay thế. Module .ko có relocation/load address khác kernel core. Build ID, commit/config/toolchain giúp identity. Stripped image thiếu debug info có thể chỉ map symbol, không file/line.

### Ví dụ và cơ chế thực thi

Host symbols.c build -O0 -g, nm tìm worker; addr2line trên địa chỉ nm của binary đúng. Không dùng host symbol cho kernel.

### Ngộ nhận cần bác bỏ

uname -r giống nhau bảo đảm exact image.

### Dấu vết cần kiểm

So sha256, readelf -n, build identity và object/module path.

## 8. KASLR và normalization

### Hiểu từ trực quan

Runtime absolute address có thể được relocate.

KASLR thay location giữa boots. Symbol+offset đã normalized có thể hữu ích; raw address phải được translate đúng với build, module load mapping và architecture. Không lấy offset KASLR đoán từ blog hoặc cố leak address. Source decode_stacktrace có yêu cầu artifact và logs.

### Ví dụ và cơ chế thực thi

Chỉ xử lý trace đã có quyền với exact vmlinux/module; nếu thiếu mapping, ghi unknown thay vì symbol hóa bừa.

### Ngộ nhận cần bác bỏ

addr2line trên raw runtime address luôn đúng.

### Dấu vết cần kiểm

Đọc scripts/decode_stacktrace.sh và verify known frame, tránh xuất địa chỉ runtime riêng.

## 9. Taint và log provenance

### Hiểu từ trực quan

Taint flag là context chẩn đoán, không trực tiếp là nguyên nhân.

Kernel taint có thể báo proprietary module, forced load, prior WARN, out-of-tree, v.v.; xem table version. Một taint bit có thể giữ tới reboot dù module unload. Log timestamp, boot ID và config cần lưu raw trước lọc.

### Ví dụ và cơ chế thực thi

/proc/sys/kernel/tainted nếu guest hỗ trợ; decode theo docs. Không kết luận module out-of-tree là root cause chỉ từ taint.

### Ngộ nhận cần bác bỏ

Taint=0 chứng minh không có bug.

### Dấu vết cần kiểm

So docs từng flag, first occurrence, kernel version và reproduction.

## 10. Crash capture và RCA

### Hiểu từ trực quan

Capture bị mất hoặc symbol mismatch tạo kết luận giả.

pstore có backend/config tùy nền tảng lưu một phần log qua reboot; kdump cần crashkernel/memory reservation và setup riêng. Không bảo đảm đầy đủ mọi stack. Chọn safe existing trace; giữ raw, redacted copy và build artifacts.

### Ví dụ và cơ chế thực thi

T37 model chỉ reject build B với tên/offset hợp lệ; không tạo Oops. Guest dump_stack có thể ghi trace một lần trong controlled context nếu lab kernel riêng.

### Ngộ nhận cần bác bỏ

Có dòng Call Trace nghĩa đã đủ dữ liệu và RCA chắc chắn.

### Dấu vết cần kiểm

Tìm first error, exact build, reproduce an toàn và regression test; ghi missing capture.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Reader offset :: 0x20 = 32 :: byte
Reader size :: 0x80 = 128 :: byte
```

```formula
Range :: 32 < 128 :: accept nếu build/name/size khớp
Boundary :: 128 = 128 :: reject end-exclusive
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| WARN trace nhưng guest tiếp tục | Điều tra invariant, không coi hệ healthy | Không panic nghĩa không có lỗi. |
| Fault address 0, PC reader+0x20 | Cần instruction/register evidence | PC=0 chắc chắn. |
| reader+0x20/0x80 build A | Range hợp lệ theo fixture | Source line chính xác đã biết. |
| reader+0x80/0x80 | Reject | Chạm end vẫn hợp lệ. |
| reader build B cùng tên và offset | Reject mismatch | Tên và offset đủ. |
| Module frame raw address | Cần module identity/mapping | Dùng vmlinux raw addr2line là đủ. |
| Log có taint flag | Đọc flag theo version và tìm first event | Taint là RCA hoàn chỉnh. |
| Host fixture map 2 frame pass | Chỉ chứng minh matcher | Có thể release fix kernel ngay. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: WARN trace nhưng guest tiếp tục

### Prediction

Giả sử chỉ có điều kiện này: WARN trace nhưng guest tiếp tục. Kết quả dự kiến: Điều tra invariant, không coi hệ healthy. Để giải thích phải truy lại khái niệm Oops, WARN, panic, không chỉ nhớ đáp án. WARN có thể báo bug; policy tùy config, taint có thể được set.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Không panic nghĩa không có lỗi.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Xem first warning, config và tiếp theo có corruption không.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Xem first warning, config và tiếp theo có corruption không.

## 14. Tình huống 2: Fault address 0, PC reader+0x20

### Prediction

Giả sử chỉ có điều kiện này: Fault address 0, PC reader+0x20. Kết quả dự kiến: Cần instruction/register evidence. Để giải thích phải truy lại khái niệm PC, LR và register, không chỉ nhớ đáp án. PC là instruction location, fault address là target access.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: PC=0 chắc chắn.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Disassemble exact artifact, kiểm access type và caller.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Disassemble exact artifact, kiểm access type và caller.

## 15. Tình huống 3: reader+0x20/0x80 build A

### Prediction

Giả sử chỉ có điều kiện này: reader+0x20/0x80 build A. Kết quả dự kiến: Range hợp lệ theo fixture. Để giải thích phải truy lại khái niệm Call trace, không chỉ nhớ đáp án. Offset32 nhỏ hơn size128, match identity.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Source line chính xác đã biết.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Match build, inspect DWARF nếu artifact thật.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Match build, inspect DWARF nếu artifact thật.

## 16. Tình huống 4: reader+0x80/0x80

### Prediction

Giả sử chỉ có điều kiện này: reader+0x80/0x80. Kết quả dự kiến: Reject. Để giải thích phải truy lại khái niệm Symbol + offset, không chỉ nhớ đáp án. End exclusive, offset bằng size không nằm trong symbol fixture.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Chạm end vẫn hợp lệ.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Assert boundary.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Assert boundary.

## 17. Tình huống 5: reader build B cùng tên và offset

### Prediction

Giả sử chỉ có điều kiện này: reader build B cùng tên và offset. Kết quả dự kiến: Reject mismatch. Để giải thích phải truy lại khái niệm vmlinux và module, không chỉ nhớ đáp án. Build identity khác; compiler/config có thể đổi code.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Tên và offset đủ.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test wrong build, hash và build ID.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test wrong build, hash và build ID.

## 18. Tình huống 6: Module frame raw address

### Prediction

Giả sử chỉ có điều kiện này: Module frame raw address. Kết quả dự kiến: Cần module identity/mapping. Để giải thích phải truy lại khái niệm KASLR và normalization, không chỉ nhớ đáp án. Core vmlinux không chứa tất cả loaded module locations.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Dùng vmlinux raw addr2line là đủ.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So module .ko, relocation và source decode.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So module .ko, relocation và source decode.

## 19. Tình huống 7: Log có taint flag

### Prediction

Giả sử chỉ có điều kiện này: Log có taint flag. Kết quả dự kiến: Đọc flag theo version và tìm first event. Để giải thích phải truy lại khái niệm Taint và log provenance, không chỉ nhớ đáp án. Taint phản ánh điều kiện, không tự chỉ nguyên nhân.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Taint là RCA hoàn chỉnh.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Correlate timestamp, log trước đó, exact docs.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Correlate timestamp, log trước đó, exact docs.

## 20. Tình huống 8: Host fixture map 2 frame pass

### Prediction

Giả sử chỉ có điều kiện này: Host fixture map 2 frame pass. Kết quả dự kiến: Chỉ chứng minh matcher. Để giải thích phải truy lại khái niệm Crash capture và RCA, không chỉ nhớ đáp án. Không có Oops thật, no crash and no kernel symbols.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Có thể release fix kernel ngay.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Đọc existing guest trace và exact build nếu có; ghi pending.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Đọc existing guest trace và exact build nếu có; ghi pending.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
/* Synthetic symbol fixture; no kernel crash or live address lookup. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

struct symbol { const char *build,*name; uint64_t size; };
static bool match(const struct symbol *s,const char *build,const char *name,
                  uint64_t off,uint64_t reported_size)
{
    return !strcmp(s->build,build) && !strcmp(s->name,name) &&
           s->size==reported_size && off<s->size;
}
int main(void)
{
    const struct symbol a={"fixture-A","reader",0x80};
    const struct symbol b={"fixture-A","worker",0x120};
    assert(match(&a,"fixture-A","reader",0x20,0x80));
    assert(match(&b,"fixture-A","worker",0x40,0x120));
    assert(!match(&a,"fixture-B","reader",0x20,0x80));
    assert(!match(&a,"fixture-A","reader",0x80,0x80));
    assert(!match(&a,"fixture-A","reader",0x20,0x90));
    puts("PASS: 2 frames mapped to synthetic identities; wrong build rejected");
}
```

### symbols.c


```c
/* Userspace, debug symbol inspection only. */
#include <stdio.h>
static int worker(int n) { return n + 1; }
int main(void) { printf("%d\n", worker(41)); return 0; }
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
.PHONY: symbols-check
symbols: symbols.c
	$(CC) -std=c11 -O0 -g -Wall -Wextra -Werror $< -o $@
symbols-check: symbols
	./symbols
	nm -n symbols | grep ' worker$$'
```





```bash
cd labs/t37
make check
```

Kết quả theo oracle: PASS: 2 frames mapped to synthetic identities; wrong build rejected. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

match so build, symbol name, reported size và offset range. main có hai positive frames, three negatives. symbols.c là program host nhỏ có worker(), build -O0 -g; nm liệt kê symbol với địa chỉ liên kết, không phải kernel runtime. Dùng readelf -n symbols và addr2line -e symbols trên address nm cung cấp trong bản đúng. Không suy line từ fixture offset vì không có DWARF. Nếu binary PIE, địa chỉ nm là link-time symbol value; raw runtime need relocation. Không dereference address hoặc gây crash.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Bỏ build comparison trong copy: fixture-B phải làm assertion thất bại. Khôi phục và test offset end-exclusive.



```flow
Contract | Mức độ và hậu quả khác nhau; không phải mọi trace đều panic.
Implementation | Stack unwind cho biết các frame có thể lần theo, không phải complete history.
State | Offset trong symbol khác địa chỉ absolute và source line.
Verification | Runtime absolute address có thể được relocate.
Regression | Negative test trong bản copy, chạy lại oracle độc lập
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| WARN trace nhưng guest tiếp tục | Điều tra invariant, không coi hệ healthy | Xem first warning, config và tiếp theo có corruption không. |
| Fault address 0, PC reader+0x20 | Cần instruction/register evidence | Disassemble exact artifact, kiểm access type và caller. |
| reader+0x20/0x80 build A | Range hợp lệ theo fixture | Match build, inspect DWARF nếu artifact thật. |
| reader+0x80/0x80 | Reject | Assert boundary. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Trong bản copy labs/t37 chạy make check rồi make symbols-check. Dùng readelf -n symbols, nm -n symbols, objdump -d symbols; lấy symbol worker từ nm, chạy addr2line -f -e symbols với link-time address đã quan sát. Đọc Linux v6.12 bug-hunting và scripts/decode_stacktrace.sh. Nếu có guest safe existing trace, giữ exact unstripped vmlinux/module, boot log, taint và build manifest, decode offline theo script help. Không cố tạo Oops/panic trên host; guest trace optional, không bịa.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Lưu log boot và ghi build ID của vmlinux. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Đọc trace mẫu, đánh dấu PC, offset, caller, task và taint. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Tự chọn symbol trong module lab để đối chiếu object chưa strip. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Tạo trace stack có kiểm soát bằng dump_stack một lần trong guest. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Đổi file symbols trong thư mục phân tích, chứng minh kết quả sai. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Tóm tắt bằng tiếng Anh trong 90 giây. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: Host fixture map 2 frame pass. Một đồng nghiệp đưa ra lời giải nhanh: Có thể release fix kernel ngay.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Không có Oops thật, no crash and no kernel symbols.



```flow
Symptom | Host fixture map 2 frame pass
Hypothesis | Có thể release fix kernel ngay.
Contract | Chỉ chứng minh matcher
Discriminator | Đọc existing guest trace và exact build nếu có; ghi pending.
Regression | Bỏ build comparison trong copy: fixture-B phải làm assertion thất bại. Khôi phục và test offset end-exclusive.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Chọn hai symbols thật của program host, ghi artifact hash, address/offset và source; dùng một build khác để chứng minh vì sao mismatch không được chấp nhận.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Oops luôn có thể bỏ qua nếu hệ vẫn chạy. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Đọc bug-hunting và kernel params, ghi first fault và config.. Sau đó review thêm giả định cuối chương: Có dòng Call Trace nghĩa đã đủ dữ liệu và RCA chắc chắn. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích Oops, WARN, panic bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Oops là báo lỗi nghiêm trọng khi kernel gặp exception hoặc bug; kernel có thể tiếp tục tùy context/policy nhưng state không còn đáng tin. WARN ghi cảnh báo và trace tùy implementation, panic dừng kernel theo policy. panic_on_oops/panic_on_warn có thể thay đổi behavior.
2. Giải thích PC, LR và register bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: ARM/AArch64 có PC, LR hoặc ELR và exception registers tùy log/context. x86 có IP và regs riêng. Fault address khác PC: instruction fault ở một location, access vào address khác. Stack pointer và task giúp xác định context.
3. Giải thích Call trace bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Compiler optimization/inlining, frame pointers, unwinder và stack corruption ảnh hưởng trace. Return address thường gần caller sau call; symbol offset giúp tìm source range. Interrupt context có thể xen vào. Một frame có dấu không chắc chắn cần giữ thông tin.
4. Giải thích Symbol + offset bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: symbol+offset/size thường biểu thị offset byte từ start symbol và kích thước symbol được báo. Cần offset<size và matching identity; source mapping qua DWARF có thể ra nhiều inline frames. Một offset hợp lệ chưa chứng minh build đúng.
5. Giải thích vmlinux và module bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: vmlinux ELF chứa symbols/DWARF nếu config phù hợp; compressed boot Image không thay thế. Module .ko có relocation/load address khác kernel core. Build ID, commit/config/toolchain giúp identity. Stripped image thiếu debug info có thể chỉ map symbol, không file/line.
6. Giải thích KASLR và normalization bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: KASLR thay location giữa boots. Symbol+offset đã normalized có thể hữu ích; raw address phải được translate đúng với build, module load mapping và architecture. Không lấy offset KASLR đoán từ blog hoặc cố leak address. Source decode_stacktrace có yêu cầu artifact và logs.
7. Giải thích Taint và log provenance bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Kernel taint có thể báo proprietary module, forced load, prior WARN, out-of-tree, v.v.; xem table version. Một taint bit có thể giữ tới reboot dù module unload. Log timestamp, boot ID và config cần lưu raw trước lọc.
8. Giải thích Crash capture và RCA bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: pstore có backend/config tùy nền tảng lưu một phần log qua reboot; kdump cần crashkernel/memory reservation và setup riêng. Không bảo đảm đầy đủ mọi stack. Chọn safe existing trace; giữ raw, redacted copy và build artifacts.

### Checklist kiến thức

- Kernel Oops, panic, WARN and taint meanings
- Call trace, registers, stack and architecture
- Symbol + offset, vmlinux, modules and exact build
- KASLR, addr2line/decode_stacktrace and symbol mismatch
- Log collection, pstore and crash capture limits
- Read existing safe trace, identify cause hypothesis and test

### Tóm tắt

Oops, WARN, panic: Mức độ và hậu quả khác nhau; không phải mọi trace đều panic.; PC, LR và register: PC là vị trí thực thi, register dump phản ánh machine state.; Call trace: Stack unwind cho biết các frame có thể lần theo, không phải complete history.; Symbol + offset: Offset trong symbol khác địa chỉ absolute và source line.; vmlinux và module: Debug cần exact unstripped artifact tương ứng.; KASLR và normalization: Runtime absolute address có thể được relocate.; Taint và log provenance: Taint flag là context chẩn đoán, không trực tiếp là nguyên nhân.; Crash capture và RCA: Capture bị mất hoặc symbol mismatch tạo kết luận giả..

Bước tiếp theo: IRQ và deferred work. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
