## 1. Từ tín hiệu ON/OFF tới pulse width modulation

T26 điều khiển LED class, T27–T28 bảo đảm mux và pin state. Khi cần nhiều mức độ sáng hoặc công suất, PWM tạo chuỗi xung lặp với tỷ lệ thời gian active. Hardware counter/comparator thường chạy độc lập CPU nên timing khác GPIO toggling từ vòng lặp user space, nhưng có clock quantization, register constraints, transition glitch và measurement error. Không học PWM chỉ bằng ghi vài số vào sysfs. Nếu request 1kHz 33%, hardware thực hiện bằng bao nhiêu tick? Driver success có bảo đảm xung đúng? Disable giữ mức gì?

Chương này giải thích từ math đến Linux 6.12 PWM subsystem, measurement và error. Lab pure C cùng CSV synthetic; không output vào motor, heater, regulator, actuator hoặc pin chưa review. T30 xây P4 bounded status output. Khi không có hardware, vẫn có thể luyện thiết kế contract, tính toán, validate và debug evidence. Mô hình không làm giả waveform thật.

## 2. Period, duty, frequency và đơn vị

### Mô hình trực quan

PWM ideal lặp period T, active interval d, inactive T−d. Frequency f=1/T nếu T bằng giây. Duty ratio D=d/T, từ 0..1. Phần trăm D×100. Linux pwm_state period/duty_cycle dùng ns, không phải %. 1ms=1000µs=1.000.000ns. Ghi duty_cycle=50 với period=1.000.000 là 50ns, không 50%. Nhầm µs với ns gây frequency lệch 1000 lần.

```formula
Chu kỳ 1kHz :: T_ns = frac(1000000000;1000) = 1000000 :: 1 ms
Duty 10% :: t_on = 1000000 × 0.10 = 100000 :: ns
Duty 50% :: t_on = 1000000 × 0.50 = 500000 :: ns
Duty 90% :: t_on = 1000000 × 0.90 = 900000 :: ns
```

Active interval có thể level low tùy polarity; duty không nhất thiết high-time. D=0 hoặc 1 ideally constant, không có periodic edges; frequency cấu hình vẫn tồn tại nhưng edge counter scope không đo được. Provider special handling boundary. Không coi missing edges là lỗi khi expected 0/100. Trước khi test, viết unit mọi field, xác nhận requested duty≤period. API input frequency is not always direct hardware register; driver converts.

## 3. Polarity và waveform

Normal polarity active high, inversed active low. GPIO descriptor active-low T26 và PWM polarity khác abstraction. LED circuit active-low có brightness phụ thuộc mạch, provider polarity và LED driver mapping. Đừng tự flip duty hai lần. Ví dụ T=1000µs, d=200µs normal: high200 low800; inverted: low200 high800; active 20% cả hai. Nếu transistor inverter, voltage tại pad khác LED current. Xác định test node.

| Polarity | Active level | Active duty | High-time fraction |
|---|---|---|---|
| Normal | High | 20% | 20% |
| Inversed | Low | 20% | 80% |
| Normal 0% | Không active | 0% | 0% nếu enabled đúng |
| Inversed 0% | Không active | 0% | 100% nếu enabled đúng |

Normal expected rise→fall→next rise. Inversed cần measure active low; analyzer high-time cannot directly infer light. Lab CSV normal only. Nếu người học dùng một firmware flag và đổi duty để xử lý active low, lập bảng expected physical/active state trước để tránh inversion twice. Đọc binding exact provider and consumer. Polarity thay đổi có thể yêu cầu disable/reconfigure, không assume runtime glitch-free.

## 4. PWM, công suất và độ sáng

PWM điều khiển average active time. Ideal resistive load high fixed, low0, average voltage tỷ lệ D, average power tỷ lệ D nếu switching ideal. LED current driver, motor inductance, converter dynamics, nonlinear response, human perceived brightness không theo công thức đơn giản. Không dùng duty như percentage nhiệt/tốc độ/current chưa modeling. Một status LED có thể cần brightness curve. Servo pulse encoding khác average power. Safety load phụ thuộc circuit.

```formula
Mức trung bình lý tưởng :: V_avg = 3.3 × 0.20 = 0.66 :: V, high 3.3 và low 0
Active interval :: d = D × T :: D từ 0 tới 1
Boundary :: 0 ≤ d ≤ T :: T dương
```

