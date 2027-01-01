## 1. Bài toán kỹ thuật và đích đến

Một driver event-driven cần phản ứng nhanh nhưng nhiều thao tác như I²C transfer hoặc lock ngủ không được gọi trong hard IRQ. T38 nối T14/T15 lifetime với T17–T20 GPIO event. Mục tiêu là phân biệt top-half, threaded handler, workqueue/softirq, mask/ack, shared IRQ, context và shutdown. Mô hình sequential C nhận 100 event, gộp mỗi nhóm 5 thành một batch và drain batch cuối; kết quả 20 handled, 80 merged theo policy. Đây không phải interrupt controller thật, không mô phỏng scheduler latency hoặc concurrency. Read-only source review gpio_keys, genericirq và workqueue.

Đầu ra của tuần: Sơ đồ context, 100 event đối soát, 10 lần dừng sạch. Timer giả lập chưa chứng minh IRQ trên pin. Mục tiêu: Tách phần xử lý sự kiện cần phản ứng nhanh với phần được ngủ. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: Tại sao lock dùng chung với IRQ cần phân tích cả context? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Phần model dùng giá trị tự tạo để luyện cách suy luận, không phải log, số đo hoặc driver thật.

### Hợp đồng đầu ra

- Interrupt controller, IRQ number, trigger type and routing
- Hard IRQ context, acknowledge/mask and shared IRQ
- Threaded IRQ, workqueue, softirq and context constraints
- Top/bottom-half ownership, locking and memory ordering
- IRQ storm, debounce, latency and /proc/interrupts
- Synthetic events, teardown synchronization and tests

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ IRQ routing tới IRQ latency và storm, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
IRQ routing | Tín hiệu thiết bị qua interrupt controller được ánh xạ đến Linux IRQ.
Trigger, mask, ACK | Edge và level yêu cầu xử lý nguồn khác nhau.
Hard IRQ context | Handler thường không được sleep, cần việc ngắn và bounded.
Shared interrupt | Trên shared line, handler kiểm đúng nguồn của nó.
Threaded IRQ và workqueue | Chuyển việc có thể sleep sang context phù hợp.
Event coalescing | Batch là policy, không phải số event vật lý.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| IRQ routing | Tín hiệu thiết bị qua interrupt controller được ánh xạ đến Linux IRQ. | Tra binding/irqdomain, driver resource và /proc/interrupts trong guest. |
| Trigger, mask, ACK | Edge và level yêu cầu xử lý nguồn khác nhau. | Kiểm source status, trigger, handler và counters; không raw-write device. |
| Hard IRQ context | Handler thường không được sleep, cần việc ngắn và bounded. | Đọc docs context và caller, tìm might_sleep, test guest riêng. |
| Shared interrupt | Trên shared line, handler kiểm đúng nguồn của nó. | Đọc request_threaded_irq và thiết lập resource, kiểm status và return. |
| Threaded IRQ và workqueue | Chuyển việc có thể sleep sang context phù hợp. | Tra genericirq/workqueue docs, context, callback và teardown. |
| Event coalescing | Batch là policy, không phải số event vật lý. | So counters accepted, merged, handled và invariant, kiểm loss semantics. |
| Teardown synchronization | Dừng producer, rồi sync/cancel/drain, cuối cùng free. | Trace lifetime, producer disable, worker completion, post-stop reject. |
| IRQ latency và storm | Counter tăng không phản ánh thời gian xử lý hoặc edge count chính xác. | So status, trigger, trace timestamps, counts/loss, external waveform nếu có. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. IRQ routing

### Hiểu từ trực quan

Tín hiệu thiết bị qua interrupt controller được ánh xạ đến Linux IRQ.

Hwirq và Linux virtual IRQ khác nhau; irqdomain ánh xạ theo controller, DT interrupt specifier, trigger type và topology. IRQ number không phải GPIO line number. Handler đăng ký Linux IRQ theo resource API và controller setup.

