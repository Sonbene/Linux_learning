## Bài toán capstone: service chạy được chưa đủ

P5 kết hợp P1 byte stream, P2 ownership/concurrency, P3 timestamp/loss, P4 sensor policy, boot/BSP và debug. Một gateway lab cần tự chạy theo image đúng, thu mẫu và lưu có giới hạn, báo health, phục hồi theo contract và không mất dữ liệu âm thầm. Chốt yêu cầu trước chọn framework. T43 source là collector fixture và file system thật trên host, không phải driver hay daemon production. T44–48 cung cấp modules kiểm recovery, bring-up, performance, release, defense. Project kit nối các test và audit riêng; vẫn còn guest/HW/soak qualification do người học thực hiện.

## Architecture và contract

```flow
Image / boot | Artifact identity, known-good, startup and service config
Source adapters | UART/I2C/SPI hoặc hwmon, error/clock/session contract
Parser | Wire validate magic/version/range/checksum/ordering
Bounded queue | 64 slots, dropped and in-flight accounting
Storage | Batch16, partial write, fsync, rename, directory sync, keep3
Health / recovery | Freshness, monotonic deadline, retry, supervisor, safe state
Evidence | Counters, raw runs, target tiers, release gate and handoff
```

Requirement example sample rate 10Hz, p99 acquisition-to-decision <=100ms under specified target load; freshness threshold500ms, queue cap64, known-good rollback. 10 boot readiness within chosen budget, no unexplained loss, 5 recovery fault categories and soak8h. These are target goals, not actual measurements. T43 tests synthetic samples generated immediately, not periodic 10Hz. Use traceability R-ID, input/workload/version, expected, actual, scope and artifact. Distinguish latency to decision vs to durable record; budget may differ.

## Wire 24 bytes và parsing

| Byte | Format | Meaning |
|---|---|---|
| 0–1 | EL | Magic |
| 2 | 1 | Version |
| 3 | 1 | Kind |
| 4–7 | LE32 | Sequence |
| 8–15 | LE64 | Timestamp ms in session |
| 16–19 | LE signed32 | Temp milli°C |
| 20–23 | LE32 | FNV-1a hash first20B |

T43 encode explicit endian, checksum validates common corruption not authenticity. Validate header before semantic acceptance, range -40000..125000 fixture, seq increasing and timestamp non-decreasing. Sequence gaps separately tracked. T44 scanner validates magic/version/type/checksum/range/order and stops at invalid prefix. Same clock session required: after reboot monotonic restarts, add session ID in production identity. Don't append to torn tail, don't fill zeros and emit untrusted record. P1 wire length and checksum khác, không dùng parser P1 cho P5.

## Storage transaction và queue invariant

Producer count valid ingested, queue bounded; drop-new when full, not silent. Persisted chỉ tăng theo confirmed contract, retired due retention không làm mất accounting. Nếu commit uncertain sau rename hoặc filesystem error, don't count confirmed automatically; recover scan and reconcile. Batch writes may short/EINTR, advance offset; fsync file, close, rename within dir, fsync dir, only then ack (actual implementation specifics T43). Retention remove oldest and sync dir; storage errors may leave uncertain. A model wrapper injecting ENOSPC not a real full disk test. File system sync success not universal power-loss guarantee.

```formula
Balance :: produced = persisted + queued + dropped :: Include in-flight if separately counted.
Batch count :: B = frac(10000;16) = 625 :: No partial final in this fixture.
Retained :: kept = 3 * 16 = 48 :: Last records 9952..9999.
Retired :: retired = 10000 - 48 = 9952 :: Intentionally retired, not dropped.
Payload cap :: W = 64 * 24 = 1536 bytes :: Excludes struct alignment, metadata and allocator/kernel overhead.
```

Replay report expected produced10000 persisted10000 queued0 dropped0 invalid0 retired9952 peak16 segments3. Gateway tests verify each batch and retained content before prune; P5 independent Python audit parses actual counters and compares balance. It generates separate golden segment 64 records +7-byte torn, T44 scanner three processes read prefix count64 last=(63,6300), status torn, bytes unchanged. That's host integration, not cross-reboot power-cut. Don't assert SHA indicates authenticity; release uses trusted manifest/signature policy when required.

## Recovery FSM and operational lifecycle

T44 INIT→RECOVERING→RUNNING after three consecutive fresh ordered frames, DEGRADED on stale (500ms), FAULT storage contract cannot be maintained, STOPPED on cancellation. Backoff 100/200/400/800 and cap; deadline monotonic, no spin. Duplicate/late/future reset recovery streak. At now530, last_ts30, age=500 stale; 529 still healthy. Watchdog progress must refer to acquisition, queue and durable publication, not alive PID or timer callback. Restart supervisor can rate-limit crash loops; do not start actual /dev/watchdog for lab. Shutdown stop accept, drain bounded deadline, report loss and uncertainty. On restart new session and scan; no blanket claim every old record recovered.

## Fault matrix and debugging strategy

| Fault class | Expected state/evidence | What fixture proves |
|---|---|---|
| Sensor input disconnected/invalid | Stale or reject, health fail, recover with valid streak | Fake time, malformed frame |
| Disk short write/ENOSPC | Partial offset and reported uncertain/drop | Wrapped syscall, host temp files |
| Process failure | Restart, scan consistent prefix | New scanner process only |
| Reboot | Identity and boot attempts rollback | In-memory A/B policy only |
| Config mismatch | Reject candidate, stable remains | Identity and release predicate |

