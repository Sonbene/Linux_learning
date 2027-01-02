# Kiến trúc

Ứng dụng tĩnh React, TypeScript strict, Vite và React Router HashRouter. Đường dẫn hash giữ nguyên khi triển khai trong thư mục con. CSS dùng biến màu, font Inter và JetBrains Mono phục vụ tại chỗ. Lucide cung cấp biểu tượng. Sơ đồ dùng các nút HTML có trạng thái, phù hợp phím Tab và màn hình hẹp. Markdown đi qua react-markdown với remark-gfm trên cả bài học và sổ tay, hỗ trợ bảng có header/cell ngữ nghĩa; khung cuộn ngang riêng cho bảng rộng, có thể focus bằng bàn phím. Fence formula render từng dòng nhãn, biểu thức MathML gốc và diễn giải; không dùng CDN, eval hoặc HTML thô. Biểu thức dài cuộn ngang riêng, dùng được ngoại tuyến. Không render HTML thô. Prism tô C, shell và Makefile với hai grammar rút gọn cho lệnh mẫu.

| Lớp | Trách nhiệm |
|---|---|
| src/main.tsx | Khung điều hướng, phím tắt, định tuyến, đổi theme và đăng ký service worker |
| src/content | Curriculum JSON, glossary, commands, Markdown, schema Zod và import.meta.glob |
| src/components | Hộp thoại, code, checklist, Markdown và hình bo mạch SVG |
| src/features | Dashboard, tra cứu, lộ trình, tự đánh giá, học, thực hành và sổ tay |
| src/lib/data.ts | Kiểu dữ liệu, xác thực backup, thống kê và lịch ôn |
| src/lib/store.tsx | React context, localStorage và đồng hồ theo tab đang hoạt động |
| src/lib/search.ts | Chuẩn hóa dấu tiếng Việt, ưu tiên tên trùng và cụm từ liên tiếp trước các từ rời |
| src/lib/shell.ts | Lexer nhỏ, đường dẫn và cây file mô phỏng thuần dữ liệu |
| labs và scripts | Mã Linux thật, kiểm thử trong thư mục tạm, tạo cache production |
| tests và e2e | Kiểm tra schema, logic, lưu dữ liệu và thao tác trình duyệt |

## Luồng nội dung

Mỗi tuần có ID tNN. Danh sách tuần xác định thứ tự, điều kiện và mốc video. Có module hợp lệ thì sinh bài học, quiz, lab, thẻ, chỉ mục tìm kiếm và đường dẫn liên quan. Tuần chưa có module chỉ hiện kế hoạch. Khi có yêu cầu mở trước, module có cờ sample: true, hiển thị nhãn bài mẫu và liên kết tiên quyết, không thay đổi thứ tự tuần. Fence flow trong Markdown gồm một bước trên mỗi dòng theo dạng nhãn | diễn giải, render thành sơ đồ HTML thu gọn bằng bàn phím; không chạy mã hay script từ nội dung. Nội dung được đóng gói lúc build để có thể học ngoại tuyến. Khi số bài lớn hơn, có thể chia bundle theo module và thêm cơ chế tải trước theo tuần.

## Trạng thái người học

Một bản ghi JSON dưới khóa `elm:v1` lưu cấu hình, đọc bài, checklist, kết quả lab, từng lần làm quiz, flashcard, ghi chú, nhật ký, hoạt động và hệ tệp ảo. Không ghi vào Git. Import kiểm kiểu và phiên bản trước khi thay trạng thái. Bản lưu hỏng làm dừng tự ghi để tránh mất dữ liệu cũ. Thao tác đặt lại có xác nhận. Dùng một tab chỉnh sửa tại một thời điểm, bản hiện tại chưa xử lý xung đột khi hai tab cùng ghi.

Khi đổi schema, giữ parser cũ, chuyển dần theo version bằng hàm thuần rồi validate đầu ra. Thêm fixture của bản cũ vào test trước khi phát hành. Các trường tùy chọn như readiness và sessions có giá trị mặc định rỗng. Giữ ID, thứ tự checklist và mã thẻ qua các lần cập nhật. Tách lớp lưu thành adapter theo user và revision nếu bổ sung xác thực, IndexedDB hoặc cloud sync. Chỉ gửi dữ liệu sau khi người dùng chọn đồng bộ. Mode Có AI hiện chỉ đưa prompt và hướng dẫn kiểm chứng.