### Ví dụ và cơ chế thực thi

GPIO edge đi qua gpio irqchip rồi parent controller tùy SoC. /proc/interrupts hiển thị counter Linux IRQ theo CPU.

### Ngộ nhận cần bác bỏ

GPIO17 luôn là Linux IRQ17.

### Dấu vết cần kiểm

Tra binding/irqdomain, driver resource và /proc/interrupts trong guest.

## 4. Trigger, mask, ACK

### Hiểu từ trực quan

Edge và level yêu cầu xử lý nguồn khác nhau.

Edge phát hiện chuyển mức; level giữ asserted khi nguyên nhân còn. Interrupt controller và thiết bị có acknowledge/mask semantics khác. Driver phải clear nguyên nhân theo datasheet/handler contract; không giả định ack controller clear peripheral.

### Ví dụ và cơ chế thực thi

Level source vẫn asserted sau return có thể retrigger, tạo storm. Edge mất có thể do masking/latch.

### Ngộ nhận cần bác bỏ

ACK controller luôn xóa event ở peripheral.

### Dấu vết cần kiểm

Kiểm source status, trigger, handler và counters; không raw-write device.

## 5. Hard IRQ context

### Hiểu từ trực quan

Handler thường không được sleep, cần việc ngắn và bounded.

Trong hard interrupt context, không gọi mutex_lock hoặc API might_sleep; dùng appropriate spinlock/atomic, không allocate GFP_KERNEL. Read status an toàn theo driver, xác nhận source rồi queue work hoặc wake thread. PREEMPT_RT thay một số semantics nhưng phải kiểm context cụ thể.

### Ví dụ và cơ chế thực thi

I²C transfer thường ngủ, chuyển sang threaded handler/workqueue. Không dùng delay dài hoặc logging dày trong top-half.

### Ngộ nhận cần bác bỏ

API chạy được ở process context thì chạy trong hard IRQ.

### Dấu vết cần kiểm

Đọc docs context và caller, tìm might_sleep, test guest riêng.

## 6. Shared interrupt

### Hiểu từ trực quan

Trên shared line, handler kiểm đúng nguồn của nó.

IRQF_SHARED cần dev_id phù hợp duy nhất cho action; nếu device không phát IRQ, handler trả IRQ_NONE theo contract; IRQ_HANDLED khi đã xử lý, IRQ_WAKE_THREAD khi yêu cầu thread. Mask/disable shared line cần cân nhắc ảnh hưởng device khác.

### Ví dụ và cơ chế thực thi

Hai peripheral cùng Linux IRQ: không claim IRQ của người khác.

### Ngộ nhận cần bác bỏ

Shared handler luôn trả IRQ_HANDLED dù không có status.

### Dấu vết cần kiểm

Đọc request_threaded_irq và thiết lập resource, kiểm status và return.

## 7. Threaded IRQ và workqueue

### Hiểu từ trực quan

Chuyển việc có thể sleep sang context phù hợp.

request_threaded_irq có primary handler và thread_fn; IRQF_ONESHOT có semantics masking cho threaded IRQ theo controller. Workqueue chạy callback policy tùy loại; ordinary worker process context có thể ngủ, BH workqueue không. Softirq context không được coi process context.

### Ví dụ và cơ chế thực thi

Hard IRQ ghi pending/ack rồi thread đọc I²C; worker sử dụng device state còn sống.

### Ngộ nhận cần bác bỏ

Mọi bottom half đều sleep được.

### Dấu vết cần kiểm

Tra genericirq/workqueue docs, context, callback và teardown.

## 8. Event coalescing

### Hiểu từ trực quan

Batch là policy, không phải số event vật lý.

Một pending work có thể không queue thêm cùng item khi đã pending; cần định nghĩa preserve count/data, merge hoặc drop. Nếu mỗi edge quan trọng, dùng bounded queue/counter/timestamp và overflow policy thay vì bool pending duy nhất.

