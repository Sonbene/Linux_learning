## 1. Bài toán kỹ thuật và đích đến

Đây là tuần biến một prototype thành release candidate có thể giao cho người khác. Reliability không phải chạy một lần rồi tin. Ta cần kiểm một chuỗi lỗi có chủ đích trong lab, thời gian dài đủ để quan sát trend, và đường rollback về known-good. T47 mô phỏng boot slot A/B bằng C in-memory và test Python hash, resource trend synthetic, gate status. Không ghi bootloader, flash, reboot host hoặc làm soak 8h trong lab tự động. Kết quả fixture không thay độ tin cậy storage khi mất điện, thiết bị sensor thật, signed artifact hay rollback thực. Với hệ thống thay đổi firmware, phải có kế hoạch recovery được duyệt và image gốc; nếu chưa có, exercise dừng ở mock/guest snapshot.

Đầu ra của tuần: Soak 8 giờ, 5 ca lỗi, phục hồi về bản tốt và liệt kê rủi ro. Không xếp đạt nếu còn lỗi mất mẫu không giải thích. Mục tiêu: Chạy endurance, kiểm tra phục hồi và gói bằng chứng phát hành. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: Điều kiện nào nên dừng phát hành ngay? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Fixture dùng dữ liệu tự tạo; chỉ các thao tác và số đo host thực sự thực hiện mới là kết quả host, không phải log hay driver của board.

### Hợp đồng đầu ra

- Endurance workload, resource trends and fault scenarios
- Power-loss assumptions, crash/restart and data integrity
- Update/rollback, versioning, build manifest and licenses
- Regression suite, hardware-in-loop vs simulated coverage
- Release notes, checksums, known issues and recovery guide
- Acceptance gate, maintainability and evidence archive

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ Reliability requirement và acceptance gate tới Release notes và regression, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
Reliability requirement và acceptance gate | Một requirement có tiêu chí pass/fail trước khi test, không quyết theo cảm giác.
Endurance và trend | Soak đưa workload lặp lâu để bộc lộ leak, fragmentation, queue drift, log growth, thermal và error recovery.
Fault matrix và kiểm phục hồi | Cần test fault khác nhau với expected safe state, thời gian và recovery.
Power loss, persistence và filesystem | Atomicity, visibility và durability là ba việc riêng.
A/B slot, bootcount và health confirmation | Update có thể fail; stable slot chỉ đổi sau khi candidate được chứng minh hoạt động.
Artifact identity, signature và licensing | Hash kiểm bytes với expected digest đã tin; không tự nói ai tạo artifact.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| Reliability requirement và acceptance gate | Một requirement có tiêu chí pass/fail trước khi test, không quyết theo cảm giác. | Lập required gate trước release, có owner, test ID, environment, result, artifact link, unresolved risks. |
| Endurance và trend | Soak đưa workload lặp lâu để bộc lộ leak, fragmentation, queue drift, log growth, thermal và error recovery. | Lưu actual start/end timestamps, source run IDs, raw logs, resource/sequence trend và summary; nếu interval thiếu, mark incomplete. |
| Fault matrix và kiểm phục hồi | Cần test fault khác nhau với expected safe state, thời gian và recovery. | Bảng fault→injection layer→expected→actual→restore, run health/loss checks và giữ logs; đánh dấu sim/guest/HW riêng. |
| Power loss, persistence và filesystem | Atomicity, visibility và durability là ba việc riêng. | Test cut points trong mock/guest file copies; actual abrupt power loss test chỉ board lab có storage backup và safety procedure, mark NOT RUN nếu thiếu. |
| A/B slot, bootcount và health confirmation | Update có thể fail; stable slot chỉ đổi sau khi candidate được chứng minh hoạt động. | Vẽ persistent metadata/commit points và source config, verify boot identity health; safe rollback simulation và guest integration separate. |
| Artifact identity, signature và licensing | Hash kiểm bytes với expected digest đã tin; không tự nói ai tạo artifact. | Compare trusted manifest, source commit, toolchain/config, signature verification logs ở môi trường đúng; giữ key ngoài repository. |
| Resource, wear và hardening | Long-run reliability gồm cả giới hạn tài nguyên, privilege và storage wear. | Scope permission, log cap và actual device docs/telemetry; do not claim lifespan từ synthetic benchmark. |
| Release notes và regression | Giao hàng là quy trình kiểm bằng chứng, known-good recovery và khả năng tái lập. | Checklist review independent, sign-off theo team, test report và known issues; release gate có proof cho từng PASS. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. Reliability requirement và acceptance gate

