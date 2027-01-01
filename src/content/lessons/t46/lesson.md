## 1. Bài toán kỹ thuật và đích đến

Một gateway có thể đọc 10.000 record mà vẫn không đáp ứng deadline khi bus, disk và scheduler cùng chịu tải. Tối ưu không phải thêm DMA, thread, lock-free hoặc real-time ngay từ đầu; hãy định nghĩa yêu cầu và điểm đo trước. Bài này sử dụng workload tổng hợp 4096 record 24 byte, A ghi mỗi record, B gom 16 record, cùng dữ liệu và cùng đích /dev/null. Đây là phép gọi hệ thống thật trên Linux host, có thời gian đo thật, nhưng /dev/null không đại diện storage durability, bus, DMA, flash wear hoặc latency của production. Mục tiêu là phân tích trade-off batching, chất lượng số đo và quyết định giữ hoặc bỏ thay đổi. T40 đã luyện timing/RCA; T43–44 cung cấp accounting và freshness.

Đầu ra của tuần: Bảng A/B ba cặp với loss, max và sai số. Kết luận có thể là không đủ chứng cứ. Mục tiêu: Đánh giá bottleneck trước khi tối ưu, tránh hứa real-time thiếu bằng chứng. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: Tại sao cache coherency và memory ordering là hai việc? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Fixture dùng dữ liệu tự tạo; chỉ các thao tác và số đo host thực sự thực hiện mới là kết quả host, không phải log hay driver của board.

### Hợp đồng đầu ra

- Performance requirements, CPU/RAM/storage and energy budget
- Latency/throughput/jitter metrics, baseline and workload
- perf, trace, top/proc and queue/IO instrumentation
- Bottleneck analysis, cache/copy/layout trade-offs
- Scheduling and real-time limitations, PREEMPT_RT overview
- Compare measured changes, reproducibility and confidence

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ Performance budget và bottleneck tới A/B reproducibility và quyết định, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
Performance budget và bottleneck | Tách yêu cầu kỹ thuật thành giới hạn có đơn vị, workload và cửa sổ quan sát.
Latency, percentile và jitter | Average che tail; định nghĩa timestamp và tập mẫu trước khi tính.
CPU, RSS và I/O accounting | CPU%, memory và wall time đo các khía cạnh khác nhau.
Batching, copies và durability trade-off | Gom record giảm lời gọi nhưng thêm queue wait, memory và failure window.
Trace, profiling và observer effect | Đo ở đúng tầng để xác định thời gian mất ở đâu; thiết bị đo cũng làm hệ thống đổi hành vi.
DMA, cache coherency và memory ordering | DMA giúp device chuyển dữ liệu không cần CPU copy từng byte, nhưng ownership và ordering vẫn cần đúng.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| Performance budget và bottleneck | Tách yêu cầu kỹ thuật thành giới hạn có đơn vị, workload và cửa sổ quan sát. | Ghi target rates, burst size, queue capacity, deadline, drop policy và workload; đo queue peak, max, p99 và loss cùng run. |
| Latency, percentile và jitter | Average che tail; định nghĩa timestamp và tập mẫu trước khi tính. | So p50/p99/max, N, dropped, timeout và source clock; giữ raw distribution, không chỉ một average. |
| CPU, RSS và I/O accounting | CPU%, memory và wall time đo các khía cạnh khác nhau. | Thu VmRSS/VmHWM, getrusage, wall scope, page faults, queue counts và disk IO riêng; lặp trong cùng environment. |
| Batching, copies và durability trade-off | Gom record giảm lời gọi nhưng thêm queue wait, memory và failure window. | Assert bytes/count/checksum/loss, đo p99/max và wall riêng, thêm timeout flush cho sản phẩm và test slow arrivals. |
| Trace, profiling và observer effect | Đo ở đúng tầng để xác định thời gian mất ở đâu; thiết bị đo cũng làm hệ thống đổi hành vi. | Đặt event scope, ghi kernel version, lost events, sample period và overhead; so trace off/on cùng workload, có quan hệ timestamp. |
| DMA, cache coherency và memory ordering | DMA giúp device chuyển dữ liệu không cần CPU copy từng byte, nhưng ownership và ordering vẫn cần đúng. | Đọc DMA-API-HOWTO và mapping.c, vẽ owner CPU/device, map/sync/unmap và failure branch; benchmark trên target đúng controller. |
| Scheduler, PREEMPT_RT và giới hạn real-time | Real-time là deadline dự đoán được, không chỉ chạy nhanh. | Review sched(7), locktypes; đo distribution guest target có cấu hình, stress/test scope; không claim hard RT từ finite run. |
| A/B reproducibility và quyết định | Đổi đúng một yếu tố, bảo toàn đầu ra, và chấp nhận kết quả chưa đủ chứng cứ. | Dùng ab.py thu 6 JSON lines, so paired deltas, loss, queue, hash, p99, max; review không giấu outlier và giới hạn. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. Performance budget và bottleneck

