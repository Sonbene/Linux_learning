## 1. Bài toán kỹ thuật và đích đến

T43 đã đưa mẫu từ adapter tới file segment. Nhưng service chạy được 10.000 mẫu trong điều kiện lý tưởng chưa phải firmware đáng tin. Hãy hình dung cảm biến nhiệt độ vẫn trả 22 °C nhưng thực ra bus đã mất kết nối và GUI lặp lại giá trị cũ. Người dùng phải phân biệt giá trị đo với độ tin cậy. Bài này thiết kế chính sách xử lý lỗi, không chỉ thêm if (ret < 0). Tách kênh thu mẫu, bộ quyết định health và bộ lưu bền; không cho một lỗi vô hạn kéo theo starvation. Trong bài, đầu vào được tạo ở host bằng fake clock, timeout 500 ms và phục hồi ba mẫu liên tục; đó là yêu cầu ví dụ, phải được thay bằng deadline có cơ sở của sản phẩm thật. Không tác động watchdog, thiết bị hoặc filesystem sản xuất. Mốc Linux v6.12 và systemd theo version đã cài.

Đầu ra của tuần: 6 chuyển trạng thái đúng, kiểm chứng outage và recovery trong deadline, 10 restart. Mục tiêu: Giữ hành vi xác định khi chậm, lỗi và restart. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: Cơ chế nào phân biệt dữ liệu cũ với mẫu mới có cùng giá trị? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Fixture dùng dữ liệu tự tạo; chỉ các thao tác và số đo host thực sự thực hiện mới là kết quả host, không phải log hay driver của board.

### Hợp đồng đầu ra

- Error taxonomy, timeout, retry/backoff and bounded queues
- State machine: init/running/degraded/recovering/stopped
- Watchdog, process supervisor and restart lifecycle
- Crash-consistent storage, invalid record and recovery
- Fault injection: disconnected device, malformed frame, slow disk
- Verify no silent loss, safe state and bounded recovery

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ Error taxonomy tới Fault injection và deadline recovery, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
Error taxonomy | Trước hết phân biệt lỗi có thể retry, lỗi cấu hình, dữ liệu lỗi và lỗi không thể giữ contract.
Freshness và identity | Giá trị giống nhau không có nghĩa là cùng mẫu; freshness cần thời điểm và identity.
State machine và safe state | Policy nên là bảng trạng thái và transition rõ, không một tập boolean mâu thuẫn.
Bounded exponential backoff | Khi subsystem hỏng, thử lại có lịch chứ không bận chờ.
Supervisor và watchdog | Supervisor quan sát process; watchdog quan sát progress ở phạm vi được thiết kế.
Crash-consistent segment | Sau restart, chỉ tin prefix đã validate; phần đuôi dở không được suy thành record.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| Error taxonomy | Trước hết phân biệt lỗi có thể retry, lỗi cấu hình, dữ liệu lỗi và lỗi không thể giữ contract. | Ghi errno, operation, số byte đã chuyển, thời điểm, retry attempt, disposition; mô phỏng transient và permanent với cùng return code ở hai context. |
| Freshness và identity | Giá trị giống nhau không có nghĩa là cùng mẫu; freshness cần thời điểm và identity. | Test exact boundary, future, duplicate, out-of-order và reset session; ghi clock source và boot ID. |
| State machine và safe state | Policy nên là bảng trạng thái và transition rõ, không một tập boolean mâu thuẫn. | Write transition table before/after, assert state lẫn health, thử lỗi giữa chuỗi mẫu tốt và storage fail. |
| Bounded exponential backoff | Khi subsystem hỏng, thử lại có lịch chứ không bận chờ. | Đo attempt timestamp và count trong outage; kiểm deadline, cancel và CPU khi không có data. Tổng thời gian phụ thuộc timeout, scheduler và device. |
| Supervisor và watchdog | Supervisor quan sát process; watchdog quan sát progress ở phạm vi được thiết kế. | Đọc systemd.service và watchdog API; thử mock no-progress heartbeat, không mở /dev/watchdog. |
| Crash-consistent segment | Sau restart, chỉ tin prefix đã validate; phần đuôi dở không được suy thành record. | Verify binary golden file, kiểm bit flip, frame đảo thứ tự, EOF đúng biên, hash trước/sau; test production ở guest riêng. |
| Loss accounting và backpressure | Queue đầy, disk chậm hay invalid frame đều phải xuất hiện trong số liệu. | Đối soát sequence, counters, file records và queue cùng snapshot; phân loại intentional retention và unexplained loss. |
| Fault injection và deadline recovery | Một test lỗi tốt cô lập nguyên nhân, có oracle, kiểm phục hồi chứ không chỉ exit code. | Lưu expected state trace, actual, changed input, restart log và limitations; guest qualification đo outage và recovery nhiều lần. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. Error taxonomy

### Hiểu từ trực quan

Trước hết phân biệt lỗi có thể retry, lỗi cấu hình, dữ liệu lỗi và lỗi không thể giữ contract.