### Hiểu từ trực quan

Một requirement có tiêu chí pass/fail trước khi test, không quyết theo cảm giác.

Reliability cho defined workload/environment và thời gian; availability là phần thời gian phục vụ theo contract, không chỉ uptime PID. Recovery time, data loss (RPO) và known-good target phải đặt theo nhu cầu. Gate có trạng thái PASS/FAIL/NOT_RUN; NOT_RUN không phải FAIL implementation nhưng là missing evidence, chặn release nếu mandatory. Scope host, guest, board, signature, soak, rollback phải định nghĩa. Không dùng điểm tổng cao để bù safety/data integrity failure.

### Ví dụ và cơ chế thực thi

Candidate đọc 10.000 frames PASS, nhưng chưa test soak và rollback: release gate false. Nếu chỉ phát hành bản học tập SIM, đặt scope teaching simulation và label rõ, không dùng mandatory HW gates thay đổi sau khi test. Với product, unresolved unexplained loss là blocker.

### Ngộ nhận cần bác bỏ

Thiếu test được coi là pass nếu chưa thấy lỗi.

### Dấu vết cần kiểm

Lập required gate trước release, có owner, test ID, environment, result, artifact link, unresolved risks.

## 4. Endurance và trend

### Hiểu từ trực quan

Soak đưa workload lặp lâu để bộc lộ leak, fragmentation, queue drift, log growth, thermal và error recovery.

8h là yêu cầu giáo trình, không phải universal reliability qualification. Chạy guest riêng có disk/memory budget, monitor interval, workload rate, start/stop time, expected records, dropped, invalid, latency, RSS và IO usage. Warm-up và retention tạo plateau khác leak; RSS high-water không giảm là semantics, không phải leak. Ghi counter reset theo restart/session, log rotation và disk cap. Watch process life và health separately. Không kéo dài test khi tài nguyên không kiểm soát.

### Ví dụ và cơ chế thực thi

10Hz × 28800s = 288000 expected arrivals trong 8h nếu nguồn chạy đều; record payload 6,912,000 bytes trước metadata/retention. Fixture Python tạo 9 hourly rows synthetic, RSS 2048+32*i KiB và unexplained_loss 0, chỉ kiểm predicate, không đợi 8h hay đo RSS. Thêm unexplained loss một mẫu fail.

### Ngộ nhận cần bác bỏ

Có chín dòng giờ trong CSV là đã chạy soak 8 giờ.

### Dấu vết cần kiểm

Lưu actual start/end timestamps, source run IDs, raw logs, resource/sequence trend và summary; nếu interval thiếu, mark incomplete.

## 5. Fault matrix và kiểm phục hồi

### Hiểu từ trực quan

Cần test fault khác nhau với expected safe state, thời gian và recovery.

Sensor disconnected/malformed, disk full/short write, process crash, reboot và config mismatch là 5 categories. Dùng adapter fault injection hoặc file-system guest riêng, process test riêng, VM snapshot. Không fill host disk, không kill process hệ thống, không power cycle board chưa có procedure. Oracle kiểm state, counter, non-corruption, recovery and rollback; isolate one variable, record before/after. NACK hoặc timeout không phải root cause ngay.

### Ví dụ và cơ chế thực thi

Five fault scenarios model đều không confirm candidate: sensor health false, disk persisted false, process/reboot no confirmation, config identity false. Sau 3 attempt về stable A. Điều này kiểm trial policy, chưa inject OS/sensor thật. Actual guest test malformed config cần log error và restore known-good, không chỉ exit code.

### Ngộ nhận cần bác bỏ

Five branch unit tests chứng minh sản phẩm phục hồi đủ năm fault thực tế.

### Dấu vết cần kiểm

Bảng fault→injection layer→expected→actual→restore, run health/loss checks và giữ logs; đánh dấu sim/guest/HW riêng.

## 6. Power loss, persistence và filesystem

### Hiểu từ trực quan

Atomicity, visibility và durability là ba việc riêng.