### Ví dụ và cơ chế thực thi

Fixture 100 accepted, mỗi 5 events một batch, 4 merged mỗi batch: handled20, merged80. Không gọi 80 mất dữ liệu nếu policy cho phép merge.

### Ngộ nhận cần bác bỏ

queue_work một lần mỗi edge đảm bảo 100 callbacks.

### Dấu vết cần kiểm

So counters accepted, merged, handled và invariant, kiểm loss semantics.

## 9. Teardown synchronization

### Hiểu từ trực quan

Dừng producer, rồi sync/cancel/drain, cuối cùng free.

cancel_work_sync bảo đảm không pending/executing khi không có enqueue race; cần chặn nguồn mới. free_irq/synchronize_irq và shutdown ordering phụ thuộc context; không gọi sync khi giữ lock worker cần. Devres không thay thế quiesce state và work lifetime.

### Ví dụ và cơ chế thực thi

stop thiết lập active=false trước drain final pending; event tiếp theo rejected. 10 lần stop kiểm không còn pending.

### Ngộ nhận cần bác bỏ

cancel work rồi vẫn để IRQ producer chạy là an toàn.

### Dấu vết cần kiểm

Trace lifetime, producer disable, worker completion, post-stop reject.

## 10. IRQ latency và storm

### Hiểu từ trực quan

Counter tăng không phản ánh thời gian xử lý hoặc edge count chính xác.

/proc/interrupts counters theo CPU; coalescing, shared line và trigger ảnh hưởng. IRQ storm có thể do level never clear hoặc noise; debounce khác interrupt rate limit. Đo entry/exit/thread completion bằng trace và sequence ID, observer overhead.

### Ví dụ và cơ chế thực thi

GPIO keys driver có debounce/wakeup policies, đọc source đúng version; synthetic events không chứng minh pin IRQ.

### Ngộ nhận cần bác bỏ

Counter cao luôn nghĩa driver xử lý thành công từng event.

### Dấu vết cần kiểm

So status, trigger, trace timestamps, counts/loss, external waveform nếu có.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Batches :: frac(100;5) = 20 :: events/batch mô hình
Merged :: 20 × 4 = 80 :: events gộp
```

```formula
Conservation :: 100 = 20 + 80 :: accepted = handled + merged
Post-stop :: rejected = 1 :: event không accepted
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| GPIO line 17 có IRQ 64 | Dùng mapping Linux IRQ, không suy số pin | IRQ17 luôn đúng. |
| Level source chưa clear | Có thể retrigger/storm | ACK đủ cho mọi device. |
| Hard IRQ cần I²C read | Chuyển sang threaded/process context | Gọi mutex trong hard IRQ. |
| Shared IRQ không phải source mình | IRQ_NONE theo contract | Luôn IRQ_HANDLED. |
| 100 events, batch5 | 20 batches, 80 merged | 100 callbacks luôn. |
| Stop khi batch cuối pending | Drain sau active=false | Free state trước drain. |
| 10 stop sequence | Chứng minh sequential model invariant | Đủ chứng minh no race trên SMP. |
| IRQ counter tăng, user app lag | Đo end-to-end và backlog | Chỉ tăng IRQ priority sẽ sửa mọi lỗi. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: GPIO line 17 có IRQ 64

### Prediction

Giả sử chỉ có điều kiện này: GPIO line 17 có IRQ 64. Kết quả dự kiến: Dùng mapping Linux IRQ, không suy số pin. Để giải thích phải truy lại khái niệm IRQ routing, không chỉ nhớ đáp án. hwirq/virq/domain khác nhau theo controller.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: IRQ17 luôn đúng.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So DT/resource và irqdomain.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So DT/resource và irqdomain.

## 14. Tình huống 2: Level source chưa clear

### Prediction