## Định nghĩa số liệu

- Trang học, thực hành và ghi chép đếm theo nhịp 5 giây khi cửa sổ có focus, đang hiển thị và có tương tác trong 120 giây gần nhất. Bỏ các khoảng dài bất thường do thiết bị ngủ. Đây là ước tính thời gian trên trang, không đo thời gian đọc tài liệu ngoài, thao tác trên board hay làm lab trong terminal khác.
- Streak dùng ngày địa phương có giây học, tính ngược từ hôm nay hoặc hôm qua nếu hôm nay chưa học. Heatmap hiển thị 19 tuần, các mốc 0, trên 0, 15, 45 và 90 phút. Lượt ôn, hoàn thành bài và lab là các chỉ số riêng.
- Bài hoàn thành do học viên xác nhận sau checklist. Lab yêu cầu kết quả thực tế, checklist và điều kiện của chế độ. Các thử thách shell có kiểm tra trạng thái riêng. Điểm quiz là tỷ lệ câu đúng, nhiều đáp án phải khớp toàn bộ. Lịch sử lưu ngưỡng khi làm. Độ chính xác tính trên mọi lần trả lời, gồm lượt thử lại. Mastery mỗi tuần dùng 70% kết quả mới nhất của từng câu và 30% tỷ lệ lab cùng thử thách hoàn tất. Chỉ hiển thị sau khi trả lời đủ bộ.
- Thẻ mới và thẻ đến hạn được đếm riêng. Hàng đợi ưu tiên thẻ cũ đã đến hạn trước thẻ chưa học. Biến thể SM-2 khởi tạo ease 2,5 và số lần thành công bằng 0. Again hẹn 10 phút và đặt lại chuỗi. Hard nhân khoảng cũ với 1,2, tối thiểu 1 ngày. Good qua lần 1, 2 rồi tiếp theo lần lượt là 1 ngày, 6 ngày, khoảng cũ nhân ease. Easy nhân với ease và 1,3, ít nhất 4 ngày. Mỗi mức điều chỉnh ease lần lượt −0,20, −0,15, 0, +0,15, chặn trong 1,3–3. Làm tròn theo ngày 24 giờ, tối đa 36.500 ngày. Tỷ lệ nhớ là số lần tự đánh giá khác Again chia số lượt sau lần đầu của mỗi thẻ.

## Môi trường chạy

Trình mô phỏng chỉ xử lý danh sách lệnh có sẵn, không eval hay gọi hệ điều hành. Không mô phỏng đầy đủ Bash, tiến trình, quyền thư mục hay thiết bị. Sau mỗi lệnh, kết quả hợp lệ mới thay cây file cũ. Lỗi giữ lịch sử. PWA lập danh sách file tĩnh sau build và phiên bản hóa cache bằng nội dung. Fetch chỉ xử lý đường dẫn đã biết trong scope. Trình duyệt có thể thu hồi cache. Phiên bản mới dọn cache ứng dụng cũ khi activate, không thay localStorage.

### Integrated projects
Project content is loaded/validated from src/content/projects/ by projects.ts; projectProgress.ts computes evidence-based progress independently of lessons. Projects.tsx renders the guide, milestones, local forms and Markdown reports. projectWork is an optional-on-import field of version 1, defaulting to an empty map. It is not uploaded or used to inflate quiz/lesson mastery. The host test runner is a downloadable, standalone Python utility; the UI never executes it.

### Progressive reading and simulations

`src/lib/study.ts` derives section identities and chunks; `StudyTools.tsx` renders the reader overview, search, section marks and flashcard recall. `Data.lessonStudy` is backward-compatible, local-only and included in backup. Self-assessment and group cursor do not mutate lesson completion or quiz scores. `src/lib/mechanisms.ts` contains pure deterministic domain models; `src/content/mechanisms.ts` is a typed catalog linking stable lesson IDs and references; `Mechanisms.tsx` renders the workshop. See [UX_RESEARCH.md](UX_RESEARCH.md).

### Bundled reader localization

`src/content/english.ts` loads optional English article and exact-string reader metadata assets via Vite globs. `localizedSections` aligns section identity to the canonical Vietnamese heading key and falls back if counts do not match. Both original and localized text are searched in the lesson and the English article is indexed in global search. Locale labels prefer bundled translations over browser translation. The same static PWA cache covers the English assets; no extra backend or user-data migration is needed.
