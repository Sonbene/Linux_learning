## 1. Bài toán kỹ thuật và đích đến

Một gateway công nghiệp nhỏ nhận dữ liệu nhiệt độ, chuẩn hóa record, lưu cục bộ, cung cấp trạng thái cho lớp giám sát. Đây là đồ án kỹ thuật không phải thiết bị bảo vệ an toàn. Đừng bắt đầu bằng chọn framework hoặc tạo driver riêng. Đầu tiên vẽ ranh giới giữa cảm biến và Linux, giữa driver và service, giữa dữ liệu tạm thời và dữ liệu bền vững. Ta giả định nguồn input 10 Hz, nhiệt độ hợp lệ từ −40 đến 125 °C, freshness mục tiêu 500 ms, queue fixture 4 record và bộ nhớ giới hạn. Giá trị này là yêu cầu giả định để kiểm thiết kế, không phải đặc tính mặc định Linux hoặc cảm biến. Model chạy một thread, không có network, không thực sự lưu file. Dùng nó để tìm ra yêu cầu chưa rõ trước khi đầu tư tích hợp.

Đầu ra của tuần: 6 yêu cầu định lượng, 2 ADR, sơ đồ, danh sách tính năng bỏ và đường phục hồi. Mục tiêu: Đóng phạm vi gateway để có thể nghiệm thu trong 8 tuần. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: Sản phẩm nào cần tách điều khiển khỏi Linux? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Phần model dùng giá trị tự tạo để luyện cách suy luận, không phải log, số đo hoặc driver thật.

### Hợp đồng đầu ra

- Gateway requirements, use cases and explicit acceptance criteria
- Architecture: input, queue, storage, control and observability
- Hardware choice, power, memory, network and constraints
- Interfaces, ownership, failure modes and threat model
- Project milestones, dependency graph, risk register and test plan
- Design review, make/buy/reuse trade-offs and decision record

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ Requirement traceability tới Acceptance & integration plan, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
Requirement traceability | Yêu cầu phải có điều kiện và kết quả kiểm được; không dùng từ ổn định chung chung.
Architecture & boundaries | Mỗi khối có nhiệm vụ, giao diện và failure policy rõ.
Data ownership & durability | ACCEPTED trong RAM khác COMMITTED tới storage bền.
Bounded queue & backpressure | Khi consumer chậm, buffer hữu hạn buộc phải quyết định.
Health & fault policy | Biết gateway khỏe không chỉ dựa vào process còn sống.
Hardware & resource budgets | Kiến trúc chạy được trên laptop chưa chứng minh vừa board.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| Requirement traceability | Yêu cầu phải có điều kiện và kết quả kiểm được; không dùng từ ổn định chung chung. | Ma trận R→design→test→artifact; mỗi requirement ghi PASS, FAIL hoặc NOT RUN theo môi trường thực. |
| Architecture & boundaries | Mỗi khối có nhiệm vụ, giao diện và failure policy rõ. | Contract từng boundary: range, ownership, error, timeout, lifetime; mock một boundary mỗi test. |
| Data ownership & durability | ACCEPTED trong RAM khác COMMITTED tới storage bền. | Lập state accepted/in-flight/committed/failed; test crash/restart, partial write, ENOSPC trong guest file sandbox. |
| Bounded queue & backpressure | Khi consumer chậm, buffer hữu hạn buộc phải quyết định. | Test empty, full, wrap-around, drain/recovery, sequence gaps; đo độ dài stall cần chịu và memory budget. |
| Health & fault policy | Biết gateway khỏe không chỉ dựa vào process còn sống. | Health snapshot gắn monotonic timestamp; input invalid, stall, recovery và reboot là test riêng. |
| Hardware & resource budgets | Kiến trúc chạy được trên laptop chưa chứng minh vừa board. | Artifact: board revision, config, memory measurement, sample duration, disk usage và tuổi lưu trữ; host fixture không đo chúng. |
| ADR & trust boundary | Quyết định thiết kế tốt giải thích vì sao không chọn phương án khác. | Review ADR gồm context, decision, alternatives, consequences và conditions to revisit; test quyền least privilege và config malformed trong môi trường riêng. |
| Acceptance & integration plan | Một đồ án cần test ở từng tầng và tiêu chí demo trước code. | Checklist test IDs, repeatability, predicted/actual, negative case, artifacts và open issues. Nêu criteria fail thay vì chỉ lời khen. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. Requirement traceability