Đồng hồ số báo average không chứng minh frequency, edge timing, polarity, overshoot. Scope quan sát waveform, check thresholds, probe loading. Safe LED load từ schematic/current limit/IO drive. Không nối tải công suất trực tiếp vào pad; bài chỉ synthetic. Khi thiết kế calibration, đo output thực và validate peak limits, không coi input numeric equals output physical. T30 đặt duty cap theo policy giáo dục, không định mức board thật.

## 5. Counter, clock, prescaler và comparator

PWM peripheral nhận source clock f_clk. Prescaler divisor giảm tick rate, counter đếm tới wrap; comparator định nghĩa transition. Model edge-aligned 0..N−1, period N ticks, active M ticks 0..M−1. Register thực lưu N−1 hay N, center-aligned up/down mode khác factor, prescaler code không nhất thiết divisor. TRM định nghĩa. Không suy model arithmetic sang MMIO. CPU config, counter generates edges độc lập khi clock stable. Software bit-banging dễ scheduler/preemption jitter.

```flow
Clock tree | Oscillator/PLL, rate và gate
Prescaler | Chia clock tạo tick
Counter | Count tới period compare/wrap
Comparator | Active interval theo duty threshold
Pinmux | Route peripheral signal tới pad
Board/instrument | Circuit và đo waveform
```

Clock off khi suspend có thể stop PWM, output depends hardware. Nếu clock rate đổi mà tick count unchanged, period đổi trừ driver adjusts. Shared channels có thể dùng chung clock/period, không assume độc lập tuyệt đối. Read actual provider. Nếu một request mới làm channel khác đổi frequency, investigate shared counter/prescaler constraint. Kernel provider có thể reject incompatible periods; consumer phải handle error, không tự overwrite.

## 6. Tính ticks và counter cap

Clock giả định24MHz divisor1, tick≈41,667ns; 1ms N24000, 50% M12000. Cap65535 model: 10ms requires240000 ticks; div1 invalid, div2 120000 invalid, div4 60000 valid. Tick≈166,667ns. Larger divisor tăng range nhưng coarser quantization. Model chọn nhỏ nhất hợp lệ, real provider rounding policy khác.

```formula
Tick ns :: frac(1000000000;24000000) ≈ 41.667 :: Divisor 1
Period ticks 1ms :: 1000000 × 0.024 = 24000 :: N
50% ticks :: 24000 × 0.50 = 12000 :: M
Prescale4 at 10ms :: frac(240000;4) = 60000 :: ≤65535
```

Duty step ideal ~1/N. N24000 resolution ≈0,004167 percentage points, không phải absolute precision vì clock tolerance/circuit. N2 chỉ 0/50/100. Requested period dưới nửa tick round0, reject model ERANGE, không enable invalid. Long period beyond max divisor reject instead of overflow/wrap. Read provider spec. Khi yêu cầu không representable, báo lỗi hoặc choose explicitly supported alternate according tolerance. Không silently clamp unsafe duty.

## 7. Quantization và sai số

Request period1001ns, duty333ns, 24MHz div1. Nominal N24,024→24, M7,992→8. Actual model T1000ns, high333,333ns; f1MHz vs requested999001Hz approx. Duty actual8/24≈33,333%, requested333/1001≈33,267%, diff ≈0,067 percentage point. Không trộn relative error/percentage points.

```formula
Period ticks :: round(1001 × 0.024) = 24 :: Nearest model
Duty ticks :: round(333 × 0.024) = 8 :: Nearest model
T_actual :: frac(24;24000000) × 1000000000 = 1000 :: ns
d_actual :: frac(8;24000000) × 1000000000 ≈ 333.333 :: ns
Error :: 1000 − 1001 = −1 :: ns
```

Nearest individually monotonic with same scale retains M≤N if requested valid. Short pulse may round to 0 or N, no edges despite request non-boundary. Quantization deterministic, jitter cycle variation distinct. Constant offset may be clock calibration, not jitter. If measurement uncertainty larger than rounding, cannot attribute error solely rounding. Need independent clock info and instrument spec. Keep expected tolerance before measurement.

## 8. Safe integer conversion

Kernel state u64. Multiply before divide may overflow even result fits. Model bounds hz1..1e9, period≤1e9ns, clock≤200MHz, duty basis points≤10000. period×clock≤2e17 fits u64 max~1.84e19. period×bp≤1e13. nearest uses a/b plus remainder threshold, no a+b/2 overflow; b>0 precondition. div×NS≤2.56e11. UINT64_C and variables ensure width before multiplications.

```formula
Product upper bound :: pow(10;9) × 200000000 = 200000000000000000 :: Within u64
Basis points :: 10000 = 100% :: Integer ratio
33% duty :: frac(1000000 × 3300;10000) = 330000 :: ns
```

