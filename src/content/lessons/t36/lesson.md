## 1. Bài toán kỹ thuật và đích đến

T35 tạo sample nhiệt độ có valid và timestamp, T30 tạo hợp đồng PWM. T36 gom hai cạnh thành P4: thiết bị giám sát trạng thái. Mục tiêu là thiết kế rõ ràng hơn một vòng while đọc file rồi ghi PWM. Fixture có STARTUP, NORMAL, HOT, STALE, FAULT, ngưỡng 60°C vào HOT và 55°C thoát HOT; freshness 500 ms; duty logical 0/20/60/5/0%. Đây là yêu cầu bài học, không phải mức an toàn của actuator hoặc thiết bị thật. Không điều khiển heater/motor. Tách sensor adapter, policy thuần, output backend và service orchestration; một fault output có thể tạo UNKNOWN như T30. Model T36 kiểm policy không chạy PWM thật.

Đầu ra của tuần: Ma trận 6 chuyển trạng thái, 3 lần restart, 30 phút soak và capture có nhãn SIM hoặc HW. Mục tiêu: Kết nối cảm biến với báo trạng thái, tái lập từ boot lạnh. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: Khi nào mẫu cũ phải bị đánh dấu vô hiệu? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Phần model dùng giá trị tự tạo để luyện cách suy luận, không phải log, số đo hoặc driver thật.

### Hợp đồng đầu ra

- P4 sensor input and PWM/GPIO output integration
- Sample interval, conversion, units and threshold/hysteresis
- Service configuration, startup/shutdown and watchdog policy
- Fault handling, unavailable sensor and safe output
- Bring-up from cold boot, serial log and reproducible simulation
- Acceptance tests, power-cycle/restart and release notes

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ P4 architecture tới Release gate, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
P4 architecture | Tách input, policy, output và observability thành contract riêng.
Hysteresis | Hai ngưỡng tránh chatter quanh một threshold.
Freshness và sample interval | Không có sample mới phải phát hiện bằng thời gian.
Fault latch | Lỗi cần trạng thái lưu giữ đến explicit recovery.
Output mapping | Mode logical ánh xạ sang yêu cầu duty có giới hạn.
Service lifecycle | PID1/init quản lý daemon, startup/shutdown có thứ tự.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| P4 architecture | Tách input, policy, output và observability thành contract riêng. | Vẽ flow, kiểm data ownership và tách host model từ guest adapter. |
| Hysteresis | Hai ngưỡng tránh chatter quanh một threshold. | Test chuỗi, exact boundaries và previous state. |
| Freshness và sample interval | Không có sample mới phải phát hiện bằng thời gian. | Time boundary test và log time acceptance. |
| Fault latch | Lỗi cần trạng thái lưu giữ đến explicit recovery. | Test sequence và original error, không claim physical safe từ duty. |
| Output mapping | Mode logical ánh xạ sang yêu cầu duty có giới hạn. | Tách requested/apply/physical đo; review T30 fallback. |
| Service lifecycle | PID1/init quản lý daemon, startup/shutdown có thứ tự. | Service logs, readiness, restart count và resource closure. |
| Soak và restart | Acceptance gồm thời gian và lỗi, không chỉ happy path. | Ghi SIM/HW, actual timestamps và known-good hash. |
| Release gate | Kết quả acceptance phải nối yêu cầu với evidence và rollback. | Review acceptance matrix, boot log và measurement nếu có. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. P4 architecture

### Hiểu từ trực quan

Tách input, policy, output và observability thành contract riêng.

Adapter T35 lấy valid sample milli°C với monotonic timestamp; policy quyết định mode; output backend T30 nhận duty cap và apply; log chứa sequence/time/state/result. Không bind lỗi input vào logic sysfs cụ thể. Dependency injection cho phép test policy trước device.

### Ví dụ và cơ chế thực thi

Fixture nhận event có valid/temp/now; nếu không có event, age tăng nhưng không update timestamp. Service thật có error path riêng.

### Ngộ nhận cần bác bỏ

Ghép mọi thứ trong một loop không cần interface.

### Dấu vết cần kiểm

Vẽ flow, kiểm data ownership và tách host model từ guest adapter.

## 4. Hysteresis

### Hiểu từ trực quan

Hai ngưỡng tránh chatter quanh một threshold.

Khi chưa hot, temp≥60000 m°C chuyển HOT. Khi hot, temp≤55000 thoát; khoảng giữa giữ state cũ. Không dùng một if duy nhất khiến output nhảy mỗi nhiễu nhỏ. Hysteresis khác debounce time.

