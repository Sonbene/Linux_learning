## Bài toán: một LED báo trạng thái, không chỉ bật/tắt

P4 ghép các bài Device Tree, pinctrl, PWM, boot và hwmon thành một thiết bị giám sát nhiệt bằng ánh sáng. Phạm vi chỉ LED indication, không điều khiển thiết bị công suất hoặc chức năng an toàn. Không có board/revision xác minh, nên bộ demo dùng fake sysfs file và fake clock. Yêu cầu project: nominal sampling mỗi 1000ms, HOT khi >=60000 milli°C, trở NORMAL khi <=55000, stale khi age>=2500ms, malformed/missing sensor vào FAULT latch. Đây là lựa chọn minh họa riêng P4, model T36 dùng 500ms vì bài unit có cadence khác. Đừng lấy 500ms áp vào nguồn 1Hz mà không đổi contract.

## Đường dữ liệu và device model

```flow
Boot / DTB | Firmware truyền hardware description, kernel unflatten và bind
I2C adapter + sensor | Driver xác nhận compatible/resources, giao dịch với device
Hwmon interface | temp*_input theo ABI, tìm name và device symlink
Adapter | Parse milli-degree, range, error và timestamp domain
Policy | Hysteresis, freshness, startup, fault và reset
PWM request | period/duty logical; provider quantization và ownership
Evidence | Sample, timestamp, requested state, actual capture nếu có
```

DT status okay chỉ là điều kiện available; không đảm bảo probe thành công. Pinctrl mux, clocks/regulator, adapter registration, i2c_client và driver probe quyết định khả năng truy cập. Sensor TMP102 là ví dụ học ở T35, address/revision cần datasheet. Không giả định bus number hoặc scan/write device chưa xác định. Hwmon name và symlink nối device, index hwmonN runtime có thể đổi. Read sysfs temp1_input thường milli-degree Celsius theo standard hwmon, cần xác nhận driver. read success chỉ biết dữ liệu đọc được; driver có thể cache sample. Production adapter phải có contract acquisition/sequence hoặc status khi cần freshness thật.

## Adapter và strict parsing

Fake file temp1_input trong thư mục tạm chứa bytes "59000
". Đọc bytes giới hạn theo policy, parse signed integer toàn dòng, không chấp nhận suffix junk, range -40000..125000 chỉ là yêu cầu fixture (không phải datasheet mọi chip). Nếu file mất, permission/error hoặc invalid, latch fault; không dùng value 0 thay error. Tách adapter khỏi policy giúp fault injection không cần chạm hardware. Clock của policy là fake monotonic ms, không dựa thời gian thực. Khi actual time đi lùi, fault. Trong Python demo file nhỏ fixture; production phải hạn chế read buffer trước khi allocate, xử lý partial/sysfs semantics và permission.

## Hysteresis và freshness

Dùng hai ngưỡng khác nhau để tránh nhấp nháy quanh biên: >=60°C set hot; <=55°C clear hot; giữa hai ngưỡng giữ state trước. STARTUP chưa nhận sample, duty0. NORMAL20%, HOT60%, STALE5%, FAULT0 theo LED policy. Lỗi đổi latch, một valid sample chưa reset fault; cần quyết định reset có chủ đích với valid data và timestamp không lùi. Stale do thiếu sample, khác invalid (fault). Khi stale, không phát last value như fresh; log last-known với age. Deadline 2500ms phù hợp nominal1s và margin ví dụ, phải tính lại với workload.

| Time ms | Input | State | Duty request |
|---:|---|---|---:|
| 0 | None | STARTUP | 0% |
| 1000 | 59000 | NORMAL | 20% |
| 2000 | 60000 | HOT | 60% |
| 3000 | 57000 | HOT | 60% |
| 4000 | 55000 | NORMAL | 20% |
| 6499 | None | NORMAL | 20% |
| 6500 | None | STALE | 5% |
| 7000 | malformed | FAULT | 0% |
| 8000 | valid, no reset | FAULT | 0% |
| 9000 | valid + reset | NORMAL | 20% |

```formula
Sample age :: age = now - last_valid :: 6500-4000=2500ms => STALE ở đúng biên.
Period :: T = frac(1;f) :: f=1000Hz -> 0.001s = 1000000ns.
Duty :: duty_ns = frac(D;100) * period_ns :: 20%=200000ns, 60%=600000ns, 5%=50000ns.
```

## PWM provider và đo thực

PWM tạo active time và period. Duty là tỷ lệ active, không đồng nghĩa voltage analog average trong mọi tải; LED brightness và perception có nonlinearity. Pinctrl/driver ownership phải đúng; LED class consumer thường tiện hơn raw PWM sysfs khi driver đã bind. Kernel PWM API có request state và provider thực hiện theo hardware tick và capabilities. PWM disable state không tự đảm bảo inactive voltage; nếu safety critical cần design riêng, ngoài phạm vi bài. Dùng T29 worked quantization và T30 pwm consumer; model capture synthetic không phải physical waveform. Mục tiêu giáo trình period error <=1%, duty error <=2 percentage points chỉ đánh giá HW sau đo với timebase và configuration.

## Kiểm pipeline và debug

```bash
python3 labs/projects/check.py p4 --report p4-host.json
```