Cast after overflow too late; if both multiplication operands int, int product may overflow before assignment u64. Cast first or use explicit constants. Real API use appropriate kernel math helpers with exact version semantics. Rounding floor vs nearest: choose depending requirement, safety cap might require not exceeding. Validate zero denominator, period >0, duty≤period, clock bounds before math. Normalize units at input boundary, avoid repeated conversions introducing cumulative error.

## 9. PWM subsystem and ownership

PWM core manages pwm_chip/provider, chip-relative channels, requested state, owner and lifetime. Provider config hardware clock/register, constraints and apply. Consumer LEDs/backlight/fan/regulator owns PWM according binding. Channel offset not GPIO offset or connector. pwmchipN dynamic name, resolve provider via device path/live DT. Clock shared across channels might restrict requests. Pinctrl routes signal. In v6.12 pwm_device_request checks PWMF_REQUESTED EBUSY, module/device refs, optional provider request/get_state.

```flow
Consumer | Request channel by firmware/name
PWM core | Resolve chip/channel, owner, cached state
Provider driver | .apply() and clock/counter setup
Hardware PWM | Generates signal
Pinctrl | Routes to pad
Board | Load and measurement
```

Do not sysfs export channel owned by leds-pwm. EBUSY not permission problem. Identify owner and use correct subsystem ABI rather than force. If provider hasn't probed, defer possible; preserve error. PWM request success not guarantee route. Device link, mapping and measurement are distinct. If waveform absent, inspect ownership, pinctrl and clock before arithmetic.

## 10. DT specifier and provider cells

Consumer pwms property points provider plus #pwm-cells cells from specific binding. Typical three cells channel, period ns, flags. PWM_POLARITY_INVERTED from dt-bindings/pwm/pwm.h bit0 when standard flags supported. Other bindings may use 2 or different cells. pwm-names names entries for lookup where binding permits. DT period argument/reference, not actual measured state.

```dts
/* Conceptual consumer, not a board-specific binding. */
consumer {
    pwms = <&pwm0 1 1000000 0>;
    pwm-names = "status";
};
```

Provider compatible, clocks/reg etc according schema. Client devm_pwm_get(dev,"status"). EPROBE_DEFER when provider not ready, check ERR_PTR and propagate. Channel1 is relative, no pin number assumption. Mapping controller output→pad from T27/T28. Need exact BSP tag. A phandle valid references any existing node, but wrong provider/channel may still be semantically invalid. Use independent board table and schema. No actual fake DT boot in this chapter.

## 11. pwm_state API in v6.12

pwm_state includes period, duty_cycle, polarity, enabled, usage_power. pwm_init_state obtains cached state and applies reference period/polarity from args; sets duty zero in 6.12 header. pwm_get_state cached previously successful request or initial provider state/default, not exact waveform. pwm_apply_might_sleep applies coherent full state; provider may sleep. pwm_might_sleep checks chip capability; only use pwm_apply_atomic if doesn't sleep. Never sleepable API in hard IRQ/spinlock. Validate and check errno. Core 6.12 has invalid-to-invalid exception for initialization of legacy sysfs state, not general permission to output invalid waveform.

```c
/* Fragment: already-owned PWM, sleepable context; not a lab module. */
struct pwm_state s;
int ret;
pwm_init_state(pwm, &s);
s.period = 1000000;
s.duty_cycle = 500000;
s.enabled = true;
ret = pwm_apply_might_sleep(pwm, &s);
if (ret)
    return ret;
```

Never run fragment on real unknown output. One apply = coherent request, not necessarily silicon atomic switching. Provider may disable/reconfigure or use shadow latch. Check actual source/TRM. The C model below tests math only. If consumer has multiple state changes, serialize, maintain owner and life; do not issue concurrent apply without design.

## 12. Source walkthrough pwm/core.c

In v6.12 __pwm_apply checks pointers and state validity, invalid-initial transition special case, short-circuit identical cached state, chip->ops->apply, trace; on success records requested state. Cache requested not actual rounded values. CONFIG_PWM_DEBUG may call get_state if available, not independent electrical proof. pwm_apply_might_sleep calls might_sleep then apply; atomic path check/warning. pwm_config/pwm_enable/pwm_disable wrappers; docs prefer full apply for multiple fields. Internal functions not public APIs.

```flow
Validate | Request period/duty/state
Compare cache | Identical may no-op
Provider apply | Convert ns, program hardware
Return | Error/success
Cache update | Last accepted request
Observe | Actual ticks/waveform separate
```