### Hiểu từ trực quan

Tách yêu cầu kỹ thuật thành giới hạn có đơn vị, workload và cửa sổ quan sát.

Throughput record/s, latency acquisition→publication/durable, CPU time, memory high-water, storage bytes/s, năng lượng và drop rate là các metric khác nhau. Deadline phân biệt hard/soft; budget chia cho stages queue, parse, syscall, IO, publish. Capacity chỉ có nghĩa workload xác định và steady-state; input rate cao hơn service rate lâu dài làm backlog tăng. Cần đo khi tải burst, idle, thermal throttling và thiết bị chậm. Energy đo bằng sensor/power meter phù hợp, không suy từ CPU%.

### Ví dụ và cơ chế thực thi

Yêu cầu ví dụ 100Hz, 24 bytes/frame = 2400B/s payload. Lượng lưu thực lớn hơn vì metadata, alignment, journaling. Với 64 slot queue, một consumer dừng 640ms đã đầy nếu queue ban đầu rỗng và input đều 100Hz. Đặt freshness 500ms không đồng nghĩa buffer 640ms luôn đúng; latency có thể vi phạm trước khi drop.

### Ngộ nhận cần bác bỏ

Throughput trung bình cao hơn input rate nghĩa không bao giờ rớt frame.

### Dấu vết cần kiểm

Ghi target rates, burst size, queue capacity, deadline, drop policy và workload; đo queue peak, max, p99 và loss cùng run.

## 4. Latency, percentile và jitter

### Hiểu từ trực quan

Average che tail; định nghĩa timestamp và tập mẫu trước khi tính.

Chọn CLOCK_MONOTONIC, lấy acquisition timestamp theo một clock domain; latency là done - ready, không cộng wall-clock timezone. Nearest-rank p99 = sorted value index ceil(0.99*N)-1; phải giữ N và cả max. Jitter có nhiều định nghĩa (period variation hoặc latency spread), ghi rõ dùng gì. Có coordinated omission nếu chỉ phát sample mới sau response, không quan sát queue delay khi service block; benchmark này synchronous, không phải open-loop arrival. Timeout và dropped không loại khỏi báo cáo để làm p99 đẹp.

### Ví dụ và cơ chế thực thi

100 latency values gồm 99 mẫu 1ms, một mẫu 300ms: p99 nearest rank=1ms, max=300ms. Đây là ví dụ không phải output model. Với 4096 records rank=4056 (ceil 4055.04), queue B chờ gom 16 và timestamp trước encode mỗi record, latency gồm encode và write, không gồm fsync hay sensor.

### Ngộ nhận cần bác bỏ

P99 tốt chứng minh latency mọi record nhỏ hơn deadline.

### Dấu vết cần kiểm

So p50/p99/max, N, dropped, timeout và source clock; giữ raw distribution, không chỉ một average.

## 5. CPU, RSS và I/O accounting

### Hiểu từ trực quan

CPU%, memory và wall time đo các khía cạnh khác nhau.

CPU time = user + system; ratio so wall time của cùng scope và multi-thread có thể >100%. getrusage RUSAGE_SELF user/system và ru_maxrss là lifetime high-water trên Linux theo KiB; wall_ns chỉ đo loop trong fixture, không tính startup/qsort, CPU time gồm toàn process nên không tính ratio trực tiếp từ hai số này. VmRSS trong /proc/PID/status là xấp xỉ current RSS, không giống VmSize; smaps_rollup nếu được quyền cung cấp breakdown. page cache kernel không thuộc RSS process theo cách đơn giản. I/O accounting gồm syscall bytes và actual device I/O, khác nhau.

### Ví dụ và cơ chế thực thi

Process RSS tăng khi queue lớn hoặc allocator giữ arena, nhưng không thể kết luận leak từ hai lần đọc. Plot RSS theo thời gian sau warmup, queue peak, allocation counts, active workloads. A/B process mới mỗi lượt, maxrss có thể tương tự dù batch 1/16 khác vài trăm byte vì stack/loader/OS.

### Ngộ nhận cần bác bỏ

RSS tăng hoặc CPU% cao là bằng chứng memory leak hoặc driver bug.

### Dấu vết cần kiểm

Thu VmRSS/VmHWM, getrusage, wall scope, page faults, queue counts và disk IO riêng; lặp trong cùng environment.

## 6. Batching, copies và durability trade-off

### Hiểu từ trực quan

Gom record giảm lời gọi nhưng thêm queue wait, memory và failure window.

A mỗi record một write, B mỗi 16 record một write_all. write có thể partial hoặc EINTR; retry phần chưa chuyển. Kernel syscall transition có overhead; giảm count không nhất thiết giảm CPU nếu encode/cache/disk chi phối. /dev/null discard mà không giữ file data, hash tính trước syscall chỉ kiểm input; không chứng minh durable bytes. File thực cần record framing, fsync/rotation theo T43, latency tới fsync khác write return. Batch có deadline flush ngoài size, nếu arrival thấp vẫn phải gửi; backpressure/drop accounting không đổi.