errno không chứng minh nguyên nhân vật lý. EINTR khi chưa chuyển byte có thể retry lời gọi; short write đã chuyển một phần thì phải tiến buffer; ETIMEDOUT báo deadline của lớp đó; ENOSPC yêu cầu xử lý tài nguyên chứ không spin. Với I2C, ENXIO có thể do không ACK địa chỉ; EAGAIN có thể là arbitration loss. Lệnh idempotent có thể gửi lại nếu biết side effect, còn lệnh thay đổi state cần transaction ID/đọc lại để tránh thực hiện hai lần.

### Ví dụ và cơ chế thực thi

Đọc cảm biến gặp timeout ba lần: giữ last-good có timestamp, đánh stale, không phát dữ liệu cũ như fresh. Ghi record thất bại sau partial write: không gọi lại cả buffer từ đầu, quarantine segment nếu không thể xác định offset. Phân loại lỗi theo policy chứ không theo số lần log.

### Ngộ nhận cần bác bỏ

Mọi lỗi đều có thể retry đến khi thành công.

### Dấu vết cần kiểm

Ghi errno, operation, số byte đã chuyển, thời điểm, retry attempt, disposition; mô phỏng transient và permanent với cùng return code ở hai context.

## 4. Freshness và identity

### Hiểu từ trực quan

Giá trị giống nhau không có nghĩa là cùng mẫu; freshness cần thời điểm và identity.

CLOCK_MONOTONIC tiến không chịu chỉnh wall clock gián đoạn, nhưng thường không tính suspend; CLOCK_BOOTTIME tính suspend. Timestamp có domain (boot/session), sequence định danh trong session. Không so monotonic giữa reboot. Kiểm future trước subtraction unsigned; age phải nhỏ hơn deadline, kiểm seq tăng và timestamp không giảm. Một mẫu hợp lệ về CRC nhưng cũ vẫn không dùng cho health. Wrap counter phải có contract riêng, không giả sử vô hạn.

### Ví dụ và cơ chế thực thi

Fake time 529 và sample timestamp 30: age 499 pass. Tại 530 age 500 fail. Sample seq=4 ts=730 tại now=1230 fail đúng biên. Replay seq=4 ts=1230 sau khi đã nhận seq=4 fail dù temperature mới. Sau reboot thêm session ID vào key, không dùng last monotonic cũ.

### Ngộ nhận cần bác bỏ

Đồng hồ thời gian thực hoặc giá trị temperature đủ để xác định freshness.

### Dấu vết cần kiểm

Test exact boundary, future, duplicate, out-of-order và reset session; ghi clock source và boot ID.

## 5. State machine và safe state

### Hiểu từ trực quan

Policy nên là bảng trạng thái và transition rõ, không một tập boolean mâu thuẫn.

INIT chưa đủ evidence, startup không sample sau 500ms vào DEGRADED; RECOVERING tích lũy mẫu tốt; RUNNING cho phân phối data; DEGRADED cho biết thiếu freshness hoặc input; FAULT khi contract lưu không thể đảm bảo; STOPPED từ shutdown. Entry action đánh health fail và phân biệt last-known với valid; exit chỉ khi đạt điều kiện. State machine ở một owner hoặc lock; cập nhật snapshot atomic cùng timestamp, tránh reader thấy state mới với sample cũ. FAULT latched trong model, cần manual re-init ở production sau khi kiểm root cause.

### Ví dụ và cơ chế thực thi

Ba mẫu seq 1,2,3 đưa INIT qua RECOVERING tới RUNNING. Khi stale thì DEGRADED; mẫu seq4 hợp lệ mở RECOVERING nhưng duplicate reset streak. Ba mẫu 5,6,7 mới đưa RUNNING. Disk error chuyển FAULT dù sample vẫn tới; STOPPED không nhận thêm. Không biến health thành PID alive.

### Ngộ nhận cần bác bỏ

Có một mẫu tốt là đủ để thông báo phục hồi.

### Dấu vết cần kiểm

Write transition table before/after, assert state lẫn health, thử lỗi giữa chuỗi mẫu tốt và storage fail.

## 6. Bounded exponential backoff

### Hiểu từ trực quan

Khi subsystem hỏng, thử lại có lịch chứ không bận chờ.

Backoff dùng absolute deadline theo monotonic; next attempt = now + delay sau attempt, delay tăng có cap. Nếu scheduling trễ không chạy bù tất cả retry đã qua. Reset delay lúc recovery thật, không khi chỉ thấy một frame. Tách per-attempt timeout và tổng outage budget; clamp arithmetic tránh overflow. Nhiều thiết bị cần jitter có giới hạn để tránh synchronized storm; fixture deterministic không jitter. Poll/epoll hoặc timerfd với deadline và cancellation giúp service idle.

### Ví dụ và cơ chế thực thi

Retry tại 530 ms, 630 ms, 830 ms, 1230 ms, tiếp theo 2030 ms nếu chưa tốt; khoảng 100/200/400/800, không có attempt thứ hai cùng now. Nếu sensor mất điện nhiều giờ chỉ retry <= cap rate và log counter summary, không flood log.

