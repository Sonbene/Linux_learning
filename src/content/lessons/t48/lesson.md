## 1. Bài toán kỹ thuật và đích đến

T48 không phải một chủ đề kernel mới. Đây là lúc chứng minh bạn có thể lấy yêu cầu, đọc source, xây giải pháp, đo, debug và bảo vệ quyết định. Học xong 48 tuần không tự động trở thành senior. Một kỹ sư fresher đáng tin là người giải thích rõ đường dữ liệu và rủi ro, biết nói "chưa đo", biết tái hiện lỗi, và có thể đọc code không do mình viết. P5 gateway tổng hợp T41 requirement, T42 image build, T43 wire/queue/storage, T44 recovery, T45 bring-up, T46 profiling, T47 reliability. Trong chương này xây bộ rubric và evidence handoff kiểm integrity/tier bằng fixture; không đánh giá năng lực thực tế của bạn, không tự tạo báo cáo board/soak. Việc bảo vệ do bạn thực hiện, với reviewer hoặc tự chấm có điều kiện, không phụ thuộc AI.

Đầu ra của tuần: Release, demo, test report, 2 ADR, RCA và rubric đạt 80/100, không vi phạm điều kiện bắt buộc. Mục tiêu: Chứng minh người khác có thể tái lập và bản thân chịu trách nhiệm kỹ thuật. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: Nếu chỉ có thêm một ngày để giảm rủi ro, bạn đo gì? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Fixture dùng dữ liệu tự tạo; chỉ các thao tác và số đo host thực sự thực hiện mới là kết quả host, không phải log hay driver của board.

### Hợp đồng đầu ra

- Technical presentation: requirements, architecture and trade-offs
- Trace one data path from sensor to stored record
- Read source, explain API/ABI and hardware boundary
- Demo failure, debug method, test and reproducible environment
- Review AI-generated patch, validate sources and test claims
- Portfolio handoff, unanswered questions and next learning plan

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ Requirements traceability tới Rubric, mandatory gates và career plan, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
Requirements traceability | Mỗi quyết định và test phải nối về một yêu cầu cụ thể.
End-to-end data path và ABI | Giải thích một sample từ physical input đến persistent record, chỉ ra boundary và owner.
Architecture decision record (ADR) | ADR ghi tại sao chọn phương án, không chỉ mô tả code hiện tại.
Root cause analysis (RCA) và regression | Debug theo hypothesis và evidence; sửa symptom chưa đủ.
Reproducible build và handoff | Người khác làm theo README từ guest sạch và cùng version, không cần bạn ngồi cạnh.
Review code do AI tạo và upstream workflow | AI có thể viết code plausible nhưng chưa hiểu API version, context và invariant.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| Requirements traceability | Mỗi quyết định và test phải nối về một yêu cầu cụ thể. | Tạo table requirement, assumption, test, tier, expected, actual, status, evidence hash và unresolved; kiểm missing links. |
| End-to-end data path và ABI | Giải thích một sample từ physical input đến persistent record, chỉ ra boundary và owner. | Vẽ path và error branches; trace exact source tag/caller, unit/guest/board evidence tại mỗi boundary. |
| Architecture decision record (ADR) | ADR ghi tại sao chọn phương án, không chỉ mô tả code hiện tại. | Có ít nhất 2 options, explicit downside, evidence, revisit condition và requirement link. |
| Root cause analysis (RCA) và regression | Debug theo hypothesis và evidence; sửa symptom chưa đủ. | Minimal repro, before/after assertion/log, source diff, counterexample và regression; không tự viết log fake. |
| Reproducible build và handoff | Người khác làm theo README từ guest sạch và cùng version, không cần bạn ngồi cạnh. | Người thứ hai hoặc clean guest chạy, lưu versions/hash/exit codes, compare output hợp đồng; fail nếu missing dependency. |
| Review code do AI tạo và upstream workflow | AI có thể viết code plausible nhưng chưa hiểu API version, context và invariant. | Kiểm source version, test build/runtime bounds, negative/repair, license and diff; reviewer giải thích từng hunk không nhìn AI. |
| Demo và bảo vệ kỹ thuật | Demo có lỗi và phục hồi, trình bày honest result chứ không chỉ video happy path. | Chuẩn bị timeline, evidence tiers, live commands in copy và fallback log đã thực sự thu, rubric independent review. |
| Rubric, mandatory gates và career plan | Điểm là phản hồi kỹ năng, không phải giấy chứng nhận và không bù evidence giả. | Kiểm evidence và reviewer sign-off, ghi gaps và plan; tag release chỉ khi gate đủ, giữ progress learning tách product qualification. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. Requirements traceability

