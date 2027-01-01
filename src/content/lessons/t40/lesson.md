## 1. Bài toán kỹ thuật và đích đến

T40 hoàn thiện kỹ năng đo hiệu năng. Kỹ sư không nên nói “driver chậm” chỉ vì một lần app đợi lâu. End-to-end latency là hiệu giữa hai điểm đo cùng clock domain, với sequence identity, sample size, loss và measurement overhead. Chương này có synthetic 1000 samples baseline và loaded, tính nearest-rank p50/p99/max; chúng là fixture, không phải benchmark. Phân biệt scheduler, IRQ, bus, queue và app, đọc ftrace/trace-cmd/perf trong guest riêng nếu có. Mục tiêu RCA có phản chứng và regression budget, không tối ưu dựa vào một trung bình.

Đầu ra của tuần: Hai phân phối cùng đơn vị, số mẫu/loss, một giả thuyết bị bác và 1 bước tiếp theo. Mục tiêu: Xác định trễ do scheduler, bus hay logic ứng dụng. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: p99 đẹp có đảm bảo deadline cứng không? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Phần model dùng giá trị tự tạo để luyện cách suy luận, không phải log, số đo hoặc driver thật.

### Hợp đồng đầu ra

- Monotonic clocks, timestamp units and end-to-end latency
- Scheduler, preemption, IRQ, bus and queue backpressure
- ftrace/trace-cmd, perf and userspace logging
- Percentile latency, throughput, jitter and measurement overhead
- Correlation by sequence ID, hypothesis and controlled experiment
- System RCA with limitations, baseline and regression budget

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ Monotonic clock tới Regression budget, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
Monotonic clock | Đo elapsed time bằng nguồn clock phù hợp, không phụ thuộc wall-clock adjustment.
End-to-end latency | Define start/end cùng hợp đồng và sequence.
Scheduler/preemption | Tác vụ runnable không đồng nghĩa đang chạy.
Queue và backpressure | Producer nhanh hơn consumer có thể làm queue đầy hoặc tăng delay.
Percentile và nearest rank | Percentile nói về phân phối, không phải trung bình.
Jitter và measurement overhead | Độ biến thiên và tác động quan sát cần báo rõ.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| Monotonic clock | Đo elapsed time bằng nguồn clock phù hợp, không phụ thuộc wall-clock adjustment. | Ghi clock_gettime clock ID, unit, resolution và pair identity. |
| End-to-end latency | Define start/end cùng hợp đồng và sequence. | Trace markers và sequence, tách waiting/service time, report loss. |
| Scheduler/preemption | Tác vụ runnable không đồng nghĩa đang chạy. | Correlate sched_wakeup/sched_switch, bus timing và code markers. |
| Queue và backpressure | Producer nhanh hơn consumer có thể làm queue đầy hoặc tăng delay. | Ghi produced, completed, dropped/gaps, queue depth, endpoints. |
| Percentile và nearest rank | Percentile nói về phân phối, không phải trung bình. | Tính tay index990, test sorted vectors. |
| Jitter và measurement overhead | Độ biến thiên và tác động quan sát cần báo rõ. | A/B logging, counts, trace buffer loss, CPU usage. |
| ftrace và perf | Trace và profiling cho evidence khác nhau. | Read trace docs, config, trace_clock và loss; map sequence IDs. |
| Regression budget | Đặt ngưỡng trước khi đo và có phản chứng. | Ghi distributions, repeated trials, effect size, uncertainty và next test. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. Monotonic clock

### Hiểu từ trực quan

Đo elapsed time bằng nguồn clock phù hợp, không phụ thuộc wall-clock adjustment.

CLOCK_MONOTONIC không nhảy vì chỉnh realtime, nhưng có semantics về suspend; CLOCK_BOOTTIME bao gồm suspend, MONOTONIC_RAW có mục đích khác. Cùng log cần thống nhất clock/domain, đơn vị ns/us/ms, conversion đủ rộng.

### Ví dụ và cơ chế thực thi

t0=1000000ns, t1=1025000ns =>25000ns=25us. So wall time cùng sequence không đủ nếu clock khác.

### Ngộ nhận cần bác bỏ

Dùng time-of-day để đo microseconds chính xác tuyệt đối.

### Dấu vết cần kiểm

Ghi clock_gettime clock ID, unit, resolution và pair identity.

## 4. End-to-end latency

### Hiểu từ trực quan

Define start/end cùng hợp đồng và sequence.

IRQ arrival, handler start, queue enqueue, worker start, completion, userspace read và action có latency components. Không cộng hai interval overlap như độc lập. Throughput là rate, latency là delay; queue có thể giữ throughput nhưng tăng tail.