### Ngộ nhận cần bác bỏ

Backoff có cap đồng nghĩa tổng thời gian phục hồi đã được bảo đảm.

### Dấu vết cần kiểm

Đo attempt timestamp và count trong outage; kiểm deadline, cancel và CPU khi không có data. Tổng thời gian phụ thuộc timeout, scheduler và device.

## 7. Supervisor và watchdog

### Hiểu từ trực quan

Supervisor quan sát process; watchdog quan sát progress ở phạm vi được thiết kế.

systemd Restart=on-failure và StartLimitIntervalSec/StartLimitBurst có thể hạn chế crash loop. WatchdogSec kết hợp sd_notify WATCHDOG=1; thông báo chỉ có nghĩa service đã gọi API, cần policy quyết định khi nào feed. Kernel watchdog API qua driver và timeout có semantics nowayout/magic close tùy device. Không chạy watchdog thật trên máy làm việc; reset ngoài dự kiến có thể mất dữ liệu. Heartbeat phải gắn với progress, queue, freshness và khả năng dừng an toàn; supervisor restart không chữa firmware hỏng.

### Ví dụ và cơ chế thực thi

Worker deadlock nhưng thread heartbeat riêng vẫn chạy là false positive. Health snapshot bao gồm last successful acquisition, last durable record, pending count, stage deadline. Supervisor xem không có progress quá budget rồi theo restart policy. SIGTERM ngừng nhận, drain có timeout, ghi summary và thoát; SIGKILL không có cleanup.

### Ngộ nhận cần bác bỏ

Cứ feed watchdog mỗi chu kỳ timer là bảo đảm service khỏe.

### Dấu vết cần kiểm

Đọc systemd.service và watchdog API; thử mock no-progress heartbeat, không mở /dev/watchdog.

## 8. Crash-consistent segment

### Hiểu từ trực quan

Sau restart, chỉ tin prefix đã validate; phần đuôi dở không được suy thành record.

T43 wire 24 byte header EL/version/type, sequence LE32, timestamp LE64, signed milli LE32, FNV-1a LE32. Scanner đọc từng frame, xác nhận magic/version/type/range/checksum và ordering. EOF đúng biên clean; bytes <24 torn; frame đầy nhưng CRC sai corrupt; seq giảm order. FNV chỉ phát hiện lỗi thông thường, không xác thực. Scanner read-only không truncate. Nếu production sửa segment, làm trên copy hoặc controlled recovery, lưu evidence; atomic rename + sync directory tùy FS và thiết bị. fsync success không chứng minh mọi thiết bị lưu thật sau mất điện.

### Ví dụ và cơ chế thực thi

Hai frame valid + 13 byte cuối: count=2 last=(2,20) torn. Mười process mới đọc cùng file đều cho kết quả giống, không thay bytes. Đây là kiểm restart scanner, không phải daemon recovery hay power-cut. Sau reboot, dùng unique session, watermark và duplicate policy; không append tiếp vào partial frame.

### Ngộ nhận cần bác bỏ

File có kích thước chia hết 24 thì mọi frame đều hợp lệ.

### Dấu vết cần kiểm

Verify binary golden file, kiểm bit flip, frame đảo thứ tự, EOF đúng biên, hash trước/sau; test production ở guest riêng.

## 9. Loss accounting và backpressure

### Hiểu từ trực quan

Queue đầy, disk chậm hay invalid frame đều phải xuất hiện trong số liệu.

Phân biệt produced (đã nhận sample valid), persisted (theo contract durability), queued, dropped, invalid input và source gaps. Invariant theo session: produced = persisted + queued + dropped (+ in-flight nếu không tính vào queue). Record đã persisted rồi retire do retention không cộng dropped. Write fail chưa biết durability giữ uncertain, không tự gán persisted; reconcile scan. Policy chọn drop-old/drop-new/block tùy freshness và safety, không vô hạn RAM. Counter wrap/restart cần session ID.

### Ví dụ và cơ chế thực thi

Source 1000 valid, 900 persisted, 64 queued, 36 dropped: balance=1000. 17 invalid frames và 5 sequence gap được tính riêng, không double count. Nếu disk fail khi queue full, state FAULT hoặc DEGRADED theo yêu cầu, health fail ngay; không nâng capacity vô hạn chỉ để che latency.

### Ngộ nhận cần bác bỏ

Không thấy crash nghĩa là không mất sample.

### Dấu vết cần kiểm

Đối soát sequence, counters, file records và queue cùng snapshot; phân loại intentional retention và unexplained loss.

## 10. Fault injection và deadline recovery

### Hiểu từ trực quan

Một test lỗi tốt cô lập nguyên nhân, có oracle, kiểm phục hồi chứ không chỉ exit code.

Fake clock cho time deterministic, gọi advance với giá trị tăng; không fake điều kiện scheduler thật. Inject malformed frame, duplicate, expired, storage failure, disconnection qua adapter boundary. Test transition/liveness riêng: bounded retry, freshness deadline, liên tiếp GOOD, safe state; recovery time đo từ device trở lại tới sample valid thứ ba, không từ lúc supervisor start. Với actual host/board, log monotonic và boot/session; compare same workload.