### Ví dụ và cơ chế thực thi

4096 /16=256 full writes B, A=4096 nếu không EINTR/partial. 16×24=384 bytes buffer, 4096×24=98304 bytes. Nếu 100Hz, gom đủ 16 từ record đầu tới cuối thêm tối đa 150ms under periodic arrivals; deadline freshness có thể không cho phép. Model sinh record tức thời nên không đo delay arrival đó.

### Ngộ nhận cần bác bỏ

Batching nhanh hơn về throughput luôn phù hợp deadline.

### Dấu vết cần kiểm

Assert bytes/count/checksum/loss, đo p99/max và wall riêng, thêm timeout flush cho sản phẩm và test slow arrivals.

## 7. Trace, profiling và observer effect

### Hiểu từ trực quan

Đo ở đúng tầng để xác định thời gian mất ở đâu; thiết bị đo cũng làm hệ thống đổi hành vi.

perf stat dùng counters phần mềm hoặc PMU tùy kernel/config/permissions; perf record sampling chỉ chỉ ra hot paths theo event và tần suất, không tự chứng minh causal latency. tracefs/ftrace có events và ring buffers per CPU, timestamp/cpu context; lost events và filter/overhead cần ghi. Sched trace có wakeup→switch, IRQ entry→exit, block IO issue→complete; match identifier ở đúng layer. Không bật toàn kernel tracer trên host sản xuất. Instrument tối thiểu, đo A/B trace on/off, giữ workload.

### Ví dụ và cơ chế thực thi

Nếu p99 tăng nhưng CPU idle, quan sát queue wait và IO block, không vội optimize parser. Chạy perf stat -e task-clock,context-switches,page-faults ./model A trên guest nếu tool/perf_event_paranoid cho phép; permission denied ghi NOT RUN. Counter multiplexing và VM PMU có giới hạn.

### Ngộ nhận cần bác bỏ

Thấy hàm chiếm nhiều stack sample là chứng minh nó gây tất cả deadline miss.

### Dấu vết cần kiểm

Đặt event scope, ghi kernel version, lost events, sample period và overhead; so trace off/on cùng workload, có quan hệ timestamp.

## 8. DMA, cache coherency và memory ordering

### Hiểu từ trực quan

DMA giúp device chuyển dữ liệu không cần CPU copy từng byte, nhưng ownership và ordering vẫn cần đúng.

Driver dùng DMA API tạo DMA mapping và dma_addr_t phù hợp device/IOMMU, không lấy CPU virtual address cast sang bus address. Coherent allocation giúp CPU/device thấy cập nhật nhưng không bảo đảm sequence các store; descriptor fields và ownership bit cần barrier theo contract (ví dụ dma_wmb). Streaming mapping dùng dma_map_* với direction, sync_for_cpu/device hoặc unmap theo ownership khi cần, kiểm dma_mapping_error, không touch buffer khi device sở hữu ngoài API quy định. DMA setup/interrupt/cache sync có overhead; small frame có thể không hiệu quả.

### Ví dụ và cơ chế thực thi

Descriptor length và data address phải visible trước VALID; coherency không cấm CPU reorder stores. Khi device báo hoàn thành, driver đọc status/data với ordering theo spec. So simple PIO/copy trước khi chọn cyclic DMA cho throughput cao. Không có DMA trong lab /dev/null.

### Ngộ nhận cần bác bỏ

Bộ nhớ coherent không cần barrier, và DMA luôn nhanh hơn copy.

### Dấu vết cần kiểm

Đọc DMA-API-HOWTO và mapping.c, vẽ owner CPU/device, map/sync/unmap và failure branch; benchmark trên target đúng controller.

## 9. Scheduler, PREEMPT_RT và giới hạn real-time

### Hiểu từ trực quan

Real-time là deadline dự đoán được, không chỉ chạy nhanh.

Linux scheduler phân lớp, SCHED_OTHER/CFS hoặc EEVDF theo kernel, RT FIFO/RR có priority và semantics khác, SCHED_DEADLINE admission. PREEMPT_RT chuyển nhiều interrupt sang thread và đổi semantics spinlock_t; raw_spinlock_t và non-threaded regions vẫn có constraints. Priority inversion cần thiết kế lock/protocol phù hợp, blocking IO hoặc page fault vẫn có thể gây latency. RT task busy loop có thể starve hệ thống; không đổi policy/priority trên host. Per-device latency phụ thuộc firmware, thermal, bus arbitration, irq affinity, scheduler load và driver.

### Ví dụ và cơ chế thực thi

Một worker có priority lớn nhưng chờ disk sync vẫn miss deadline; ưu tiên không biến disk thành bounded device. Cần end-to-end workload và stress, worst observed không phải mathematical WCET. Model dùng scheduler mặc định, các outlier phản ánh host contention và timing overhead.