write return báo bytes accepted bởi kernel, có thể chỉ page cache; fdatasync/fsync yêu cầu sync data và metadata tùy mục tiêu. rename trong một filesystem cung cấp namespace atomic replacement theo semantics nhưng không tự durably commit directory entry; fsync file + rename + fsync dir là sequence thường dùng, phải handle errors/FS semantics. Đĩa có volatile caches, controller/FTL và power-loss protection ảnh hưởng guarantee. Crash giữa operations tạo old/new/torn; scan prefix và reconcile T43–44. Không gọi fsync trên fixture rồi claim power cut proof.

### Ví dụ và cơ chế thực thi

Update config temp→sync→rename→dir sync; process crash ở bước trước rename thấy old, sau rename có thể thấy new ở runtime, còn power failure durability phụ thuộc sync và storage. Journal FS có consistency metadata không tự đảm bảo mọi application data. Recovery reader validate version, CRC và sequence.

### Ngộ nhận cần bác bỏ

rename hoặc journaled FS đồng nghĩa không mất dữ liệu khi mất điện.

### Dấu vết cần kiểm

Test cut points trong mock/guest file copies; actual abrupt power loss test chỉ board lab có storage backup và safety procedure, mark NOT RUN nếu thiếu.

## 7. A/B slot, bootcount và health confirmation

### Hiểu từ trực quan

Update có thể fail; stable slot chỉ đổi sau khi candidate được chứng minh hoạt động.

Model giữ stable=A, candidate=B, trial=true, attempts=3, mỗi choose debit một attempt trước boot; nếu 0 quay A. Confirmation cần identity đúng, health và persistence. Production cần durable metadata atomic/redundant phù hợp bootloader; attempt debit trước entering trial giúp crash không reset retry vô hạn. U-Boot CONFIG_BOOTCOUNT_LIMIT dùng bootcount, bootlimit và altbootcmd; nếu count vượt limit thì alternate action, không tự cung cấp A/B image verification. Cần define altbootcmd thực, recovery và update system. fs bootcount có upgrade_available semantics theo config.

### Ví dụ và cơ chế thực thi

3 attempts B: count 3→2→1→0, lần chọn thứ tư A; confirm đúng trong lần 1 làm B stable. Nếu userspace chỉ confirm vì process alive, bad config hoặc missing persistence được promote. Model không giữ durable state across actual reboot, không truy cập env U-Boot.

### Ngộ nhận cần bác bỏ

U-Boot bootcount tự tạo update A/B an toàn hoàn chỉnh.

### Dấu vết cần kiểm

Vẽ persistent metadata/commit points và source config, verify boot identity health; safe rollback simulation và guest integration separate.

## 8. Artifact identity, signature và licensing

### Hiểu từ trực quan

Hash kiểm bytes với expected digest đã tin; không tự nói ai tạo artifact.

SHA-256 content digest dùng manifest của exact build; nếu attacker thay cả image và unsigned manifest, verification hash đơn thuần vẫn pass. Authenticity cần signature trusted public key/certificate và trust policy/quy trình key management, version rollback policy riêng. Kernel module signing facility xác minh signed module theo keys/config, không tự verify rootfs/app; enforcement tùy kernel. Không paste private signing key; CI secret policy. Buildroot legal-info và Yocto manifest/SBOM giúp thu license/source obligations, cần người có trách nhiệm review.

### Ví dụ và cơ chế thực thi

release.py hashes file temporary candidate version1, thay bytes version2 digest khác; nó không sign hoặc verify key. /lib/modules version, image artifacts, commit, toolchain and config hashes, license files được đóng gói. Release notes phải ghi required board revision và known issues.

### Ngộ nhận cần bác bỏ

File có SHA256 bên cạnh nghĩa artifact chắc chắn từ vendor.

### Dấu vết cần kiểm

Compare trusted manifest, source commit, toolchain/config, signature verification logs ở môi trường đúng; giữ key ngoài repository.

## 9. Resource, wear và hardening

### Hiểu từ trực quan

Long-run reliability gồm cả giới hạn tài nguyên, privilege và storage wear.

Log rotation cap, bounded queue, retention và disk reserve bảo vệ hệ thống. Estimate flash write amplification = physical bytes / logical bytes, không suy trực tiếp từ payload; FTL, erase blocks, wear leveling và journal khác nhau. Endurance rating vendor TBW/program-erase cycles theo workload và temperature. Service user minimal capabilities, file ownership, secure config and update policy; service sandbox theo compatibility, không đổi permissions production vô căn cứ.

