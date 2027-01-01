## Bài toán: từ byte trên dây đến record mà người khác tin được

P1 không phải viết một terminal serial có chức năng in chuỗi. Thiết bị đo gửi dữ liệu nhị phân, có thể chứa byte 0, 0xa5, hoặc bị ngắt điện giữa frame. Linux truyền byte qua file descriptor, socket/pipe/TTY, nhưng không gắn ranh giới message theo mẫu của bạn. Nếu phần mềm coi mỗi read là một frame thì chương trình có thể chạy đẹp với dữ liệu nhỏ rồi lỗi ngẫu nhiên khi tải thay đổi.

Mục tiêu của một fresher là viết collector dễ kiểm thử hơn là làm giao diện đẹp. Chốt interface giữa producer và consumer, parser, queue hữu hạn, output và error policy. Gói T07 cung cấp ví dụ C thực thi trên Linux host; T08 dùng đúng source collector để kiểm cross-build và ABI. Thực hiện từng mốc, không copy toàn bộ code rồi coi như đã hiểu.

## Kiến trúc và ranh giới

```flow
Generator | Sinh sequence và payload độc lập với collector
Transport | Pipe hoặc PTY vận chuyển byte, không biết frame boundary
read + poll | Đọc từng chunk, xử lý short read, EINTR, EAGAIN, HUP
Parser FSM | Giữ state giữa hai lần read, kiểm length và checksum
Bounded FIFO | Xếp frame hoàn chỉnh, không cấp phát vô hạn
Output | Text: seq length hex, stderr counters, exit status
Oracle | So toàn bộ bytes output với expected, không tin chỉ accepted count
```

Trên UART thật, baud, parity, framing, RX FIFO, IRQ/DMA, TTY driver và termios ảnh hưởng cách byte đến. Với pipe của host, ta chỉ chứng minh giao thức và semantics của stream. PTY cho phép luyện terminal mode nhưng không đo electrical levels, baud timing hoặc noise trên chân. Adapter UART thật phải chọn đúng port/owner; chỉ thử trên thiết bị lab với documentation đúng board. Không mở hoặc đổi cấu hình cổng không xác định.

## Hợp đồng wire P1

Đây là format **T07**, không phải format 24 byte của P5. Mọi offset bắt đầu từ 0. Dữ liệu không được cast trực tiếp thành struct vì alignment, padding và endian thay đổi theo ABI.

| Offset | Số byte | Ý nghĩa |
|---|---:|---|
| 0 | 1 | Magic A5 |
| 1 | 1 | Length 0..32 |
| 2–3 | 2 | Sequence unsigned LE16, bắt đầu 0 |
| 4.. | Length | Payload nhị phân, có thể có NUL |
| 4 + Length | 1 | Checksum cộng modulo 256, không gồm magic |

Ví dụ length=1 seq=0 payload 0x41: header và payload sum = 1+0+0+65=66; checksum = -66 mod256 =190=0xbe. Wire A5 01 00 00 41 BE. Output là text chính xác gồm seq decimal, len decimal, payload hex thường và newline: 0 1 41. Heartbeat không payload có wire dài năm byte. Không dùng strlen cho payload hoặc printf %s trên byte array.

```formula
Wire size :: n = 5 + len :: len=0 ->5; len=32 ->37 byte.
Checksum :: check = (-sum(header + payload)) mod 256 :: 66 ->190 (0xBE).
Next sequence :: next = (seq + 1) mod 65536 :: 65535 ->0; hợp lệ nếu contract session bắt đầu 0.
```

Checksum cộng phát hiện một số lỗi nhưng không phải CRC mạnh hoặc authentication. Nếu môi trường cần phát hiện nhiều bit lỗi, thiết kế version mới và test interoperability. Không sửa wire bên nhận mà không đổi bên gửi. Seq wrap của uint16_t là hành vi thiết kế; không dùng seq đơn độc để phân biệt session sau restart.

## Mô hình trạng thái từng byte

