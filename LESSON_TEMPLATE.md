# Mẫu biên soạn

Tạo thư mục theo ID tuần. Xem [bài đầu tiên](src/content/lessons/t01/module.json) để đối chiếu kiểu trường, số lượng và cách viết. Không sao chép ID của bài mẫu.

## Khung lesson.md

```markdown
## Khái niệm, phạm vi và lý do tồn tại

Dẫn từ bài trước; giải nghĩa lớp hệ thống, vấn đề và thuật ngữ.

## Nhóm kiến thức nền thứ nhất

### Mô hình trực quan
Đặt tên state, owner, đơn vị; giải thích bằng ví dụ nhỏ.

### Cơ chế chính xác
Giải thích contract, từng bước thực thi, điều kiện biên và giới hạn.

## Nhóm kiến thức thứ hai

Lặp lại cấu trúc cho mọi nhóm trong knowledge của tuần. Tổng cộng ít nhất 20 H2, bám chiều sâu của T11; bổ sung walkthrough cho từng cơ chế, luồng và giới hạn.

## API, kiểu dữ liệu và cách đọc mã

Giải thích input, output, ownership, lỗi, source path/version.

## Từ phần mềm đến phần cứng

Đặt ranh giới CPU, kernel, memory, controller hoặc thiết bị.

## Ví dụ đã giải từng bước

Code C/bash, dự đoán, state sau từng bước và output dự kiến. Mã đầy đủ phải khớp file lab có thể build/run; thêm test success và failure. Dùng fence flow để vẽ trình tự nội bộ.

## Ngộ nhận và lỗi thường gặp

Phản ví dụ; hai thiết kế và trade-off.

## Điều tra sai lệch

Hai giả thuyết, phép đo, đọc log, sửa tối thiểu và hồi quy.

## Tóm tắt và bước tiếp

Tự giải thích và làm lab, challenge, quiz; nối tới bài sau.
```

## Khung module.json

Dùng cấu trúc của file mẫu và thay toàn bộ câu chữ, ca thử, câu hỏi, thẻ và tài liệu. Quy ước ID là tNN cho bài, tNN-l1, tNN-l2, tNN-l3 cho thực hành, tNN-q1… cho quiz và tNN-c1… cho thẻ.

| Trường | Câu hỏi biên tập |
|---|---|
| summary, objectives | Học xong tự giải thích hay tự đo điều gì? |
| diagram | Mỗi khối sở hữu state nào và chuyển cho ai? |
| interviews, check | Đâu là bằng chứng thay vì cảm giác đã hiểu? |
| ai | Một lời khuyên nghe hợp lý nhưng sai ở điều kiện nào? |
| labs, challenge | Cần môi trường gì, đo gì, khi nào được kết luận? |
| quiz, cards | Phương án sai phản ánh ngộ nhận nào, ôn thẻ nào để sửa? |
| resources | Tài liệu gốc có đúng API, phiên bản và phạm vi không? |

Trước khi merge, hoàn tất các ngưỡng và phép kiểm trong [CONTENT_GUIDE.md](CONTENT_GUIDE.md).