### Ví dụ và cơ chế thực thi

Payload 6.9MB trong 8h không bằng physical flash writes. Đo real block stats nếu platform cung cấp, giữ fsync frequency và log bytes; nếu wear metric không có, chỉ báo estimate và limitation. Tách dropped due retention khỏi unexplained data loss, monitor log growth.

### Ngộ nhận cần bác bỏ

Byte count từ write là chính xác số cell NAND đã program.

### Dấu vết cần kiểm

Scope permission, log cap và actual device docs/telemetry; do not claim lifespan từ synthetic benchmark.

## 10. Release notes và regression

### Hiểu từ trực quan

Giao hàng là quy trình kiểm bằng chứng, known-good recovery và khả năng tái lập.

Release manifest: version, source hash, config/toolchain, artifacts+digest, target matrix, licenses, test reports, limitations, known issues, required gates và rollback instructions. Tests unit/model, guest integration, HIL có boundary; flaky result không bỏ vì chạy lại xanh. Negative and regression test giúp bảo vệ fixes. Gate kiểm đầy đủ required set, status exact PASS; reviewer kiểm evidence thực, script không chứng thực data.

### Ví dụ và cơ chế thực thi

Python gate records host PASS, guest/HW/soak/signature/rollback NOT_RUN → false. Dict all PASS fabricated chỉ unit-test positive branch, không phải release status. Sau thay soak_8h FAIL đúng gate false. Tag candidate là khác release approved, không publish qualified product nếu mandatory pending.

### Ngộ nhận cần bác bỏ

Tất cả unit tests xanh là đủ phát hành firmware.

### Dấu vết cần kiểm

Checklist review independent, sign-off theo team, test report và known issues; release gate có proof cho từng PASS.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Soak arrivals :: N = rate * duration :: 10*8*3600=288000 nếu nguồn đều, record 24B => 6912000B payload.
Availability :: ratio = frac(time_in_contract;observation_window) :: Uptime PID không đủ; define health interval.
```



```formula
Trial budget :: remaining_next = remaining - 1 :: 3 lần B, lần thứ tư A nếu chưa confirm.
Write amplification :: WA = frac(physical_bytes;logical_bytes) :: Chỉ tính khi có số đo cùng phạm vi; không suy từ fixture.
Gate :: qualified = AND(all mandatory == PASS) :: FAIL và NOT_RUN đều chặn nếu mandatory.
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| Guest và soak NOT_RUN | Release blocked nếu mandatory | Host PASS thay toàn bộ gate. |
| Chín hourly rows synthetic | Chỉ test trend predicate | Bảng thời gian đẹp là evidence soak. |
| Sensor fault trong trial | Không confirm, rollback qua budget | Coi app alive là confirm. |
| Crash lúc rename | Namespace và durability tách | Atomic rename bảo đảm power-loss durability. |
| Trial attempts=0 | Choose stable A | Boot B vô hạn tới khi thành công. |
| Image và unsigned hash cùng bị thay | Digest match chưa authentication | File SHA256 đủ chứng minh vendor. |
| Log/flash bytes tăng | Kiểm trend và budget | Nhân payload với tuổi thọ đo flash. |
| Một record mất không giải thích | Hold release, investigate | Bỏ sample khỏi denominator. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: Guest và soak NOT_RUN

### Prediction

Giả sử chỉ có điều kiện này: Guest và soak NOT_RUN. Kết quả dự kiến: Release blocked nếu mandatory. Để giải thích phải truy lại khái niệm Reliability requirement và acceptance gate, không chỉ nhớ đáp án. Gate requires exact PASS, missing evidence khác failed behavior.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Host PASS thay toàn bộ gate.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Check required status, test manifest.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Check required status, test manifest.

## 14. Tình huống 2: Chín hourly rows synthetic

### Prediction

Giả sử chỉ có điều kiện này: Chín hourly rows synthetic. Kết quả dự kiến: Chỉ test trend predicate. Để giải thích phải truy lại khái niệm Endurance và trend, không chỉ nhớ đáp án. Không có elapsed 8h, source proof hoặc actual sample.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Bảng thời gian đẹp là evidence soak.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So start/end, run logs, actual metrics.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So start/end, run logs, actual metrics.