### Ví dụ và cơ chế thực thi

Đo cùng seq từ sample ready đến output accepted, không từ arbitrary printf tới printf.

### Ngộ nhận cần bác bỏ

Throughput cao nghĩa latency thấp.

### Dấu vết cần kiểm

Trace markers và sequence, tách waiting/service time, report loss.

## 5. Scheduler/preemption

### Hiểu từ trực quan

Tác vụ runnable không đồng nghĩa đang chạy.

Wakeup-to-run phụ thuộc priority, runnable queue, CPU affinity, preemption, IRQ/softirq và scheduler. I/O block có thời gian chờ khác; bus arbitration/clock ảnh hưởng peripheral. Không chỉnh priority mù vì có thể starvation/inversion.

### Ví dụ và cơ chế thực thi

Worker wake t0 nhưng sched_switch tới worker t1, t1−t0 là delay trong observation scope.

### Ngộ nhận cần bác bỏ

Worker chậm luôn do CPU computation.

### Dấu vết cần kiểm

Correlate sched_wakeup/sched_switch, bus timing và code markers.

## 6. Queue và backpressure

### Hiểu từ trực quan

Producer nhanh hơn consumer có thể làm queue đầy hoặc tăng delay.

Queue bounded policy phải định nghĩa drop/merge/block, watermarks và ownership. Throughput long-run bị giới hạn bottleneck; occupancy/loss phải đo cùng time window. Không bỏ lost samples khi tính distribution vì selection bias.

### Ví dụ và cơ chế thực thi

1000 accepted, 20 lost ngoài distribution; report denominator và loss. Fixture T40 loss0.

### Ngộ nhận cần bác bỏ

Xóa samples lost rồi báo p99 đẹp là đủ.

### Dấu vết cần kiểm

Ghi produced, completed, dropped/gaps, queue depth, endpoints.

## 7. Percentile và nearest rank

### Hiểu từ trực quan

Percentile nói về phân phối, không phải trung bình.

Sort n samples ascending; nearest-rank percentile p dùng ceil(p*n/100), 1-based. Quy ước khác có interpolation, nên ghi rõ. p99 không có nghĩa guaranteed worst-case; max chỉ max observed.

### Ví dụ và cơ chế thực thi

Baseline 990×10us,10×100us: p99=10; loaded980×20,20×250: p99=250.

### Ngộ nhận cần bác bỏ

p99 baseline bằng max100.

### Dấu vết cần kiểm

Tính tay index990, test sorted vectors.

## 8. Jitter và measurement overhead

### Hiểu từ trực quan

Độ biến thiên và tác động quan sát cần báo rõ.

Instrumentation có thể thay timing, lock, cache, I/O; printf nặng và tracing buffer có thể drop. So baseline tracing disabled/enabled, cùng load và clock. Không coi mọi overhead là constant để trừ bừa. Jitter định nghĩa theo interval deviation hoặc spread tùy mục tiêu.

### Ví dụ và cơ chế thực thi

Nếu logging bật làm latency tăng, test cùng sample rate/hardware và ghi instrumentation mode.

### Ngộ nhận cần bác bỏ

Log nhiều không ảnh hưởng hệ embedded.

### Dấu vết cần kiểm

A/B logging, counts, trace buffer loss, CPU usage.

## 9. ftrace và perf

### Hiểu từ trực quan

Trace và profiling cho evidence khác nhau.

ftrace/tracepoints quan sát kernel events (sched, IRQ, workqueue) qua tracefs với config; trace-cmd thu/đọc trace; perf sampling/counters tùy support/permissions. Chọn event cụ thể, bounded capture, không bật mọi event trên production.

### Ví dụ và cơ chế thực thi

Read-only inventory tracefs và perf list; guest trace theo scheduler/IRQ event filter. Không bịa trace nếu thiếu capability.

### Ngộ nhận cần bác bỏ

perf sample stack là timeline chính xác từng event.

### Dấu vết cần kiểm

Read trace docs, config, trace_clock và loss; map sequence IDs.

## 10. Regression budget

### Hiểu từ trực quan

Đặt ngưỡng trước khi đo và có phản chứng.

Acceptance gồm p50/p99/max, count, loss và load; compare same input, clock, build, warmup, environment, measurement settings. Nếu sample distribution khác, không tuyên bố causal chỉ từ correlation. RCA chọn một hypothesis, controlled experiment và rollback.

### Ví dụ và cơ chế thực thi

Baseline and loaded fixture cho khác tail; chỉ chứng minh code quantile, chưa đo hardware.