### Hiểu từ trực quan

Mỗi quyết định và test phải nối về một yêu cầu cụ thể.

Traceability matrix nối ID yêu cầu→design component→implementation/module/version→test case và result→evidence artifact. Functional requirement khác non-functional (deadline, memory, data integrity) và assumption (sensor rate, board, storage). Test positive, boundary, negative và failure/recovery riêng. Giữ requirement revisions; khi thay freshness 500ms thành 200ms, test exact boundary và queue budget phải update đồng thời. Không dùng test ID thay cho bằng chứng run.

### Ví dụ và cơ chế thực thi

R-FRESH-01: report stale khi no fresh sample >=500ms. T44 advance fake test 529/530, unit PASS. Guest integration phải kiểm age dưới load và actual clock domain, HW nếu yêu cầu. R-LOSS-01: produced=persisted+queued+dropped theo session, T43 replay và T47 soak; actual soak NOT RUN chưa release.

### Ngộ nhận cần bác bỏ

Requirement có link code là coi như đã verify.

### Dấu vết cần kiểm

Tạo table requirement, assumption, test, tier, expected, actual, status, evidence hash và unresolved; kiểm missing links.

## 4. End-to-end data path và ABI

### Hiểu từ trực quan

Giải thích một sample từ physical input đến persistent record, chỉ ra boundary và owner.

T45 I2C controller tạo transaction, client driver hwmon exposes temp*_input; bus data có encoding/endianness/units. Kernel VFS/sysfs read vào user buffer với text ABI; adapter parse range, timestamp/session và sequence; T43 wire explicit little-endian 24B + checksum; parser validate và bounded FIFO; writer write_all/sync/rotation, persist counter và scanner; consumer query health T44. API function interface khác ABI binary/text contract. Hardware driver context/lifetime, IRQ/DMA, error, userspace scheduling và fsync durability khác nhau.

### Ví dụ và cơ chế thực thi

Sample 22000 milli°C từ đúng hwmon device; user conversion không dùng float representation tùy tiện; seq=42, boot session S, timestamp t. Nếu sensor stale, health mark, không gửi last-good như valid. Nếu disk fail after partial, counter uncertain và reconcile. Bảo vệ từng edge: ai sở hữu bytes, khi nào valid, lỗi chuyển state nào.

### Ngộ nhận cần bác bỏ

Driver đọc trả 22°C thành công chứng minh record đã bền vững trên flash.

### Dấu vết cần kiểm

Vẽ path và error branches; trace exact source tag/caller, unit/guest/board evidence tại mỗi boundary.

## 5. Architecture decision record (ADR)

### Hiểu từ trực quan

ADR ghi tại sao chọn phương án, không chỉ mô tả code hiện tại.

Mẫu ADR: ID/title/status/date/context và requirements, options với trade-offs, decision, consequences/risk, validation plan, revisit triggers. Decision có thể superseded bởi measurement mới; giữ lịch sử, không sửa quá khứ để hợp claim. ADR1 lựa chọn queue drop vs block, ADR2 batch size/durability hoặc service deployment. Quan trọng tiêu chí đo và alternative rejected with reasons.

### Ví dụ và cơ chế thực thi

ADR-001 bounded queue64 drop-new vs block: protect acquisition thread/memory nhưng dữ liệu mới mất khi overload; counter and health expose drops; nếu requirement latest-wins thì drop-old hoặc coalesce phải xem lại. ADR-002 batch16 giảm syscall nhưng T46 p99 tăng có thể giữ A; quyết định pending real storage evidence, không chọn vì trend fixture.

### Ngộ nhận cần bác bỏ

ADR chỉ là tài liệu hợp thức hóa lựa chọn sau khi code xong.

### Dấu vết cần kiểm

Có ít nhất 2 options, explicit downside, evidence, revisit condition và requirement link.

## 6. Root cause analysis (RCA) và regression

### Hiểu từ trực quan