### Ngộ nhận cần bác bỏ

Chọn SCHED_FIFO hoặc bật PREEMPT_RT bảo đảm không bao giờ miss deadline.

### Dấu vết cần kiểm

Review sched(7), locktypes; đo distribution guest target có cấu hình, stress/test scope; không claim hard RT từ finite run.

## 10. A/B reproducibility và quyết định

### Hiểu từ trực quan

Đổi đúng một yếu tố, bảo toàn đầu ra, và chấp nhận kết quả chưa đủ chứng cứ.

Cố định build flags, data pattern, N, environment và measurement definition. Randomize hoặc alternate thứ tự, warmup có protocol, chạy nhiều pairs, report variance/median/range, outliers có lý do nhưng không xóa tùy ý. Fixture chạy ba cặp AB/BA/AB; ba cặp đủ bài tập không đủ power thống kê cho conclusion rộng. Hash input FNV không xác thực, equal hash cộng count là sanity check, không chứng minh byte equality tuyệt đối. Giữ raw JSON, compare expected syscall count nếu không partial, không assert fast.

### Ví dụ và cơ chế thực thi

B giảm write count 16 lần nhưng p99 có thể cao hơn vì record đầu chờ build batch. Nếu wall giảm nhưng latency tăng quá budget, giữ A hoặc B có deadline flush. Nếu variance lớn hơn effect, thêm runs/target workload, có thể kết luận inconclusive. Quyết định ghi ADR cùng risk.

### Ngộ nhận cần bác bỏ

Chỉ chọn lượt chạy đẹp nhất để chứng minh optimization.

### Dấu vết cần kiểm

Dùng ab.py thu 6 JSON lines, so paired deltas, loss, queue, hash, p99, max; review không giấu outlier và giới hạn.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Payload :: bytes = N * record_size :: 4096*24=98304 bytes.
Nominal syscall count :: calls = ceil(frac(N;batch)) :: A=4096 B=256; EINTR/partial tăng call count.
```



```formula
Nearest-rank p99 :: rank = ceil(0.99 * N) :: 4096 -> 4056; zero-based index 4055.
Queue fill :: t_full = frac(capacity;input_rate - output_rate) :: 64/100=0.64s khi consumer dừng, queue rỗng.
Batch wait :: wait <= frac(batch - 1;rate) :: 15/100=0.15s nếu arrival đều, không phải bound khi input ngừng.
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| Queue capacity 64, source 100Hz | Khoảng 640ms fill từ empty | Tăng queue sẽ bảo đảm freshness. |
| 99 mẫu 1ms, một mẫu 300ms | P99=1ms, max=300ms | P99 đồng nghĩa worst-case. |
| VmRSS tăng nhưng queue cũng tăng | Chưa chứng minh leak | RSS tăng nghĩa kernel leak. |
| Batch16 với 4096 record | Nominal 256 writes và cùng bytes | 16 lần ít syscall là 16 lần nhanh hơn. |
| Trace enabled làm p99 đổi | Đo observer overhead | Bỏ run trace off vì ít chi tiết. |
| DMA coherent descriptor | Vẫn cần ordering đúng | Bỏ barrier vì cache coherent. |
| Realtime priority và blocking disk | Không guarantee deadline | SCHED_FIFO là hard real-time tự động. |
| B nhanh một lần, chậm lần khác | Inconclusive nếu noise lớn | Chọn best run và bỏ max. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: Queue capacity 64, source 100Hz

### Prediction

Giả sử chỉ có điều kiện này: Queue capacity 64, source 100Hz. Kết quả dự kiến: Khoảng 640ms fill từ empty. Để giải thích phải truy lại khái niệm Performance budget và bottleneck, không chỉ nhớ đáp án. Rate × pause, giả định consumer không chạy và arrival đều.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Tăng queue sẽ bảo đảm freshness.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So queue peak và age, chạm 500ms deadline trước khi đầy.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So queue peak và age, chạm 500ms deadline trước khi đầy.

## 14. Tình huống 2: 99 mẫu 1ms, một mẫu 300ms

### Prediction

Giả sử chỉ có điều kiện này: 99 mẫu 1ms, một mẫu 300ms. Kết quả dự kiến: P99=1ms, max=300ms. Để giải thích phải truy lại khái niệm Latency, percentile và jitter, không chỉ nhớ đáp án. Nearest rank thứ 99; tail miss vẫn tồn tại.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: P99 đồng nghĩa worst-case.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Sort data, count N, max và misses.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Sort data, count N, max và misses.

## 15. Tình huống 3: VmRSS tăng nhưng queue cũng tăng

### Prediction

Giả sử chỉ có điều kiện này: VmRSS tăng nhưng queue cũng tăng. Kết quả dự kiến: Chưa chứng minh leak. Để giải thích phải truy lại khái niệm CPU, RSS và I/O accounting, không chỉ nhớ đáp án. Resident set phụ thuộc backlog, allocator và pages; quan sát dài hơn.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: RSS tăng nghĩa kernel leak.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Drain queue, giữ workload, compare trend và allocation.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Drain queue, giữ workload, compare trend và allocation.