SYNC bỏ byte không phải A5 theo contract; gặp A5 reset frame, pos=0. LENGTH kiểm tối đa CAP trước khi nhận data. SEQ_LO và HI ghép 16-bit explicit. PAYLOAD chỉ ghi khi pos<len, cộng checksum; CHECK xác nhận sum mod256 bằng 0. Parser trả need-more, valid, hoặc invalid. Sau complete, FIFO lưu **bản sao frame**, không con trỏ vào buffer read sẽ bị tái sử dụng. Khi queue đầy, drain rồi push, giữ head/tail/count hợp lệ. Đây là collector single-thread, không cần lock queue, khác mô hình nhiều producers.

Ví dụ read đầu 2 byte A5 01, parser dừng SEQ_LO. read sau 3 byte 00 00 41 đưa state CHECK. read tiếp BE và đầu frame mới: parser emit frame0 rồi qua SYNC, không bỏ byte còn lại. Nếu EOF sau 41 trước BE, frame chưa được chấp nhận. Nếu payload chứa A5 trong state PAYLOAD, không coi là sync mới. Mục tiêu là fail-stop khi gặp malformed, không hứa resync thông minh từ mọi vị trí.

## I/O, deadline và lỗi

read(2) có thể trả ít byte hơn yêu cầu; n=0 thường EOF với pipe/regular file, TTY noncanonical có điều kiện khác. -1/EINTR retry; nonblocking EAGAIN quay lại poll, không busy wait, và poll có thể báo HUP cùng readable. C deadline đọc CLOCK_MONOTONIC, idle thay đổi khi nhận bytes. Một nguồn gửi từng byte đúng lúc có thể giữ idle timer mãi dù frame chưa xong; nếu requirement là tổng deadline cho frame thì cần timer riêng. Khi stdout write lỗi, không báo đã xử lý thành công. Dữ liệu được in không đồng nghĩa đã fsync file output.

| Tình huống | Oracle | Kết luận được phép |
|---|---|---|
| Clean EOF ở SYNC | status 0 | Không còn frame dở trong stream test |
| EOF ở PAYLOAD/CHECK | status 3 | Record chưa đủ, không tự padding |
| Length 33 | status 3 | Reject trước ghi ra ngoài array |
| Checksum sai | status 3 | Reject frame, không suy nguyên nhân vật lý |
| Sequence gap/duplicate | status 3 | Vi phạm contract ordering |
| Input im lặng | status 4 | Idle deadline, không phải chứng minh sensor hỏng |
| I/O error | status 5 | Thu errno và context |

## Test strategy: independent oracle

Dùng encoder Python trong T07 sinh payload với seed cố định; oracle là dữ liệu mong đợi của nguồn, không gọi parser để sinh expected. Kiểm 100 và 10.000 frame với producer chunk 1, 7, 64. Chunk chỉ là cách producer write; OS có thể gộp hoặc cắt read. Ghi stdout, stderr và exit code riêng. Đếm accepted=10000 mà output trùng sequence hoặc hỏng payload vẫn sai. Bổ sung rollover 65.538, payload NUL/magic và duplicate như bộ mới. Dùng file tạm hoặc pipe riêng; không nhồi log lớn vào terminal điện thoại.

```bash
python3 labs/projects/check.py p1 --report p1-host.json
```

Runner build thật trong thư mục tạm, lấy return code và output mỗi bước rồi dọn. JSON report có source digest và environment, không tự hoàn thành mốc guest. Chuỗi test PASS là bằng chứng của phiên bản code được hash, không bảo đảm tất cả môi trường. Nếu máy cài GCC/make/Python khác, giữ log dependency failure.

## Debugging walkthrough

Triệu chứng: collector báo accepted=9999, status=3 gần rollover. Giả thuyết 1: parser seq wrap sai. Giả thuyết 2: generator bỏ một frame. Giả thuyết 3: output mất do stderr/pipe. Để phân biệt, tạo prefix tới seq65534 rồi hai frame tiếp, đối chiếu raw header và expected. Không lấy print của hai thread làm thứ tự wire. So last good seq, byte offset, trạng thái CHECK, next. Nếu vòng lặp bị treo, xem poll return flags và last/now; test input im lặng có timeout do outer runner. Debug bằng GDB trong VM hoặc strace read/poll/write (nếu có) và xác minh đúng binary hash.