pwm-tiehrpwm.c is example of real provider, examine shared period constraints, prescaler, register writes and enable/disable; no conclusions on board without TRM. Source actual version and config. Review representation and return path. Driver may round down, not our model nearest. One provider has shadow regs, another changes active outputs midcycle. Good consumer defines tolerance and tests transitions, not just steady state.

## 13. Sysfs attributes and coherent update

PWM sysfs when configured/support includes pwmchip dirs and npwm/export/unexport, per-channel period/duty_cycle/polarity/enable. Only unowned channel. Attributes separately apply; intermediate invalid states. Example old T1e6 d800000, target T500000 d250000. Period first gives duty>T invalid; reduce duty first then period mathematically valid but intermediate waveform changes while enabled. Full kernel pwm_state request avoids inconsistent params, not guarantee glitch-free silicon. Lab no sysfs writes.

| Step | Period ns | Duty ns | Verdict |
|---|---|---|---|
| Old | 1000000 | 800000 | Valid |
| Period first | 500000 | 800000 | Invalid |
| Duty first | 1000000 | 250000 | Valid intermediate |
| Target | 500000 | 250000 | Valid |

Disable/reconfigure/enable not automatically safe because disabled level unknown. Need policy, independent gate if necessary. On approved guest read-only inventory can list /sys/class/pwm, provider symlink and npwm; don't export. For LED stock LED class standard brightness abstraction easier. Do not assume sysfs ownership accepted just because root. In a production service, capture errno and stop if update fails, not ignore intermediate validation.

## 14. Enabled zero, disable, full and safety

Linux 6.12 docs caution disabled output state not guaranteed. Some providers inactive, others hold/high impedance or unknown electrical. For require inactive, docs suggest enabled=true,duty=0; still verify actual provider/circuit and consider power/suspend constraints. Inverted inactive high, not necessarily low. 100% ideal always active. 0/100 no edges; measure level not computed frequency. Invalid request reject in model. Driver error might leave partial hardware state; cache old cannot prove output unchanged.

| Request | Model | Caveat |
|---|---|---|
| enabled, d=0 | inactive | verify provider and load |
| enabled, d=T | active | boundary special |
| disabled | unspecified | not safe automatically |
| d>T | invalid | don't apply |

Motor/actuator safety cannot rely only software PWM; external interlock and validated hardware design. Lesson status output synthetic. T30 builds error/failsafe policy. Requirement must specify physical inactive state startup, suspend, remove and process crash. Hardware safe state separate from logical state.

### Compare update modes and PM

At the provider layer, a shadow register can keep the current compare value until a documented update event. A direct register write may affect the current cycle, and some hardware cannot change polarity while enabled. The kernel's coherent state API is still useful because period/duty arrive together, but the provider decides ordering. If a consumer needs an exact transition at a PWM boundary, a capability and a measurement requirement must be specified. A successful generic apply doesn't guarantee this. Test transition from 90% to 10% at stable frequency, then change period if application needs dynamic frequency. In synthetic model record only requested sequence and stable tick plan, don't generate an invented glitch timing. A real capture should include several cycles before and after transition, with triggering on a known marker rather than measuring only stable center of a waveform. If the provider disables temporarily during reconfigure, examine possible unsafe level.

When a PM callback gates the clock, even a correct cached state may no longer correspond to timer hardware. Resume may need to restore source clock, prescaler, counter and pinctrl default in the order required. Some PWM providers refuse suspend when active. A method that keeps enabled true with duty zero may therefore not be appropriate for every power policy. Review upstream consumer and provider; distinguish normal off, system suspend, shutdown and remove. For a status LED, temporary loss of indication may be acceptable if requirements document it; for any safety output, need independent circuit design and must not generalize the LED example. Do not try to simulate a safety interlock solely by changing software state. On board authorized, capture at least one power transition with safe load and verified test point. Compare before and after with release identity; if duty unchanged in kernel cache but measured different, investigate provider resume and pin state.

## 15. Measurement instruments

Scope voltage/time, bandwidth/probe affects edges; logic analyzer thresholded samples, cannot measure overshoot, may miss short pulse. Both timebase accuracy, sample rate and memory. On approved safe pad measure high/low levels, period, duty, jitter; no unknown voltage/load. Example 1kHz 100µs high, sample interval1µs ~100 samples high ideal, timestamp quantization. Choose sample interval vs shortest pulse and tolerance; no universal sample rate. Scope analog bandwidth also matters.

```formula
Sample interval :: frac(1;1000000) = 0.000001 :: seconds, 1µs
100 periods :: 100 × 1 = 100 :: ms
Nominal samples :: 100000 × 1 = 100000 :: At 1 sample/µs
```

