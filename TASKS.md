# V1 · Nhật ký thực hiện

- [x] Đối chiếu sổ tay, bộ lab, 48 tuần và 11 video
- [x] Chọn SPA local-first, JSON + Markdown, ID bền vững
- [x] Khởi tạo Git cục bộ và đăng ký đích triển khai riêng
- [x] Giao diện, điều hướng, dashboard và lộ trình
- [x] Lab, terminal, quiz, thẻ, sổ tay, tra cứu và phân tích
- [x] Ba module độc lập và bài tập Linux thật
- [x] Lưu, phục hồi và cache offline
- [x] Kiểm thử trình duyệt, mã C và bản build
- [x] Tài liệu và CI
- [x] Đưa bản nền lên GitHub và cấu hình GitHub Actions

## Mở rộng T04–T06

- [x] Đọc lại quy ước từ repo, rà điều kiện và chọn đúng ba tuần đầu chưa có học liệu
- [x] Đối chiếu kernel v6.12, man-pages, datasheet, GCC, GDB, Memcheck và ASan
- [x] Phát triển T04, T05 và T06, thuật ngữ và bộ mã C dùng chung
- [x] Thêm kiểm tra gói lab, lỗi chủ động, sơ đồ, quiz và nhập lại tiến độ v1
- [x] Chạy bản build, test hồi quy ở bốn kích thước và đọc offline
- [x] Cập nhật tài liệu, xác định T07 là tuần tiếp theo
- [x] Tách thẻ mới và thẻ đến hạn, xếp hạng tìm kiếm tiếng Việt theo cụm từ

## Biên tập chương trình theo giáo trình

- [x] Tham khảo mục lục/sách mẫu và chương trình Bootlin; ghi nguồn, phạm vi và phương pháp trong CURRICULUM_RESEARCH.md
- [x] Xác định nhóm kiến thức bắt buộc của 48 tuần, giữ nguyên ID và lịch thực hành
- [x] Viết sâu T01–T06, lý thuyết trước lab, ví dụ có bước và output dự kiến
- [x] Mở rộng quiz và flashcard bằng ID mới, giữ nguyên câu cũ và checklist
- [x] Mục lục theo vị trí đọc, phạm vi kiến thức ngay trong bài, video tùy chọn cuối bài
- [x] Xác nhận TypeScript, lint, unit/integration test, build, test Chromium bốn viewport, offline và bản sao v1
- [x] Build/gói mã C; test ASan/UBSan với detect_leaks=0. GDB và Valgrind không có trong môi trường hiện tại, strace bị chặn ptrace; cần CI/Linux host phù hợp
- [x] Cập nhật chuẩn cho tác nhân và template tạo bài sau

## Bài mẫu chuyên sâu T11 — Character Device Driver

- [x] Mở trước theo yêu cầu, giữ nguyên T01–T06 và thứ tự 48 tuần; T07–T10 vẫn Coming Soon.
- [x] Viết chương 26 mục, 7 sơ đồ trong nội dung, mã driver RAM và client đầy đủ, 24 câu quiz, 26 thẻ, 10 câu phỏng vấn và ba hoạt động thực hành.
- [x] Đối chiếu VFS và API Linux 6.12, bổ sung các điều kiện/giới hạn của code, tránh timestamp chưa xác minh.
- [x] Chạy lint, TypeScript, 11 test Vitest, production build, bộ lab C (policy model T11 PASS và client compile), kiểm tra ZIP và 4 viewport Chromium. Sửa lỗi thu gọn sơ đồ phát hiện trong E2E và chạy lại ca kiểm thử thành công.
- [x] Ghi rõ module .ko chưa build/load tại host thiếu headers; CI có build-only, runtime phải kiểm chứng trong guest.

## Chuẩn hóa T01–T06 theo bài mẫu Character Device Driver

