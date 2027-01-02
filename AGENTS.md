# Quy ước cho tác nhân phát triển

Đây là dự án Learn Linux, dành cho kỹ sư Embedded mới đi làm. Trước khi thay đổi, đọc [hướng dẫn nội dung](CONTENT_GUIDE.md), [lộ trình](ROADMAP.md), [kiến trúc](ARCHITECTURE.md) và [prompt](prompts/generate-next-lesson.md) và [nghiên cứu giáo trình](CURRICULUM_RESEARCH.md). Xem trạng thái Git và thay đổi hiện có, giữ nguyên công việc người khác.

## Khi thêm bài

1. Đọc danh sách tuần theo thứ tự, kiểm tra thư mục bài và tìm ID đầu tiên chưa có cặp tệp hợp lệ. Chỉ phát triển số bài được yêu cầu. Nếu người dùng chỉ định bài chưa đến lượt (như T11), phát hành đúng ID và gắn sample: true trong module JSON, giữ các bài điều kiện Coming Soon và tiếp tục từ ID thiếu đầu tiên ở lần tuần tự sau. Không tạo nội dung giả cho các tuần chờ.
2. Đọc bài liền trước và kiểm tra các tuần tiên quyết. Dùng phạm vi knowledge, nhiệm vụ, năng lực đầu ra và dấu mốc đã có làm chuẩn. Lấy phần bài tập trong [ma trận](PRACTICE_MAP.md) làm gợi ý, tự viết bài giải thích và chương trình C.
3. Lấy T11 Character Device Driver và bản mở rộng T01–T06 làm chuẩn chiều sâu đã được người học duyệt. Lý thuyết có chiều sâu đứng trước lab; mỗi nhóm knowledge được giảng rõ từ nền tảng, cơ chế, hợp đồng, ví dụ, giới hạn và liên hệ phần cứng. Video tùy chọn và không quyết định chiều sâu. Viết tiếng Việt tự nhiên, giữ tên symbol, ABI, lệnh và thuật ngữ chuẩn. Tách quan sát từ Tech HD khỏi diễn giải, giả định và thí nghiệm mới. Tra tài liệu chính thức đúng phiên bản. Không bịa transcript, timestamp, log, thông số điện hay kết quả test.
4. Gắn ID bền vững cho mọi thực thể, không đổi hoặc tái sử dụng ID cũ. Giữ thứ tự các checklist đã lưu theo chỉ số. Thay schema phải có bộ chuyển đổi và test nạp bản sao cũ. Cập nhật chỉ mục, gói mã lab và tài liệu. Thêm bài không cần nhánh điều kiện trong UI.
5. Kiểm tra cả ba chế độ. Dự đoán, phản ví dụ, nguồn gốc dữ liệu và test hồi quy quan trọng hơn việc lặp lại đáp án. Không mở sẵn lời giải. Không gửi ghi chú, terminal, log, thông tin tài khoản hay file backup ra ngoài.

## Trước khi bàn giao

- Giữ ứng dụng local-first. Không thực thi lệnh người học trên server. Lab kernel dùng guest có thể bỏ và dựng lại. Không hướng dẫn ghi MMIO, đổi quyền hệ thống hoặc thử trên thiết bị đang vận hành khi chỉ cần mô hình RAM.
- Chạy các lệnh trong README, gồm sh scripts/labs.sh, lint, unit, build và Playwright. Test điều hướng sâu, giao diện 360/390/768/1440, hai theme, đọc bài offline, tự lưu, nhập JSON và khôi phục tiến độ cũ. Sửa nguyên nhân lỗi trước khi giảm phạm vi kiểm thử.
- Giữ nội dung ứng dụng và pipeline CI trong Git. Không đưa .env, .openai, khóa truy cập, tên máy, log riêng, core dump hoặc cấu hình cá nhân lên GitHub. Đẩy nhánh bằng fast-forward và chỉ triển khai khi yêu cầu cho phép. Tách kết quả đã chạy trên host, CI, guest và board. Báo rõ giới hạn.


### Maintain integrated projects
Read PROJECT_GUIDE.md before changing P1–P5. Keep existing project and milestone IDs, evidence tiers and original lesson progress. Do not migrate or discard evidence silently. Review the upstream docs for each mechanism, keep examples synchronized with labs/projects, update the ZIP and test on Linux. Label HOST versus GUEST/HW explicitly. Never silently mark project results as passed.

### Maintain the progressive reader and workshop

Read [UX_RESEARCH.md](UX_RESEARCH.md). Preserve H2 identities and existing section state when editing explanations. New simulators must be deterministic, explicitly label simplifications, have relevant lesson links and authoritative references, and include unit and interaction tests. Never conflate self-checks, simulated output or flashcard ratings with real lab evidence. Keep code copying independent of wrap and line numbers.

### Maintain authored English editions

For lessons with `lesson.en.md` and `reader.en.json`, preserve section alignment with Vietnamese, exact code/output fences and formula expressions; update the English companion when canonical mechanisms change. Do not change IDs, check indexes, question answers or schedules. Do not call a partial reader translation a fully localized quiz/lab curriculum. Run the English content tests and language E2E.