### Ví dụ và cơ chế thực thi

59000 NORMAL, 60000 HOT, 57000 vẫn HOT, 55000 NORMAL. Cùng 57000 có thể khác mode tùy history.

### Ngộ nhận cần bác bỏ

57000 luôn NORMAL vì dưới60000.

### Dấu vết cần kiểm

Test chuỗi, exact boundaries và previous state.

## 5. Freshness và sample interval

### Hiểu từ trực quan

Không có sample mới phải phát hiện bằng thời gian.

Monotonic clock phù hợp elapsed time; age>=500 ms là STALE khi không latch. Sample interval giả định phải thấp hơn budget stale, scheduler delay và bus latency ảnh hưởng. Không update when khi poll không có mẫu mới.

### Ví dụ và cơ chế thực thi

Last valid t4, now504 no event age500→STALE. Không lấy wall clock timezone làm căn cứ elapsed.

### Ngộ nhận cần bác bỏ

Read loop chạy thì sensor luôn fresh.

### Dấu vết cần kiểm

Time boundary test và log time acceptance.

## 6. Fault latch

### Hiểu từ trực quan

Lỗi cần trạng thái lưu giữ đến explicit recovery.

Invalid event hoặc time regression latch FAULT. Fresh valid sample sau fault không tự clear; explicit reset cùng valid sample mới clear. Policy phải xác định fault precedence hơn stale/hot, và backend failure riêng.

### Ví dụ và cơ chế thực thi

t505 invalid→FAULT, t506 valid reset false vẫn FAULT, t507 valid reset true→NORMAL.

### Ngộ nhận cần bác bỏ

Mẫu tốt tiếp theo luôn tự recover.

### Dấu vết cần kiểm

Test sequence và original error, không claim physical safe từ duty.

## 7. Output mapping

### Hiểu từ trực quan

Mode logical ánh xạ sang yêu cầu duty có giới hạn.

Mode enum cố định: STARTUP0 NORMAL20 HOT60 STALE5 FAULT0. T30 cap 60%, fixed period1ms, polarity tùy config; disable/zero duty không bảo đảm mức điện an toàn với mọi provider. Consumer không tự ghi register.

### Ví dụ và cơ chế thực thi

HOT60% của 1ms =600000ns; FAULT0 là request. Backend apply lỗi phải ghi UNKNOWN khi fallback fail.

### Ngộ nhận cần bác bỏ

0% duty đồng nghĩa actuator điện an toàn tuyệt đối.

### Dấu vết cần kiểm

Tách requested/apply/physical đo; review T30 fallback.

## 8. Service lifecycle

### Hiểu từ trực quan

PID1/init quản lý daemon, startup/shutdown có thứ tự.

Daemon validate config, discover sensor/output, initialize state STARTUP, poll with bounded interval, log valid/invalid. Shutdown dừng producer, release backend và xác minh theo contract; system watchdog nếu có policy thiết kế độc lập. Không lạm dụng restart để che lỗi.

### Ví dụ và cơ chế thực thi

Init script của image lab hoặc systemd unit phù hợp rootfs; log readiness sau setup hoàn tất, không chỉ process spawn.

### Ngộ nhận cần bác bỏ

Process started nghĩa P4 ready.

### Dấu vết cần kiểm

Service logs, readiness, restart count và resource closure.

## 9. Soak và restart

### Hiểu từ trực quan

Acceptance gồm thời gian và lỗi, không chỉ happy path.

Cần test thay đổi sample, stale, fault/recovery, 3 restart độc lập và soak 30 phút trên guest/HW nếu có. Synthetic model có thể chạy nhanh nhiều sequence nhưng không chứng minh 30 phút wall time. Measure loss, latency, CPU/memory nếu yêu cầu.

### Ví dụ và cơ chế thực thi

main lặp ba state mới, kiểm mỗi transition. Đây là restart mô hình, không power cycle.

### Ngộ nhận cần bác bỏ

Loop model 3 lần chứng minh cold boot vật lý.

### Dấu vết cần kiểm

Ghi SIM/HW, actual timestamps và known-good hash.

## 10. Release gate

### Hiểu từ trực quan

Kết quả acceptance phải nối yêu cầu với evidence và rollback.

Config version, artifact identity, thresholds, sample age, output mapping và failure behavior cần manifest; rootfs service dependencies từ T32, hardware measurement riêng. Không release nếu chưa có required safety evidence.

### Ví dụ và cơ chế thực thi

Tạo bảng six transitions, test reset, invalid, stale; ghi pending 30min soak và board.

