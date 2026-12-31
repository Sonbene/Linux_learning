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