## 16. Tình huống 4: Batch16 với 4096 record

### Prediction

Giả sử chỉ có điều kiện này: Batch16 với 4096 record. Kết quả dự kiến: Nominal 256 writes và cùng bytes. Để giải thích phải truy lại khái niệm Batching, copies và durability trade-off, không chỉ nhớ đáp án. Full writes nếu không EINTR/partial; latency gom record có trade-off.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: 16 lần ít syscall là 16 lần nhanh hơn.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Compare counters, hash, p99, wall và scope.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Compare counters, hash, p99, wall và scope.

## 17. Tình huống 5: Trace enabled làm p99 đổi

### Prediction

Giả sử chỉ có điều kiện này: Trace enabled làm p99 đổi. Kết quả dự kiến: Đo observer overhead. Để giải thích phải truy lại khái niệm Trace, profiling và observer effect, không chỉ nhớ đáp án. Trace adds work, buffer contention, timing.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Bỏ run trace off vì ít chi tiết.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Alternate off/on, same workload, lost events.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Alternate off/on, same workload, lost events.

## 18. Tình huống 6: DMA coherent descriptor

### Prediction

Giả sử chỉ có điều kiện này: DMA coherent descriptor. Kết quả dự kiến: Vẫn cần ordering đúng. Để giải thích phải truy lại khái niệm DMA, cache coherency và memory ordering, không chỉ nhớ đáp án. Coherent không loại store reorder; device ownership protocol riêng.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Bỏ barrier vì cache coherent.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Read docs và vẽ field→ownership ordering.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Read docs và vẽ field→ownership ordering.

## 19. Tình huống 7: Realtime priority và blocking disk

### Prediction

Giả sử chỉ có điều kiện này: Realtime priority và blocking disk. Kết quả dự kiến: Không guarantee deadline. Để giải thích phải truy lại khái niệm Scheduler, PREEMPT_RT và giới hạn real-time, không chỉ nhớ đáp án. Task scheduling priority không bound device completion.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: SCHED_FIFO là hard real-time tự động.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Guest config và latency end-to-end; no host priority change.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Guest config và latency end-to-end; no host priority change.

## 20. Tình huống 8: B nhanh một lần, chậm lần khác

### Prediction

Giả sử chỉ có điều kiện này: B nhanh một lần, chậm lần khác. Kết quả dự kiến: Inconclusive nếu noise lớn. Để giải thích phải truy lại khái niệm A/B reproducibility và quyết định, không chỉ nhớ đáp án. Paired experiment và variance, input invariants trước speed.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Chọn best run và bỏ max.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Báo 3 cặp, p99/max/loss; thêm runs nếu cần.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Báo 3 cặp, p99/max/loss; thêm runs nếu cần.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
#define _POSIX_C_SOURCE 200809L
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <time.h>
#include <unistd.h>
enum { N = 4096, WIRE = 24, MAX_BATCH = 16 };
static uint64_t ns(void)
{
    struct timespec t;
    assert(clock_gettime(CLOCK_MONOTONIC, &t) == 0);
    return (uint64_t)t.tv_sec * UINT64_C(1000000000) + (uint64_t)t.tv_nsec;
}
static int cmp(const void *a, const void *b)
{
    uint64_t x = *(const uint64_t *)a, y = *(const uint64_t *)b;
    return (x > y) - (x < y);
}
static void write_all(int fd, const unsigned char *p, size_t n, unsigned *calls)
{
    while (n) {
        ++*calls;
        ssize_t rc = write(fd, p, n);
        if (rc < 0 && errno == EINTR) continue;
        assert(rc > 0 && (size_t)rc <= n);
        n -= (size_t)rc; p += rc;
    }
}
int main(int argc, char **argv)
{
    if (argc != 2 || (strcmp(argv[1], "A") && strcmp(argv[1], "B"))) return 2;
    unsigned batch = strcmp(argv[1], "A") == 0 ? 1 : MAX_BATCH;
    int fd = open("/dev/null", O_WRONLY | O_CLOEXEC);
    assert(fd >= 0);
    uint64_t lat[N], ready[MAX_BATCH];
    unsigned char buf[WIRE * MAX_BATCH];
    uint32_t hash = UINT32_C(2166136261);
    unsigned calls = 0;
    uint64_t begin = ns();
    for (unsigned i = 0; i < N; i += batch) {
        for (unsigned j = 0; j < batch; ++j) {
            ready[j] = ns();
            for (unsigned k = 0; k < WIRE; ++k) {
                unsigned char b = (unsigned char)((i+j)*31u + k);
                buf[j*WIRE+k] = b;
                hash = (hash ^ b) * UINT32_C(16777619);
            }
        }
        write_all(fd, buf, batch * WIRE, &calls);
        uint64_t done = ns();
        for (unsigned j = 0; j < batch; ++j) lat[i+j] = done - ready[j];
    }
    uint64_t wall = ns() - begin;
    assert(close(fd) == 0);
    struct rusage usage;
    assert(getrusage(RUSAGE_SELF, &usage) == 0);
    qsort(lat, N, sizeof(lat[0]), cmp);
    unsigned rank = (99 * N + 99) / 100;
    printf("{\"mode\":\"%s\",\"records\":%d,\"bytes\":%d,\"dropped\":0,"
           "\"hash\":%" PRIu32 ",\"write_calls\":%u,\"queue_peak\":%u,"
           "\"p99_ns\":%" PRIu64 ",\"max_ns\":%" PRIu64 ",\"wall_ns\":%" PRIu64 ","
           "\"maxrss_kib\":%ld,\"user_us\":%lld,\"sys_us\":%lld}\n",
           argv[1], N, N*WIRE, hash, calls, batch, lat[rank-1], lat[N-1], wall,
           usage.ru_maxrss,
           (long long)usage.ru_utime.tv_sec*1000000 + usage.ru_utime.tv_usec,
           (long long)usage.ru_stime.tv_sec*1000000 + usage.ru_stime.tv_usec);
}
```

### ab.py


```python
"""Measure real local host calls to /dev/null, not real sensor or disk."""
import json
import subprocess