Debug theo hypothesis và evidence; sửa symptom chưa đủ.

RCA ghi timeframe/run ID/environment, expected vs actual, severity/impact, observed evidence, hypothesis tree, discriminating tests, root cause confirmed vs suspected, corrective change và regression, preventive actions. Distinguish trigger from underlying design defect. Preserve logs trước restart, giảm input reproducer. Không đổ lỗi board/compiler khi chưa chứng minh. Nếu root cause unknown, report unknown và plan tiếp.

### Ví dụ và cơ chế thực thi

Lỗi duplicate seq được đếm như recovery tốt: T44 scenario seq4 duplicate. Reproducer valid seq4 rồi repeat; expected DEGRADED và streak0, actual RUNNING nếu bỏ sequence guard. Test fail trước patch, pass sau sửa; kiểm valid seq5–7 không regression. Nguyên nhân giả định policy update watermark/streak sai, không phải hardware lỗi.

### Ngộ nhận cần bác bỏ

Sau reboot hết symptom nên root cause đã giải quyết.

### Dấu vết cần kiểm

Minimal repro, before/after assertion/log, source diff, counterexample và regression; không tự viết log fake.

## 7. Reproducible build và handoff

### Hiểu từ trực quan

Người khác làm theo README từ guest sạch và cùng version, không cần bạn ngồi cạnh.

Handoff cần repository/tag/commit, host prerequisites, dependency versions, toolchain target triple, kernel config, build commands, artifact manifest, how to run/test, expected outputs, troubleshooting/recovery, license and known issues. Reproducible build byte-for-byte khác reproducible behavior; timestamps/toolchain paths có thể ảnh hưởng. Buildroot/Yocto pin inputs và cache policy; không claim identical outputs nếu chưa compare. Onboarding không dùng absolute paths máy riêng hoặc secret.

### Ví dụ và cơ chế thực thi

Trong fresh VM, clone đúng tag và verify source, make check lab, build image chỉ khi deps/config artifact available, run QEMU đúng machine. Ghi command return status và actual logs. Handoff validator checks five file names, SHA256 and tier; không thực hiện fresh VM. README nên ghi NOT RUN các thao tác thiếu environment.

### Ngộ nhận cần bác bỏ

README có command và expected output đủ để chứng nhận reproducibility.

### Dấu vết cần kiểm

Người thứ hai hoặc clean guest chạy, lưu versions/hash/exit codes, compare output hợp đồng; fail nếu missing dependency.

## 8. Review code do AI tạo và upstream workflow

### Hiểu từ trực quan

AI có thể viết code plausible nhưng chưa hiểu API version, context và invariant.

Review diff nhỏ theo requirements; đọc caller/actual source đúng tag thay vì trust summary; check bounds, lifetime, locking, sleep context, uaccess/ABI, error cleanup, ordering/DMA, security and licensing. Test negative trước fix. Với upstream Linux, MAINTAINERS và scripts/get_maintainer.pl định hướng subsystem; submitting-patches/checklist, commit message problem+why+test, split independent changes, each commit buildable. git format-patch tạo mail-ready patches, không tự gửi; DCO Signed-off-by chỉ thêm nếu có quyền và đồng ý, không giả chữ ký.

### Ví dụ và cơ chế thực thi

AI đề xuất bỏ checksum/order vì UART thường tin cậy hoặc xóa persisted gate để demo xanh. Review tìm contract T43/T44, mutation cho checksum, duplicate và storage fail; giữ evidence. git diff --check, git show, git log, git format-patch --stdout -1 > local.patch trong repo của bạn; không gửi private source lên AI.

### Ngộ nhận cần bác bỏ

AI nói compile được thì code phù hợp Linux kernel và upstream.

### Dấu vết cần kiểm

Kiểm source version, test build/runtime bounds, negative/repair, license and diff; reviewer giải thích từng hunk không nhìn AI.

## 9. Demo và bảo vệ kỹ thuật

### Hiểu từ trực quan

Demo có lỗi và phục hồi, trình bày honest result chứ không chỉ video happy path.