### Ví dụ và cơ chế thực thi

Nếu GOOD=3, 3 frame đến cách 10 ms, từ mẫu recovery đầu tới mẫu thứ ba 20 ms trong fixture, nhưng tổng recovery kể từ line trở lại còn chờ next retry. Cố ý đổi threshold sang 1 và assertion tại RECOVERING sẽ fail. Test storage fail sau recover thấy FAULT và STOPPED reject.

### Ngộ nhận cần bác bỏ

Một test assertion PASS là chứng nhận daemon tự hồi phục trong mọi môi trường.

### Dấu vết cần kiểm

Lưu expected state trace, actual, changed input, restart log và limitations; guest qualification đo outage và recovery nhiều lần.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Freshness :: age = now - ts; valid iff 0 <= age < 500 ms :: 529-30=499; 530-30=500 fail.
Retry :: d_next = min(2 d, 800 ms) :: Các khoảng 100,200,400,800; deadline cộng theo fake monotonic.
```



```formula
Recovery :: streak >= 3 AND storage_ok :: Tại 3 mẫu cách 10ms, 20ms từ mẫu tốt đầu; không phải tổng recovery bound.
Accounting :: produced = persisted + queued + dropped :: 1000=900+64+36; thêm in-flight nếu snapshot chưa tính.
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| Timeout tại 500 ms | Health fail đúng biên 530 khi last_ts=30 | Phải đợi thêm một sample để báo stale. |
| Sample future và duplicate | Reject, không cập nhật watermark | Cùng nhiệt độ nghĩa là duplicate. |
| Lỗi xen giữa recover | Streak về 0, không healthy | Một sample tốt chuyển RUNNING. |
| Mất kết nối kéo dài | Retry không trước retry_at, cap 800 | Retry càng nhanh recovery càng tốt. |
| Thread sống nhưng không ghi record | Chưa chứng minh healthy | PID tồn tại nên feed watchdog. |
| Torn tail sau process restart | Prefix 2, torn; read-only | Tự thêm byte 0 để recover record. |
| Queue đầy và storage fail | Accounting rõ, safe state | Bỏ counter drop để giữ số liệu đẹp. |
| Mẫu có CRC đúng nhưng thứ tự giảm | Reject, vẫn giữ last good | Checksum đúng thì sample chắc chắn mới. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: Timeout tại 500 ms

### Prediction

Giả sử chỉ có điều kiện này: Timeout tại 500 ms. Kết quả dự kiến: Health fail đúng biên 530 khi last_ts=30. Để giải thích phải truy lại khái niệm Error taxonomy, không chỉ nhớ đáp án. Deadline bao gồm equality; advance quyết định transition kể cả không nhận sample mới.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Phải đợi thêm một sample để báo stale.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So 529 và 530, cùng last sample; kiểm health trước/sau.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So 529 và 530, cùng last sample; kiểm health trước/sau.

## 14. Tình huống 2: Sample future và duplicate

### Prediction

Giả sử chỉ có điều kiện này: Sample future và duplicate. Kết quả dự kiến: Reject, không cập nhật watermark. Để giải thích phải truy lại khái niệm Freshness và identity, không chỉ nhớ đáp án. Nếu now nhỏ hơn ts, phép trừ unsigned underflow; duplicate không được tính là mẫu tốt.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Cùng nhiệt độ nghĩa là duplicate.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Dùng seq khác nhưng value giống, rồi lặp seq, assert streak.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Dùng seq khác nhưng value giống, rồi lặp seq, assert streak.

## 15. Tình huống 3: Lỗi xen giữa recover

### Prediction

Giả sử chỉ có điều kiện này: Lỗi xen giữa recover. Kết quả dự kiến: Streak về 0, không healthy. Để giải thích phải truy lại khái niệm State machine và safe state, không chỉ nhớ đáp án. RECOVERING phải tích lũy ba valid fresh ordered consecutive frames; invalid reset.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Một sample tốt chuyển RUNNING.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So seq4 valid, seq4 duplicate, seq5/6/7; assert mỗi state.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So seq4 valid, seq4 duplicate, seq5/6/7; assert mỗi state.

## 16. Tình huống 4: Mất kết nối kéo dài

### Prediction

Giả sử chỉ có điều kiện này: Mất kết nối kéo dài. Kết quả dự kiến: Retry không trước retry_at, cap 800. Để giải thích phải truy lại khái niệm Bounded exponential backoff, không chỉ nhớ đáp án. Backoff dùng monotonic và state DEGRADED; không loop chờ.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Retry càng nhanh recovery càng tốt.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Gọi hai lần với now=530, lần sau false; advance đúng deadline.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Gọi hai lần với now=530, lần sau false; advance đúng deadline.

## 17. Tình huống 5: Thread sống nhưng không ghi record

### Prediction