### Hiểu từ trực quan

Yêu cầu phải có điều kiện và kết quả kiểm được; không dùng từ ổn định chung chung.

Đặt mã R1 lấy mẫu mục tiêu 10 Hz, R2 range hợp lệ, R3 queue bounded, R4 FIFO các record accepted, R5 lỗi storage không làm mất silently, R6 trạng thái freshness không quá 500 ms. Với mỗi requirement ghi tolerance, điều kiện load, môi trường và test ID. Fixture chỉ chứng minh R2–R5 ở mức model; R1 và R6 cần thời gian thật.

### Ví dụ và cơ chế thực thi

Với khoảng lấy mẫu 100 ms, test guest ghi sequence và monotonic timestamp; không kết luận chính xác tần số từ số vòng while. Tách loss do nguồn, queue overflow, storage và publish.

### Ngộ nhận cần bác bỏ

Có một demo in dữ liệu là đủ acceptance toàn bộ gateway.

### Dấu vết cần kiểm

Ma trận R→design→test→artifact; mỗi requirement ghi PASS, FAIL hoặc NOT RUN theo môi trường thực.

## 4. Architecture & boundaries

### Hiểu từ trực quan

Mỗi khối có nhiệm vụ, giao diện và failure policy rõ.

Data plane: hwmon hoặc IIO adapter → sample validation → bounded queue → storage writer → output. Control plane: cấu hình, start/stop, health. Observability đọc counter/snapshot, không được biến logging thành một đường blocking không giới hạn. Chọn API kernel hiện có trước khi viết driver; xác nhận ABI cho đúng sensor.

### Ví dụ và cơ chế thực thi

Adapter trả error cùng source identity; sample mang sequence, monotonic ms, milli-degree và valid. Không đưa file descriptor sensor hay pointer stack vào queue; truyền value nhỏ hoặc định nghĩa rõ ownership khi dùng buffer.

### Ngộ nhận cần bác bỏ

Bất kỳ module nào cũng có thể mở lại device và sửa config tùy ý.

### Dấu vết cần kiểm

Contract từng boundary: range, ownership, error, timeout, lifetime; mock một boundary mỗi test.

## 5. Data ownership & durability

### Hiểu từ trực quan

ACCEPTED trong RAM khác COMMITTED tới storage bền.

Producer gán sequence trước khi enqueue, queue sao chép struct value; consumer sở hữu snapshot khi pop. Model pop chỉ được chạy khi storage_ok true (giả thiết mock). Thực tế cần peek/reserve, write, check length, fsync theo durability contract rồi ack/dequeue; crash giữa commit và ack có thể phát lại, cần định danh/dedup. fsync file không tự bảo đảm metadata directory của rename.

### Ví dụ và cơ chế thực thi

Record seq=10 đã nằm queue nhưng chưa flush, power loss có thể mất; đừng báo durable. Storage full phải làm rõ pause/drop, retry bounded và observable.

### Ngộ nhận cần bác bỏ

pop thành công chứng minh record đã ghi vào flash bền vững.

### Dấu vết cần kiểm

Lập state accepted/in-flight/committed/failed; test crash/restart, partial write, ENOSPC trong guest file sandbox.

## 6. Bounded queue & backpressure

### Hiểu từ trực quan

Khi consumer chậm, buffer hữu hạn buộc phải quyết định.

Circular FIFO giữ head, used và tail=(head+used)%CAP; full không overwrite accepted trong drop-newest policy. Drop counter tăng riêng với invalid sample; không block vô hạn acquisition. Tùy ứng dụng có thể chọn drop-oldest để ưu tiên freshness hoặc block với timeout; ADR phải ghi trade-off.

### Ví dụ và cơ chế thực thi

CAP=4, bốn sample seq0..3; seq4 đến khi full bị từ chối, drops=1; sau recovery drain 0..3. Thêm writer/reader thực cần đồng bộ và kiểm invariant, model không thread-safe.

### Ngộ nhận cần bác bỏ

Tăng queue đến khi hết RAM sẽ solve mọi storage outage.

### Dấu vết cần kiểm

Test empty, full, wrap-around, drain/recovery, sequence gaps; đo độ dài stall cần chịu và memory budget.

## 7. Health & fault policy