Giả sử chỉ có điều kiện này: Level source chưa clear. Kết quả dự kiến: Có thể retrigger/storm. Để giải thích phải truy lại khái niệm Trigger, mask, ACK, không chỉ nhớ đáp án. Controller ack không nhất thiết clear nguyên nhân peripheral.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: ACK đủ cho mọi device.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Xem status/trigger và handler.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Xem status/trigger và handler.

## 15. Tình huống 3: Hard IRQ cần I²C read

### Prediction

Giả sử chỉ có điều kiện này: Hard IRQ cần I²C read. Kết quả dự kiến: Chuyển sang threaded/process context. Để giải thích phải truy lại khái niệm Hard IRQ context, không chỉ nhớ đáp án. I²C API có thể sleep; hard IRQ không cho phép.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Gọi mutex trong hard IRQ.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Read context docs/caller.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Read context docs/caller.

## 16. Tình huống 4: Shared IRQ không phải source mình

### Prediction

Giả sử chỉ có điều kiện này: Shared IRQ không phải source mình. Kết quả dự kiến: IRQ_NONE theo contract. Để giải thích phải truy lại khái niệm Shared interrupt, không chỉ nhớ đáp án. Không claim interrupt của device khác.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Luôn IRQ_HANDLED.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Kiểm source status, dev_id.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Kiểm source status, dev_id.

## 17. Tình huống 5: 100 events, batch5

### Prediction

Giả sử chỉ có điều kiện này: 100 events, batch5. Kết quả dự kiến: 20 batches, 80 merged. Để giải thích phải truy lại khái niệm Threaded IRQ và workqueue, không chỉ nhớ đáp án. Bốn event thêm gộp khi pending; policy cố định.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: 100 callbacks luôn.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Count accepted=handled+merged.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Count accepted=handled+merged.

## 18. Tình huống 6: Stop khi batch cuối pending

### Prediction

Giả sử chỉ có điều kiện này: Stop khi batch cuối pending. Kết quả dự kiến: Drain sau active=false. Để giải thích phải truy lại khái niệm Event coalescing, không chỉ nhớ đáp án. Producer đóng trước xử lý cuối; event sau stop reject.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Free state trước drain.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Check pending false và rejected1.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Check pending false và rejected1.

## 19. Tình huống 7: 10 stop sequence

### Prediction

Giả sử chỉ có điều kiện này: 10 stop sequence. Kết quả dự kiến: Chứng minh sequential model invariant. Để giải thích phải truy lại khái niệm Teardown synchronization, không chỉ nhớ đáp án. Không kiểm concurrency thực hoặc hardware.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Đủ chứng minh no race trên SMP.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Thêm guest workqueue teardown tests nếu có.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Thêm guest workqueue teardown tests nếu có.

## 20. Tình huống 8: IRQ counter tăng, user app lag

### Prediction

Giả sử chỉ có điều kiện này: IRQ counter tăng, user app lag. Kết quả dự kiến: Đo end-to-end và backlog. Để giải thích phải truy lại khái niệm IRQ latency và storm, không chỉ nhớ đáp án. Count không phản ánh worker latency hoặc loss.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Chỉ tăng IRQ priority sẽ sửa mọi lỗi.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Correlate sequence, timestamps, queue, scheduler.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Correlate sequence, timestamps, queue, scheduler.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
/* Sequential event/worker ownership model, not Linux IRQ execution. */
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>