Giả sử chỉ có điều kiện này: Thread sống nhưng không ghi record. Kết quả dự kiến: Chưa chứng minh healthy. Để giải thích phải truy lại khái niệm Supervisor và watchdog, không chỉ nhớ đáp án. Progress policy tách process heartbeat và data durability. Supervisor cần startup và runtime semantics.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: PID tồn tại nên feed watchdog.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Capture timestamps và queue counter; giả lập worker ngừng, không bật watchdog thiết bị.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Capture timestamps và queue counter; giả lập worker ngừng, không bật watchdog thiết bị.

## 18. Tình huống 6: Torn tail sau process restart

### Prediction

Giả sử chỉ có điều kiện này: Torn tail sau process restart. Kết quả dự kiến: Prefix 2, torn; read-only. Để giải thích phải truy lại khái niệm Crash-consistent segment, không chỉ nhớ đáp án. Scanner mới không chia sẻ state với lần trước; 13 byte còn lại chưa đủ frame.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Tự thêm byte 0 để recover record.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Chạy subprocess mười lần và compare bytes, corrupt full frame khác torn.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Chạy subprocess mười lần và compare bytes, corrupt full frame khác torn.

## 19. Tình huống 7: Queue đầy và storage fail

### Prediction

Giả sử chỉ có điều kiện này: Queue đầy và storage fail. Kết quả dự kiến: Accounting rõ, safe state. Để giải thích phải truy lại khái niệm Loss accounting và backpressure, không chỉ nhớ đáp án. Bounded memory và counters; persisted chỉ sau publication theo contract.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Bỏ counter drop để giữ số liệu đẹp.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Tính produced-persisted-queued, so records; ghi FAULT khi storage false.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Tính produced-persisted-queued, so records; ghi FAULT khi storage false.

## 20. Tình huống 8: Mẫu có CRC đúng nhưng thứ tự giảm

### Prediction

Giả sử chỉ có điều kiện này: Mẫu có CRC đúng nhưng thứ tự giảm. Kết quả dự kiến: Reject, vẫn giữ last good. Để giải thích phải truy lại khái niệm Fault injection và deadline recovery, không chỉ nhớ đáp án. Integrity không đồng nghĩa sequence/freshness; fixture scanner order boundary.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Checksum đúng thì sample chắc chắn mới.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Dựng seq2 rồi seq1 và kiểm order; timestamp và boot domain riêng.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Dựng seq2 rồi seq1 và kiểm order; timestamp và boot domain riêng.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
enum state { INIT, RUNNING, DEGRADED, FAULT, RECOVERING, STOPPED };
enum { STALE = 500, LIMIT = 800, GOOD = 3 };
struct policy {
    enum state state;
    uint64_t now, last_ts, retry_at;
    unsigned last_seq, streak, delay, rejects;
    bool have, storage_ok;
};
static void advance(struct policy *p, uint64_t now)
{
    assert(now >= p->now && now <= UINT64_MAX - LIMIT);
    p->now = now;
    if (p->state == STOPPED || p->state == FAULT) return;
    if (!p->storage_ok) { p->state = FAULT; p->streak = 0; return; }
    if ((!p->have && now >= STALE) ||
        (p->have && now - p->last_ts >= STALE)) {
        p->state = DEGRADED; p->streak = 0;
    }
}
static bool sample(struct policy *p, unsigned seq, uint64_t ts, bool valid)
{
    if (p->state == STOPPED || p->state == FAULT) return false;
    if (!valid || ts > p->now || p->now - ts >= STALE ||
        (p->have && (seq <= p->last_seq || ts < p->last_ts))) {
        p->rejects++; p->streak = 0;
        if (p->state != INIT) p->state = DEGRADED;
        return false;
    }
    p->have = true; p->last_ts = ts; p->last_seq = seq;
    if (p->state != RUNNING) {
        p->state = RECOVERING;
        if (++p->streak == GOOD) { p->state = RUNNING; p->delay = 100; }
    }
    return true;
}
static bool retry(struct policy *p)
{
    if (p->state != DEGRADED || p->now < p->retry_at) return false;
    p->retry_at = p->now + p->delay;
    if (p->delay < LIMIT) p->delay *= 2;
    return true;
}
static bool health(const struct policy *p)
{
    return p->state == RUNNING && p->storage_ok && p->have &&
        p->now - p->last_ts < STALE;
}
int main(void)
{
    struct policy p = { .state = INIT, .delay = 100, .storage_ok = true };
    assert(!health(&p));
    struct policy empty = p;
    advance(&empty, 499); assert(empty.state == INIT);
    advance(&empty, 500); assert(empty.state == DEGRADED && retry(&empty));
    for (unsigned i = 1; i <= 3; ++i) {
        advance(&p, i * 10); assert(sample(&p, i, i * 10, true));
    }
    assert(p.state == RUNNING && health(&p));
    advance(&p, 529); assert(health(&p));
    advance(&p, 530); assert(p.state == DEGRADED && !health(&p));
    assert(retry(&p) && !retry(&p));
    advance(&p, 630); assert(retry(&p) && p.delay == 400);
    advance(&p, 830); assert(retry(&p) && p.delay == 800);
    advance(&p, 1230); assert(retry(&p) && p.delay == LIMIT);
    assert(!sample(&p, 4, 730, true)); /* exact expiry */
    assert(sample(&p, 4, 1230, true) && p.state == RECOVERING);
    assert(!sample(&p, 4, 1230, true) && p.state == DEGRADED);
    assert(!sample(&p, 5, 1231, true)); /* future */
    assert(!sample(&p, 5, 1229, true)); /* backwards */
    assert(sample(&p, 5, 1230, true));
    advance(&p, 1240); assert(sample(&p, 6, 1240, true));
    advance(&p, 1250); assert(sample(&p, 7, 1250, true));
    assert(health(&p) && p.delay == 100 && p.rejects == 4);
    p.storage_ok = false; advance(&p, 1251);
    assert(p.state == FAULT && !health(&p));
    p.state = STOPPED; advance(&p, 1252);
    assert(!sample(&p, 8, 1252, true) && !retry(&p));
    puts("PASS: six states, expiry boundary, bounded retry, ordered recovery, safe stop");
}
```

### recover.py


```python
"""Read-only scanner of one T43 segment; fixture, not power-loss qualification."""
import json
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

