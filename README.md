# Embedded Linux Mastery

Không gian tự học Embedded Linux bằng tiếng Việt cho kỹ sư mới đi làm. Bắt đầu bằng việc tìm nguyên nhân một lần đọc trả 0 byte, tự thử trên Linux, lưu bằng chứng rồi ôn lại câu sai. Không cần tài khoản riêng của ứng dụng, server xử lý lệnh, cơ sở dữ liệu hoặc AI API.

## Bắt đầu học

1. Vào **Tổng quan**, đặt số phút học thực tế. Mốc gợi ý từ nghiên cứu là 120 phút mỗi buổi. Mở **Lộ trình** để làm 12 phép tự đánh giá và theo dõi 288 buổi trong chín chặng.
2. Chọn **Bắt đầu học**. Thử **Tự lập** để viết dự đoán trước khi mở lab, **Hướng dẫn** để nhận từng gợi ý hoặc **Có AI** để review một nhận định sai và lưu kết quả kiểm chứng.
3. Mở **Phòng lab**, tải [gói mã C](public/labs.zip) và giải nén vào thư mục riêng. Trên Ubuntu, WSL2 hoặc VM Linux, vào `labs/t01` và chạy `make`, `./offset`, `make check` rồi `make observe` từng bước. Test đỏ ban đầu là tình huống cần điều tra.
4. Terminal web chỉ mô phỏng 18 lệnh, file văn bản, pipe, quyền đơn giản và chuyển hướng. Học theo năm thử thách hoặc tra mục **Lệnh Linux**. GCC, GDB, strace và phần cứng cần Linux thật.
5. Nhấn Ctrl+K hoặc biểu tượng kính lúp để tra cứu. Lưu ghi chú Markdown, log điều tra và dấu trang. Mỗi bài có quiz ngẫu nhiên, làm lại câu sai, flashcard và checklist. Mở **Thống kê** để xem cách tính điểm.

Bản nền phát hành ba bài Dấu vết đầu tiên, C nâng cao và lifetime, Hàng đợi và build. Các tuần còn lại là **Coming Soon**. Xem [lộ trình](ROADMAP.md) và [ma trận thực hành](PRACTICE_MAP.md). [Linux Embedded Level 2 – Tech HD](https://www.youtube.com/playlist?list=PLj8OZpgBcVFubDGtEh46kL4BiGh6kXcN8) là nguồn video. Bài viết, mã và quiz là học liệu bổ sung.

## Phát triển và kiểm thử

Dùng Node.js 24, npm và Git. Không cần file .env. Máy chạy lab và CI cần Linux với GCC, GNU Make và binutils.

```bash
git clone https://github.com/Sonbene/Linux_learning.git
cd Linux_learning
npm ci
npm run dev
```

Mở địa chỉ Vite in ra. Để kiểm tra trước khi phát hành, chạy từ thư mục dự án.

```bash
npm run check
npm run lint
npm test
sh scripts/labs.sh
npm run build
npx playwright install --with-deps chromium
npm run e2e
```

`npm run check` chạy TypeScript strict và kiểm tra học liệu. Playwright tự phục vụ bản build ở cổng 4173. Có thể đặt CHROMIUM_PATH tới binary Chromium sẵn có hoặc E2E_URL tới bản production dùng riêng cho test. Các test dùng browser context tách biệt. CI nằm tại [.github/workflows/ci.yml](.github/workflows/ci.yml).

## Triển khai và PWA

Dùng `npm run build`, sau đó `npm run preview` để xem thử. Đưa toàn bộ **nội dung** thư mục dist lên host tĩnh HTTPS. Có thể kết nối repo với Cloudflare Pages, chọn nhánh main, lệnh build `npm run build` và thư mục xuất `dist`. Dùng Node 24. Ứng dụng dùng hash routes và asset tương đối, hỗ trợ cả đường dẫn con. Không cần chuyển hướng API hay khóa dịch vụ. Phát hành repo và triển khai website là hai thao tác độc lập.

Sau khi tải lần đầu và service worker đã cài đặt, có thể mở lại bài học, gói lab và công cụ học offline. Kiểm tra trong Cài đặt và thử tải lại sau khi chuyển trình duyệt sang offline. Android có thể dùng chức năng thêm vào màn hình chính nếu trình duyệt hỗ trợ. Cần mạng cho YouTube và tài liệu bên ngoài. Đóng các tab cũ rồi mở lại để nhận cache mới.

## Sao lưu

Trong **Cài đặt**, dùng **Xuất JSON** trước khi đổi máy, đổi domain, đổi profile hoặc xóa dữ liệu trình duyệt. Ở nơi mới chọn **Nhập JSON**, xem số lượng bản ghi rồi xác nhận. Thao tác này thay toàn bộ dữ liệu hiện có tại nơi nhập. Lưu bản sao cũ trước khi thay. Sổ tay còn hỗ trợ nhập và xuất từng ghi chú Markdown. Backup chứa dữ liệu dạng rõ, gồm lịch sử terminal và ghi chú. Không commit chúng. Bản này lưu cục bộ theo origin, chưa đồng bộ giữa thiết bị.

## Thêm bài

Thêm `lesson.md` và `module.json` dưới `src/content/lessons/<id>/`, theo [hướng dẫn nội dung](CONTENT_GUIDE.md), [mẫu](LESSON_TEMPLATE.md) và [prompt](prompts/generate-next-lesson.md). Xem [kiến trúc](ARCHITECTURE.md) và [quy trình đóng góp](CONTRIBUTING.md).