Edge timestamps may have uncertainty one sample or instrument spec; conservative difference bound about two intervals if each independently uncertain. If required tolerance200ns, sampling1µs insufficient without better method. Measure reference known frequency/timebase calibration. Do not claim rounding cause from one measurement. Capture same test point, polarity, probe settings; document circuit/load. Logic analyzer cannot show rise time/signal integrity; scope suitable.

## 16. Compute frequency, duty, jitter from capture

Normal PWM rising r_i, falling f_i, next rise r_next. T=r_next−r_i, H=f_i−r_i, duty H/T. Need 101 rising +100 falling=201 edges for 100 cycles, monotonic time and alternating levels. Missing final rise means last period unknown. Min/max, mean, worst absolute error, period p-p=max-min. Distinguish total cycles / total time from instantaneous frequency average. Tolerance set in requirement before test, not after.

```formula
Period :: T_i = r_next − r_i :: ns
High :: H_i = f_i − r_i :: normal polarity
Duty percent :: frac(H_i;T_i) × 100 :: %
Period jitter p-p :: T_max − T_min :: ns
```

Synthetic fixture period1e6ns, H499900 or500100, ±100ns, p-p high200. Period jitter zero. tolerance±200ns both. Fail high≈510000 while periods correct. Real tolerance includes clock, quantization, instrument uncertainty, physical load. If high/low polarity reversed, derive active interval correctly. 0/100 not edge audit; separate constant level and state evidence. Never create fake scope screenshot.

## 17. Lab C model: safe math and counter plan

Model chooses min divisor satisfying N≥1 and ≤65535 and M≤N. from_hz computes nearest period/duty via bp. plan checks bounds and enumerates divisors. nearest remainder threshold no overflow. Test 1kHz 10/50/90%, hz0, bp>10000, d>T, tiny unsupported period, too long, 1001/333 quantized, 10ms div4, 0/100. Predict expected exact count.

```c
// SPDX-License-Identifier: MIT
/* A bounded, ideal counter model, not any real PWM provider. */
#include <assert.h>
#include <errno.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>

#define NS UINT64_C(1000000000)
#define CAP UINT64_C(65535)
#define MAX_CLOCK UINT64_C(200000000)
#define BP UINT64_C(10000)
struct request { uint64_t period_ns, duty_ns; };
struct plan { uint64_t divisor, period_ticks, duty_ticks; };

static uint64_t nearest(uint64_t a, uint64_t b)
{
    /* a + b/2 is not needed, avoiding addition overflow. */
    return a / b + (a % b >= (b / 2 + b % 2));
}

static int from_hz(uint64_t hz, uint64_t duty_bp, struct request *r)
{
    if (!hz || hz > NS || duty_bp > BP)
        return -EINVAL;
    r->period_ns = nearest(NS, hz);
    r->duty_ns = nearest(r->period_ns * duty_bp, BP);
    return 0;
}

static int plan(uint64_t clock_hz, struct request r, struct plan *p)
{
    static const uint64_t divisors[] = {1, 2, 4, 8, 16, 64, 256};
    if (!clock_hz || clock_hz > MAX_CLOCK || !r.period_ns ||
        r.period_ns > NS || r.duty_ns > r.period_ns)
        return -EINVAL;

    for (size_t i = 0; i < sizeof divisors / sizeof divisors[0]; ++i) {
        uint64_t div = divisors[i];
        uint64_t scale = div * NS;
        /* Products bounded by 2e17, denominator nonzero. */
        uint64_t n = nearest(r.period_ns * clock_hz, scale);
        uint64_t m = nearest(r.duty_ns * clock_hz, scale);
        if (n && n <= CAP && m <= n) {
            *p = (struct plan){div, n, m};
            return 0;
        }
    }
    return -ERANGE;
}

static void test(void)
{
    const uint64_t v[] = {1000, 5000, 9000};
    struct request r;
    struct plan p;
    for (size_t i = 0; i < sizeof v / sizeof v[0]; ++i) {
        assert(from_hz(1000, v[i], &r) == 0);
        assert(plan(24000000, r, &p) == 0);
        assert(r.period_ns == 1000000 && p.divisor == 1);
        assert(p.period_ticks == 24000 && p.duty_ticks == 24000*v[i]/BP);
        printf("1 kHz duty=%" PRIu64 " bp -> %" PRIu64 "/%" PRIu64 " ticks\n",
               v[i], p.duty_ticks, p.period_ticks);
    }
    assert(from_hz(0, 5000, &r) == -EINVAL);
    assert(from_hz(1000, 10001, &r) == -EINVAL);
    assert(plan(24000000, (struct request){100,101}, &p) == -EINVAL);
    assert(plan(24000000, (struct request){1,0}, &p) == -ERANGE);
    assert(plan(24000000, (struct request){1000000000,0}, &p) == -ERANGE);
    assert(plan(24000000, (struct request){1001,333}, &p) == 0);
    assert(p.period_ticks == 24 && p.duty_ticks == 8);
    printf("1001/333 ns -> %" PRIu64 "/%" PRIu64 " ticks at 24 MHz\n",
           p.duty_ticks, p.period_ticks);
    assert(plan(24000000, (struct request){10000000,5000000}, &p) == 0);
    assert(p.divisor == 4 && p.period_ticks == 60000);
    assert(plan(24000000, (struct request){1000000,0}, &p) == 0 && p.duty_ticks == 0);
    assert(plan(24000000, (struct request){1000000,1000000}, &p) == 0 && p.duty_ticks == p.period_ticks);
    puts("PASS: bounded conversions, quantization, invalid vectors, 0/100%");
}

int main(void)
{
    test();
    return 0;
}
```