### Hiểu từ trực quan

Biết gateway khỏe không chỉ dựa vào process còn sống.

Tách source_ok, storage_ok, freshness, last_error, accepted/dropped/invalid, queue occupancy, last committed seq. Tuổi mẫu dùng monotonic cùng boot, không subtract timestamp giữa hai máy. Failure policy được chọn theo use case: degraded có thể lưu nhưng không report healthy; stale sample không được coi mới.

### Ví dụ và cơ chế thực thi

Nếu sensor ngắt, process service vẫn running và last_value còn 25 °C, age=900 ms vượt ngưỡng 500 → stale. Khi recover xóa health lỗi theo điều kiện xác nhận, không reset counters tùy ý.

### Ngộ nhận cần bác bỏ

Service active đồng nghĩa dữ liệu mới và storage OK.

### Dấu vết cần kiểm

Health snapshot gắn monotonic timestamp; input invalid, stall, recovery và reboot là test riêng.

## 8. Hardware & resource budgets

### Hiểu từ trực quan

Kiến trúc chạy được trên laptop chưa chứng minh vừa board.

Đọc sơ đồ board/datasheet, bus rate, nguồn/power sequencing, storage endurance, thermal, RAM và boot budget. I²C sample rate còn tùy conversion time, bus contention và scheduler; 10 Hz yêu cầu end-to-end deadline chứ không chỉ clock I²C. Ghi budget và measurement method trước.

### Ví dụ và cơ chế thực thi

CAP=4 chỉ nắm 4 record, payload RAM = 4*sizeof(sample) chưa gồm overhead. Dùng sizeof khi build target để tính padding; không dựa trên ABI host. Không ghi flash thường xuyên không giới hạn.

### Ngộ nhận cần bác bỏ

Dữ liệu 16 byte trên giấy chắc chắn struct target chính xác 16 byte.

### Dấu vết cần kiểm

Artifact: board revision, config, memory measurement, sample duration, disk usage và tuổi lưu trữ; host fixture không đo chúng.

## 9. ADR & trust boundary

### Hiểu từ trực quan

Quyết định thiết kế tốt giải thích vì sao không chọn phương án khác.

ADR 001 dùng kernel hwmon ABI hoặc adapter chuẩn thay custom driver khi phần cứng đã hỗ trợ; giảm maintenance nhưng phải kiểm quyền và units. ADR 002 drop newest bounded để bảo toàn accepted FIFO, chấp nhận gaps có counter; nếu yêu cầu chỉ newest, đổi policy và oracle. Chỉ service cần thiết có quyền truy cập device, config được validate, output read-only với người tiêu thụ.

### Ví dụ và cơ chế thực thi

Ràng buộc input size/range, file directory ownership và quyền tối thiểu; không nhận chuỗi command từ network. Ghi threat model defensive: nguồn dữ liệu lỗi, cấu hình sai, storage đầy, stale health.

### Ngộ nhận cần bác bỏ

Có root cho mọi service sẽ giảm bug và dễ bảo trì hơn.

### Dấu vết cần kiểm

Review ADR gồm context, decision, alternatives, consequences và conditions to revisit; test quyền least privilege và config malformed trong môi trường riêng.

## 10. Acceptance & integration plan

### Hiểu từ trực quan

Một đồ án cần test ở từng tầng và tiêu chí demo trước code.

Thứ tự phụ thuộc: xác định requirements → interface → model → adapter guest → image → board → soak. Host tests nhanh bắt contract; integration guest bắt ABI và startup; hardware test cần đúng board; release gate đọc manifest, logs và known limitations. Định nghĩa tolerance và test duration có lý do, không dùng số giả.

### Ví dụ và cơ chế thực thi

Chọn test R4: inject seq0..3, queue full, stall storage, recover, drain đúng seq và drops=1. Test R1 riêng thu timestamp và deadline misses ở điều kiện load đã ghi; không trộn oracle hai bài.

### Ngộ nhận cần bác bỏ

Tất cả assertion host qua tức là test hardware và acceptance hoàn tất.

### Dấu vết cần kiểm