### Ngộ nhận cần bác bỏ

Model PASS đủ để release thiết bị.

### Dấu vết cần kiểm

Review acceptance matrix, boot log và measurement nếu có.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Hysteresis band :: 60000 − 55000 = 5000 :: m°C, tức 5°C
Age stale :: 504 − 4 = 500 :: ms
```

```formula
HOT duty :: 1000000 × 0.60 = 600000 :: ns request
NORMAL duty :: 1000000 × 0.20 = 200000 :: ns request
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| Startup chưa có sample | STARTUP duty0 | Mặc định NORMAL. |
| Sample59000 rồi60000 | NORMAL rồi HOT | 60000 vẫn NORMAL. |
| HOT, sample57000 | Vẫn HOT | Downward crossing dưới60000 thoát ngay. |
| HOT, sample55000 | NORMAL | Phải thấp hơn55000 mới thoát. |
| Last valid t4, now504 | STALE | Dùng timestamp hiện tại để reset age. |
| Invalid event rồi fresh | FAULT đến explicit reset | Sample valid sau lỗi tự clear. |
| HOT duty60%, period1ms | Request600000ns | Đã đo waveform an toàn. |
| Ba restart mô hình PASS | Chỉ chứng minh FSM deterministic | P4 board đã sẵn sàng production. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: Startup chưa có sample

### Prediction

Giả sử chỉ có điều kiện này: Startup chưa có sample. Kết quả dự kiến: STARTUP duty0. Để giải thích phải truy lại khái niệm P4 architecture, không chỉ nhớ đáp án. have=false; chưa đủ dữ liệu khỏe.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Mặc định NORMAL.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test zero state và no event.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test zero state và no event.

## 14. Tình huống 2: Sample59000 rồi60000

### Prediction

Giả sử chỉ có điều kiện này: Sample59000 rồi60000. Kết quả dự kiến: NORMAL rồi HOT. Để giải thích phải truy lại khái niệm Hysteresis, không chỉ nhớ đáp án. Enter threshold inclusive60000.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: 60000 vẫn NORMAL.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Trace update at consecutive times.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Trace update at consecutive times.

## 15. Tình huống 3: HOT, sample57000

### Prediction

Giả sử chỉ có điều kiện này: HOT, sample57000. Kết quả dự kiến: Vẫn HOT. Để giải thích phải truy lại khái niệm Freshness và sample interval, không chỉ nhớ đáp án. Hysteresis giữ state giữa ngưỡng.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Downward crossing dưới60000 thoát ngay.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test same temp sau hot/nonhot.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test same temp sau hot/nonhot.

## 16. Tình huống 4: HOT, sample55000

### Prediction

Giả sử chỉ có điều kiện này: HOT, sample55000. Kết quả dự kiến: NORMAL. Để giải thích phải truy lại khái niệm Fault latch, không chỉ nhớ đáp án. Leave threshold inclusive55000.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Phải thấp hơn55000 mới thoát.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Boundary assertion.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Boundary assertion.

## 17. Tình huống 5: Last valid t4, now504

### Prediction

Giả sử chỉ có điều kiện này: Last valid t4, now504. Kết quả dự kiến: STALE. Để giải thích phải truy lại khái niệm Output mapping, không chỉ nhớ đáp án. Age500, no event, latch false.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Dùng timestamp hiện tại để reset age.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test t503/t504 và missing input.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test t503/t504 và missing input.

## 18. Tình huống 6: Invalid event rồi fresh

### Prediction

Giả sử chỉ có điều kiện này: Invalid event rồi fresh. Kết quả dự kiến: FAULT đến explicit reset. Để giải thích phải truy lại khái niệm Service lifecycle, không chỉ nhớ đáp án. Fault latch được giữ.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Sample valid sau lỗi tự clear.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test t505,506,507.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test t505,506,507.

## 19. Tình huống 7: HOT duty60%, period1ms

### Prediction

Giả sử chỉ có điều kiện này: HOT duty60%, period1ms. Kết quả dự kiến: Request600000ns. Để giải thích phải truy lại khái niệm Soak và restart, không chỉ nhớ đáp án. Mapping logical, backend/physical riêng.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Đã đo waveform an toàn.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So policy output, T30 apply result, instrument nếu có.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So policy output, T30 apply result, instrument nếu có.

## 20. Tình huống 8: Ba restart mô hình PASS

### Prediction