No PWM hardware or kernel calls. Ideal edge aligned counter and nearest not exact real provider rounding. Hardware may min counts, complementary output/deadtime, center aligned, shared constraints. Do not use model values as real MMIO. Oracle values calculated by hand, independent. If change rounding to floor, some vectors unchanged; add fractional tick >0.5 to distinguish. Int intermediate overflow test use large allowed numbers and sanitizer. Test bad inputs before multiplication.

## 18. Walkthrough test vectors

```bash
cd labs/t29
make check
```

Predicted period24000, duty2400/12000/21600, quantized8/24, PASS. Requested1ns at24MHz rounds zero, ERANGE. 1s with divisor256 requires93750 ticks>cap, reject. 10ms div4 60000 ticks, duty5ms30000. Boundary 0/100 exact. If from_hz valid within1s doesn't mean hardware plan valid; separate conversion from capability. Add hz3 period333333333ns, basis points3333; product fits but provider range evaluate. Error expected invalid vs out-of-range distinction.

Change guard checking duty > period in a copy. If m>n check still rejects but errno differs, assertion catches contract. Another case use frequency zero, ensure no division by zero. Add fuzz bounded integer vectors against independent decimal/rational oracle with fixed seed and save fail. Do not modify expected to align wrong output. Record actual command/build flags. Assertions active unless NDEBUG; no test accidentally disabled. Production code returns errors, no assert on external input.

## 19. Capture Python implementation and limitations

sample generates 100 cycles synthetic normal polarity: first rising0, each fall alternating high ±100ns, next rise period. measure checks odd count≥201, alternation and monotonic timestamps, computes periods/highs. audit each period/high within ±tol, min/max, PASS/FAIL. test nominal, wrong duty, truncated last edge. CSV not actual capture. Time calculated not Python timing. Parser expects columns time_ns,level integer; malformed fails. Use own temp files.

```python
#!/usr/bin/env python3
"""Deterministic synthetic rising/falling-edge CSV, not a hardware capture."""
import argparse
import csv
import io
from pathlib import Path


def sample(cycles=100, period=1000000, high=500000):
    rows = [(0, 1)]
    for i in range(cycles):
        # Deterministic alternating timing offset in ns; full periods remain fixed.
        rows.append((i * period + high + (100 if i % 2 else -100), 0))
        rows.append(((i + 1) * period, 1))
    return rows


def measure(rows):
    if len(rows) < 201 or len(rows) % 2 != 1:
        raise ValueError("need >=100 complete cycles ending in a rising edge")
    if any(level != (1 if i % 2 == 0 else 0) for i, (_, level) in enumerate(rows)):
        raise ValueError("edge sequence")
    if any(a[0] >= b[0] for a, b in zip(rows, rows[1:])):
        raise ValueError("nonmonotonic timestamp")
    periods, highs = [], []
    for i in range(0, len(rows)-2, 2):
        rise, fall, next_rise = (r[0] for r in rows[i:i+3])
        periods.append(next_rise-rise)
        highs.append(fall-rise)
    return periods, highs


def audit(rows, period=1000000, high=500000, tol=200):
    periods, highs = measure(rows)
    ok = all(abs(p-period) <= tol and abs(h-high) <= tol
             for p,h in zip(periods, highs))
    print(f"cycles={len(periods)} period_ns={min(periods)}..{max(periods)} "
          f"high_ns={min(highs)}..{max(highs)} result={'PASS' if ok else 'FAIL'}")
    return ok


def test():
    assert audit(sample())
    assert not audit(sample(high=510000))
    try:
        measure(sample()[:-1])
    except ValueError as e:
        print("negative:", e)
    else:
        raise AssertionError("missing edge accepted")
    print("PASS: synthetic capture oracle")


def parse(text):
    rows = csv.DictReader(io.StringIO(text))
    return [(int(r["time_ns"]), int(r["level"])) for r in rows]


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--test", action="store_true")
    p.add_argument("--generate", type=Path)
    p.add_argument("--audit", type=Path)
    args = p.parse_args()
    if args.test:
        test()
    elif args.generate:
        with args.generate.open("x") as f:
            w = csv.writer(f)
            w.writerow(["time_ns", "level"])
            w.writerows(sample())
    elif args.audit:
        raise SystemExit(not audit(parse(args.audit.read_text())))
    else:
        p.error("choose --test, --generate or --audit")
```