Demo 5 phút: 0–1 requirement/scope; 1–2 normal data path; 2–3 fault injection mock/guest; 3–4 recovery and counters; 4–5 evidence and limitations. Bảo vệ 20 phút: 4 architecture, 4 source walk, 4 debugging/negative case, 4 performance/rollback, 4 questions/next steps. Dùng deck/README và actual logs có tag; nếu live fail, show saved actual run và explain environment, không pretend live. Không yêu cầu board nếu tier SIM, nhưng không claim HW.

### Ví dụ và cơ chế thực thi

Trình bày sample 0x48 -> hwmon -> record -> file, inject torn tail trên temp, scanner prefix, state machine recovery. Cho reviewer đổi GOOD=4 hoặc deadline, bạn tự update tests và chỉ ra related requirement, không hỏi AI. Nếu còn HW/soak pending, nói thiếu điều kiện và chọn phép đo tiếp theo.

### Ngộ nhận cần bác bỏ

Demo hoàn hảo trong SIM nên có thể ghi CV đã bring-up board thật.

### Dấu vết cần kiểm

Chuẩn bị timeline, evidence tiers, live commands in copy và fallback log đã thực sự thu, rubric independent review.

## 10. Rubric, mandatory gates và career plan

### Hiểu từ trực quan

Điểm là phản hồi kỹ năng, không phải giấy chứng nhận và không bù evidence giả.

Rubric 100: architecture20, implementation25, tests25, debug15, handoff15. Pass >=80 và mandatory traceability, no silent loss, honest measurements, reproducibility và no secrets. Score per category có anchors: full points nếu requirement/correct mechanism/test evidence độc lập; partial nếu explanation và tests incomplete; zero nếu không biết hoặc fabricated. Missing HW/soak ghi pending, product release gate T47 giữ nguyên. Model pass checks numeric and booleans, không tự xác định competence.

### Ví dụ và cơ chế thực thi

Example 16+20+20+12+12=80, all mandatory true → pass rubric policy; handoff11=79 fail. Full100 nhưng honest=false hoặc silent loss=false vẫn fail. Reviewer có thể chấm actual, không lấy fixture scores làm điểm bạn. Sau đó chọn 1 gap driver/lifetime, build BSP hoặc hardware debug, lập dự án 2 tuần đo outcome.

### Ngộ nhận cần bác bỏ

Điểm 100 tự chấm hoặc quiz streak chứng minh đủ năng lực release.

### Dấu vết cần kiểm

Kiểm evidence và reviewer sign-off, ghi gaps và plan; tag release chỉ khi gate đủ, giữ progress learning tách product qualification.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Rubric total :: score = architecture + implementation + tests + debug + handoff :: Max 20+25+25+15+15=100.
Acceptance :: pass = (score >= 80) AND mandatory :: 80 đủ chỉ khi mọi mandatory true; 100 vẫn fail nếu evidence dishonest.
```



```formula
Trace coverage :: coverage = frac(requirements_with_evidence;requirements_total) :: Chỉ count actual evidence phù hợp tier, ghi NOT_RUN riêng.
Loss balance :: produced = persisted + queued + dropped :: Theo session, không nhầm retention hoặc unknown durability.
Defense timing :: demo = 5 min; defense = 20 min :: 5×1 phút demo, 5×4 phút bảo vệ; dành thời gian limitations.
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| Requirement thiếu test link | Traceability fail | Link code đủ verify. |
| Source sample đọc được, disk fail | Không chứng minh durable record | Read success nghĩa end-to-end persisted. |
| Batch nhanh nhưng p99 xấu | ADR cần trade-off | Giữ B vì syscall giảm. |
| Duplicate recovery bug | RCA có repro và regression | Reboot xong là sửa root cause. |
| Thiếu README dependency | Clean guest chưa reproducible | Expected output là actual run. |
| Patch AI bỏ checksum | Reject và review | AI compile là đủ. |
| Demo SIM nhưng claim HW | Mandatory honesty fail | Đổi nhãn SIM thành hardware. |
| Score 100 nhưng silent loss | Defense fail | Bù điểm implementation. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: Requirement thiếu test link

### Prediction

Giả sử chỉ có điều kiện này: Requirement thiếu test link. Kết quả dự kiến: Traceability fail. Để giải thích phải truy lại khái niệm Requirements traceability, không chỉ nhớ đáp án. Có implementation không nối với test evidence.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Link code đủ verify.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Kiểm R ID→case→result và actual artifact.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Kiểm R ID→case→result và actual artifact.