- [x] Mở rộng sáu chương theo chiều sâu giáo trình: hơn 40.000 từ (đếm cả code), 162 mục, 28 sơ đồ luồng; bổ sung cơ chế nội bộ, ví dụ hoàn chỉnh, cách đọc kết quả và giả thuyết debug.
- [x] Thêm một lab C có mã nguồn chạy được, năm quiz, năm flashcard và ba câu phỏng vấn cho mỗi chương; giữ nguyên ID và dữ liệu học cũ.
- [x] Đối chiếu tài liệu C, GCC, man-pages và kernel; ghi rõ giới hạn của mô hình, môi trường mô phỏng và Linux host.
- [x] TypeScript, ESLint, 12 test Vitest, build và gói ZIP đều thành công; bộ C lab PASS (ASan/UBSan với detect_leaks=0, không có GDB/Valgrind, chưa chạy strace hay trên hardware thật).
- [x] Chromium: 24 ca hồi quy đạt; ca mới sau khi sửa kỳ vọng cho nhãn Gợi ý 1 đạt riêng. Kiểm tra 360/390/768/1440, theme, offline, nhập lại backup v1, đọc bài, sơ đồ, lab, quiz và thẻ.
- [x] Cập nhật chuẩn biên soạn, hướng dẫn agent và prompt để tiếp tục T07.

## Hoàn thành T07–T10 theo chuẩn giáo trình

- [x] Bốn chương (97 mục H2, 16 sơ đồ luồng, hơn 24.000 từ kể cả mã), 12 lab hướng dẫn và 4 thử thách; mỗi bài 21 quiz, 21 flashcards và 8 câu phỏng vấn. Không đổi ID/tiến độ T01–06/T11.
- [x] T07 collector wire format/FSM, checksum, sequence, queue, poll/deadline và PTY; test 100 frame mỗi chunk 1/7/64, ca lỗi, HUP preloaded và raw PTY.
- [x] T08 cùng collector, native 10.000 frame mỗi chunk 1/7/64, ABI probe, manifest SHA-256 và đối chứng missing PT_INTERP/ENOENT.
- [x] T09 hướng dẫn Buildroot 6.12.y/VExpress và overlay; host probe/smoke + synthetic release-gate test. T10 module lifecycle + host model 5 cases và 10 cycles, build-only CI T10/T11; no load trên CI/host.
- [x] Gói ZIP khớp source, bộ Linux labs PASS (ASan/UBSan với detect_leaks=0; GDB/Valgrind chưa có, strace không bật). Chưa cross-build ARM, boot QEMU guest hay build/load .ko vì thiếu SDK/QEMU/KDIR tại host.
- [x] Lint, TypeScript, 13 Vitest, production build và 30 Playwright E2E (Chromium khôi phục từ binary cache; 360/390/768/1440 px, hai theme, quiz, lab, offline, import backup cũ) PASS.
- [x] Đồng bộ README/ROADMAP/nghiên cứu; T12 là tuần tiếp theo, T12–48 vẫn Coming Soon.

## Hoàn thành T12–T14 theo chuẩn giáo trình

- [x] Ba chương, 78 mục H2, 12+ sơ đồ luồng, hơn 18.600 từ kể cả mã; thêm 9 lab hướng dẫn, 3 thử thách, 63 quiz, 63 thẻ, 24 câu phỏng vấn, 20 thuật ngữ. Giữ nguyên mọi lesson ID và progress của T01–T11.
- [x] T12 record replacement 64 byte, snapshot-at-open, residual và boundary model/client; T13 UAPI fixed-width, exact ioctl, generation compare-and-clear, native layout 24/16 và client; T14 mutex, wait/poll, explicit finish, pthread model và client cạnh tranh 100 IDs.
- [x] Đối chiếu tài liệu kernel 6.12/man-pages; gói ZIP khớp cây nguồn. Linux lab suite PASS, model FIFO lặp 10 lần và cap1 PASS, cả ba client compile -Werror; ASan/UBSan dùng detect_leaks=0 như trước.
- [x] Lint, TypeScript, 14 Vitest và production build PASS; 34 Playwright E2E trên Chromium 149 (360/390/768/1440, quiz 14 bài, hai theme, notes, lab/hints, backup v1 và offline).
- [x] Giới hạn: chưa có matching kernel headers/guest nên chưa build/load/test .ko tại host, CI thêm build-only T12–T14; -m32 thiếu multilib header, GDB/Valgrind không cài, ptrace bị từ chối. Không đánh dấu hardware/compat runtime PASS.
- [x] Đồng bộ README, lộ trình và nghiên cứu. T15 là tuần tiếp theo; 34 tuần chưa viết chi tiết giữ Coming Soon.

## Sửa hiển thị bảng Markdown