WIRE = 24

def checksum(data):
    h = 2166136261
    for b in data:
        h = ((h ^ b) * 16777619) & 0xffffffff
    return h

def record(seq, ms, milli=22000):
    b = struct.pack("<2sBBIQi", b"EL", 1, 1, seq, ms, milli)
    return b + struct.pack("<I", checksum(b))

def scan(path):
    last = None
    count = 0
    with path.open("rb") as source:
        while True:
            b = source.read(WIRE)
            if not b:
                status = "clean"
                break
            if len(b) != WIRE:
                status = "torn"
                break
            magic, ver, kind, seq, ms, val, crc = struct.unpack("<2sBBIQiI", b)
            if (magic, ver, kind) != (b"EL", 1, 1) or crc != checksum(b[:20]) or not -40000 <= val <= 125000:
                status = "corrupt"
                break
            if last and (seq <= last[0] or ms < last[1]):
                status = "order"
                break
            last = (seq, ms)
            count += 1
    return {"count": count, "last": list(last) if last else None, "status": status}

def main():
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "segment"
        original = record(1, 10) + record(2, 20) + record(3, 30)[:13]
        p.write_bytes(original)
        for _ in range(10):
            actual = json.loads(subprocess.check_output(
                [sys.executable, __file__, "--scan", str(p)], text=True))
            assert actual == {"count": 2, "last": [2, 20], "status": "torn"}
            assert p.read_bytes() == original
        broken = bytearray(record(2, 20))
        broken[16] ^= 1
        p.write_bytes(record(1, 10) + broken)
        assert scan(p)["status"] == "corrupt" and scan(p)["count"] == 1
        p.write_bytes(record(2, 20) + record(1, 10))
        assert scan(p)["status"] == "order"
        p.write_bytes(record(1, 10))
        assert scan(p)["status"] == "clean"
    print("PASS: ten fresh scanner processes; torn tail, corruption and ordering")

if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--scan":
        print(json.dumps(scan(Path(sys.argv[2]))))
    else:
        main()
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
	python3 recover.py
clean:
	rm -f model