Checklist test IDs, repeatability, predicted/actual, negative case, artifacts và open issues. Nêu criteria fail thay vì chỉ lời khen.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Khoảng lấy mẫu :: T = frac(1000 ms;10) = 100 ms :: Mục tiêu 10 Hz; không cam kết scheduler deadline.
Queue capacity :: N = 4; B = 4 × sizeof(sample) :: Storage payload RAM; không gồm service overhead.
```

```formula
Thời gian đệm lý tưởng :: 4 × 100 ms = 400 ms :: Từ queue rỗng, phase/consumer timing ảnh hưởng; không bảo đảm outage SLA.
Tail wrap :: tail = (head + used) % 4 :: Chỉ ghi nếu used nhỏ hơn CAP; full không overwrite.
Freshness :: age = now_mono − sample_mono; age > 500 ms :: Policy stale; cùng clock và cùng boot.
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| Queue vừa full với seq0..3, source gửi seq4 | Reject seq4, drops=1, used=4 | Queue phải tự động grow để không mất sample. |
| Adapter phát nhiệt độ 999999 milli-degree | Reject invalid ngay, không enqueue | valid=true nghĩa bất kỳ số nào cũng hợp lệ. |
| Consumer gặp storage failure | Giữ nguyên queue và không pop | Pop rồi retry vô hạn vẫn bảo toàn mọi record. |
| Storage hồi phục | Drain seq0,1,2,3 đúng FIFO, không lặp | In log nhiều thread chứng minh FIFO. |
| Last sample age 900ms | Stale, mặc dù service chạy | Process running thì health luôn tốt. |
| Guest dùng CAP4 và target ABI khác | Đo sizeof trên target, không áp host RAM | Payload size trên giấy bằng tổng RAM service. |
| Crash sau ghi trước ack | Có khả năng duplicate khi retry; cần idempotency | fsync xong là không bao giờ duplicate. |
| Host model báo PASS nhưng board chưa có | Chỉ pass contract host; hardware NOT RUN | Acceptance hoàn thành và sẵn sàng production. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: Queue vừa full với seq0..3, source gửi seq4

### Prediction

Giả sử chỉ có điều kiện này: Queue vừa full với seq0..3, source gửi seq4. Kết quả dự kiến: Reject seq4, drops=1, used=4. Để giải thích phải truy lại khái niệm Requirement traceability, không chỉ nhớ đáp án. Drop-newest bảo toàn thứ tự record accepted; không overwrite head.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Queue phải tự động grow để không mất sample.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So snapshot từng slot và counter trước/sau.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So snapshot từng slot và counter trước/sau.

## 14. Tình huống 2: Adapter phát nhiệt độ 999999 milli-degree

### Prediction

Giả sử chỉ có điều kiện này: Adapter phát nhiệt độ 999999 milli-degree. Kết quả dự kiến: Reject invalid ngay, không enqueue. Để giải thích phải truy lại khái niệm Architecture & boundaries, không chỉ nhớ đáp án. R2 range explicit, valid flag không đủ để tin data.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: valid=true nghĩa bất kỳ số nào cũng hợp lệ.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test hai biên −40000 và 125000, ngoài mỗi biên một đơn vị.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test hai biên −40000 và 125000, ngoài mỗi biên một đơn vị.

## 15. Tình huống 3: Consumer gặp storage failure

### Prediction

Giả sử chỉ có điều kiện này: Consumer gặp storage failure. Kết quả dự kiến: Giữ nguyên queue và không pop. Để giải thích phải truy lại khái niệm Data ownership & durability, không chỉ nhớ đáp án. Model storage_ok là precondition, không phải durability acknowledgment thực.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Pop rồi retry vô hạn vẫn bảo toàn mọi record.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Feed storage_ok=false, so used/head/snapshot; thiết kế ack stage ngoài model.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Feed storage_ok=false, so used/head/snapshot; thiết kế ack stage ngoài model.

## 16. Tình huống 4: Storage hồi phục

### Prediction

Giả sử chỉ có điều kiện này: Storage hồi phục. Kết quả dự kiến: Drain seq0,1,2,3 đúng FIFO, không lặp. Để giải thích phải truy lại khái niệm Bounded queue & backpressure, không chỉ nhớ đáp án. head tăng modulo CAP, used giảm.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: In log nhiều thread chứng minh FIFO.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Assert thứ tự tại điểm pop, không dựa vào printf sau unlock.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Assert thứ tự tại điểm pop, không dựa vào printf sau unlock.

## 17. Tình huống 5: Last sample age 900ms

### Prediction