## 15. Tình huống 3: Sensor fault trong trial

### Prediction

Giả sử chỉ có điều kiện này: Sensor fault trong trial. Kết quả dự kiến: Không confirm, rollback qua budget. Để giải thích phải truy lại khái niệm Fault matrix và kiểm phục hồi, không chỉ nhớ đáp án. Health false, attempts giới hạn, stable không đổi.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Coi app alive là confirm.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test choose/confirm và identity/health.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test choose/confirm và identity/health.

## 16. Tình huống 4: Crash lúc rename

### Prediction

Giả sử chỉ có điều kiện này: Crash lúc rename. Kết quả dự kiến: Namespace và durability tách. Để giải thích phải truy lại khái niệm Power loss, persistence và filesystem, không chỉ nhớ đáp án. fsync file, rename, dir sync và failure cut points.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Atomic rename bảo đảm power-loss durability.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Kiểm source FS và VM/mock cut points.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Kiểm source FS và VM/mock cut points.

## 17. Tình huống 5: Trial attempts=0

### Prediction

Giả sử chỉ có điều kiện này: Trial attempts=0. Kết quả dự kiến: Choose stable A. Để giải thích phải truy lại khái niệm A/B slot, bootcount và health confirmation, không chỉ nhớ đáp án. Debit trước thử B, không còn budget.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Boot B vô hạn tới khi thành công.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Assert 3 B rồi A, confirm healthy B.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Assert 3 B rồi A, confirm healthy B.

## 18. Tình huống 6: Image và unsigned hash cùng bị thay

### Prediction

Giả sử chỉ có điều kiện này: Image và unsigned hash cùng bị thay. Kết quả dự kiến: Digest match chưa authentication. Để giải thích phải truy lại khái niệm Artifact identity, signature và licensing, không chỉ nhớ đáp án. Expected digest phải trusted, signature policy riêng.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: File SHA256 đủ chứng minh vendor.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Validate trusted signature/toolchain identity, hash sanity.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Validate trusted signature/toolchain identity, hash sanity.

## 19. Tình huống 7: Log/flash bytes tăng

### Prediction

Giả sử chỉ có điều kiện này: Log/flash bytes tăng. Kết quả dự kiến: Kiểm trend và budget. Để giải thích phải truy lại khái niệm Resource, wear và hardening, không chỉ nhớ đáp án. Logical bytes không phải physical write amp, retention may cap.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Nhân payload với tuổi thọ đo flash.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Actual device stats và datasheet; scope estimate.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Actual device stats và datasheet; scope estimate.

## 20. Tình huống 8: Một record mất không giải thích

### Prediction

Giả sử chỉ có điều kiện này: Một record mất không giải thích. Kết quả dự kiến: Hold release, investigate. Để giải thích phải truy lại khái niệm Release notes và regression, không chỉ nhớ đáp án. No-silent-loss là gate, không chọn report đẹp hơn.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Bỏ sample khỏi denominator.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Reconcile sequence/counters, preserve logs, test negative.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Reconcile sequence/counters, preserve logs, test negative.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
enum slot { A, B };
struct boot { enum slot stable, candidate; unsigned attempts; bool trial; };
static enum slot choose(struct boot *b)
{
    if (!b->trial) return b->stable;
    if (!b->attempts) { b->trial = false; return b->stable; }
    --b->attempts; /* simulated durable debit, before entering trial */
    return b->candidate;
}
static void confirm(struct boot *b, bool identity, bool healthy, bool persisted)
{
    if (b->trial && identity && healthy && persisted) {
        b->stable = b->candidate; b->trial = false;
    }
}
int main(void)
{
    struct boot base = { A, B, 3, true };
    const char *faults[] = {"sensor", "disk", "process", "reboot", "config"};
    for (unsigned i = 0; i < sizeof faults / sizeof faults[0]; ++i) {
        struct boot b = base;
        for (unsigned t = 0; t < 3; ++t) {
            assert(choose(&b) == B);
            if (i == 0) confirm(&b, true, false, true);
            if (i == 1) confirm(&b, true, true, false);
            /* process and reboot do not send confirmation. */
            if (i == 4) confirm(&b, false, true, true);
        }
        assert(choose(&b) == A && !b.trial);
        printf("PASS fixture: %s -> stable A\n", faults[i]);
    }
    struct boot b = base; assert(choose(&b) == B);
    confirm(&b, true, true, true);
    assert(choose(&b) == B && b.stable == B && !b.trial);
    puts("PASS: confirmation commits B; five fault fixtures remain A");
}
```

### release.py


```python
"""Educational release gate; no actual soak, deployment, or signature verification."""
import hashlib
import tempfile
from pathlib import Path

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def gate(results, required):
    return all(results.get(k) == "PASS" for k in required)