rows = []
for pair in range(3):
    for mode in ("AB" if pair % 2 == 0 else "BA"):
        row = json.loads(subprocess.check_output(["./model", mode], text=True))
        assert row["records"] == 4096 and row["bytes"] == 98304
        assert row["dropped"] == 0 and row["p99_ns"] <= row["max_ns"]
        assert row["queue_peak"] == (1 if mode == "A" else 16)
        assert row["write_calls"] >= 4096 // row["queue_peak"]
        rows.append(row)
        print(json.dumps(dict(pair=pair+1, **row)))
assert len({r["hash"] for r in rows}) == 1
print("PASS: three A/B pairs, equal content/count, loss=0; no timing performance claim")
```

### Makefile


```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	python3 ab.py
clean:
	rm -f model
```





```bash
cd labs/t46
make check
```

Kết quả theo oracle: PASS: three A/B pairs, equal content/count, loss=0; no timing performance claim. Sáu JSON có giá trị timing thay đổi theo run; nominal write_calls A=4096, B=256 trong điều kiện không partial/EINTR.. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

model.c bắt đầu mỗi run bằng fd /dev/null, sinh bytes cùng công thức (i+j)*31+k; FNV update theo thứ tự record. ready[j] đặt trước encode, done sau write_all, latency done-ready. Batching giữ 16 records trên stack; queue_peak là số record đang gom, không đo concurrent queue. write_all increment calls cho mỗi syscall, handle EINTR/partial, assertion error abort. Sort latency, nearest-rank 99%, print JSON real measurement. getrusage là cả process lifetime; ru_maxrss KiB Linux, CPU us, wall loop ns, scope khác nhau. ab.py parse từng run, 3 pairs AB/BA/AB, assertions bytes/count=4096, nominal lower bound calls, p99<=max, same hash và no dropped; không assert speed. Mẫu input tự tạo, /dev/null discard, không test actual data arrival, persistence, board energy hay DMA. Dùng CFLAGS không NDEBUG để giữ assertions.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Trong copy sửa formula byte B khác A (ví dụ k+1 chỉ cho B); hash match test phải fail. Sửa rank về N+1 là out-of-bounds, không chạy mutation đó; thay percentile 99 thành 50, thêm unit case 100 phần tử 99 nhỏ/1 lớn để oracle kiểm nearest-rank. Chứng minh test timing không dùng fixed wall values.



```flow
Trace, profiling và observer effect | Đặt event scope, ghi kernel version, lost events, sample period và overhead; so trace off/on cùng workload, có quan hệ timestamp.
DMA, cache coherency và memory ordering | Đọc DMA-API-HOWTO và mapping.c, vẽ owner CPU/device, map/sync/unmap và failure branch; benchmark trên target đúng controller.
Scheduler, PREEMPT_RT và giới hạn real-time | Review sched(7), locktypes; đo distribution guest target có cấu hình, stress/test scope; không claim hard RT từ finite run.
A/B reproducibility và quyết định | Dùng ab.py thu 6 JSON lines, so paired deltas, loss, queue, hash, p99, max; review không giấu outlier và giới hạn.
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| Queue capacity 64, source 100Hz | Khoảng 640ms fill từ empty | So queue peak và age, chạm 500ms deadline trước khi đầy. |
| 99 mẫu 1ms, một mẫu 300ms | P99=1ms, max=300ms | Sort data, count N, max và misses. |
| VmRSS tăng nhưng queue cũng tăng | Chưa chứng minh leak | Drain queue, giữ workload, compare trend và allocation. |
| Batch16 với 4096 record | Nominal 256 writes và cùng bytes | Compare counters, hash, p99, wall và scope. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Lab 2: make -C labs/t46 check > ab.log trong copy; lưu sáu JSON lines và môi trường (uname -a, cc --version, lscpu nếu có). Đọc p99/max theo cặp, tính B-A, ghi median/range, đừng lấy các số đã đo ở host làm expected cố định. Nếu có perf trên Linux guest, cd labs/t46; make model; perf stat -e task-clock,context-switches,page-faults ./model A và B. Nếu permissions không cho, ghi NOT RUN, không chỉnh sysctl. Đọc source kernel/sched/core.c, kernel/dma/mapping.c v6.12; trace event names và context. Lab 3: định nghĩa workload open-loop 100Hz với synthetic timing và queue, hoặc guest service T43 đã chạy; capture /proc/<PID-của-lab>/status khi process đủ lâu, /proc/<PID>/io nếu được quyền. Nếu guest có tracefs và bạn đã được phép, dùng tài liệu ftrace để lập filter riêng, không enable toàn function tracer có tác động host; thử trace off/on. Board thực cần timestamp clock domain, bus captures, power meter và firmware config. Không chuyển scheduler RT trên host. Đo 8h là T47, chưa claim.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Cố định tải CPU, tần suất và cấu hình đo. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Đo RSS, CPU, p99 và số mẫu bị bỏ. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Chọn một thay đổi dựa trên bằng chứng, viết dự đoán. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Tự động thu A/B ba lượt mỗi cấu hình. Ghi artifact, predicted/actual và giới hạn quan sát.
5. So latency khi bật trace và tắt, kiểm tra nhiễu. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Bảo vệ quyết định giữ hoặc bỏ tối ưu. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: B nhanh một lần, chậm lần khác. Một đồng nghiệp đưa ra lời giải nhanh: Chọn best run và bỏ max.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Paired experiment và variance, input invariants trước speed.



