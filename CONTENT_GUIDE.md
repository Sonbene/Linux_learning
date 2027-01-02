# Cách bổ sung bài học

## Chuẩn giáo trình

Đọc [nghiên cứu cấu trúc](CURRICULUM_RESEARCH.md). Trường knowledge của từng tuần là phạm vi lý thuyết bắt buộc. Lý thuyết đứng trước lab, video chỉ là nguồn bổ trợ tùy chọn. Giải thích từ trực quan đến kỹ thuật và internal mechanism; mỗi nhóm phải có walkthrough, contract/biên, liên kết hệ thống và ví dụ thích hợp. Không để phần lớn bài chỉ kể triệu chứng debug.

## Chọn tuần và nguồn

Đọc [weeks.json](src/content/curriculum/weeks.json) theo thứ tự. Khóa id là tên thư mục vĩnh viễn, ví dụ t04. Chọn tuần chưa có module (mặc định ID thiếu đầu tiên; nếu yêu cầu rõ bài mở trước thì sample: true), kiểm tra requires, objective, tools, sáu tasks, pitfall, question và outcome. Đối chiếu tùy chọn các mục videos trong [dữ liệu playlist](src/content/curriculum/videos.json). Chỉ số video bắt đầu từ 0. Nếu không có video thì giữ mảng rỗng. Khi một mốc nằm trong mô tả chung thay vì đầu đoạn, giữ nguyên thời gian đã đối chiếu. Không suy ra hành động trên màn hình từ khoảng trống phụ đề.

Đối chiếu ít nhất hai tài liệu gốc. Ưu tiên man-pages, chuẩn C/POSIX, tài liệu GNU, kernel.org và cây Linux theo tag. Chỉ dẫn board phải nêu revision, sơ đồ và điều kiện đo. Dùng mô hình hoặc fixture khi không có phần cứng.

## Tạo học liệu

Thêm hai file trong `src/content/lessons/<id>/`. Không sửa router để đăng ký bài. Tham khảo [mẫu](LESSON_TEMPLATE.md) và [schema](src/content/index.ts).

- `lesson.md` bắt đầu với heading cấp 2. Lấy T11 (Character Device Driver) và T01–T06 bản chuyên sâu làm chuẩn. Đối với chương đầy đủ, tối thiểu 20 phần H2, có H3 và khoảng 5.000 từ phân cách bằng khoảng trắng; đây chỉ là sàn kiểm tra, không thay cho review chiều sâu. Thêm sơ đồ luồng thực thi, file C đầy đủ có walkthrough và lab kiểm chứng riêng. Không tăng chữ bằng nội dung lặp. Phủ đầy đủ mọi nhóm knowledge. Mỗi phần có tiêu đề riêng. Dùng code fence gắn ngôn ngữ c, bash hoặc makefile. Có thể dùng fence flow với mỗi dòng “Nhãn | Giải thích” để vẽ luồng kỹ thuật có thể thu/mở; ưu tiên tối đa sáu bước, không chèn HTML. Mã đầy đủ trong Markdown phải khớp file lab. Dẫn dắt bằng mục đích, khái niệm, mô hình trực quan, cơ chế bên trong, phần cứng và phần mềm, ví dụ C, lệnh Linux, đầu ra dự kiến, ngộ nhận, ca debug, tóm tắt và bước tiếp. Nêu phạm vi của mọi mô hình rút gọn.
- Dùng inline code cho tên biến, điều kiện C và lệnh. Với phép tính hay walkthrough có nhiều bước, dùng fence `formula`, mỗi dòng `Nhãn :: biểu thức :: giải thích`; đây là dữ liệu hiển thị, không thực thi. Viết Unicode ≤, ≥, ≠, ×, −, ≈ và mod cho toán học; giữ nguyên cú pháp C trong code fence. Dùng `pow(2;N)` cho lũy thừa và `frac(a;b)` cho phân số (không lồng, không thêm dấu ngoặc trong đối số). Nêu đại lượng, đơn vị, điều kiện biên, giả định và kết quả từng bước; không dùng ^ để biểu diễn lũy thừa. Tránh công thức quá dài; khung tự cuộn ngang trên điện thoại. T14 mục 8 là mẫu walkthrough FIFO.
- Bảng dùng cú pháp GitHub Flavored Markdown (GFM): dòng header, dòng phân cách và mỗi dòng dữ liệu có cùng số cột; để một dòng trống trước và sau bảng. Escape dấu pipe trong ô bằng `\|` (kể cả trong inline code). Ưu tiên ô dễ đọc, kiểm trên 360px, 390px, 768px và 1440px. Bảng rộng cuộn ngang trong khung riêng, không kéo tràn toàn bộ trang. Không chèn bảng HTML thô.
- `module.json` chứa id, summary, objectives, diagram, interviews, check, ai, resources, labs, challenge, quiz và cards. Diagram là các cặp nhãn và mô tả tương tác. sample là boolean tùy chọn dành cho bài mở trước theo yêu cầu. Resources là các cặp nhãn và URL HTTPS. Viết ít nhất ba mục tiêu, ba nút, ba tiêu chí kiến thức, năm câu phỏng vấn. Trình đọc sinh phần điều kiện, video, thuật ngữ, Engineering Mindset, liên kết thực hành, kiểm tra và tài liệu. Đặt trong ai một nhận định sai cụ thể để học viên review bằng phép đo.
- Mỗi bài có ít nhất hai lab hướng dẫn và một thử thách độc lập. Mỗi lab có id, title, goal, minutes, env, tools, steps, commands, expected, why, pitfall, debug, criteria, extra, hints, solution. Có ít nhất hai bước, hai gợi ý tăng dần và hai tiêu chí xác minh. Câu lệnh hiển thị và đáp án phải nhất quán với file thực. Tách số liệu thay đổi theo lần chạy khỏi bất biến cần kiểm tra.
- Quiz có ít nhất mười câu, phủ đủ Chọn một, Chọn nhiều, Đúng / Sai, Đọc code, Dự đoán, Debug, Tự luận và Tình huống. Mỗi câu có id, type, topic, prompt, options, correct và explanation. Các chỉ số đáp án bắt đầu từ 0. Tự luận có hai mảng rỗng và rubric. Giải thích vì sao phương án nhiễu sai. Mỗi bài có ít nhất mười thẻ độc lập với id, topic, front và back.
- Cập nhật `src/content/glossary/list.json`, các trường term, vi, definition, plain, example, related, lesson. Dùng thuật ngữ do bài mới giới thiệu. Giữ ID của câu cũ nếu chỉ sửa câu chữ. Câu đánh giá năng lực khác cần ID mới.

