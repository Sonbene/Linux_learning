## Bài toán: trong một lần nhấn có bao nhiêu cạnh thật?

Nút cơ khí thường tạo nhiều cạnh trong thời gian ngắn khi tiếp điểm rung. Linux GPIO event phản ánh cạnh mà controller/driver phát hiện, không tự chứng minh một lần nhấn của con người. P3 là bàn thử kỹ thuật viên: thu raw trace, kiểm sequence/timestamp, chuyển thành một press/release hợp lệ bằng debounce policy có thể replay. Chưa biết board nên không giả định pin, voltage, pull resistor hoặc connector. Làm offline trước, guest gpio-sim nếu có, HW riêng khi đủ điều kiện.

## Phân tầng mapping và owner

```flow
Board document | Revision, connector, voltage, pull và wiring
SoC pin / pinctrl | Pad mux và electrical config, tránh xung đột peripheral
GPIO controller | Chip + local offset; line request có owner
Edge event | timestamp, id, offset, seqno, line_seqno
Debounce policy | Candidate, stable, deadline và trace validity
Event log | Press/release logical, raw trace và counter để replay
```

GPIO là một chức năng của pad, không phải tên pin toàn cục luôn ổn định. Pin A của header có thể nối GPIO controller bank1 line5, nhưng DT/pinctrl quyết định mux và ownership. GPIO character device v2 dùng line offsets per-chip, request fd giữ line. Không mở thêm consumer khi kernel driver đã dùng. GPIO input có active-low; logical active không đồng nghĩa physical high. Với button active-low, physical 0 có thể là logical1. Không tự đảo hai lần nếu driver API đã áp active-low. Datasheet xác định electrical levels, pull-up và current. Không nối pin từ board khác hoặc set output nếu không chắc owner.

## Timestamp, sequence và loss

kernel GPIO v2 event gồm timestamp_ns, id, offset, seqno (toàn request), line_seqno (từng line). Default event clock monotonic; realtime/HTE nếu explicitly chọn và hỗ trợ. Timestamp dựa vào state của driver/controller, không phải luôn physical oscilloscope time. Người dùng read batch nhiều event, queue có finite capacity; nếu events mất, seq gap cung cấp dấu hiệu. Với một line request mới, reset identity; đừng nối số sequence từ hai fd và gọi gap. Counter width 32-bit có wrap semantics cần xử lý. Fixture T20 dùng seq uint64 tăng liên tục bắt đầu1, timestamp ns không giảm, alternating level và explicit end; đây **không phải raw struct ABI** của kernel.

## Debounce là state machine

Ổn định ban đầu 0. Mỗi edge đặt candidate=new level, since=timestamp. Khi thời gian hiện tại đã tới since+window và candidate khác stable, commit stable, tạo event với timestamp theo policy. Nếu candidate quay lại stable trước deadline, không emit. Khi edge đến đúng deadline, settle trạng thái cũ trước rồi xử lý cạnh mới; equality phải định nghĩa trước. Nếu trace không có edge mới, timer/tick/end vẫn cần settle. Model offline xử lý end timestamp để hoàn tất; live code cần scheduler/timer và đo latency separately.

```formula
Window :: D = 20 ms = 20000000 ns :: Dữ liệu input của T20 dùng nanoseconds.
Commit :: commit_time = candidate_since + D :: 107+20=127ms nếu candidate vẫn giữ 1.
Loss :: gap = seq_current - seq_previous - 1 :: 5->8 thiếu 2 event; chỉ cùng domain và chưa wrap.
```

Worked example: press raw edges ở 100ms=1, 103ms=0, 107ms=1; từ107 tới160 ổn định1 nên press at127. Release bounce160=0,164=1,168=0; release188. Pulse 0→1 tại0 và trở về0 tại19 <20 không press. Pulse 20ms commit tại20 đúng biên rồi edge về0, nếu đủ20ms sau đó release. Phân biệt latency từ cạnh đầu (27ms) với từ cạnh cuối stable (20ms), và processing latency do thread scheduling. Nếu logic analyzer phát hiện pulse 5ms mà driver đã hardware debounce/filter, raw chardev capture có thể không thấy; report config.

## Oracle theo khoảng thời gian, không copy FSM

T20 test dùng 100 clusters biết trước expected. Bộ check P3 bổ sung 1200 cạnh random seed cố định, khoảng 0/1/3/19/20/21/50ms. Python tạo interval giữa các cạnh; nếu interval >=20ms và logical level khác stable, expected event ở start+20. C parser nhận input text và xử lý incremental; compare output whole trace với independent interval oracle. Remove một dòng giữ seqno cũ phải reject trace thiếu trước khi xuất result. T20 dùng tmpfile để giữ output tới khi entire trace hợp lệ; live streaming có thể không rollback event đã phát, nên phải tag incomplete và checkpoint contract riêng.