### Ngộ nhận cần bác bỏ

Một lần p99 thấp chứng minh fix chắc chắn.

### Dấu vết cần kiểm

Ghi distributions, repeated trials, effect size, uncertainty và next test.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Nearest rank :: floor((99 × 1000 + 99) ÷ 100) = 990 :: integer division trong model cho ceil
Rank p99 :: ceil(0.99 × 1000) = 990 :: one-based
```

```formula
Baseline :: p99 = 10 :: us, rank990
Loaded :: p99 = 250 :: us, rank990
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| t0 1000000ns, t1 1025000ns | 25 us | 25000 us. |
| Sequence mismatch | Không ghép timestamps | Ghép theo thứ tự log bất kể ID. |
| Wakeup tới sched_switch lâu | Scheduler wait hypothesis | CPU compute chậm chắc chắn. |
| 20 samples mất ngoài 1000 | Báo loss cùng phân phối | Bỏ mất rồi chỉ report p99. |
| 990 samples10, 10 samples100 | p99=10, max100 | p99=100 vì tail. |
| Loaded980×20,20×250 | p99=250 | Average là p99. |
| Bật logging làm tail khác | Observer effect cần kiểm | Trừ hằng số tùy ý. |
| Synthetic distribution PASS | Claim algorithm, không benchmark | Scheduler regression đã chứng minh. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: t0 1000000ns, t1 1025000ns

### Prediction

Giả sử chỉ có điều kiện này: t0 1000000ns, t1 1025000ns. Kết quả dự kiến: 25 us. Để giải thích phải truy lại khái niệm Monotonic clock, không chỉ nhớ đáp án. Hiệu 25000 ns, divide1000.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: 25000 us.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Ghi clock/unit, pair seq.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Ghi clock/unit, pair seq.

## 14. Tình huống 2: Sequence mismatch

### Prediction

Giả sử chỉ có điều kiện này: Sequence mismatch. Kết quả dự kiến: Không ghép timestamps. Để giải thích phải truy lại khái niệm End-to-end latency, không chỉ nhớ đáp án. Hai events khác không tạo latency hợp lệ.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Ghép theo thứ tự log bất kể ID.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Check unique seq and loss.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Check unique seq and loss.

## 15. Tình huống 3: Wakeup tới sched_switch lâu

### Prediction

Giả sử chỉ có điều kiện này: Wakeup tới sched_switch lâu. Kết quả dự kiến: Scheduler wait hypothesis. Để giải thích phải truy lại khái niệm Scheduler/preemption, không chỉ nhớ đáp án. Runnable nhưng chưa running; cần same CPU/task context trace.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: CPU compute chậm chắc chắn.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Correlate scheduler event and queue.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Correlate scheduler event and queue.

## 16. Tình huống 4: 20 samples mất ngoài 1000

### Prediction

Giả sử chỉ có điều kiện này: 20 samples mất ngoài 1000. Kết quả dự kiến: Báo loss cùng phân phối. Để giải thích phải truy lại khái niệm Queue và backpressure, không chỉ nhớ đáp án. Missing sample làm selection bias, không coi loss=0.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Bỏ mất rồi chỉ report p99.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Count produced/completed/dropped.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Count produced/completed/dropped.

## 17. Tình huống 5: 990 samples10, 10 samples100

### Prediction

Giả sử chỉ có điều kiện này: 990 samples10, 10 samples100. Kết quả dự kiến: p99=10, max100. Để giải thích phải truy lại khái niệm Percentile và nearest rank, không chỉ nhớ đáp án. Rank990, sorted[989]=10.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: p99=100 vì tail.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Tính nearest rank và verify model.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Tính nearest rank và verify model.

## 18. Tình huống 6: Loaded980×20,20×250

### Prediction

Giả sử chỉ có điều kiện này: Loaded980×20,20×250. Kết quả dự kiến: p99=250. Để giải thích phải truy lại khái niệm Jitter và measurement overhead, không chỉ nhớ đáp án. Rank990 nằm trong tail20.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Average là p99.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So p50/p99/max.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So p50/p99/max.

## 19. Tình huống 7: Bật logging làm tail khác

### Prediction

Giả sử chỉ có điều kiện này: Bật logging làm tail khác. Kết quả dự kiến: Observer effect cần kiểm. Để giải thích phải truy lại khái niệm ftrace và perf, không chỉ nhớ đáp án. Logging có I/O/lock và scheduler overhead.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Trừ hằng số tùy ý.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. A/B same input, loss/counts.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. A/B same input, loss/counts.

## 20. Tình huống 8: Synthetic distribution PASS

### Prediction