Giả sử chỉ có điều kiện này: Last sample age 900ms. Kết quả dự kiến: Stale, mặc dù service chạy. Để giải thích phải truy lại khái niệm Health & fault policy, không chỉ nhớ đáp án. Deadline freshness khác liveness; age cần cùng monotonic domain.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Process running thì health luôn tốt.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Tạo clock giả và threshold 500ms; kiểm == biên theo policy.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Tạo clock giả và threshold 500ms; kiểm == biên theo policy.

## 18. Tình huống 6: Guest dùng CAP4 và target ABI khác

### Prediction

Giả sử chỉ có điều kiện này: Guest dùng CAP4 và target ABI khác. Kết quả dự kiến: Đo sizeof trên target, không áp host RAM. Để giải thích phải truy lại khái niệm Hardware & resource budgets, không chỉ nhớ đáp án. Padding/ABI và runtime overhead phụ thuộc toolchain/config.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Payload size trên giấy bằng tổng RAM service.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Cross-build size, quan sát RSS board với cùng load.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Cross-build size, quan sát RSS board với cùng load.

## 19. Tình huống 7: Crash sau ghi trước ack

### Prediction

Giả sử chỉ có điều kiện này: Crash sau ghi trước ack. Kết quả dự kiến: Có khả năng duplicate khi retry; cần idempotency. Để giải thích phải truy lại khái niệm ADR & trust boundary, không chỉ nhớ đáp án. Durability và ack là hai event khác nhau, transaction không tự có.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: fsync xong là không bao giờ duplicate.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Fault injection trong disposable directory; kiểm record ID sau recovery.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Fault injection trong disposable directory; kiểm record ID sau recovery.

## 20. Tình huống 8: Host model báo PASS nhưng board chưa có

### Prediction