Giả sử chỉ có điều kiện này: Ba restart mô hình PASS. Kết quả dự kiến: Chỉ chứng minh FSM deterministic. Để giải thích phải truy lại khái niệm Release gate, không chỉ nhớ đáp án. Không có guest service/cold boot/soak thực.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: P4 board đã sẵn sàng production.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Tách model, guest restart, cold cycle và 30min soak.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Tách model, guest restart, cold cycle và 30min soak.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
/* P4 policy; simulator only. Time in ms, temperature in millidegree C. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

enum mode { STARTUP, NORMAL, HOT, STALE, FAULT };
struct state { bool have, hot, latched; uint64_t when; };
static enum mode update(struct state *s, uint64_t now, bool event,
                        bool valid, int temp, bool reset)
{
    if (event) {
        if (!valid || (s->have && now < s->when)) s->latched=true;
        else {
            s->have=true; s->when=now;
            if (temp >= 60000) s->hot=true;
            else if (temp <= 55000) s->hot=false;
            if (reset) s->latched=false;
        }
    }
    if (s->latched) return FAULT;
    if (!s->have) return STARTUP;
    if (now < s->when) { s->latched=true; return FAULT; }
    if (now-s->when >= 500) return STALE;
    return s->hot ? HOT : NORMAL;
}
static unsigned duty(enum mode m)
{
    static const unsigned vals[]={0,20,60,5,0};
    return vals[m];
}
int main(void)
{
    for (int i=0;i<3;++i) {
        struct state s={0};
        assert(update(&s,0,false,false,0,false)==STARTUP);
        assert(update(&s,1,true,true,59000,false)==NORMAL);
        assert(update(&s,2,true,true,60000,false)==HOT);
        assert(update(&s,3,true,true,57000,false)==HOT);
        assert(update(&s,4,true,true,55000,false)==NORMAL);
        assert(update(&s,504,false,false,0,false)==STALE);
        assert(update(&s,505,true,false,0,false)==FAULT);
        assert(update(&s,506,true,true,50000,false)==FAULT);
        assert(update(&s,507,true,true,50000,true)==NORMAL);
        assert(duty(HOT)==60 && duty(FAULT)==0 && duty(STALE)==5);
    }
    puts("PASS: hysteresis, freshness, latch, explicit recovery, three restarts");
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
cd labs/t36
make check
```

Kết quả theo oracle: PASS: hysteresis, freshness, latch, explicit recovery, three restarts. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

update chỉ thay have/when/hot khi valid event; invalid hoặc regression latch. reset chỉ có hiệu lực trong nhánh valid event. Sau đó precedence FAULT, STARTUP, stale, rồi hot/normal. duty dùng table indexed bởi enum do update tạo, không nhận giá trị ngoài miền từ user. main chạy ba state mới, kiểm thresholds và fault latch. Model chưa tích hợp T35 adapter hay T30 real backend; integration contract và smoke test là công việc guest cần thực hiện, không claim đã chạy. Có thể thêm adapter mock để inject EIO và xác nhận UNKNOWN theo T30.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Đổi leave threshold thành 60000 trong copy: HOT 57000 phải thất bại; đổi reset thành auto-clear, case t506 phải bắt lỗi.



```flow
Contract | Tách input, policy, output và observability thành contract riêng.
Implementation | Không có sample mới phải phát hiện bằng thời gian.
State | Lỗi cần trạng thái lưu giữ đến explicit recovery.
Verification | PID1/init quản lý daemon, startup/shutdown có thứ tự.
Regression | Negative test trong bản copy, chạy lại oracle độc lập
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| Startup chưa có sample | STARTUP duty0 | Test zero state và no event. |
| Sample59000 rồi60000 | NORMAL rồi HOT | Trace update at consecutive times. |
| HOT, sample57000 | Vẫn HOT | Test same temp sau hot/nonhot. |
| HOT, sample55000 | NORMAL | Boundary assertion. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Lập service config của guest P4, dùng input T35 và output T30 qua adapter abstraction. Review init system của rootfs đúng artifact; ghi startup readiness sau valid initialization, không chỉnh production service. Chạy guest riêng nếu có, lấy log 3 lần restart và 30 phút soak, ghi monotonic times, loss/error count. Thử simulated sensor unavailable rồi recovered, explicit reset theo contract. Không ngắt nguồn thật hoặc điều khiển actuator. Nếu chưa có guest, chạy deterministic host model ba lần và lập acceptance matrix với pending rõ.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Chốt ngưỡng, hysteresis và thời gian stale. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Viết state machine thuần, tạo oracle theo chuỗi nhiệt độ. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Ghép adapter T35 với output T30, theo dõi qua log. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Đóng gói service, khởi động qua script init của image lab. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Làm mất nguồn dữ liệu mô phỏng rồi phục hồi. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Thi tháng 9 và tag P4. Demo lần boot sạch. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: Ba restart mô hình PASS. Một đồng nghiệp đưa ra lời giải nhanh: P4 board đã sẵn sàng production.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Không có guest service/cold boot/soak thực.



```flow
Symptom | Ba restart mô hình PASS
Hypothesis | P4 board đã sẵn sàng production.
Contract | Chỉ chứng minh FSM deterministic
Discriminator | Tách model, guest restart, cold cycle và 30min soak.
Regression | Đổi leave threshold thành 60000 trong copy: HOT 57000 phải thất bại; đổi reset thành auto-clear, case t506 phải bắt lỗi.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Viết oracle độc lập 10 chuỗi, kiểm 499/500ms, regression clock, invalid events, reset và backend EIO; lập bảng release/rollback cho P4.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Ghép mọi thứ trong một loop không cần interface. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Vẽ flow, kiểm data ownership và tách host model từ guest adapter.. Sau đó review thêm giả định cuối chương: Model PASS đủ để release thiết bị. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích P4 architecture bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Adapter T35 lấy valid sample milli°C với monotonic timestamp; policy quyết định mode; output backend T30 nhận duty cap và apply; log chứa sequence/time/state/result. Không bind lỗi input vào logic sysfs cụ thể. Dependency injection cho phép test policy trước device.
2. Giải thích Hysteresis bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Khi chưa hot, temp≥60000 m°C chuyển HOT. Khi hot, temp≤55000 thoát; khoảng giữa giữ state cũ. Không dùng một if duy nhất khiến output nhảy mỗi nhiễu nhỏ. Hysteresis khác debounce time.
3. Giải thích Freshness và sample interval bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Monotonic clock phù hợp elapsed time; age>=500 ms là STALE khi không latch. Sample interval giả định phải thấp hơn budget stale, scheduler delay và bus latency ảnh hưởng. Không update when khi poll không có mẫu mới.
4. Giải thích Fault latch bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Invalid event hoặc time regression latch FAULT. Fresh valid sample sau fault không tự clear; explicit reset cùng valid sample mới clear. Policy phải xác định fault precedence hơn stale/hot, và backend failure riêng.
5. Giải thích Output mapping bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Mode enum cố định: STARTUP0 NORMAL20 HOT60 STALE5 FAULT0. T30 cap 60%, fixed period1ms, polarity tùy config; disable/zero duty không bảo đảm mức điện an toàn với mọi provider. Consumer không tự ghi register.
6. Giải thích Service lifecycle bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Daemon validate config, discover sensor/output, initialize state STARTUP, poll with bounded interval, log valid/invalid. Shutdown dừng producer, release backend và xác minh theo contract; system watchdog nếu có policy thiết kế độc lập. Không lạm dụng restart để che lỗi.
7. Giải thích Soak và restart bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Cần test thay đổi sample, stale, fault/recovery, 3 restart độc lập và soak 30 phút trên guest/HW nếu có. Synthetic model có thể chạy nhanh nhiều sequence nhưng không chứng minh 30 phút wall time. Measure loss, latency, CPU/memory nếu yêu cầu.
8. Giải thích Release gate bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Config version, artifact identity, thresholds, sample age, output mapping và failure behavior cần manifest; rootfs service dependencies từ T32, hardware measurement riêng. Không release nếu chưa có required safety evidence.

### Checklist kiến thức

- P4 sensor input and PWM/GPIO output integration
- Sample interval, conversion, units and threshold/hysteresis
- Service configuration, startup/shutdown and watchdog policy
- Fault handling, unavailable sensor and safe output
- Bring-up from cold boot, serial log and reproducible simulation
- Acceptance tests, power-cycle/restart and release notes

### Tóm tắt

P4 architecture: Tách input, policy, output và observability thành contract riêng.; Hysteresis: Hai ngưỡng tránh chatter quanh một threshold.; Freshness và sample interval: Không có sample mới phải phát hiện bằng thời gian.; Fault latch: Lỗi cần trạng thái lưu giữ đến explicit recovery.; Output mapping: Mode logical ánh xạ sang yêu cầu duty có giới hạn.; Service lifecycle: PID1/init quản lý daemon, startup/shutdown có thứ tự.; Soak và restart: Acceptance gồm thời gian và lỗi, không chỉ happy path.; Release gate: Kết quả acceptance phải nối yêu cầu với evidence và rollback..

Bước tiếp theo: Đọc Oops và symbol. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