```bash
python3 labs/projects/check.py p3 --report p3-host.json
```

Check T17 map model, T18 event policy, T19 sysfs text ABI, T20 debounce và T26 ownership model. Đây không phải chạy gpio-sim, libgpiod target, đọc /dev/gpiochip hay capture electrical.

## Phép thử phân biệt nguyên nhân

| Triệu chứng | Giả thuyết | Phép phân biệt |
|---|---|---|
| Một nhấn ra 3 press | Debounce window nhỏ hoặc candidate reset sai | Raw interval và replay same trace |
| Không thấy cạnh | Wrong line, mux, owner, interrupt capability | Xác nhận mapping, line info, probe; không drive |
| Sequence gap | Queue overflow, trace mất dòng hoặc request scope sai | Compare request identity + seq + raw capture |
| Timestamp đảo | Trộn clock domains, log reorder hoặc invalid input | Ghi domain và validate đơn request |
| 19ms có event | Biên policy hoặc unit mismatch | 19/20/21ms golden vectors |
| EBUSY | Consumer khác giữ line | Read-only inspect owner, release đúng client lab |

Giả thuyết gắn với observable, không nhờ AI đoán driver. Nếu raw trace thiếu thì không thể dựng chắc logical event. Không sửa sequence trong file cho oracle pass. Khi dùng libgpiod, xác nhận major 2 và command help theo version; T17–18 code mô tả guest path riêng. Nếu line request bận, không unbind driver hoặc kill process hệ thống. Thử contention chỉ trong gpio-sim/board lab mà bạn sở hữu.

## Đo trên board và bàn giao

Before power: xác nhận board revision, schematic, mức logic, ground, input direction, owner và recovery procedure. Không kết nối tùy ý; nếu thiếu, dừng ở host/guest. Nếu hợp lệ và có quyền, thu 20 cạnh chậm, cùng run ID với raw capture, line config, timestamp domain, physical analyzer capture. Ghi timebase và threshold. So raw vs logical output; report loss, false/missed press, latency. Logic analyzer digital không đo trực tiếp analog threshold/noise. Tách actual physical from generated fixture.

Portfolio gồm mapping sheet, versioned trace format, test oracle, raw log, derived event log, case busy/release và RCA. ADR chọn software debounce vs controller feature theo need. Reviewer đổi window 20 thành30ms, bạn tự tính 29/30/31ms trước khi sửa. Đây là kỹ năng embedded hardware–software: biết tầng nào thực sự có evidence.

## Mã nguồn bộ kiểm chứng tích hợp

Đây là p3_replay.py từ gói labs/projects, dùng để đọc source và xây independent oracle. Hãy dự đoán trước khi đọc phần assertion. Bộ test này không phải tự động chấm năng lực hoặc chứng nhận sản phẩm.

```python
"""Independent interval-based oracle for debounce, with deterministic noise."""
import random
import subprocess
import sys

def check(exe):
    rng = random.Random(2027)
    ns = 1_000_000
    state, now, level = 0, 0, 0
    edges, oracle = [], []
    for _ in range(1200):
        now += rng.choice([0, 1, 3, 19, 20, 21, 50])
        level ^= 1
        edges.append((now, level))
    end = now + 20
    # Compare complete stable intervals, not the C incremental FSM.
    for (start, value), (stop, _) in zip(edges, edges[1:] + [(end, 0)]):
        if stop - start >= 20 and value != state:
            state = value
            oracle.append(f'{"press" if state else "release"},{(start+20)*ns}')
    trace = "".join(f"{i},{t*ns},{v}\n" for i,(t,v) in enumerate(edges, 1))
    trace += f"end,{end*ns}\n"
    r = subprocess.run([exe], input=trace, text=True, capture_output=True, timeout=10)
    assert r.returncode == 0 and r.stdout.splitlines() == oracle
    assert len(oracle) > 0
    # Delete a line but keep original seqno: no output committed.
    missing = trace.splitlines(keepends=True)
    del missing[20]
    r = subprocess.run([exe], input="".join(missing), text=True,
                       capture_output=True, timeout=10)
    assert r.returncode == 1 and not r.stdout
    print(f"PASS: 1200 synthetic edges, {len(oracle)} interval decisions, loss rejected")

if __name__ == "__main__":
    check(sys.argv[1])
```