def trend(rows):
    # Example fixed criteria for one synthetic workload, not universal limits.
    return all(row["unexplained_loss"] == 0 and row["rss_kib"] <= 8192 for row in rows)

def main():
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "fixture.img"
        p.write_bytes(b"candidate version 1")
        expected = digest(p)
        assert digest(p) == expected
        p.write_bytes(b"candidate version 2")
        assert digest(p) != expected
    rows = [dict(hour=i, rss_kib=2048+i*32, unexplained_loss=0) for i in range(9)]
    assert trend(rows)
    rows[-1]["unexplained_loss"] = 1
    assert not trend(rows)
    required = ("host", "guest", "hardware", "soak_8h", "signature", "rollback")
    results = dict(host="PASS", guest="NOT_RUN", hardware="NOT_RUN",
                   soak_8h="NOT_RUN", signature="NOT_RUN", rollback="NOT_RUN")
    assert not gate(results, required)
    pretend = dict.fromkeys(required, "PASS")
    assert gate(pretend, required)
    pretend["soak_8h"] = "FAIL"
    assert not gate(pretend, required)
    print("PASS: tamper, unexplained loss, missing and failed gate detected; release NOT qualified")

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
	python3 release.py
clean:
	rm -f model
```





```bash
cd labs/t47
make check
```

Kết quả theo oracle: PASS fixture: sensor/disk/process/reboot/config -> stable A; PASS: confirmation commits B; five fault fixtures remain A; PASS: tamper, unexplained loss, missing and failed gate detected; release NOT qualified. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

choose() nếu không trial thì stable; nếu attempts=0 bỏ trial, trả stable; nếu còn debit rồi trả candidate. confirm() chỉ promote khi trial && identity && healthy && persisted. Main for five events, three choices B, confirmation false hoặc absent, thứ tư A; positive confirm B. Đây là RAM state, không atomic write metadata, không actual bootcount/rollback. release.py hashlib.file_digest requires Python3.11, temp file byte change; trend uses fixed example loss=0 and RSS<=8192 KiB, not slope or endurance; fixture rows 0..8 synthetic. Gate all statuses exact PASS; missing fail. Positive synthetic dict chỉ test function. Không dùng production artifact hoặc secret. Để thành integration real cần boot slot data durable, verified image, service confirmation và recovery tested.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Bỏ persisted condition trong confirm: disk test fail vì promote B. Bỏ identity test: config fail. Gate đổi all thành any: thiếu mandatory không còn chặn, assertion negative fail. Trend xóa unexplained_loss: fault fail detection. Chỉ sửa trên copy rồi restore.



```flow
A/B slot, bootcount và health confirmation | Vẽ persistent metadata/commit points và source config, verify boot identity health; safe rollback simulation và guest integration separate.
Artifact identity, signature và licensing | Compare trusted manifest, source commit, toolchain/config, signature verification logs ở môi trường đúng; giữ key ngoài repository.
Resource, wear và hardening | Scope permission, log cap và actual device docs/telemetry; do not claim lifespan từ synthetic benchmark.
Release notes và regression | Checklist review independent, sign-off theo team, test report và known issues; release gate có proof cho từng PASS.
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| Guest và soak NOT_RUN | Release blocked nếu mandatory | Check required status, test manifest. |
| Chín hourly rows synthetic | Chỉ test trend predicate | So start/end, run logs, actual metrics. |
| Sensor fault trong trial | Không confirm, rollback qua budget | Test choose/confirm và identity/health. |
| Crash lúc rename | Namespace và durability tách | Kiểm source FS và VM/mock cut points. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Lab 2: đọc U-Boot Boot Count Limit v2025.01 và Linux module signing, fsync(2), rename(2). Lập table cut points cho metadata A/B, test bootlimit/altbootcmd configuration trên paper hoặc sandbox riêng đã chuẩn bị T33, không ghi env thật. Lab 3: tạo soak plan 8h trong disposable VM đủ disk quota với runner riêng. Ghi start UTC và monotonic, expected rate và health, thu sample/log at fixed interval, RSS, queue, sequence, restarts; giữ output và time limit. Chỉ khi có chương trình gateway phù hợp mới chạy timeout --signal=TERM 8h ./<gateway-runner-lab> (đây là placeholder, không có trong model); kiểm cleanup và log cap. Không chạy trên máy sản xuất, không fill disk hệ thống; dùng mocks lỗi trong lab. Sau soak reconcile counters/records và verify rollback trên VM snapshot. Nếu chưa chạy đủ 8h ghi NOT RUN hoặc INCOMPLETE. Chuẩn bị release manifest, artifact SHA256 và actual signature verification nếu scheme đã chọn. Không đưa private key vào repo; chưa test signature ghi NOT RUN. Release educational fixture không phải product.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Khóa scope, chuẩn bị bản tốt và bản thử riêng. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Tạo ma trận sensor, disk, process, reboot, config. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Chạy từng ca trong mock hoặc VM, giữ ảnh gốc. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Bắt đầu soak 8 giờ trên VM, thu dữ liệu không cần ngồi chờ. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Phân tích trend, restart, missing record và flash wear dự kiến. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Diễn tập rollback sau bản cấu hình sai, ghi thời gian. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: Một record mất không giải thích. Một đồng nghiệp đưa ra lời giải nhanh: Bỏ sample khỏi denominator.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. No-silent-loss là gate, không chọn report đẹp hơn.



