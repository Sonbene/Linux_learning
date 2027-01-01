# Lộ trình Embedded Linux

Đã biên tập lại T01–T06 theo chuẩn Character Device Driver (T11) được người học duyệt: 25–30 mục/chương, hơn 40.000 từ tổng, code hoàn chỉnh và lab kiểm chứng riêng; vẫn giữ 48 đề cương kiến thức cấp tuần. Đọc [nghiên cứu cách tổ chức sách và khóa học](CURRICULUM_RESEARCH.md). T11 Character Device Driver đã phát hành riêng dưới dạng bài mẫu chuyên sâu gồm 26 mục; T07–T10 đã phát hành theo cùng chuẩn (P1 collector/release, guest/kernel build, module lifecycle), lấp đầy các điều kiện tiên quyết của T11. T12–T14 đã hoàn thành chuyên sâu về finite snapshot I/O, ioctl/ABI và concurrency/FIFO, mỗi chương 26 mục, cùng model/client/driver riêng. T15–T20 hoàn thành P2 teardown/kiểm thử và P3 GPIO mapping, event, sysfs, debounce, mỗi chương 26 mục, model/source/client và lab guest phù hợp. T21 đã hoàn thành Device Tree topology, bus/cell/ranges, phandle và DTB static evidence, với lab C và fixture DTS/DTSI. T22–T25 đã hoàn thành: binding YAML và tree live/overlay, platform driver nhiều instance, Kconfig/Kbuild in-tree, BSP staging/manifest và A/B rollback. Mỗi chương 26 mục, 3 lab và 1 challenge, 21 quiz/thẻ, source tải về. T26 đã hoàn thành LED class và device model, gpio-leds, active-low, trigger/callback context, ownership, devres, hai fixture DT stock/custom và model kiểm chứng. T27–T30 hoàn thành về pad mapping/pinmux/pinconf, named states và PM, PWM counter/quantization/edge capture, PWM consumer và fault-aware policy. Mỗi chương có 26 phần, code host, 3 lab và 1 challenge. T31–T32 hoàn thành boot ROM/xPL/DDR/U-Boot proper, FIT và evidence, kernel handoff/DTB/memory layout, console, initramfs, rootfs và PID 1. Có model C/Python và kịch bản QEMU có điều kiện, phân biệt kết quả host với guest/board. T33–T36 hoàn thành U-Boot command, register/recovery, I²C/hwmon và P4 giám sát; T37–T40 hoàn thành Oops/symbol, IRQ/workqueue, race/lockdep, timing/RCA; T41–T42 hoàn thành yêu cầu gateway P5, Buildroot/Yocto, manifest và CI. Mỗi chương 26 mục, 3 lab, 1 challenge, 21 quiz/thẻ, 8 câu phỏng vấn. Source và host fixtures đi kèm, guest/hardware kiểm riêng. T43 hoàn thành adapter, wire ABI/parser incremental, bounded FIFO và loss counters, short write, fsync/rename/dir sync, rotation, torn tail, IPC/shutdown và đối soát replay 10.000 record. Lab host kiểm file system/pipe thật và fault wrapper; recovery xuyên reboot, power loss và board còn phải đo. T44–T48 hoàn thành error taxonomy/FSM/watchdog/restart, bring-up/DT live/I²C evidence, budget/percentile/trace/DMA và A/B, soak/fault/rollback/release gate, capstone defense/ADR/RCA/handoff. Mỗi bài 26 mục và source C/Python; host scanner restart và benchmark /dev/null là thực, physical signals, slot boot, soak 8h và qualification chỉ có fixture/plan. Nội dung 48/48 tuần đã phát hành; tiến độ và qualification của người học vẫn độc lập. [Danh sách 48 tuần](src/content/curriculum/weeks.json) là nguồn chuẩn cho thứ tự, điều kiện đầu vào, công cụ, file mã nguồn, phạm vi kiến thức bắt buộc (knowledge), sáu buổi tự học/thực hành và sản phẩm từng tuần. Mỗi tuần tương ứng một module. Ước tính 12 giờ học chủ động, có thể giãn lịch khi đi làm. [Ma trận thực hành](PRACTICE_MAP.md) lưu 19 nhóm kỹ năng và 95 đề xuất bài tập để soạn các tuần tiếp theo.