## Lab có thể tái tạo

Đặt code dưới `labs/<id>/`. Thêm lệnh chạy trong thư mục tạm vào `scripts/labs.sh`. Cố định seed khi cần, kiểm tra cả ca thành công và thất bại. Đóng tài nguyên ở mọi đường lỗi. Không gói binary, dump hay output. Cập nhật ZIP từ thư mục gốc trong checkout sạch.

```bash
sh scripts/labs.sh
zip -X -r -FS public/labs.zip labs
unzip -t public/labs.zip
npm run check
npm run lint
npm test
npm run build
npm run e2e
```

Xem bài trên điện thoại và desktop, chọn các nút sơ đồ, làm quiz, mở gợi ý, thử offline và nạp backup cũ. Cập nhật README và ROADMAP. Chỉ đánh dấu đã kiểm tra các lệnh đã chạy.


### Localization

Keep stable IDs, original Vietnamese technical explanations, code and formulas
in the existing content files. English UI and reviewed public passages can be
added to `src/lib/en.json` using exact Vietnamese source text as keys; static
translations override on-device machine translation. Never replace state keys,
answer indexes or user-generated data with translated strings. Render only
authored public course passages with `CourseText` / `MD course`; do not pass
personal notes or logs. Test both languages when updating shared components.

Integrated projects: follow PROJECT_GUIDE.md. Provide an architecture, explicit mechanisms and assumptions, progressive experiments with reproducible fixtures, measured-versus-expected distinction, troubleshooting and portfolio defense. Every milestone needs a tier, prediction, acceptance criteria, supporting lesson IDs, progressive hints and actual evidence fields.

Use [UX_RESEARCH.md](UX_RESEARCH.md) to preserve progressive reading, active recall and technical model boundaries. Prefer meaningful H2 section headings, one conceptual mechanism per flow, short clearly labeled diagrams, and prediction prompts followed by evidence. New workshop models should be linked from relevant lessons and keep their simplifications explicit. Do not use simulations instead of real labs.

### Bundled English reader editions

T01–T10 have authored English reader companions in each lesson directory (`lesson.en.md`, `reader.en.json`). They adapt the explanations to clear technical English instead of claiming literal translation of every Vietnamese sentence. Keep the exact order and number of canonical H2 sections, and preserve exact executable/code/output fences and formula expressions; translate explanatory labels and diagrams. Keep `lesson.md` and all IDs unchanged. English headings use the Vietnamese keys for status and chunk cursor. Reader metadata maps the exact canonical text to English. Lab/quiz/flashcard content is not yet fully localized and retains the optional browser translation fallback. Never change an assessment's ID, option order or correct answer during translation. Run `tests/english.test.ts` and language E2E.