## 14. Tình huống 2: Source sample đọc được, disk fail

### Prediction

Giả sử chỉ có điều kiện này: Source sample đọc được, disk fail. Kết quả dự kiến: Không chứng minh durable record. Để giải thích phải truy lại khái niệm End-to-end data path và ABI, không chỉ nhớ đáp án. Boundary bus, sysfs, queue, writer và sync khác nhau.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Read success nghĩa end-to-end persisted.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Trace sequence và persistence counters.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Trace sequence và persistence counters.

## 15. Tình huống 3: Batch nhanh nhưng p99 xấu

### Prediction

Giả sử chỉ có điều kiện này: Batch nhanh nhưng p99 xấu. Kết quả dự kiến: ADR cần trade-off. Để giải thích phải truy lại khái niệm Architecture decision record (ADR), không chỉ nhớ đáp án. T46 measurement scope và deadline quyết thay đổi.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Giữ B vì syscall giảm.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Ghi options, p99/max/loss, revisit criteria.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Ghi options, p99/max/loss, revisit criteria.

## 16. Tình huống 4: Duplicate recovery bug

### Prediction

Giả sử chỉ có điều kiện này: Duplicate recovery bug. Kết quả dự kiến: RCA có repro và regression. Để giải thích phải truy lại khái niệm Root cause analysis (RCA) và regression, không chỉ nhớ đáp án. Watermark/order guard trước streak.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Reboot xong là sửa root cause.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test seq4 lặp, then GOOD samples; source diff.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test seq4 lặp, then GOOD samples; source diff.

## 17. Tình huống 5: Thiếu README dependency

### Prediction

Giả sử chỉ có điều kiện này: Thiếu README dependency. Kết quả dự kiến: Clean guest chưa reproducible. Để giải thích phải truy lại khái niệm Reproducible build và handoff, không chỉ nhớ đáp án. Artifact/build procedure phải độc lập máy tác giả.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Expected output là actual run.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Chạy trong guest sạch, log versions/command outcomes.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Chạy trong guest sạch, log versions/command outcomes.

## 18. Tình huống 6: Patch AI bỏ checksum

### Prediction

Giả sử chỉ có điều kiện này: Patch AI bỏ checksum. Kết quả dự kiến: Reject và review. Để giải thích phải truy lại khái niệm Review code do AI tạo và upstream workflow, không chỉ nhớ đáp án. Integrity requirement, negative corrupt fixture.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: AI compile là đủ.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Mutate checksum guard, test failure, restore and test.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Mutate checksum guard, test failure, restore and test.

## 19. Tình huống 7: Demo SIM nhưng claim HW

### Prediction

Giả sử chỉ có điều kiện này: Demo SIM nhưng claim HW. Kết quả dự kiến: Mandatory honesty fail. Để giải thích phải truy lại khái niệm Demo và bảo vệ kỹ thuật, không chỉ nhớ đáp án. Tier mismatch và evidence không thay thế.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Đổi nhãn SIM thành hardware.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Check manifest labels, actual logs, physical evidence.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Check manifest labels, actual logs, physical evidence.

## 20. Tình huống 8: Score 100 nhưng silent loss

### Prediction

Giả sử chỉ có điều kiện này: Score 100 nhưng silent loss. Kết quả dự kiến: Defense fail. Để giải thích phải truy lại khái niệm Rubric, mandatory gates và career plan, không chỉ nhớ đáp án. Mandatory condition vượt điểm tổng.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Bù điểm implementation.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Gate test high score/no_silent_loss false, report unresolved.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Gate test high score/no_silent_loss false, report unresolved.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
struct defense {
    unsigned architecture, implementation, tests, debug, handoff;
    bool traceable, no_silent_loss, honest, reproducible, no_secrets;
};
static bool pass(struct defense d)
{
    if (d.architecture > 20 || d.implementation > 25 || d.tests > 25 ||
        d.debug > 15 || d.handoff > 15) return false;
    unsigned score = d.architecture + d.implementation + d.tests + d.debug + d.handoff;
    return score >= 80 && d.traceable && d.no_silent_loss && d.honest &&
        d.reproducible && d.no_secrets;
}
int main(void)
{
    struct defense good = { 16, 20, 20, 12, 12, true,true,true,true,true };
    assert(pass(good)); good.handoff = 11; assert(!pass(good));
    struct defense high = { 20, 25, 25, 15, 15, true,true,true,true,true };
    assert(pass(high)); high.honest = false; assert(!pass(high));
    high.honest = true; high.no_silent_loss = false; assert(!pass(high));
    high.no_silent_loss = true; high.architecture = 21; assert(!pass(high));
    puts("PASS: 80/100 threshold; mandatory gates dominate score");
}
```

### handoff.py


```python
"""Handoff exercise: file integrity and evidence categories, not authentication."""
import hashlib
import tempfile
from pathlib import Path