## Nguồn và giới hạn

[Linux Embedded Level 2 – Tech HD](https://www.youtube.com/playlist?list=PLj8OZpgBcVFubDGtEh46kL4BiGh6kXcN8) có 11 video trong bản nghiên cứu dùng cho dự án. [Bản đồ video](src/content/curriculum/videos.json) lưu ID, thời lượng, các mốc rút từ phụ đề và ghi chú tách biệt với nội dung mở rộng. Không kết luận về hình ảnh hay thao tác bị thiếu. B01 là video thứ nhất, T01 là tuần học đầu tiên. Hai chỉ số có ý nghĩa khác nhau.

- B01–02 giới thiệu kernel và character device. B03–04 gợi ý lab GPIO và sysfs. B05–06 liên quan Device Tree và tích hợp. B07–08 đặt pinctrl và PWM trong ngữ cảnh board. B09–10 nói về U-Boot. B11 tập trung debug user space bằng GDB, Valgrind và strace.
- Dùng một số đoạn B11 ngay từ T01 để hình thành thói quen tìm bằng chứng. Dành T01–08 cho C, Linux, hệ thống build và kiểm thử. Khi chuyển sang kernel, đối chiếu nhánh Linux 6.12 theo tag và headers thật. Phân biệt API GPIO cũ với descriptor, libgpiod và GPIO character device. Tra binding, pinmux, owner và mức điện trước khi đo. Không coi hình ảnh LED là chứng cứ của đúng pin hoặc đúng timing.
- Những khoảng trống cần chủ động bù gồm lifetime, ABI, IPC, đồng bộ, xử lý lỗi, I²C/SPI, test driver, cross-build, Buildroot, phân tích hiệu năng, quy trình release và debug đa tầng. Yocto là nhánh đối chiếu ở T42. Chưa khẳng định model hay revision chính xác của board trong lớp. Dùng host Linux cho bài đầu, guest QEMU/VM có snapshot cho kernel và chỉ xác nhận tín hiệu bằng phép đo trên phần cứng thích hợp.

## Chín chặng

| Tuần | Phạm vi | Điểm kiểm chứng |
|---|---|---|
| 01–04 | Linux, C, Make, CPU và MMU | Đo offset, test packet, bất biến FIFO và mô hình địa chỉ |
| 05–08 | User space, VFS, cross-build | P1 thu frame có biên và đường lỗi |
| 09–16 | Kernel, module, cdev, ABI, đồng bộ | P2 thiết bị RAM kiểm thử được |
| 17–20 | GPIO, sự kiện, sysfs | P3 phân biệt bounce với cạnh hợp lệ |
| 21–26 | Device Tree, binding, platform driver, BSP | Từ schematic đến probe và bản triển khai có thể tái tạo |
| 27–30 | Pinctrl, pinconf, PWM | Kiểm tra pin và đối chiếu dạng sóng |
| 31–36 | Boot, U-Boot, rootfs, cảm biến | P4 theo dõi nhiệt độ và điều khiển ngõ ra |
| 37–40 | Oops, IRQ, race, timing | Báo cáo nguyên nhân gốc có test hồi quy |
| 41–48 | Kiến trúc, Buildroot, bring-up, phục hồi và phát hành | Bảo vệ thiết kế P5 bằng số đo, log và giới hạn |

## Cầu nối từ T04 đến dự án đầu tiên

- T04 dùng B01 ở hai mốc đã lưu để đặt CPU và MMU trong ngữ cảnh. Bài bổ sung đối chiếu section với segment và mapping đang chạy, dùng RAM mô hình hóa SET, CLEAR. Bảng điện dựa trên datasheet Kingbright WP7113ID, không gán chân hay revision cho board của lớp.
- T05 dùng phần GDB và Memcheck của B11. Gói thử riêng có một byte độ dài, payload từ 0 đến 4 byte, cho phép heartbeat. Dùng hai macro khác nhau để thay đổi đúng một lỗi ở mỗi thí nghiệm. Luôn ghép log với binary tương ứng.
- T06 dùng phần strace của B11, mã Linux v6.12 và man-pages. Từ mô hình fd của T01 chuyển sang phân tích pipe, trạng thái chờ và EOF dở dang. Bộ nhận bốn byte dùng làm phép thử vận chuyển. Nó không định nghĩa giao thức P1.
- T07 chốt wire format P1, parser FSM/ring, kiểm 100 frame với ba kích thước chunk, EOF/HUP, timeout, lỗi checksum/sequence và PTY raw. T08 dùng đúng collector T07, test 10.000 frame, ELF/ABI, sysroot, missing interpreter và release manifest. T09 đưa P1 vào guest QEMU ARM32 VExpress bằng SDK Buildroot, full build tree và release gate; T10 lifecycle RAM module có hai nhánh fault và host model. Guest boot/module runtime cần môi trường riêng; không suy từ host. Giữ riêng host, QEMU và thiết bị thật.

## Phương pháp

Học lý thuyết và ví dụ trước lab: hai buổi đầu ưu tiên đọc từng nhóm, vẽ mô hình và dự đoán; buổi ba đọc tài liệu/source; buổi bốn và năm chạy lab và debug; buổi sáu làm challenge, quiz, phỏng vấn và ôn tập. Dành thêm thời gian nếu chưa giải thích được cơ chế. Video là bổ trợ tùy chọn. Mỗi buổi giữ một câu hỏi, dự đoán, hai giả thuyết, cách phân biệt, log thật và giới hạn. Buổi thứ sáu làm bài lạ, xem trace, phỏng vấn thử và chốt điều cần ôn. Tự giải thích lại sau 1, 3 và 7 ngày, song song với hàng đợi flashcard.

Làm [12 phép kiểm](src/content/curriculum/readiness.json) trong tuần đầu. Chấm 0 khi chưa giải thích được, 1 khi cần gợi ý, 2 khi độc lập có phản ví dụ. Mục tiêu trước T09 là 16/18 nhóm B, không mục 0, C, pointer, memory và Linux C đạt 2. Dưới 10 điểm dành 3–6 tuần bù. Nếu 10–15 hoặc thiếu mục cốt lõi, thêm 1–3 tuần. Nhóm S kiểm chứng riêng khi cross-build và làm phần cứng. Các ngưỡng là gợi ý tự học.

Tự xử lý 25–40 phút trước khi hỏi AI. Nhờ tìm phản ví dụ và nguồn thay vì đưa ngay patch. Đọc caller thực, kiểm tra context, ownership, error unwind và test độc lập. Tách bằng chứng SIM, guest và HW. Khi chưa đo, ghi rõ việc còn nợ. Không đưa dữ liệu công ty vào prompt. Một dự án portfolio cần README dựng lại được, sơ đồ, quyết định kỹ thuật, test thất bại có ích, kết quả đo và điều chưa chứng minh.

## Kế hoạch phát triển ứng dụng

Giữ giao diện và dữ liệu người học tương thích khi phát hành lần lượt các tuần tiếp theo. Ưu tiên bài thực hành, kiểm tra code C trong CI và hồi quy ngoại tuyến. Nếu chuyển sang IndexedDB, đăng nhập, đồng bộ hoặc AI, triển khai theo lựa chọn của người dùng và giữ khả năng xuất JSON. Không có tích hợp đám mây hay AI trả phí trong bản nền.


## Giai đoạn sau T48 · Tích hợp dự án

P1–P5 đã có nội dung, code HOST, tiêu chí nghiệm thu theo tầng và theo dõi bằng chứng. Không coi bài học đã hoàn thành hay kết quả HOST là bằng chứng đã thực hiện GUEST/HW. Đi theo [PROJECT_GUIDE.md](PROJECT_GUIDE.md); giữ nguyên hệ ID của 48 bài.