- [x] Rà 26 bảng ở 13 chương; tất cả dùng cú pháp pipe-table hợp lệ, không sửa nội dung hay stable ID.
- [x] Thêm remark-gfm cho MD dùng chung bài học/sổ tay; table semantic, viền/hàng xen kẽ theo theme, khung cuộn ngang focus được.
- [x] Playwright so số hàng/cột với source ở cả bốn viewport và offline; ca T13 kiểm header/cell, cuộn phím và hai theme; sổ tay kiểm inline code trong bảng.
- [x] 14 Vitest, TypeScript, lint, production build và 35 Playwright PASS; Linux lab suite PASS với ASan/UBSan detect_leaks=0 (GDB/Valgrind thiếu, strace giới hạn như trước). Không thay đổi driver/lab.

## Hoàn thành T15–T20 (P2 và P3)

- [x] 6 chương, 156 mục H2, hơn 30.000 từ kể cả mã, 18 lab hướng dẫn, 6 thử thách, 126 quiz, 126 flashcard, 48 câu phỏng vấn và 24 thuật ngữ; giữ nguyên T01–T14 và schema tiến độ.
- [x] T15 P2 finite snapshot với kref, offline STOP/restart, drain work và held-fd client; T16 host red/green, bisect 4 commits và runner guest 100 vòng.
- [x] T17 model mapping và gpio-sim, T18 raw v2 + libgpiod 2.x clients và 20-event validation, T19 threshold sysfs parser 13 cases/module/client, T20 FSM 100 cụm bounce và 6 trace lỗi.
- [x] Gói ZIP khớp source, Linux lab suite PASS (ASan/UBSan detect_leaks=0; GDB/Valgrind/strace và libgpiod 2.x SDK chưa chạy tại host), TypeScript, lint, 15 Vitest, production build và 47 Playwright PASS trên 360/390/768/1440 px, bảng, quiz, hints, offline, import và dữ liệu cũ.
- [x] CI mở rộng build-only T15/T19; không có matching kernel headers/VM tại host nên .ko runtime, gpio-sim actual capture, libgpiod SDK build và HW chưa được xác nhận. Không nạp module lên host/CI.
- [x] Đồng bộ README, ROADMAP, CURRICULUM_RESEARCH. T21–T48 Coming Soon.

## Hoàn thành T21 — Từ schematic tới Device Tree

- [x] 26 mục H2, lý thuyết trước lab; 5 sơ đồ luồng, nhiều khối công thức và ví dụ worked example; 3 lab, 1 thử thách, 21 quiz, 21 flashcards, 8 câu phỏng vấn và 9 thuật ngữ mới.
- [x] DTSpec, Linux 6.12 OF/GPIO/boot documentation; dữ liệu nguồn, DTB và live tree tách biệt. Mọi địa chỉ, pin và binding edu là fixture hư cấu, không phải board thật.
- [x] C model big-endian, multi-cell, address translation và boundary/overflow; ZIP khớp source; lab suite chạy trên host (ASAN_OPTIONS=detect_leaks=0). dtc/fdtget chưa có ở host, shell syntax check PASS, CI cài device-tree-compiler để chạy kiểm DTB; không claim kết quả CI hay boot/HW.
- [x] Lint, TypeScript, 19 Vitest, build PWA PASS. Giữ schema và các ID T01–T20; đồng bộ README/ROADMAP/nghiên cứu, T22–T48 Coming Soon.
- [x] 50/50 Playwright E2E PASS trên Chromium 149 (360/390/768/1440 px, theme, bảng/công thức, quiz T21, lab/hints, offline, import và tiến độ cũ).

## T22–T25 — Device Tree binding, platform driver, in-tree build, BSP

- [x] Viết 104 mục chuyên sâu và mã nguồn đồng nhất gói lab; 12 lab hướng dẫn, 4 challenge, 84 quiz, 84 flashcards, 32 câu phỏng vấn.
- [x] Bổ sung glossary, sơ đồ, công thức và tài liệu chính thức; giữ schema và ID cũ, T26–T48 Coming Soon.
- [x] Cập nhật lab runner, package, tests và curriculum state.
- [x] Lint, TypeScript, 20/20 Vitest, production PWA build và 58/58 Playwright E2E PASS; kiểm trực quan T25, bốn viewport 360/390/768/1440, bảng/công thức, quiz, lab, offline, persistence/import cũ.
- [x] Gói lab đồng nhất; toàn bộ host C/Python test PASS. dtc/fdtget/fdtoverlay, dtschema, đúng kernel 6.12 build, QEMU và board không có trong môi trường kiểm hiện tại; không tuyên bố runtime/hardware PASS.