Giả sử chỉ có điều kiện này: Host model báo PASS nhưng board chưa có. Kết quả dự kiến: Chỉ pass contract host; hardware NOT RUN. Để giải thích phải truy lại khái niệm Acceptance & integration plan, không chỉ nhớ đáp án. Bằng chứng không vượt ranh giới đo; no actual storage/network in model.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Acceptance hoàn thành và sẵn sàng production.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Ma trận R1–R6 cùng test tier, log, missing evidence và owner.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Ma trận R1–R6 cùng test tier, log, missing evidence và owner.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
/* Requirements executable example: bounded FIFO, drop newest, health. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

enum { CAP=4 };
struct sample { uint64_t seq,ms; int milli; bool valid; };
struct gateway { struct sample q[CAP]; unsigned head,used,drops; bool storage_ok; };
static bool push(struct gateway *g,struct sample s)
{
    if (!s.valid || s.milli < -40000 || s.milli > 125000) return false;
    if (g->used==CAP) { g->drops++; return false; }
    g->q[(g->head+g->used)%CAP]=s; g->used++;
    return true;
}
static bool pop(struct gateway *g,struct sample *s)
{
    if (!g->storage_ok || !g->used) return false;
    *s=g->q[g->head]; g->head=(g->head+1)%CAP; g->used--;
    return true;
}
int main(void)
{
    struct gateway g={.storage_ok=true};
    struct sample s;
    for(unsigned i=0;i<CAP;++i)
        assert(push(&g,(struct sample){i,i*100,25000,true}));
    assert(!push(&g,(struct sample){4,400,25000,true}) && g.drops==1);
    g.storage_ok=false; assert(!pop(&g,&s) && g.used==CAP);
    g.storage_ok=true;
    for(unsigned i=0;i<CAP;++i) assert(pop(&g,&s) && s.seq==i);
    assert(!pop(&g,&s));
    assert(!push(&g,(struct sample){5,500,999999,true}));
    puts("PASS: bounded queue, ordered drain, storage failure retains data, drop observable");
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
cd labs/t41
make check
```

Kết quả theo oracle: PASS: bounded queue, ordered drain, storage failure retains data, drop observable. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

push kiểm valid và milli trước capacity; sample invalid trả false nhưng không tăng drops (production cần invalid counter riêng). g.q nhận struct copy, head không đổi khi enqueue. pop chỉ thành công khi storage_ok và used>0; không có actual I/O. main inject bốn record và một overflow, giữ queue khi fail, drain đúng thứ tự sau recovery, kiểm empty và invalid. Hãy bổ sung test wrap-around: enqueue 0..3, pop hai, push 5 và 6, drain 2,3,5,6. Sequence không phải chỉ số slot. Với concurrency thật cần lock/atomic protocol; nếu consumer chạy nhiều thread, storage commit ordering không tự theo FIFO.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Trong bản copy bỏ kiểm storage_ok hoặc sửa full thành overwrite; test state preservation và sequence FIFO phải bắt lỗi. Khôi phục, thêm boundary range, wrap-around và counter test.



```flow
Contract | Yêu cầu phải có điều kiện và kết quả kiểm được; không dùng từ ổn định chung chung.
Implementation | ACCEPTED trong RAM khác COMMITTED tới storage bền.
State | Khi consumer chậm, buffer hữu hạn buộc phải quyết định.
Verification | Kiến trúc chạy được trên laptop chưa chứng minh vừa board.
Regression | Negative test trong bản copy, chạy lại oracle độc lập
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| Queue vừa full với seq0..3, source gửi seq4 | Reject seq4, drops=1, used=4 | So snapshot từng slot và counter trước/sau. |
| Adapter phát nhiệt độ 999999 milli-degree | Reject invalid ngay, không enqueue | Test hai biên −40000 và 125000, ngoài mỗi biên một đơn vị. |
| Consumer gặp storage failure | Giữ nguyên queue và không pop | Feed storage_ok=false, so used/head/snapshot; thiết kế ack stage ngoài model. |
| Storage hồi phục | Drain seq0,1,2,3 đúng FIFO, không lặp | Assert thứ tự tại điểm pop, không dựa vào printf sau unlock. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Lab 2: tự viết requirements.md và contracts.md, vẽ sơ đồ data/control plane, tạo test matrix R1–R6 và hai ADR như phần trên. Trên guest chỉ đọc inventory /sys/class/hwmon và xác định đúng device theo name/device; chưa có sensor thì fixture file trong thư mục temp. Viết adapter mock trả range/error/seq+monotonic, không tự tạo sysfs. Lab 3: trong VM đã chuẩn bị, chọn workload thu 1000 timestamp, simulate slow consumer với file fixture, xác định deadline misses và loss. Test partial-write và restart bằng mock, không fill disk thật. Bản thiết kế phải ghi busy retry bound, durability policy, identity và health output. Không có board thì để phần hardware test NOT RUN.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Xác định bên dùng, chu kỳ lấy mẫu và rủi ro. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Viết ma trận yêu cầu → test → bằng chứng. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Chọn module upstream, vẽ ranh giới IPC và storage. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Tự viết hợp đồng sample, health và giới hạn queue. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Review khi nguồn dữ liệu im lặng và đĩa hết chỗ. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Thuyết trình trade-off, cắt mục ngoài phạm vi. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: Host model báo PASS nhưng board chưa có. Một đồng nghiệp đưa ra lời giải nhanh: Acceptance hoàn thành và sẵn sàng production.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Bằng chứng không vượt ranh giới đo; no actual storage/network in model.



```flow
Symptom | Host model báo PASS nhưng board chưa có
Hypothesis | Acceptance hoàn thành và sẵn sàng production.
Contract | Chỉ pass contract host; hardware NOT RUN
Discriminator | Ma trận R1–R6 cùng test tier, log, missing evidence và owner.
Regression | Trong bản copy bỏ kiểm storage_ok hoặc sửa full thành overwrite; test state preservation và sequence FIFO phải bắt lỗi. Khôi phục, thêm boundary range, wrap-around và counter test.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Thiết kế ma trận R1–R6, bổ sung mock durability ack và crash/replay scenario. Dùng sample ID làm oracle; ghi hai ADR, một risk table và kế hoạch test host/guest/hardware. Không cần thiết bị thật để hoàn thành thiết kế.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Có một demo in dữ liệu là đủ acceptance toàn bộ gateway. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Ma trận R→design→test→artifact; mỗi requirement ghi PASS, FAIL hoặc NOT RUN theo môi trường thực.. Sau đó review thêm giả định cuối chương: Tất cả assertion host qua tức là test hardware và acceptance hoàn tất. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích Requirement traceability bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Đặt mã R1 lấy mẫu mục tiêu 10 Hz, R2 range hợp lệ, R3 queue bounded, R4 FIFO các record accepted, R5 lỗi storage không làm mất silently, R6 trạng thái freshness không quá 500 ms. Với mỗi requirement ghi tolerance, điều kiện load, môi trường và test ID. Fixture chỉ chứng minh R2–R5 ở mức model; R1 và R6 cần thời gian thật.
2. Giải thích Architecture & boundaries bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Data plane: hwmon hoặc IIO adapter → sample validation → bounded queue → storage writer → output. Control plane: cấu hình, start/stop, health. Observability đọc counter/snapshot, không được biến logging thành một đường blocking không giới hạn. Chọn API kernel hiện có trước khi viết driver; xác nhận ABI cho đúng sensor.
3. Giải thích Data ownership & durability bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Producer gán sequence trước khi enqueue, queue sao chép struct value; consumer sở hữu snapshot khi pop. Model pop chỉ được chạy khi storage_ok true (giả thiết mock). Thực tế cần peek/reserve, write, check length, fsync theo durability contract rồi ack/dequeue; crash giữa commit và ack có thể phát lại, cần định danh/dedup. fsync file không tự bảo đảm metadata directory của rename.
4. Giải thích Bounded queue & backpressure bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Circular FIFO giữ head, used và tail=(head+used)%CAP; full không overwrite accepted trong drop-newest policy. Drop counter tăng riêng với invalid sample; không block vô hạn acquisition. Tùy ứng dụng có thể chọn drop-oldest để ưu tiên freshness hoặc block với timeout; ADR phải ghi trade-off.
5. Giải thích Health & fault policy bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Tách source_ok, storage_ok, freshness, last_error, accepted/dropped/invalid, queue occupancy, last committed seq. Tuổi mẫu dùng monotonic cùng boot, không subtract timestamp giữa hai máy. Failure policy được chọn theo use case: degraded có thể lưu nhưng không report healthy; stale sample không được coi mới.
6. Giải thích Hardware & resource budgets bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Đọc sơ đồ board/datasheet, bus rate, nguồn/power sequencing, storage endurance, thermal, RAM và boot budget. I²C sample rate còn tùy conversion time, bus contention và scheduler; 10 Hz yêu cầu end-to-end deadline chứ không chỉ clock I²C. Ghi budget và measurement method trước.
7. Giải thích ADR & trust boundary bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: ADR 001 dùng kernel hwmon ABI hoặc adapter chuẩn thay custom driver khi phần cứng đã hỗ trợ; giảm maintenance nhưng phải kiểm quyền và units. ADR 002 drop newest bounded để bảo toàn accepted FIFO, chấp nhận gaps có counter; nếu yêu cầu chỉ newest, đổi policy và oracle. Chỉ service cần thiết có quyền truy cập device, config được validate, output read-only với người tiêu thụ.
8. Giải thích Acceptance & integration plan bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Thứ tự phụ thuộc: xác định requirements → interface → model → adapter guest → image → board → soak. Host tests nhanh bắt contract; integration guest bắt ABI và startup; hardware test cần đúng board; release gate đọc manifest, logs và known limitations. Định nghĩa tolerance và test duration có lý do, không dùng số giả.

### Checklist kiến thức

- Gateway requirements, use cases and explicit acceptance criteria
- Architecture: input, queue, storage, control and observability
- Hardware choice, power, memory, network and constraints
- Interfaces, ownership, failure modes and threat model
- Project milestones, dependency graph, risk register and test plan
- Design review, make/buy/reuse trade-offs and decision record

### Tóm tắt

Requirement traceability: Yêu cầu phải có điều kiện và kết quả kiểm được; không dùng từ ổn định chung chung.; Architecture & boundaries: Mỗi khối có nhiệm vụ, giao diện và failure policy rõ.; Data ownership & durability: ACCEPTED trong RAM khác COMMITTED tới storage bền.; Bounded queue & backpressure: Khi consumer chậm, buffer hữu hạn buộc phải quyết định.; Health & fault policy: Biết gateway khỏe không chỉ dựa vào process còn sống.; Hardware & resource budgets: Kiến trúc chạy được trên laptop chưa chứng minh vừa board.; ADR & trust boundary: Quyết định thiết kế tốt giải thích vì sao không chọn phương án khác.; Acceptance & integration plan: Một đồ án cần test ở từng tầng và tiêu chí demo trước code..

Bước tiếp theo: P5 • image và CI. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