CLI generate uses open x avoids overwrite. For actual waveform export, normalize formats/time units with metadata, do not pretend equals fixture. Inversed active time different. 0/100 constant needs separate audit. Tolerance synthetic only. If instrument sampling1µs can't support ±200ns directly, record insufficient resolution or choose instrument. If waveform missing edge, don't interpolate to pass; identify cause missing sample vs device. Add negative timestamp order and polarity mismatch. Keep measured and requested columns separate.

## 20. Lab audit procedure and deliberate wrong duty

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 capture.py --test
clean:
	rm -f model
```

```bash
cd labs/t29
make check
work=$(mktemp -d)
python3 capture.py --generate "$work/good.csv"
python3 capture.py --audit "$work/good.csv"
cp "$work/good.csv" "$work/bad.csv"
python3 - "$work/bad.csv" <<'PYTEST'
import csv,sys
from pathlib import Path
p=Path(sys.argv[1])
rows=list(csv.reader(p.open()))
for row in rows[1:]:
    if row[1]=="0":
        row[0]=str(int(row[0])+10000)
with p.open("w") as f:
    csv.writer(f).writerows(rows)
PYTEST
python3 capture.py --audit "$work/bad.csv"
```

Last should exit nonzero, T unchanged, high≈510000. Good untouched. Truncated edge negative, timestamp nonmonotonic negative. Log actual, don't relabel expected. If instrument data later available, document scope/sample rate, threshold, polarity, calibration, probe and load; measure >=100 cycles, uncertainty. Tolerance compare only applicable contract. Keep actual captures private. C model and CSV can be tested on WSL/VM without physical access.

## 21. Debug scenario: requested 1kHz, measured 800Hz

Hypothetical, not actual scope: cached T1ms d500000, observed 800Hz. Hypotheses clock rate difference, prescaler incorrect, center-aligned factor, wrong pad, analyzer timebase/aliasing, external route. Verify release, provider/channel, pinctrl owner/route T27/T28 first; compare actual clock, counter and TRM arithmetic. Measure reference known frequency. Cached state not proof. If N24000 and clock19.2MHz hypothetical, actual period1.25ms.

```formula
Measured T :: frac(1000000000;800) = 1250000 :: ns
Hypothesis clock :: frac(24000;0.00125) = 19200000 :: Hz
Error :: 1250000 − 1000000 = 250000 :: ns
```

Change one variable/run; constant relative scaling across frequencies suggests clock/timebase, discrete steps suggest quantization, missing narrow pulses sampling. Don't multiply desired frequency by correction factor before RCA. Clock shared affects other channels. Route wrong fix mapping, not arithmetic. Evidence table actual release, request/return, provider state, clock, measured waveform, instrument uncertainty, hypothesis tested, rollback. If no physical data, only simulate expected error and plan.

## 22. Common misconceptions and AI review

| Sai | Vì sao | Test |
|---|---|---|
| duty_cycle=50 là 50% | Unit ns | Calculation |
| pwm_get_state là scope | Cached request | Actual capture |
| disable luôn low | Unspecified | Provider/circuit |
| GPIO offset là channel | Different namespace | DT |
| apply glitch-free | Provider multi-step | TRM |
| mean đủ để kiểm peak | Outliers | Per-cycle oracle |

AI may cast to u64 after multiply, wrong; review operand types. AI may use pwm_config then enable without error checking; review intermediate state. AI may say duty ratio equals brightness linear, nonlinear. AI may reverse polarity twice; truth table. Docs Linux v6.12 for API, TRM/schematic board electrical. Never fabricate scope trace. Ask for counterexamples and independent vectors, not just generated solution. If source not exact version, verify header and actual provider.

## 23. Engineering Mindset – Tư duy kỹ sư

Independent: calculate five vectors before run, explain requested vs actual, choose rounding, bounds, measure plan. Guided: progressive units→counter ticks→invalid range; use hints after prediction. AI-Assisted: prompt “review bounded math for overflow, quantization and independent vectors, Linux 6.12 cached state vs waveform; no MMIO or unverified results.” Check code/tests independently. Senior tradeoffs range vs resolution, hardware counter vs SW timing, sleepable vs atomic, calibration vs spec, measurement uncertainty vs acceptance. Requirements specify period and duty tolerance, polarity, inactive/disabled state, load/failure behavior. If evidence missing, label model/guest/HW.

A useful review question: why this abstraction exists? To share provider API and ownership, not erase hardware constraints. What could go wrong? Invalid units, owner, bounds, clock, pinctrl, PM and instrument. How without AI? Read docs and exact source, compute by hand, controlled vector and compare. How AI wrong? Fabricated timing numbers or unsupported APIs. Compare to actual toolchain and trace.

A professional trace file includes metadata independent from edge rows: whether timestamps represent seconds, ns or sample ticks, timebase rate, polarity convention, whether initial edge was captured, and the query that selected the channel. Never compare unrelated runs only by filename, because pwmchip numbering can change. If measurement tolerance is tight, calibrate using a reference with known uncertainty. Compare at least two period requests and several duty values. A fixed fractional error across requests suggests source clock or timebase calibration; periodic steps consistent with one timer tick indicate quantization; isolated outliers might be missed samples, interrupt-related software toggling or real clock disruption. These are hypotheses, not conclusive diagnoses. You need one additional test that separates them. Capture source-clock evidence where provider permits read-only inspection; compare analyzer timebase with independent reference. Record the worst acceptable deviation before capture. If observed data is too coarse to distinguish proposed causes, report insufficient resolution and improve the experiment rather than choosing the most likely answer.

## 24. Independent challenge: rounding and outliers

Copy model implement floor rounding, choose fractional ticks e.g. 1001ns clock24MHz and an additional case with fractional remainder >0.5. Compare absolute error/duty, safety cap. Test cap and zero tick. Add seven vectors with hand calculations. Synthetic capture add jitter outlier changing one rise but retaining valid sequence; per-cycle oracle fail even if average close. Change tolerance only before test, per requirement. Report min/max, worst error and failure log. Board plan three duty points, ≥100 cycles, calibrated scope/analyzer, safe load approved; no hardware required. Include polarity and physical relation. If one cycle exceeds high time but mean correct, policy may fail peak constraint; no average-only acceptance.

If two algorithms choose different divisors, compare effective period and duty resolution, range, complexity. Nearest may exceed requested slightly; floor may under. Document choice as part of contract, not just fastest implementation. Use independent rational computation, ensure same units.

## 25. Technical interviews

PWM vs GPIO toggling? Hardware counter and clock constraints, software scheduler jitter. Unit? ns, duty active time not %. 0% enabled vs disable? Disabled output unspecified. pwm_get_state? Cached requested state, provider rounded physical. Prescaler selection? Fit count and maximize resolution within TRM. Overflow? Bound product before math, denominator nonzero, correct operand width. Source of observed error? Clock vs sampling vs quantization; use independent reference and vary vectors. Pinmux? Route signal to pad. EBUSY? Owner, do not force. Apply failure? Propagate, actual unknown, safe fallback verified.

Reproduce 1ms 10/50/90 and 24MHz ticks. Explain why duty>T invalid and intermediate sysfs states. Read provider .apply context and errors. If no instrument available, state missing evidence. Self-evaluate before next lesson; if cannot derive equations, revisit sections 2/6/7.

## 26. Summary and P4 bridge

T29 covers period/duty/polarity, frequency/units, clock/prescaler/counter, quantization/jitter, safe integer math, PWM core/consumer APIs, DT ownership, safety, measuring. Model C proves bounded math; Python proves synthetic capture oracle, not kernel/electrical. Official Linux v6.12 PWM docs, header/core, DT binding and tiehrpwm source. Six sessions: calculation, counter/quantization, source/DT, model negative, capture/measurement plan, challenge/interview/quiz/flashcards. Outcome five vectors with evidence and plan ≥100 cycles. T30 integrates status output bounded duty, fault/stale, backend, restart/rollback. No sensor until later P4 phase. Use Linux host for labs; browser terminal cannot run C or measure real PWM. On Android read and solve calculations, then use VM with gcc/Python. Keep actual data in local notebook.