REQUIRED = {"adr1.md", "adr2.md", "rca.md", "tests.md", "reproduce.md"}

def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def validate(root, manifest, claimed_tier):
    if claimed_tier not in ("SIM", "GUEST", "HW") or set(manifest) != REQUIRED:
        return False
    for name in REQUIRED:
        row = manifest[name]
        if row["tier"] != claimed_tier or not (root / name).is_file():
            return False
        if digest(root / name) != row["sha256"]:
            return False
    return True

def main():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for name in REQUIRED:
            (root / name).write_text(f"# {name}\nSynthetic template only; actual evidence NOT RUN.\n")
        m = {n: dict(tier="SIM", sha256=digest(root / n)) for n in REQUIRED}
        assert validate(root, m, "SIM")
        assert not validate(root, m, "HW")
        assert not validate(root, {k: v for k, v in m.items() if k != "rca.md"}, "SIM")
        (root / "tests.md").unlink()
        assert not validate(root, m, "SIM")
        (root / "tests.md").write_text("changed")
        assert not validate(root, m, "SIM")
    print("PASS: handoff shape, tier mismatch, missing and tampered evidence; qualification NOT RUN")

if __name__ == "__main__":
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
	python3 handoff.py
clean:
	rm -f model
```





```bash
cd labs/t48
make check
```

Kết quả theo oracle: PASS: 80/100 threshold; mandatory gates dominate score; PASS: handoff shape, tier mismatch, missing and tampered evidence; qualification NOT RUN. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

model.c struct defense gồm five scores và mandatory booleans; pass rejects out-of-range trước sum (unsigned safe vì ranges), >=80, AND all flags. Test 80/79, 100/honesty false, loss false, architecture21. Không auto-grade chứng cứ thật. handoff.py REQUIRED exact filenames two ADR, RCA, tests, reproduce; read temp fixture text, hash, validate tier and file existence, same digest. Negative missing manifest, missing file, tampered, tier mismatch. Fixture writes "Synthetic template only; actual evidence NOT RUN". Tier strings có thể forged nếu author không trung thực; validator chỉ shape/integrity, không authentication hoặc review nội dung. Production evidence manifest cần trusted storage/signature và actual reviewer. Per artifact thực tế có tier riêng, fixture dùng một claimed tier cho toàn bundle để minh họa mismatch.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Bỏ honest hoặc no_silent_loss khỏi pass(), high score negative fail. Bỏ SHA check trong Python, tamper test fail. Bỏ required set check, missing RCA negative fail. Không cung cấp giả evidence để đạt rubric.



```flow
Reproducible build và handoff | Người thứ hai hoặc clean guest chạy, lưu versions/hash/exit codes, compare output hợp đồng; fail nếu missing dependency.
Review code do AI tạo và upstream workflow | Kiểm source version, test build/runtime bounds, negative/repair, license and diff; reviewer giải thích từng hunk không nhìn AI.
Demo và bảo vệ kỹ thuật | Chuẩn bị timeline, evidence tiers, live commands in copy và fallback log đã thực sự thu, rubric independent review.
Rubric, mandatory gates và career plan | Kiểm evidence và reviewer sign-off, ghi gaps và plan; tag release chỉ khi gate đủ, giữ progress learning tách product qualification.
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| Requirement thiếu test link | Traceability fail | Kiểm R ID→case→result và actual artifact. |
| Source sample đọc được, disk fail | Không chứng minh durable record | Trace sequence và persistence counters. |
| Batch nhanh nhưng p99 xấu | ADR cần trade-off | Ghi options, p99/max/loss, revisit criteria. |
| Duplicate recovery bug | RCA có repro và regression | Test seq4 lặp, then GOOD samples; source diff. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Lab 2: viết adr1.md, adr2.md, rca.md, tests.md, reproduce.md theo section trên; thêm artifact manifest (sha256sum file), status và tier cho từng evidence. Dùng bản copy, không đưa private logs, account/passwords, signing keys, device IDs nhạy cảm vào portfolio. Review Linux v6.12 MAINTAINERS, submitting-patches và submit-checklist; git diff --check, git show --stat; git format-patch --stdout -1 > /tmp/elm-review.patch trong repo của chính bạn nếu cần local patch, không send, không ký thay người khác. Lab 3: từ guest sạch thực sự chạy README, ghi uname/compiler/dependencies/tag, make check hoặc guest boot chỉ khi artifact đúng; xem T42–47 các gates chưa run. Chuẩn bị demo 5 phút và bảo vệ 20 phút không AI, reviewer hỏi một fault variation. Nếu chưa có board/8h soak, gắn NOT_RUN rõ và không tag qualified release. Nếu chỉ có SIM, có thể tag teaching demo scope riêng theo quyết định người học.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Thực hiện lại từ README trên guest sạch. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Chọn một lỗi thật, rút gọn RCA còn một trang. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Đóng gói đồ thị, log và hướng dẫn đo có điều kiện. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Tự review toàn bộ diff có AI và giải thích thay đổi. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Chuẩn bị demo 5 phút có một lỗi và khôi phục. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Thi tháng 12, bảo vệ 20 phút không AI, gắn tag nếu đạt. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: Score 100 nhưng silent loss. Một đồng nghiệp đưa ra lời giải nhanh: Bù điểm implementation.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Mandatory condition vượt điểm tổng.