```





```bash
cd labs/t44
make check
```

Kết quả theo oracle: PASS: six states, expiry boundary, bounded retry, ordered recovery, safe stop; PASS: ten fresh scanner processes; torn tail, corruption and ordering. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

advance() assert monotonic và giới hạn cộng deadline; STOPPED/FAULT không chuyển ngầm. storage_ok false vào FAULT; stale check theo last_ts nếu have sample; nếu chưa có mẫu, startup timeout tại fake time 500 (đồng hồ bắt đầu 0). sample() kiểm valid, future, age, seq và timestamp bằng OR short-circuit; reject không đổi watermark, reset streak. Chỉ accept làm update. retry() chỉ DEGRADED và now >= retry_at; delay nhân đôi tới LIMIT. health() không chỉ state mà còn storage/freshness. Test tại 529,530 và chuỗi seq4 lỗi minh họa biên. recover.py đọc bytes theo <2sBBIQiI, tính FNV-1a trên đúng 20 byte và mask 32 bit từng bước; subprocess đọc file tạm read-only không kế thừa state. Có checksum/range/order và EOF cases. Model không implement event loop, persistent session ID, safe actuator hay daemon supervisor thật; FAULT recovery cần thiết kế thêm.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Đổi STALE comparison thành > thay >= tại advance, assert state 530 phải fail; đổi GOOD thành 1 thì assert RECOVERING fail. Với Python bỏ checksum check, corrupt test fail. Không chỉnh expected theo bug.



```flow
Supervisor và watchdog | Đọc systemd.service và watchdog API; thử mock no-progress heartbeat, không mở /dev/watchdog.
Crash-consistent segment | Verify binary golden file, kiểm bit flip, frame đảo thứ tự, EOF đúng biên, hash trước/sau; test production ở guest riêng.
Loss accounting và backpressure | Đối soát sequence, counters, file records và queue cùng snapshot; phân loại intentional retention và unexplained loss.
Fault injection và deadline recovery | Lưu expected state trace, actual, changed input, restart log và limitations; guest qualification đo outage và recovery nhiều lần.
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| Timeout tại 500 ms | Health fail đúng biên 530 khi last_ts=30 | So 529 và 530, cùng last sample; kiểm health trước/sau. |
| Sample future và duplicate | Reject, không cập nhật watermark | Dùng seq khác nhưng value giống, rồi lặp seq, assert streak. |
| Lỗi xen giữa recover | Streak về 0, không healthy | So seq4 valid, seq4 duplicate, seq5/6/7; assert mỗi state. |
| Mất kết nối kéo dài | Retry không trước retry_at, cap 800 | Gọi hai lần với now=530, lần sau false; advance đúng deadline. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Lab 2: đọc man clock_gettime, fsync, kernel watchdog-api; ghi bảng clock domain, suspend, wall adjustment và restart. Trong VM đã cài systemd, đọc systemctl show <service-thử-nghiệm> -p Restart -p WatchdogUSec -p NRestarts và journalctl -u <service-thử-nghiệm> --since today nếu service riêng của bạn có tồn tại; không dùng service hệ thống. Tạo timeline mock deadline khi wall-clock jump nhưng monotonic tăng bình thường. Lab 3: áp dụng scanner vào bản copy segment T43 do chính bạn tạo, python3 recover.py --scan /path/to/copy, so sha256sum trước/sau. Nếu thiết kế service riêng trong guest, inject adapter timeout và restart service lab trong VM snapshot, thu sequence, counters, health, boot ID; giữ known-good. Không dùng /dev/watchdog, không thử mất điện/dừng thiết bị thật. Nếu chưa có guest, lập plan và ghi NOT RUN.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Chốt degraded, fault, recovering và normal. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Tạo fake clock và kịch bản lỗi lặp lại. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Thêm backoff hữu hạn, tránh loop tiêu tốn CPU. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Tự viết test restart với record cuối dở dang. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Mô phỏng dữ liệu đến muộn đảo thứ tự và timer jump. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Thi tháng 11, đổi yêu cầu số mẫu tốt để hồi phục. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: Mẫu có CRC đúng nhưng thứ tự giảm. Một đồng nghiệp đưa ra lời giải nhanh: Checksum đúng thì sample chắc chắn mới.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Integrity không đồng nghĩa sequence/freshness; fixture scanner order boundary.