```flow
Symptom | Một record mất không giải thích
Hypothesis | Bỏ sample khỏi denominator.
Contract | Hold release, investigate
Discriminator | Reconcile sequence/counters, preserve logs, test negative.
Regression | Bỏ persisted condition trong confirm: disk test fail vì promote B. Bỏ identity test: config fail. Gate đổi all thành any: thiếu mandatory không còn chặn, assertion negative fail. Trend xóa unexplained_loss: fault fail detection. Chỉ sửa trên copy rồi restore.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Thêm trạng thái trial metadata hai bản có checksum/sequence update ordering bằng file tạm và cut-point fixture; inject interrupted metadata write nhưng không power-cycle host. Lập release evidence matrix năm fault categories, 8h workload thực trên VM nếu có, rollback guide, known issues, signed manifest design và mandatory checks.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Thiếu test được coi là pass nếu chưa thấy lỗi. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Lập required gate trước release, có owner, test ID, environment, result, artifact link, unresolved risks.. Sau đó review thêm giả định cuối chương: Tất cả unit tests xanh là đủ phát hành firmware. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích Reliability requirement và acceptance gate bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Reliability cho defined workload/environment và thời gian; availability là phần thời gian phục vụ theo contract, không chỉ uptime PID. Recovery time, data loss (RPO) và known-good target phải đặt theo nhu cầu. Gate có trạng thái PASS/FAIL/NOT_RUN; NOT_RUN không phải FAIL implementation nhưng là missing evidence, chặn release nếu mandatory. Scope host, guest, board, signature, soak, rollback phải định nghĩa. Không dùng điểm tổng cao để bù safety/data integrity failure.
2. Giải thích Endurance và trend bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: 8h là yêu cầu giáo trình, không phải universal reliability qualification. Chạy guest riêng có disk/memory budget, monitor interval, workload rate, start/stop time, expected records, dropped, invalid, latency, RSS và IO usage. Warm-up và retention tạo plateau khác leak; RSS high-water không giảm là semantics, không phải leak. Ghi counter reset theo restart/session, log rotation và disk cap. Watch process life và health separately. Không kéo dài test khi tài nguyên không kiểm soát.
3. Giải thích Fault matrix và kiểm phục hồi bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Sensor disconnected/malformed, disk full/short write, process crash, reboot và config mismatch là 5 categories. Dùng adapter fault injection hoặc file-system guest riêng, process test riêng, VM snapshot. Không fill host disk, không kill process hệ thống, không power cycle board chưa có procedure. Oracle kiểm state, counter, non-corruption, recovery and rollback; isolate one variable, record before/after. NACK hoặc timeout không phải root cause ngay.
4. Giải thích Power loss, persistence và filesystem bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: write return báo bytes accepted bởi kernel, có thể chỉ page cache; fdatasync/fsync yêu cầu sync data và metadata tùy mục tiêu. rename trong một filesystem cung cấp namespace atomic replacement theo semantics nhưng không tự durably commit directory entry; fsync file + rename + fsync dir là sequence thường dùng, phải handle errors/FS semantics. Đĩa có volatile caches, controller/FTL và power-loss protection ảnh hưởng guarantee. Crash giữa operations tạo old/new/torn; scan prefix và reconcile T43–44. Không gọi fsync trên fixture rồi claim power cut proof.
5. Giải thích A/B slot, bootcount và health confirmation bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Model giữ stable=A, candidate=B, trial=true, attempts=3, mỗi choose debit một attempt trước boot; nếu 0 quay A. Confirmation cần identity đúng, health và persistence. Production cần durable metadata atomic/redundant phù hợp bootloader; attempt debit trước entering trial giúp crash không reset retry vô hạn. U-Boot CONFIG_BOOTCOUNT_LIMIT dùng bootcount, bootlimit và altbootcmd; nếu count vượt limit thì alternate action, không tự cung cấp A/B image verification. Cần define altbootcmd thực, recovery và update system. fs bootcount có upgrade_available semantics theo config.
6. Giải thích Artifact identity, signature và licensing bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: SHA-256 content digest dùng manifest của exact build; nếu attacker thay cả image và unsigned manifest, verification hash đơn thuần vẫn pass. Authenticity cần signature trusted public key/certificate và trust policy/quy trình key management, version rollback policy riêng. Kernel module signing facility xác minh signed module theo keys/config, không tự verify rootfs/app; enforcement tùy kernel. Không paste private signing key; CI secret policy. Buildroot legal-info và Yocto manifest/SBOM giúp thu license/source obligations, cần người có trách nhiệm review.
7. Giải thích Resource, wear và hardening bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Log rotation cap, bounded queue, retention và disk reserve bảo vệ hệ thống. Estimate flash write amplification = physical bytes / logical bytes, không suy trực tiếp từ payload; FTL, erase blocks, wear leveling và journal khác nhau. Endurance rating vendor TBW/program-erase cycles theo workload và temperature. Service user minimal capabilities, file ownership, secure config and update policy; service sandbox theo compatibility, không đổi permissions production vô căn cứ.
8. Giải thích Release notes và regression bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Release manifest: version, source hash, config/toolchain, artifacts+digest, target matrix, licenses, test reports, limitations, known issues, required gates và rollback instructions. Tests unit/model, guest integration, HIL có boundary; flaky result không bỏ vì chạy lại xanh. Negative and regression test giúp bảo vệ fixes. Gate kiểm đầy đủ required set, status exact PASS; reviewer kiểm evidence thực, script không chứng thực data.

### Checklist kiến thức

- Endurance workload, resource trends and fault scenarios
- Power-loss assumptions, crash/restart and data integrity
- Update/rollback, versioning, build manifest and licenses
- Regression suite, hardware-in-loop vs simulated coverage
- Release notes, checksums, known issues and recovery guide
- Acceptance gate, maintainability and evidence archive

### Tóm tắt

Reliability requirement và acceptance gate: Một requirement có tiêu chí pass/fail trước khi test, không quyết theo cảm giác.; Endurance và trend: Soak đưa workload lặp lâu để bộc lộ leak, fragmentation, queue drift, log growth, thermal và error recovery.; Fault matrix và kiểm phục hồi: Cần test fault khác nhau với expected safe state, thời gian và recovery.; Power loss, persistence và filesystem: Atomicity, visibility và durability là ba việc riêng.; A/B slot, bootcount và health confirmation: Update có thể fail; stable slot chỉ đổi sau khi candidate được chứng minh hoạt động.; Artifact identity, signature và licensing: Hash kiểm bytes với expected digest đã tin; không tự nói ai tạo artifact.; Resource, wear và hardening: Long-run reliability gồm cả giới hạn tài nguyên, privilege và storage wear.; Release notes và regression: Giao hàng là quy trình kiểm bằng chứng, known-good recovery và khả năng tái lập..

Bước tiếp theo: P5 • bảo vệ kỹ thuật. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