```flow
Symptom | Score 100 nhưng silent loss
Hypothesis | Bù điểm implementation.
Contract | Defense fail
Discriminator | Gate test high score/no_silent_loss false, report unresolved.
Regression | Bỏ honest hoặc no_silent_loss khỏi pass(), high score negative fail. Bỏ SHA check trong Python, tamper test fail. Bỏ required set check, missing RCA negative fail. Không cung cấp giả evidence để đạt rubric.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Chọn một requirement T43–47, tạo mini portfolio gồm architecture diagram, exact source/caller, reproducible command, negative regression, two ADRs và one RCA. Tự bảo vệ 20 phút trước người review; yêu cầu đổi một assumption, sửa test trong 15 phút. Ghi 3 gaps và plan 2 tuần tiếp theo, không chấm thay nếu chưa thực hiện.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Requirement có link code là coi như đã verify. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Tạo table requirement, assumption, test, tier, expected, actual, status, evidence hash và unresolved; kiểm missing links.. Sau đó review thêm giả định cuối chương: Điểm 100 tự chấm hoặc quiz streak chứng minh đủ năng lực release. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích Requirements traceability bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Traceability matrix nối ID yêu cầu→design component→implementation/module/version→test case và result→evidence artifact. Functional requirement khác non-functional (deadline, memory, data integrity) và assumption (sensor rate, board, storage). Test positive, boundary, negative và failure/recovery riêng. Giữ requirement revisions; khi thay freshness 500ms thành 200ms, test exact boundary và queue budget phải update đồng thời. Không dùng test ID thay cho bằng chứng run.
2. Giải thích End-to-end data path và ABI bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: T45 I2C controller tạo transaction, client driver hwmon exposes temp*_input; bus data có encoding/endianness/units. Kernel VFS/sysfs read vào user buffer với text ABI; adapter parse range, timestamp/session và sequence; T43 wire explicit little-endian 24B + checksum; parser validate và bounded FIFO; writer write_all/sync/rotation, persist counter và scanner; consumer query health T44. API function interface khác ABI binary/text contract. Hardware driver context/lifetime, IRQ/DMA, error, userspace scheduling và fsync durability khác nhau.
3. Giải thích Architecture decision record (ADR) bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Mẫu ADR: ID/title/status/date/context và requirements, options với trade-offs, decision, consequences/risk, validation plan, revisit triggers. Decision có thể superseded bởi measurement mới; giữ lịch sử, không sửa quá khứ để hợp claim. ADR1 lựa chọn queue drop vs block, ADR2 batch size/durability hoặc service deployment. Quan trọng tiêu chí đo và alternative rejected with reasons.
4. Giải thích Root cause analysis (RCA) và regression bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: RCA ghi timeframe/run ID/environment, expected vs actual, severity/impact, observed evidence, hypothesis tree, discriminating tests, root cause confirmed vs suspected, corrective change và regression, preventive actions. Distinguish trigger from underlying design defect. Preserve logs trước restart, giảm input reproducer. Không đổ lỗi board/compiler khi chưa chứng minh. Nếu root cause unknown, report unknown và plan tiếp.
5. Giải thích Reproducible build và handoff bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Handoff cần repository/tag/commit, host prerequisites, dependency versions, toolchain target triple, kernel config, build commands, artifact manifest, how to run/test, expected outputs, troubleshooting/recovery, license and known issues. Reproducible build byte-for-byte khác reproducible behavior; timestamps/toolchain paths có thể ảnh hưởng. Buildroot/Yocto pin inputs và cache policy; không claim identical outputs nếu chưa compare. Onboarding không dùng absolute paths máy riêng hoặc secret.
6. Giải thích Review code do AI tạo và upstream workflow bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Review diff nhỏ theo requirements; đọc caller/actual source đúng tag thay vì trust summary; check bounds, lifetime, locking, sleep context, uaccess/ABI, error cleanup, ordering/DMA, security and licensing. Test negative trước fix. Với upstream Linux, MAINTAINERS và scripts/get_maintainer.pl định hướng subsystem; submitting-patches/checklist, commit message problem+why+test, split independent changes, each commit buildable. git format-patch tạo mail-ready patches, không tự gửi; DCO Signed-off-by chỉ thêm nếu có quyền và đồng ý, không giả chữ ký.
7. Giải thích Demo và bảo vệ kỹ thuật bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Demo 5 phút: 0–1 requirement/scope; 1–2 normal data path; 2–3 fault injection mock/guest; 3–4 recovery and counters; 4–5 evidence and limitations. Bảo vệ 20 phút: 4 architecture, 4 source walk, 4 debugging/negative case, 4 performance/rollback, 4 questions/next steps. Dùng deck/README và actual logs có tag; nếu live fail, show saved actual run và explain environment, không pretend live. Không yêu cầu board nếu tier SIM, nhưng không claim HW.
8. Giải thích Rubric, mandatory gates và career plan bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Rubric 100: architecture20, implementation25, tests25, debug15, handoff15. Pass >=80 và mandatory traceability, no silent loss, honest measurements, reproducibility và no secrets. Score per category có anchors: full points nếu requirement/correct mechanism/test evidence độc lập; partial nếu explanation và tests incomplete; zero nếu không biết hoặc fabricated. Missing HW/soak ghi pending, product release gate T47 giữ nguyên. Model pass checks numeric and booleans, không tự xác định competence.

### Checklist kiến thức

- Technical presentation: requirements, architecture and trade-offs
- Trace one data path from sensor to stored record
- Read source, explain API/ABI and hardware boundary
- Demo failure, debug method, test and reproducible environment
- Review AI-generated patch, validate sources and test claims
- Portfolio handoff, unanswered questions and next learning plan

### Tóm tắt

Requirements traceability: Mỗi quyết định và test phải nối về một yêu cầu cụ thể.; End-to-end data path và ABI: Giải thích một sample từ physical input đến persistent record, chỉ ra boundary và owner.; Architecture decision record (ADR): ADR ghi tại sao chọn phương án, không chỉ mô tả code hiện tại.; Root cause analysis (RCA) và regression: Debug theo hypothesis và evidence; sửa symptom chưa đủ.; Reproducible build và handoff: Người khác làm theo README từ guest sạch và cùng version, không cần bạn ngồi cạnh.; Review code do AI tạo và upstream workflow: AI có thể viết code plausible nhưng chưa hiểu API version, context và invariant.; Demo và bảo vệ kỹ thuật: Demo có lỗi và phục hồi, trình bày honest result chứ không chỉ video happy path.; Rubric, mandatory gates và career plan: Điểm là phản hồi kỹ năng, không phải giấy chứng nhận và không bù evidence giả..

Bước tiếp theo: Kết thúc lộ trình; lập kế hoạch học tiếp theo năng lực còn thiếu. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