```flow
Symptom | B nhanh một lần, chậm lần khác
Hypothesis | Chọn best run và bỏ max.
Contract | Inconclusive nếu noise lớn
Discriminator | Báo 3 cặp, p99/max/loss; thêm runs nếu cần.
Regression | Trong copy sửa formula byte B khác A (ví dụ k+1 chỉ cho B); hash match test phải fail. Sửa rank về N+1 là out-of-bounds, không chạy mutation đó; thay percentile 99 thành 50, thêm unit case 100 phần tử 99 nhỏ/1 lớn để oracle kiểm nearest-rank. Chứng minh test timing không dùng fixed wall values.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Thêm C option batch4 và deadline flush trong một model open-loop, có arrival timestamp, schedule và drop counter. So với A/B ba cặp, hãy đề xuất budget p99/max/loss và energy đo riêng. Viết ADR chấp nhận hoặc từ chối cải tiến dựa trên evidence, không chỉ p50.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Throughput trung bình cao hơn input rate nghĩa không bao giờ rớt frame. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Ghi target rates, burst size, queue capacity, deadline, drop policy và workload; đo queue peak, max, p99 và loss cùng run.. Sau đó review thêm giả định cuối chương: Chỉ chọn lượt chạy đẹp nhất để chứng minh optimization. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích Performance budget và bottleneck bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Throughput record/s, latency acquisition→publication/durable, CPU time, memory high-water, storage bytes/s, năng lượng và drop rate là các metric khác nhau. Deadline phân biệt hard/soft; budget chia cho stages queue, parse, syscall, IO, publish. Capacity chỉ có nghĩa workload xác định và steady-state; input rate cao hơn service rate lâu dài làm backlog tăng. Cần đo khi tải burst, idle, thermal throttling và thiết bị chậm. Energy đo bằng sensor/power meter phù hợp, không suy từ CPU%.
2. Giải thích Latency, percentile và jitter bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Chọn CLOCK_MONOTONIC, lấy acquisition timestamp theo một clock domain; latency là done - ready, không cộng wall-clock timezone. Nearest-rank p99 = sorted value index ceil(0.99*N)-1; phải giữ N và cả max. Jitter có nhiều định nghĩa (period variation hoặc latency spread), ghi rõ dùng gì. Có coordinated omission nếu chỉ phát sample mới sau response, không quan sát queue delay khi service block; benchmark này synchronous, không phải open-loop arrival. Timeout và dropped không loại khỏi báo cáo để làm p99 đẹp.
3. Giải thích CPU, RSS và I/O accounting bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: CPU time = user + system; ratio so wall time của cùng scope và multi-thread có thể >100%. getrusage RUSAGE_SELF user/system và ru_maxrss là lifetime high-water trên Linux theo KiB; wall_ns chỉ đo loop trong fixture, không tính startup/qsort, CPU time gồm toàn process nên không tính ratio trực tiếp từ hai số này. VmRSS trong /proc/PID/status là xấp xỉ current RSS, không giống VmSize; smaps_rollup nếu được quyền cung cấp breakdown. page cache kernel không thuộc RSS process theo cách đơn giản. I/O accounting gồm syscall bytes và actual device I/O, khác nhau.
4. Giải thích Batching, copies và durability trade-off bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: A mỗi record một write, B mỗi 16 record một write_all. write có thể partial hoặc EINTR; retry phần chưa chuyển. Kernel syscall transition có overhead; giảm count không nhất thiết giảm CPU nếu encode/cache/disk chi phối. /dev/null discard mà không giữ file data, hash tính trước syscall chỉ kiểm input; không chứng minh durable bytes. File thực cần record framing, fsync/rotation theo T43, latency tới fsync khác write return. Batch có deadline flush ngoài size, nếu arrival thấp vẫn phải gửi; backpressure/drop accounting không đổi.
5. Giải thích Trace, profiling và observer effect bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: perf stat dùng counters phần mềm hoặc PMU tùy kernel/config/permissions; perf record sampling chỉ chỉ ra hot paths theo event và tần suất, không tự chứng minh causal latency. tracefs/ftrace có events và ring buffers per CPU, timestamp/cpu context; lost events và filter/overhead cần ghi. Sched trace có wakeup→switch, IRQ entry→exit, block IO issue→complete; match identifier ở đúng layer. Không bật toàn kernel tracer trên host sản xuất. Instrument tối thiểu, đo A/B trace on/off, giữ workload.
6. Giải thích DMA, cache coherency và memory ordering bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Driver dùng DMA API tạo DMA mapping và dma_addr_t phù hợp device/IOMMU, không lấy CPU virtual address cast sang bus address. Coherent allocation giúp CPU/device thấy cập nhật nhưng không bảo đảm sequence các store; descriptor fields và ownership bit cần barrier theo contract (ví dụ dma_wmb). Streaming mapping dùng dma_map_* với direction, sync_for_cpu/device hoặc unmap theo ownership khi cần, kiểm dma_mapping_error, không touch buffer khi device sở hữu ngoài API quy định. DMA setup/interrupt/cache sync có overhead; small frame có thể không hiệu quả.
7. Giải thích Scheduler, PREEMPT_RT và giới hạn real-time bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Linux scheduler phân lớp, SCHED_OTHER/CFS hoặc EEVDF theo kernel, RT FIFO/RR có priority và semantics khác, SCHED_DEADLINE admission. PREEMPT_RT chuyển nhiều interrupt sang thread và đổi semantics spinlock_t; raw_spinlock_t và non-threaded regions vẫn có constraints. Priority inversion cần thiết kế lock/protocol phù hợp, blocking IO hoặc page fault vẫn có thể gây latency. RT task busy loop có thể starve hệ thống; không đổi policy/priority trên host. Per-device latency phụ thuộc firmware, thermal, bus arbitration, irq affinity, scheduler load và driver.
8. Giải thích A/B reproducibility và quyết định bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Cố định build flags, data pattern, N, environment và measurement definition. Randomize hoặc alternate thứ tự, warmup có protocol, chạy nhiều pairs, report variance/median/range, outliers có lý do nhưng không xóa tùy ý. Fixture chạy ba cặp AB/BA/AB; ba cặp đủ bài tập không đủ power thống kê cho conclusion rộng. Hash input FNV không xác thực, equal hash cộng count là sanity check, không chứng minh byte equality tuyệt đối. Giữ raw JSON, compare expected syscall count nếu không partial, không assert fast.

### Checklist kiến thức

- Performance requirements, CPU/RAM/storage and energy budget
- Latency/throughput/jitter metrics, baseline and workload
- perf, trace, top/proc and queue/IO instrumentation
- Bottleneck analysis, cache/copy/layout trade-offs
- Scheduling and real-time limitations, PREEMPT_RT overview
- Compare measured changes, reproducibility and confidence

### Tóm tắt

Performance budget và bottleneck: Tách yêu cầu kỹ thuật thành giới hạn có đơn vị, workload và cửa sổ quan sát.; Latency, percentile và jitter: Average che tail; định nghĩa timestamp và tập mẫu trước khi tính.; CPU, RSS và I/O accounting: CPU%, memory và wall time đo các khía cạnh khác nhau.; Batching, copies và durability trade-off: Gom record giảm lời gọi nhưng thêm queue wait, memory và failure window.; Trace, profiling và observer effect: Đo ở đúng tầng để xác định thời gian mất ở đâu; thiết bị đo cũng làm hệ thống đổi hành vi.; DMA, cache coherency và memory ordering: DMA giúp device chuyển dữ liệu không cần CPU copy từng byte, nhưng ownership và ordering vẫn cần đúng.; Scheduler, PREEMPT_RT và giới hạn real-time: Real-time là deadline dự đoán được, không chỉ chạy nhanh.; A/B reproducibility và quyết định: Đổi đúng một yếu tố, bảo toàn đầu ra, và chấp nhận kết quả chưa đủ chứng cứ..

Bước tiếp theo: P5 • độ tin cậy và phát hành. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