Giả sử chỉ có điều kiện này: Synthetic distribution PASS. Kết quả dự kiến: Claim algorithm, không benchmark. Để giải thích phải truy lại khái niệm Regression budget, không chỉ nhớ đáp án. Vectors tự tạo, không clock/hardware thực.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Scheduler regression đã chứng minh.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Đo guest 1000 samples khi có và compare controlled baseline.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Đo guest 1000 samples khi có và compare controlled baseline.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
/* Deterministic latency fixture in microseconds; no benchmark claim. */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

static int cmp(const void *a,const void *b)
{
    uint64_t x=*(const uint64_t *)a,y=*(const uint64_t *)b;
    return (x>y)-(x<y);
}
static uint64_t quantile(uint64_t *sorted,size_t n,unsigned percent)
{
    assert(n>0 && n<=1000 && percent>=1 && percent<=100);
    size_t rank=(n*percent+99)/100;
    return sorted[rank-1];
}
int main(void)
{
    uint64_t base[1000], loaded[1000];
    for(size_t i=0;i<1000;++i) {
        base[i]=i<990 ? 10 : 100;
        loaded[i]=i<980 ? 20 : 250;
    }
    qsort(base,1000,sizeof(*base),cmp);
    qsort(loaded,1000,sizeof(*loaded),cmp);
    assert(quantile(base,1000,50)==10 && quantile(base,1000,99)==10);
    assert(quantile(loaded,1000,50)==20 && quantile(loaded,1000,99)==250);
    assert(base[999]==100 && loaded[999]==250);
    uint64_t example[]={1,2,5,9};
    assert(quantile(example,4,50)==2 && quantile(example,4,99)==9);
    puts("baseline p50=10 p99=10 max=100 us; loaded p50=20 p99=250 max=250 us");
    puts("PASS: nearest-rank on synthetic samples (n=1000 each, loss=0)");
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
cd labs/t40
make check
```

Kết quả theo oracle: baseline p50=10 p99=10 max=100 us; loaded p50=20 p99=250 max=250 us; PASS nearest-rank synthetic. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

cmp dùng comparison thay subtraction để tránh overflow; qsort ascending. quantile nhận n trong 1..1000, percent1..100; (n*percent+99)/100 integer implements ceil; return rank−1. Vectors synthetic baseline và loaded đã thiết kế; example [1,2,5,9] p50=2 p99=9. Không đo thời gian; loss0 theo generation. Nếu dùng data thực, validate clock/domain, monotonic sequence, missing and sample count trước sort, không bỏ outlier trừ policy đã định. Quantile API nonempty arrays và sorted precondition.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Đổi rank thành n*percent/100 hoặc trả sorted[rank] trong copy; thêm n=3/4 boundary để bắt rounding/off-by-one trước khi sửa.



```flow
Contract | Đo elapsed time bằng nguồn clock phù hợp, không phụ thuộc wall-clock adjustment.
Implementation | Tác vụ runnable không đồng nghĩa đang chạy.
State | Producer nhanh hơn consumer có thể làm queue đầy hoặc tăng delay.
Verification | Độ biến thiên và tác động quan sát cần báo rõ.
Regression | Negative test trong bản copy, chạy lại oracle độc lập
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| t0 1000000ns, t1 1025000ns | 25 us | Ghi clock/unit, pair seq. |
| Sequence mismatch | Không ghép timestamps | Check unique seq and loss. |
| Wakeup tới sched_switch lâu | Scheduler wait hypothesis | Correlate scheduler event and queue. |
| 20 samples mất ngoài 1000 | Báo loss cùng phân phối | Count produced/completed/dropped. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Chạy make check. Đọc Linux 6.12 ftrace docs, tracepoint sched_wakeup/sched_switch/irq_handler_entry nếu có; read-only inventory tracefs/config trong guest riêng. Khi có môi trường được phép, thu bounded trace với một workload tự tạo, chọn clock và markers, count loss; chạy baseline 1000 event, bounded load, logging off/on, giữ same build. Không bật tracing toàn hệ production hoặc claim trace đã thu khi thiếu tools. Tính p50/p99/max nearest-rank riêng, lưu CSV sequence/timestamps.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Định nghĩa t0, t1 và nguồn clock dùng chung. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Đo baseline 1.000 event hoặc replay trace có nguồn. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Tạo tải giới hạn, so p50, p99, max và loss. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Tự viết bộ tính percentile và đối chiếu tập nhỏ. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Thử logging tắt/mở, giải thích observer effect. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Thi tháng 10, nộp RCA có phản chứng và cách rollback. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: Synthetic distribution PASS. Một đồng nghiệp đưa ra lời giải nhanh: Scheduler regression đã chứng minh.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Vectors tự tạo, không clock/hardware thực.



```flow
Symptom | Synthetic distribution PASS
Hypothesis | Scheduler regression đã chứng minh.
Contract | Claim algorithm, không benchmark
Discriminator | Đo guest 1000 samples khi có và compare controlled baseline.
Regression | Đổi rank thành n*percent/100 hoặc trả sorted[rank] trong copy; thêm n=3/4 boundary để bắt rounding/off-by-one trước khi sửa.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Tự viết oracle nearest-rank, thử input unsorted, n=1, n=4, tail10 và tail20; thiết kế A/B đo 1000 event, reports loss, overhead và giới hạn.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Dùng time-of-day để đo microseconds chính xác tuyệt đối. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Ghi clock_gettime clock ID, unit, resolution và pair identity.. Sau đó review thêm giả định cuối chương: Một lần p99 thấp chứng minh fix chắc chắn. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích Monotonic clock bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: CLOCK_MONOTONIC không nhảy vì chỉnh realtime, nhưng có semantics về suspend; CLOCK_BOOTTIME bao gồm suspend, MONOTONIC_RAW có mục đích khác. Cùng log cần thống nhất clock/domain, đơn vị ns/us/ms, conversion đủ rộng.
2. Giải thích End-to-end latency bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: IRQ arrival, handler start, queue enqueue, worker start, completion, userspace read và action có latency components. Không cộng hai interval overlap như độc lập. Throughput là rate, latency là delay; queue có thể giữ throughput nhưng tăng tail.
3. Giải thích Scheduler/preemption bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Wakeup-to-run phụ thuộc priority, runnable queue, CPU affinity, preemption, IRQ/softirq và scheduler. I/O block có thời gian chờ khác; bus arbitration/clock ảnh hưởng peripheral. Không chỉnh priority mù vì có thể starvation/inversion.
4. Giải thích Queue và backpressure bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Queue bounded policy phải định nghĩa drop/merge/block, watermarks và ownership. Throughput long-run bị giới hạn bottleneck; occupancy/loss phải đo cùng time window. Không bỏ lost samples khi tính distribution vì selection bias.
5. Giải thích Percentile và nearest rank bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Sort n samples ascending; nearest-rank percentile p dùng ceil(p*n/100), 1-based. Quy ước khác có interpolation, nên ghi rõ. p99 không có nghĩa guaranteed worst-case; max chỉ max observed.
6. Giải thích Jitter và measurement overhead bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Instrumentation có thể thay timing, lock, cache, I/O; printf nặng và tracing buffer có thể drop. So baseline tracing disabled/enabled, cùng load và clock. Không coi mọi overhead là constant để trừ bừa. Jitter định nghĩa theo interval deviation hoặc spread tùy mục tiêu.
7. Giải thích ftrace và perf bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: ftrace/tracepoints quan sát kernel events (sched, IRQ, workqueue) qua tracefs với config; trace-cmd thu/đọc trace; perf sampling/counters tùy support/permissions. Chọn event cụ thể, bounded capture, không bật mọi event trên production.
8. Giải thích Regression budget bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Acceptance gồm p50/p99/max, count, loss và load; compare same input, clock, build, warmup, environment, measurement settings. Nếu sample distribution khác, không tuyên bố causal chỉ từ correlation. RCA chọn một hypothesis, controlled experiment và rollback.

### Checklist kiến thức

- Monotonic clocks, timestamp units and end-to-end latency
- Scheduler, preemption, IRQ, bus and queue backpressure
- ftrace/trace-cmd, perf and userspace logging
- Percentile latency, throughput, jitter and measurement overhead
- Correlation by sequence ID, hypothesis and controlled experiment
- System RCA with limitations, baseline and regression budget

### Tóm tắt

Monotonic clock: Đo elapsed time bằng nguồn clock phù hợp, không phụ thuộc wall-clock adjustment.; End-to-end latency: Define start/end cùng hợp đồng và sequence.; Scheduler/preemption: Tác vụ runnable không đồng nghĩa đang chạy.; Queue và backpressure: Producer nhanh hơn consumer có thể làm queue đầy hoặc tăng delay.; Percentile và nearest rank: Percentile nói về phân phối, không phải trung bình.; Jitter và measurement overhead: Độ biến thiên và tác động quan sát cần báo rõ.; ftrace và perf: Trace và profiling cho evidence khác nhau.; Regression budget: Đặt ngưỡng trước khi đo và có phản chứng..

Bước tiếp theo: P5 • yêu cầu và thiết kế. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
