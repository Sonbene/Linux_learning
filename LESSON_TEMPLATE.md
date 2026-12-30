# Mẫu biên soạn

Tạo thư mục theo ID tuần. Xem [bài đầu tiên](src/content/lessons/t01/module.json) để đối chiếu kiểu trường, số lượng và cách viết. Không sao chép ID của bài mẫu.

## Khung lesson.md

```markdown
## Triệu chứng và câu hỏi cần trả lời

Mô tả đầu vào, điều mong đợi, điều quan sát được và điều chưa biết. Yêu cầu dự đoán.

## Mô hình trực quan và giới hạn

Đặt tên cho state, owner và đơn vị. Nêu một phản ví dụ cho phép so sánh.

## Cơ chế bên trong

Đi từng bước từ caller qua API, dữ liệu và đường lỗi. Ghi file, symbol và phiên bản liên quan.

## Từ phần mềm đến phần cứng

Nêu tác động của architecture, cache, bus, bộ nhớ hoặc thiết bị. Tách những gì đo được trên máy phát triển.

## Thí nghiệm có đối chứng

Thêm code block C và bash, lệnh build, dự đoán, tiêu chí so kết quả, phép thử âm và cách thu dọn.

## Điều tra sai lệch

Nêu hai giả thuyết có thể bác bỏ. Dùng một phép đo tách chúng, giải thích log và viết test hồi quy.

## Tóm tắt và bước tiếp

Đề nghị học viên trình bày lại bằng lời, lưu bằng chứng và liên hệ nhiệm vụ của tuần sau.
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