Mutation hữu ích: bỏ guard length > CAP (không chạy input nguy hiểm trên production; test copy có sanitizer); hoặc bỏ seq check; negative duplicate phải fail. Một test không bắt mutation chưa chắc kiểm sai, có thể chưa chạm nhánh. Sửa test trước, rồi sửa code. Giữ log trước/sau để chứng minh đã hiểu nguyên nhân.

## Chọn benchmark và cross-build

Số byte stream, số record và elapsed có thể tính throughput; chỉ so khi data, sink, compiler flags và môi trường giống. RSS của Python harness khác RSS của collector. Với /usr/bin/time -v chạy trực tiếp collector trên input lớn, ghi ru_maxrss/elapsed và input/output hash; không xem 1 run là guarantee scheduler. Valgrind cần chạy thật, có phiên bản và log summary. Nếu timing under trace khác baseline, báo overhead.

Khi chuyển sang ARM, compiler target khác host, ELF header cho biết machine và data encoding, chương trình động còn cần dynamic linker và thư viện phù hợp rootfs. Static build nếu toolchain hỗ trợ có trade-off kích thước và libc dependencies. T09 mô tả guest ARM32 VExpress theo SDK phù hợp; chỉ chạy khi đã chuẩn bị artifacts, đừng chép một rootfs ngẫu nhiên vào board. Ghi SHA256, kernel guest, architecture, stderr/stdout. Missing interpreter đôi khi biểu hiện ENOENT dù binary tồn tại. Readelf giúp tách khỏi permission hoặc format sai; không chmod mọi file.

## Bàn giao và phỏng vấn

Sản phẩm nên có src, test, README, wire contract, report, ADR (checksum/timeout), RCA và known limits. Lập bảng R-LEN, R-CHECK, R-ORDER, R-TIMEOUT, R-IO; mỗi ID nối test, input, output, exit status, environment. Không lấy report của assistant làm kết quả của chính bạn. Nếu chưa có guest, giữ GUEST NOT_RUN; có thể hoàn thành phạm vi host độc lập.

Câu hỏi tự bảo vệ: Vì sao read(fd, buf,64) không biết frame? Tại sao queue copy frame thay vì lưu pointer? Khi POLLIN và POLLHUP cùng set xử lý gì? Seq wrap ảnh hưởng dedup sau restart ra sao? Nếu AI đề nghị strlen(payload), viết phản ví dụ nào? Bạn cần trả lời bằng diagram, code path và oracle, không chỉ định nghĩa.

## Mã nguồn bộ kiểm chứng tích hợp

Đây là p1_rollover.py từ gói labs/projects, dùng để đọc source và xây independent oracle. Hãy dự đoán trước khi đọc phần assertion. Bộ test này không phải tự động chấm năng lực hoặc chứng nhận sản phẩm.

```python
"""Independent stream oracle: valid sequence wraps 65535 -> 0."""
import subprocess
import sys

def packet(seq, payload):
    head = bytes([len(payload)]) + seq.to_bytes(2, "little")
    return b"\xa5" + head + payload + bytes([(-sum(head + payload)) % 256])

def main(exe):
    count = 65538
    payloads = [bytes((i % 256, 0, 0xa5)) if i % 2 else b"" for i in range(count)]
    wire = b"".join(packet(i % 65536, p) for i, p in enumerate(payloads))
    oracle = b"".join(f"{i % 65536} {len(p)} {p.hex()}\n".encode()
                      for i, p in enumerate(payloads))
    r = subprocess.run([exe, "5000"], input=wire, capture_output=True, timeout=45)
    assert r.returncode == 0 and r.stdout == oracle
    assert r.stderr == b"accepted=65538 status=0\n"
    # Same checksum-valid frame twice is still an ordering error.
    bad = packet(0, b"A") + packet(0, b"B")
    r = subprocess.run([exe, "5000"], input=bad, capture_output=True, timeout=5)
    assert r.returncode == 3 and r.stdout == b"0 1 41\n"
    print("PASS: 65538 records, sequence rollover, embedded NUL/magic and duplicate rejection")

if __name__ == "__main__":
    main(sys.argv[1])
```