struct device { bool active,pending; unsigned accepted,merged,handled,rejected; };
static void irq(struct device *d)
{
    if (!d->active) { d->rejected++; return; }
    d->accepted++;
    if (d->pending) d->merged++;
    else d->pending=true;
}
static void worker(struct device *d)
{
    if (!d->pending) return;
    d->pending=false; d->handled++;
}
static void stop(struct device *d)
{
    d->active=false; /* producer stopped first */
    worker(d); /* drain final accepted batch in this policy */
}
int main(void)
{
    for (int run=0;run<10;++run) {
        struct device d={.active=true};
        for (int i=0;i<100;++i) {
            irq(&d);
            if (i%5==4 && i!=99) worker(&d);
        }
        stop(&d); irq(&d);
        assert(d.accepted==100 && d.merged==80 && d.handled==20);
        assert(d.accepted==d.handled+d.merged && d.rejected==1 && !d.pending);
    }
    puts("PASS: 100 accepted = 20 batches + 80 merged; ten clean stops");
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
cd labs/t38
make check
```

Kết quả theo oracle: PASS: 100 accepted = 20 batches + 80 merged; ten clean stops. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

irq kiểm active trước, accepted++, nếu pending thì merged++ else pending=true. worker chỉ consume pending, clear trước handled++. stop active=false trước worker để drain cuối. main gửi 100 events, worker sau mỗi 5 trừ nhóm cuối, rồi stop xử lý nhóm cuối. accepted100, merged80, handled20, rejected1. Sequential code không có IRQ handler thật, no locks, no scheduling. Production phải chọn atomic/lock policy, shutdown ordering, chịu enqueue race. Không dịch bool pending thành queue_work semantics theo nghĩa exact API; đây là coalescing abstraction.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Bỏ active=false trong stop ở bản copy: event sau stop phải làm invariant fail; bỏ drain cuối khiến handled19/pending true.



```flow
Contract | Tín hiệu thiết bị qua interrupt controller được ánh xạ đến Linux IRQ.
Implementation | Handler thường không được sleep, cần việc ngắn và bounded.
State | Trên shared line, handler kiểm đúng nguồn của nó.
Verification | Batch là policy, không phải số event vật lý.
Regression | Negative test trong bản copy, chạy lại oracle độc lập
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| GPIO line 17 có IRQ 64 | Dùng mapping Linux IRQ, không suy số pin | So DT/resource và irqdomain. |
| Level source chưa clear | Có thể retrigger/storm | Xem status/trigger và handler. |
| Hard IRQ cần I²C read | Chuyển sang threaded/process context | Read context docs/caller. |
| Shared IRQ không phải source mình | IRQ_NONE theo contract | Kiểm source status, dev_id. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Đọc Linux v6.12 genericirq, workqueue, drivers/input/keyboard/gpio_keys.c. Theo probe, request IRQ, debounce/work/timer, wakeup và remove/suspend paths; ghi context. Guest riêng nếu có có thể build timer/workqueue teaching module theo T10/T15, không gắn IRQ real hoặc load trên host; dừng timer producer trước cancel_work_sync, đối soát event count và 10 lần teardown. Nếu không có headers/guest, dùng model và source review; /proc/interrupts chỉ inventory read-only khi được phép.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Vẽ đường IRQ tới reader và công việc được ngủ. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Đọc gpio_keys, tìm nhánh debounce và wake. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Tạo mô hình producer/worker bằng timer và workqueue trên guest. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Tự viết counter và chính sách gộp event, ghi số bị gộp. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Dừng producer trước khi cancel, kiểm tra event cuối. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Tính latency qua 100 event, ghi tác động logging. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: IRQ counter tăng, user app lag. Một đồng nghiệp đưa ra lời giải nhanh: Chỉ tăng IRQ priority sẽ sửa mọi lỗi.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Count không phản ánh worker latency hoặc loss.



```flow
Symptom | IRQ counter tăng, user app lag
Hypothesis | Chỉ tăng IRQ priority sẽ sửa mọi lỗi.
Contract | Đo end-to-end và backlog
Discriminator | Correlate sequence, timestamps, queue, scheduler.
Regression | Bỏ active=false trong stop ở bản copy: event sau stop phải làm invariant fail; bỏ drain cuối khiến handled19/pending true.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Thiết kế queue vs coalescing, thêm 100 event signature và two shutdown policies drain/discard; kiểm counters, pending và event sau stop, ghi trade-off.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

GPIO17 luôn là Linux IRQ17. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Tra binding/irqdomain, driver resource và /proc/interrupts trong guest.. Sau đó review thêm giả định cuối chương: Counter cao luôn nghĩa driver xử lý thành công từng event. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích IRQ routing bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Hwirq và Linux virtual IRQ khác nhau; irqdomain ánh xạ theo controller, DT interrupt specifier, trigger type và topology. IRQ number không phải GPIO line number. Handler đăng ký Linux IRQ theo resource API và controller setup.
2. Giải thích Trigger, mask, ACK bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Edge phát hiện chuyển mức; level giữ asserted khi nguyên nhân còn. Interrupt controller và thiết bị có acknowledge/mask semantics khác. Driver phải clear nguyên nhân theo datasheet/handler contract; không giả định ack controller clear peripheral.
3. Giải thích Hard IRQ context bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Trong hard interrupt context, không gọi mutex_lock hoặc API might_sleep; dùng appropriate spinlock/atomic, không allocate GFP_KERNEL. Read status an toàn theo driver, xác nhận source rồi queue work hoặc wake thread. PREEMPT_RT thay một số semantics nhưng phải kiểm context cụ thể.
4. Giải thích Shared interrupt bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: IRQF_SHARED cần dev_id phù hợp duy nhất cho action; nếu device không phát IRQ, handler trả IRQ_NONE theo contract; IRQ_HANDLED khi đã xử lý, IRQ_WAKE_THREAD khi yêu cầu thread. Mask/disable shared line cần cân nhắc ảnh hưởng device khác.
5. Giải thích Threaded IRQ và workqueue bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: request_threaded_irq có primary handler và thread_fn; IRQF_ONESHOT có semantics masking cho threaded IRQ theo controller. Workqueue chạy callback policy tùy loại; ordinary worker process context có thể ngủ, BH workqueue không. Softirq context không được coi process context.
6. Giải thích Event coalescing bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Một pending work có thể không queue thêm cùng item khi đã pending; cần định nghĩa preserve count/data, merge hoặc drop. Nếu mỗi edge quan trọng, dùng bounded queue/counter/timestamp và overflow policy thay vì bool pending duy nhất.
7. Giải thích Teardown synchronization bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: cancel_work_sync bảo đảm không pending/executing khi không có enqueue race; cần chặn nguồn mới. free_irq/synchronize_irq và shutdown ordering phụ thuộc context; không gọi sync khi giữ lock worker cần. Devres không thay thế quiesce state và work lifetime.
8. Giải thích IRQ latency và storm bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: /proc/interrupts counters theo CPU; coalescing, shared line và trigger ảnh hưởng. IRQ storm có thể do level never clear hoặc noise; debounce khác interrupt rate limit. Đo entry/exit/thread completion bằng trace và sequence ID, observer overhead.

### Checklist kiến thức

- Interrupt controller, IRQ number, trigger type and routing
- Hard IRQ context, acknowledge/mask and shared IRQ
- Threaded IRQ, workqueue, softirq and context constraints
- Top/bottom-half ownership, locking and memory ordering
- IRQ storm, debounce, latency and /proc/interrupts
- Synthetic events, teardown synchronization and tests

### Tóm tắt

IRQ routing: Tín hiệu thiết bị qua interrupt controller được ánh xạ đến Linux IRQ.; Trigger, mask, ACK: Edge và level yêu cầu xử lý nguồn khác nhau.; Hard IRQ context: Handler thường không được sleep, cần việc ngắn và bounded.; Shared interrupt: Trên shared line, handler kiểm đúng nguồn của nó.; Threaded IRQ và workqueue: Chuyển việc có thể sleep sang context phù hợp.; Event coalescing: Batch là policy, không phải số event vật lý.; Teardown synchronization: Dừng producer, rồi sync/cancel/drain, cuối cùng free.; IRQ latency và storm: Counter tăng không phản ánh thời gian xử lý hoặc edge count chính xác..

Bước tiếp theo: Race, lockdep và sanitizer. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