Bộ chạy T29/T30/T35/T36 và fake sysfs pipeline ba lần khởi tạo mới. Python table expected là oracle cố định; invalid/missing và range reject, latch until valid reset. Không có real hwmon/PWM, không boot hoặc soak thật. Một mốc pass phải ghi source digest và log riêng. Nếu output khác: xác định adapter parsing trước, rồi clock domain/freshness, state transition, request mapping và provider. Nếu sensor read OK nhưng LED không đổi, có thể hot latch, stale, pinmux, owner hoặc provider quantization. Đừng đổi tất cả threshold và wiring cùng lúc. Dùng fake input trước khi suspect board.

## Image, service và endurance

T31/32 boot chain bootloader→kernel→rootfs→PID1, T42 manifest. Record exact versions, DTB, rootfs and app hash, known-good. Live tree có fixups/overlays, compare properties; không chỉ uname. Với guest QEMU, machine đúng artifact và emulated device scope; no actual I²C electrical test. Ba boot độc lập ghi boot ID. 30 phút soak 1Hz có 1800 slots nếu cadence đều và endpoint contract rõ; monitor sample count, stale, fault, restart, RSS, log growth, missing. Dùng actual service runner của bạn trong VM có resource cap; không chạy timeout placeholder như lệnh có sẵn. Nếu chưa có runner/VM, mốc NOT_RUN, không viết giả log 30 phút.

## Portfolio và phản biện

Bàn giao requirement threshold/units, adapter/error table, state machine, capture worksheet, boot evidence, actual soak/restart nếu có, ADR và RCA. Reviewer hỏi: Vì sao hai ngưỡng? 59000 sau HOT có normal không? Nếu 1Hz nhưng stale 500ms thì sao? Vì sao hwmon index không ổn định? Requested duty có bằng measured? Nếu AI đề nghị đọc sysfs trong vòng while không delay và retry ngay, bạn thiết kế fake clock và CPU/latency experiment nào? Thực hiện trên bản sao, chỉ ghi HW khi đo thật.

## Mã nguồn bộ kiểm chứng tích hợp

Đây là p4_pipeline.py từ gói labs/projects, dùng để đọc source và xây independent oracle. Hãy dự đoán trước khi đọc phần assertion. Bộ test này không phải tự động chấm năng lực hoặc chứng nhận sản phẩm.

```python
"""Fake sysfs adapter + policy + request log. Never accesses real sysfs."""
import json
import re
import tempfile
from pathlib import Path

class Policy:
    def __init__(self):
        self.hot = False
        self.latched = False
        self.last = None
        self.now = 0

    def tick(self, now, path=None, reset=False):
        if now < self.now:
            self.latched = True
            return "FAULT", 0
        self.now = now
        if path is not None:
            try:
                value = path.read_bytes()
                if len(value) > 16 or not re.fullmatch(rb"-?[0-9]+\n", value):
                    raise ValueError("format")
                milli = int(value)
                if not -40000 <= milli <= 125000:
                    raise ValueError("range")
            except (OSError, ValueError):
                self.latched = True
            else:
                self.last = self.now
                if milli >= 60000:
                    self.hot = True
                elif milli <= 55000:
                    self.hot = False
                if reset and now == self.now:
                    self.latched = False
        if self.latched:
            return "FAULT", 0
        if self.last is None:
            return "STARTUP", 0
        if self.now - self.last >= 2500:
            return "STALE", 5
        return ("HOT", 60) if self.hot else ("NORMAL", 20)

def main():
    rows = [
        (0, None, False, ("STARTUP", 0)),
        (1000, b"59000\n", False, ("NORMAL", 20)),
        (2000, b"60000\n", False, ("HOT", 60)),
        (3000, b"57000\n", False, ("HOT", 60)),
        (4000, b"55000\n", False, ("NORMAL", 20)),
        (6499, None, False, ("NORMAL", 20)),
        (6500, None, False, ("STALE", 5)),
        (7000, b"22000junk\n", False, ("FAULT", 0)),
        (8000, b"22000\n", False, ("FAULT", 0)),
        (9000, b"22000\n", True, ("NORMAL", 20)),
        (10000, b"125001\n", False, ("FAULT", 0)),
    ]
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "temp1_input"
        for run in range(3):
            p = Policy()
            states = []
            for now, payload, reset, expected in rows:
                if payload is not None:
                    path.write_bytes(payload)
                result = p.tick(now, path if payload is not None else None, reset)
                assert result == expected
                states.append(result[0])
            assert p.tick(11000, path, True) == ("FAULT", 0)  # still out of range
            path.write_bytes(b"22000\n")
            assert p.tick(12000, path, True) == ("NORMAL", 20)
            assert p.tick(13000, Path(tmp) / "missing") == ("FAULT", 0)
            assert p.tick(14000, path, True) == ("NORMAL", 20)
            old = (p.now, p.last, p.hot)
            path.write_bytes(b"90000\n")
            assert p.tick(13999, path, True) == ("FAULT", 0)
            assert (p.now, p.last, p.hot) == old
            print(json.dumps({"run": run+1, "fixture": "fake-sysfs",
                              "states": states, "hardware": "NOT_RUN"}))
    print("PASS: three fresh policies; 2500ms stale, hysteresis, malformed/missing, reverse time and reset")

if __name__ == "__main__":
    main()
```