On actual guest, inject one fault at a time in disposable VM; do not fill host disk or kill real system process. Log run ID, version, input, expected state, actual response/latency, restore and regression. If a symptom can be sensor error or stale cache, inspect acquisition timestamps and source counters before patch. If sample count discrepancy after retention, reconcile sequence and counters before changing drop policy. Error class not automatically root cause.

## Performance trade-offs

T46 A/B local /dev/null writes 4096 ×24B, batch1 vs16, actual monotonic wall and per-record latency. Nominal calls4096 vs256, not 16× speed guarantee; B increases batch waiting at real arrival rate. Track p99 and max plus loss, RSS and CPU scope. 10Hz period100ms, waiting for 16 periodic frames could cost 1.5s if no flush deadline; cannot satisfy 100ms decision budget if decision waits for batch. Decouple decision from persistence and set bounded flush according to durability requirement. /dev/null doesn't retain data or fsync flash. DMA/cache coherence/order and RT scheduling depend on target device; no promise real-time from finite measurement. Instrument source/queue/write/decision times, CPU contention, IO and trace overhead. Keep paired runs, same configuration, honest inconclusive.

```bash
python3 labs/projects/check.py p5 --report p5-host.json
```

Runner T41–48 plus reconcile. It hashes copied source, actual status/commands and logs per step, records OS/kernel/arch and elapsed. Does not load modules, build full firmware, boot QEMU, hit sensor, sign or perform actual rollback. Reports don't auto-mark milestones; read and verify yourself.

## Image, known-good, soak and release

Buildroot external tree or Yocto layer with pinned source/config/toolchain, exact kernel/DTB/rootfs/app hash, guest machine matches artifacts. Read T42 build/manifest and T32 boot sequence. Readiness marker only after identity matched and sensors/policy/storage according to scope. Ten boot run IDs distinct; don't duplicate log. For actual A/B, boot metadata durable, attempt counter and confirmation only after identity+health+persistence. U-Boot bootcount limit triggers altbootcmd when configured; not full update system. Model trial of three attempts and rollback stable A, no actual flash. Only deploy on prepared disposable guest/board using recovery procedure; not system partitions.

8h at10Hz=288000 nominal arrivals; 24B× count=6,912,000B payload excluding metadata/journal/log and retention. Monitor no silent loss, queue peak, RSS/time trend, restarted sessions, latency, disk budget. Test five separate fault classes and recovery. Duration actual 8h or NOT_RUN, protect lab resources; don't manufacture 9 hourly rows. Known-good rollback must be tested, not described only. Flash write amplification requires actual device evidence; not equal payload count. Product release gate requires actual scope evidence and any signature requirement, license/materials and known issues. Test fixture gates are not certification.

## Technical defense

Prepare requirement matrix, architecture diagram, source and tool versions, 2 ADRs (queue/drop preference; batching/durability or rollback), one real RCA with minimal reproduction, test logs and known gaps. README from clean guest, exact commands and expected/actual distinction. Demo five minutes: scope, one data path, one fault, recovery, evidence. Defense20 minutes: architecture, source/API, debug, performance/release, reviewer questions. Rubric T48: architecture20 implementation25 tests25 debug15 handoff15, >=80 and mandatory gates; no fabricated evidence. If HW/soak missing, publish a teaching demo only with explicit scope. Reviewer changes one assumption, ask you to adjust requirement, tests and expected, not rely on AI.

## Mã nguồn bộ kiểm chứng tích hợp

Đây là p5_reconcile.py từ gói labs/projects, dùng để đọc source và xây independent oracle. Hãy dự đoán trước khi đọc phần assertion. Bộ test này không phải tự động chấm năng lực hoặc chứng nhận sản phẩm.

```python
"""Independent audit of T43 report counters and T44 scanner interface."""
import json
import re
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

def main(gateway, scanner):
    result = subprocess.run([gateway, "replay"], text=True, capture_output=True, timeout=30)
    assert result.returncode == 0, result.stderr
    line = next(l for l in result.stdout.splitlines() if l.startswith("REPLAY"))
    print(line)
    counters = {k: int(v) for k, v in re.findall(r"([a-z_]+)=(\d+)", line)}
    assert counters["produced"] == counters["persisted"] + counters["queued"] + counters["dropped"]
    assert counters["produced"] == 10000 and counters["persisted"] == 10000
    # Generate a segment independently of T44's Python helper.
    def row(seq, ts):
        data = struct.pack("<2sBBIQi", b"EL", 1, 1, seq, ts, 22000)
        h = 2166136261
        for b in data:
            h = ((h ^ b) * 16777619) % (2**32)
        return data + struct.pack("<I", h)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "segment"
        data = b"".join(row(i, i*100) for i in range(64)) + row(64, 6400)[:7]
        path.write_bytes(data)
        for _ in range(3):
            outcome = subprocess.check_output([sys.executable, scanner, "--scan", str(path)], text=True)
            assert json.loads(outcome) == {"count":64, "last":[63,6300], "status":"torn"}
            assert path.read_bytes() == data
    print("PASS: replay accounting, independent torn segment, three read-only scanner restarts")

if __name__ == "__main__":
    main(*sys.argv[1:])
```
