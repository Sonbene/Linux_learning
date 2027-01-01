# Thiết kế giáo trình dựa trên sách và tài liệu kỹ thuật

## Câu hỏi thiết kế

Sơn là fresher Embedded Software Engineer, muốn hiểu cơ chế Linux đủ sâu để tự đọc source, tự thiết kế chương trình và tự debug. Vì vậy bài học phải có kiến thức nền đầy đủ trước khi yêu cầu tìm lỗi hay chạy lab. Playlist Tech HD từng là nguồn định hướng chủ đề, nhưng thứ tự video và độ chi tiết của video không quyết định nội dung bắt buộc.

## Nguồn đối chiếu

Đã tham khảo mục lục, trang giới thiệu, chương mẫu công khai nếu có và chương trình đào tạo. Không coi việc đọc các mục đó là đọc trọn vẹn sách. Các bài tiếng Việt được biên soạn độc lập, đối chiếu hợp đồng kỹ thuật với nguồn gốc như man-pages, GNU, WG14 và Linux kernel. Các sách không được chép vào ứng dụng.

| Nguồn | Cách tổ chức phù hợp với người học | Áp dụng |
|---|---|---|
| [How Linux Works, 3rd ed. — Brian Ward](https://nostarch.com/howlinuxworks3/) | Giải thích tổng thể hệ thống trước; đi từ command, device và filesystem đến boot, user space và process | T01, T04, T06, T31–32; luôn vẽ ranh giới phần cứng, kernel, user space |
| [The Linux Command Line — William Shotts](https://linuxcommand.org/tlcl.php) | Từ thao tác shell, cây thư mục và công cụ thông dụng đến scripting và tác vụ phối hợp | T01 và reference; ví dụ nhỏ có output dự đoán, tăng dần phạm vi lệnh |
| [The Linux Programming Interface — Michael Kerrisk, mục lục chi tiết](https://man7.org/tlpi/toc-detailed.html) | Trình bày API theo semantics, đối tượng hệ thống, lỗi, ví dụ và bài tập; mở rộng file I/O, process, memory, signal, IPC và thread | T02–08, T12–16, T37–40; contract/return/errno/ownership trước khi tích hợp |
| [Mastering Embedded Linux Programming, 3rd ed. — Chris Simmonds và cộng sự](https://www.packtpub.com/en-us/product/mastering-embedded-linux-programming-9781789530384) | Nhìn hệ nhúng theo toolchain, bootloader, kernel, root filesystem, build systems, ứng dụng và debug | T08–09, T21–25, T31–36, T41–48; thêm pipeline xây image và kiểm chứng host/target |
| [Bootlin: Embedded Linux system development](https://bootlin.com/training/embedded-linux/) và [Kernel and driver development](https://bootlin.com/training/kernel/) | Lý thuyết theo subsystem kết hợp lab, môi trường được mô tả, kết quả cần kiểm chứng trên guest/board | T09–40, thực hành theo thứ tự prerequisite, dùng tài liệu kernel hiện hành |

Sách xuất bản ở thời điểm khác nhau có thể chứa API, cấu hình hoặc tool version cũ. Dùng sách để xây mental model và phân bổ nội dung; dùng tài liệu chính thức và source đúng tag để xác minh behavior cụ thể. Tài liệu gốc của từng bài nằm cuối trình đọc. Ví dụ read(2), open(2), poll(2), fsync(2), GNU Make manual, GCC options, GDB manual, Linux VFS/Device I/O/DMA/Page Tables/Circular Buffers.

## Chuẩn chiều sâu của một chương

1. Định vị. Khái niệm là gì, tại sao tồn tại, nằm ở lớp nào, liên hệ kiến thức trước.
2. Vocabulary và mental model rõ ràng. Giải nghĩa thuật ngữ ngay lần đầu; chỉ rõ mô hình bỏ qua chi tiết gì. Học viên mới cần understand trước memorize.
3. Chia chủ đề thành 5–8 nhóm kiến thức phải nắm; mỗi nhóm có lý thuyết tự đọc, quy tắc, cơ chế bên trong và ví dụ có lời giải thích. Chỉ đặt bài tập sau khi đã cung cấp đủ kiến thức để tự giải.
4. Contract chính xác. Input, output, ownership, lifetime, unit, invariant, điều kiện biên, lỗi; với API giải thích flags, errno, return và context.
5. Walkthrough từng bước. Có phép tính hoặc trace trên giấy, code mẫu, output dự kiến, giải thích vì sao từng thay đổi state xảy ra. Nêu chỗ phụ thuộc kiến trúc, phiên bản và môi trường.
6. Hệ thống thật. Lần từ code tới kernel, subsystem, controller và thiết bị khi chủ đề liên quan; ưu tiên sơ đồ có ý nghĩa thay vì trang trí.
7. So sánh thiết kế, ngộ nhận, debug và bài thực hành. Từ ví dụ đơn giản đến ca lỗi thực tế, có bài làm độc lập, test biên, kiểm chứng không cần AI và review gợi ý của AI.
8. Tổng kết và đánh giá. Mục tiêu, quiz, flashcard, câu phỏng vấn và checklist phải phủ cả lý thuyết lẫn kỹ năng. Quiz có tình huống và phản ví dụ, không chỉ hỏi định nghĩa. Nói rõ phần nâng cao nào học ở tuần sau.

Theo chuẩn T11 được người học chấp nhận và áp dụng lại T01–T06, chương đầy đủ có ít nhất 20 phần cấp 2, các tiểu mục cấp 3, mục tiêu tối thiểu khoảng 5.000 từ phân cách bằng khoảng trắng tiếng Việt làm sàn sơ bộ, nhiều sơ đồ luồng, code hoàn chỉnh có walkthrough và lab thực hành có bằng chứng (không thay thế review). Mỗi nhóm trong knowledge phải thực sự được giải thích. Nếu một chủ đề quá rộng, tăng thời gian đọc hoặc tổ chức các phần nhỏ trong chương, không cắt bỏ nguyên lý cốt lõi để vừa số từ.

## Cấu trúc 48 tuần và mức độ cần đạt

Nguồn chuẩn là [weeks.json](src/content/curriculum/weeks.json), trường knowledge mô tả phạm vi bắt buộc của từng tuần. Thời lượng 12 giờ/tuần là ước tính có thể giãn khi đi làm. Sáu buổi gợi ý: hai buổi nền tảng/cơ chế và ví dụ, một buổi đọc tài liệu/source, hai buổi lab/debug, một buổi challenge/review/quiz. Các task và tiêu chí cũ vẫn là bằng chứng cần nộp. Không ép xem video.

Mức 1: tự định nghĩa và vẽ được mô hình cùng một ví dụ. Mức 2: tự giải thích contract và state, dự đoán và đo kết quả. Mức 3: tự sửa ca lỗi, chọn công cụ, biện minh trade-off và viết test mới. Mục tiêu của phần nền là mức 2, phần dự án là mức 3 với phạm vi cụ thể. Điểm quiz không tự chứng minh tay nghề.

| Chặng | Kiến thức lõi | Bằng chứng năng lực |
|---|---|---|
| T01–08 | Linux fundamentals, shell/file, C, CPU/virtual memory, build, user-space I/O, process/thread/IPC, cross-build | P1 parser/queue có test và artifact đúng target |
| T09–16 | Kernel build, module lifecycle, cdev, UAPI, context, concurrency và teardown | P2 device RAM, error path, đa reader/writer, kiểm thử guest |
| T17–20 | GPIO APIs, electrical logic, edge events, sysfs và debounce | P3 có trace và đánh giá mất sự kiện |
| T21–26 | Device Tree, binding, platform device/driver, Kconfig, BSP và LED | Đối chiếu board description, probe, image đúng phiên bản |
| T27–30 | Pinmux/pinctrl, pinconf, PWM và đo tín hiệu | Từ cấu hình tới signal, duty và sai số |
| T31–36 | Boot ROM/U-Boot/kernel/PID 1, recovery, I²C, UART/SPI và hwmon | P4 cảm biến và output, cold boot có kiểm chứng |
| T37–40 | Oops, IRQ/deferred work, race, locks, timing/performance | RCA và test có kiểm soát |
| T41–48 | Buildroot/Yocto, system design, bring-up, recovery, đo, release | P5 gateway có yêu cầu, tài liệu, số đo và bàn giao |

T01–T06 được biên tập lại với lý thuyết trước thí nghiệm. T11 là bài mẫu chuyên sâu phát hành trước theo yêu cầu: 26 mục từ lý thuyết, VFS và device model đến code RAM character driver, test và runtime checklist. T07–T10 đã hoàn thành chuyên sâu, nối T06 tới T11 với P1 binary protocol, cross-build, guest boot và module lifecycle. T12–T14 đã phát hành, dùng contract-first: snapshot/record replacement và uaccess; ioctl/UAPI layout, compat và compare-and-clear; context/locking/wait queue/poll và FIFO competing consumers. Mỗi chương có model hoặc layout probe host, module và client guest, đối chiếu tài liệu Linux 6.12 và man-pages. T15–T20 đã hoàn thành theo contract-first: kref/quiesce, test oracle và regression, GPIO namespace/descriptor/v2, libgpiod events và trace integrity, sysfs text ABI và debounce FSM. Nguồn kỹ thuật đối chiếu Linux 6.12, libgpiod 2.x và Git docs; từ synthetic fixtures đến guest/board evidence riêng. T21 đã hoàn thành 26 mục về topology SoC/board, address cells, ranges, phandle/providers, FDT handoff, code model kiểm endian/overflow và thực hành đọc DTB giả lập. Đối chiếu DTSpec và Linux 6.12 usage/GPIO/booting docs; T22 triển khai sâu binding/schema, offline overlay và C marker live; T23 Linux 6.12 platform driver multi-instance, devres và model; T24 Kconfig/Kbuild, hai output trees và artifact audit; T25 BSP identity, staging manifest và A/B rollback. Đối chiếu Linux 6.12 schema, overlay, platform, devres, Kconfig và Kbuild documentation; ghi rõ giới hạn host fixture so với schema/guest/kernel/hardware. T26 đã hoàn thành với source LED class/core/gpio-leds Linux v6.12, binding, descriptor logical/raw, trigger, context, provider/consumer ownership, devres và kiểm chứng A/B; host model không phải runtime guest hoặc tín hiệu board. T27–T30 hoàn thành theo nguồn pin control/PWM Linux v6.12, driver core, pinctrl-single, PWM core, eHRPWM, pwm-leds và binding. Model C, DT fixture và edge capture tổng hợp kiểm contract, sai số và lỗi; không thay runtime/board. T31–T32 phát triển sâu chuỗi boot theo tài liệu U-Boot v2025.01 và Linux v6.12: ROM, SRAM/DDR, SPL/TPL, firmware, proper, image format, boot protocol ARM/AArch64, DTB, rootfs và PID 1. Host fixtures kiểm run identity, range overflow/adjacency và log classification; QEMU/board evidence tách riêng. T33–42 phát hành theo nguồn U-Boot, Linux 6.12, man-pages, Buildroot và Yocto 5.0: command registration, register semantics, hwmon, P4, symbol/Oops, IRQ/workqueue, locking, timing, requirements và image/CI. Host models kiểm từng contract, không thay guest/board. T43 đã phát hành: sensor adapter, parser/wire explicit, bounded queue, file sync/namespace, rotation, IPC, scanner và replay/fault với file system host thật (Linux v6.12 source, man-pages và bus docs); source/timing synthetic và không test mất nguồn, restart hoặc board. T44–T48 đã phát triển theo tài liệu Linux watchdog, systemd, I2C/DT/hwmon, DMA/trace/locking, man-pages, U-Boot bootcount, module signing, Buildroot và Linux submission workflow. C/Python exercises kiểm contract và evidence tier. T44 scanner subprocess restart và T46 phép đo /dev/null thực thi host; board capture, reboot firmware, soak 8h và release qualification vẫn NOT RUN. Hoàn thành biên soạn 48/48 tuần, không đồng nghĩa hoàn thành kỹ năng. Giữ ID, thứ tự checklist người dùng và lịch ôn cũ; quiz/thẻ mới phải có ID mới.

