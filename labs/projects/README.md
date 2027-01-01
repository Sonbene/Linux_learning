# P1–P5 · host verification kit

Yêu cầu: Linux/WSL2, Python >=3.11, C compiler, Make, Git và coreutils.
Chạy ở trong thư mục gói mã đã giải nén, không cần root.

```sh
python3 labs/projects/check.py p1 --report p1-run.json
python3 labs/projects/check.py all --report all-host-run.json
```

Trong gói zip giữ nguyên thư mục labs. Script sao chép các source chọn trước
vào thư mục tạm; make check và test tích hợp có timeout. Report JSON có
command, exit status, output (tối đa 16.000 ký tự mỗi bước), duration, fingerprint
source, phạm vi và các điều chưa kiểm; tạo file mới, không ghi đè. Không dùng
làm dữ liệu chứng nhận; kiểm log và redact trước khi chia sẻ. Script không
nạp module, mở bus GPIO/I2C, flash, chỉnh host, hoặc chạy soak dài.

- P1: T07/08 và oracle 65.538 frame qua rollover.
- P2: T12–16 và pthread snapshot 1.000 generations.
- P3: T17–20/26 và oracle interval replay 1.200 cạnh.
- P4: T29–36 và adapter fake sysfs + hysteresis + deadline.
- P5: T41–48 và đối soát counter, independent torn segment.