```flow
Symptom | Mẫu có CRC đúng nhưng thứ tự giảm
Hypothesis | Checksum đúng thì sample chắc chắn mới.
Contract | Reject, vẫn giữ last good
Discriminator | Dựng seq2 rồi seq1 và kiểm order; timestamp và boot domain riêng.
Regression | Đổi STALE comparison thành > thay >= tại advance, assert state 530 phải fail; đổi GOOD thành 1 thì assert RECOVERING fail. Với Python bỏ checksum check, corrupt test fail. Không chỉnh expected theo bug.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Thiết kế policy freshness 200 ms và GOOD=4; thêm fake scenario boot/session rollover và storage recovery có operator authorization. Thêm oracle tổng retry count trong 10 giây, kiểm không lặp triệu chứng. Ghi giới hạn khi dữ liệu đến từ clock khác.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Mọi lỗi đều có thể retry đến khi thành công. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Ghi errno, operation, số byte đã chuyển, thời điểm, retry attempt, disposition; mô phỏng transient và permanent với cùng return code ở hai context.. Sau đó review thêm giả định cuối chương: Một test assertion PASS là chứng nhận daemon tự hồi phục trong mọi môi trường. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích Error taxonomy bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: errno không chứng minh nguyên nhân vật lý. EINTR khi chưa chuyển byte có thể retry lời gọi; short write đã chuyển một phần thì phải tiến buffer; ETIMEDOUT báo deadline của lớp đó; ENOSPC yêu cầu xử lý tài nguyên chứ không spin. Với I2C, ENXIO có thể do không ACK địa chỉ; EAGAIN có thể là arbitration loss. Lệnh idempotent có thể gửi lại nếu biết side effect, còn lệnh thay đổi state cần transaction ID/đọc lại để tránh thực hiện hai lần.
2. Giải thích Freshness và identity bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: CLOCK_MONOTONIC tiến không chịu chỉnh wall clock gián đoạn, nhưng thường không tính suspend; CLOCK_BOOTTIME tính suspend. Timestamp có domain (boot/session), sequence định danh trong session. Không so monotonic giữa reboot. Kiểm future trước subtraction unsigned; age phải nhỏ hơn deadline, kiểm seq tăng và timestamp không giảm. Một mẫu hợp lệ về CRC nhưng cũ vẫn không dùng cho health. Wrap counter phải có contract riêng, không giả sử vô hạn.
3. Giải thích State machine và safe state bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: INIT chưa đủ evidence, startup không sample sau 500ms vào DEGRADED; RECOVERING tích lũy mẫu tốt; RUNNING cho phân phối data; DEGRADED cho biết thiếu freshness hoặc input; FAULT khi contract lưu không thể đảm bảo; STOPPED từ shutdown. Entry action đánh health fail và phân biệt last-known với valid; exit chỉ khi đạt điều kiện. State machine ở một owner hoặc lock; cập nhật snapshot atomic cùng timestamp, tránh reader thấy state mới với sample cũ. FAULT latched trong model, cần manual re-init ở production sau khi kiểm root cause.
4. Giải thích Bounded exponential backoff bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Backoff dùng absolute deadline theo monotonic; next attempt = now + delay sau attempt, delay tăng có cap. Nếu scheduling trễ không chạy bù tất cả retry đã qua. Reset delay lúc recovery thật, không khi chỉ thấy một frame. Tách per-attempt timeout và tổng outage budget; clamp arithmetic tránh overflow. Nhiều thiết bị cần jitter có giới hạn để tránh synchronized storm; fixture deterministic không jitter. Poll/epoll hoặc timerfd với deadline và cancellation giúp service idle.
5. Giải thích Supervisor và watchdog bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: systemd Restart=on-failure và StartLimitIntervalSec/StartLimitBurst có thể hạn chế crash loop. WatchdogSec kết hợp sd_notify WATCHDOG=1; thông báo chỉ có nghĩa service đã gọi API, cần policy quyết định khi nào feed. Kernel watchdog API qua driver và timeout có semantics nowayout/magic close tùy device. Không chạy watchdog thật trên máy làm việc; reset ngoài dự kiến có thể mất dữ liệu. Heartbeat phải gắn với progress, queue, freshness và khả năng dừng an toàn; supervisor restart không chữa firmware hỏng.
6. Giải thích Crash-consistent segment bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: T43 wire 24 byte header EL/version/type, sequence LE32, timestamp LE64, signed milli LE32, FNV-1a LE32. Scanner đọc từng frame, xác nhận magic/version/type/range/checksum và ordering. EOF đúng biên clean; bytes <24 torn; frame đầy nhưng CRC sai corrupt; seq giảm order. FNV chỉ phát hiện lỗi thông thường, không xác thực. Scanner read-only không truncate. Nếu production sửa segment, làm trên copy hoặc controlled recovery, lưu evidence; atomic rename + sync directory tùy FS và thiết bị. fsync success không chứng minh mọi thiết bị lưu thật sau mất điện.
7. Giải thích Loss accounting và backpressure bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Phân biệt produced (đã nhận sample valid), persisted (theo contract durability), queued, dropped, invalid input và source gaps. Invariant theo session: produced = persisted + queued + dropped (+ in-flight nếu không tính vào queue). Record đã persisted rồi retire do retention không cộng dropped. Write fail chưa biết durability giữ uncertain, không tự gán persisted; reconcile scan. Policy chọn drop-old/drop-new/block tùy freshness và safety, không vô hạn RAM. Counter wrap/restart cần session ID.
8. Giải thích Fault injection và deadline recovery bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Fake clock cho time deterministic, gọi advance với giá trị tăng; không fake điều kiện scheduler thật. Inject malformed frame, duplicate, expired, storage failure, disconnection qua adapter boundary. Test transition/liveness riêng: bounded retry, freshness deadline, liên tiếp GOOD, safe state; recovery time đo từ device trở lại tới sample valid thứ ba, không từ lúc supervisor start. Với actual host/board, log monotonic và boot/session; compare same workload.

### Checklist kiến thức

- Error taxonomy, timeout, retry/backoff and bounded queues
- State machine: init/running/degraded/recovering/stopped
- Watchdog, process supervisor and restart lifecycle
- Crash-consistent storage, invalid record and recovery
- Fault injection: disconnected device, malformed frame, slow disk
- Verify no silent loss, safe state and bounded recovery

### Tóm tắt

Error taxonomy: Trước hết phân biệt lỗi có thể retry, lỗi cấu hình, dữ liệu lỗi và lỗi không thể giữ contract.; Freshness và identity: Giá trị giống nhau không có nghĩa là cùng mẫu; freshness cần thời điểm và identity.; State machine và safe state: Policy nên là bảng trạng thái và transition rõ, không một tập boolean mâu thuẫn.; Bounded exponential backoff: Khi subsystem hỏng, thử lại có lịch chứ không bận chờ.; Supervisor và watchdog: Supervisor quan sát process; watchdog quan sát progress ở phạm vi được thiết kế.; Crash-consistent segment: Sau restart, chỉ tin prefix đã validate; phần đuôi dở không được suy thành record.; Loss accounting và backpressure: Queue đầy, disk chậm hay invalid frame đều phải xuất hiện trong số liệu.; Fault injection và deadline recovery: Một test lỗi tốt cô lập nguyên nhân, có oracle, kiểm phục hồi chứ không chỉ exit code..

Bước tiếp theo: P5 • bring-up có kiểm soát. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
