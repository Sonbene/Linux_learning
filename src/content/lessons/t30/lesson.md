## 1. P4: từ kiến thức PWM đến một ngõ ra đáng tin cậy

T29 đã dạy tính period, duty, ticks, provider và phép đo. Sản phẩm embedded không chỉ cần waveform đẹp khi mọi thứ đúng. Nó phải có hành vi xác định khi đầu vào mất, sensor lỗi, service restart, driver trả lỗi, pin state thay đổi hoặc suspend. T30 xây phần output của dự án P4: LED PWM báo trạng thái nhận dữ liệu, dữ liệu quá hạn hoặc lỗi. P4 tiếp tục sensor và hwmon ở bài sau; chưa hoàn thành toàn dự án. Chương này tập trung hợp đồng output, mô hình test và cách nối subsystem Linux chuẩn.

Trạng thái hệ thống không đồng nghĩa độ sáng. NORMAL không phải 100% công suất. STALE không được coi healthy. FAULT không dùng mức điện chưa biết để suy an toàn. Fixture fault yêu cầu inactive LED; sản phẩm có thể cần LED fault riêng hoặc watchdog. Những số ở đây là yêu cầu mô hình, không định mức board thật. Chỉ dùng model C và DT synthetic offline, không điều khiển motor, heater, regulator hoặc thiết bị an toàn. Nếu có board, chỉ thiết kế đo trên pad được review. Học cách thiết kế trước, test rõ ràng, không copy lệnh từ blog.

## 2. Requirement: xác định đầu vào và đầu ra

### Một hợp đồng có thể kiểm chứng

Giả định LED status active-high, T cố định 1ms (1kHz), cap requested active duty 60%. NORMAL20%, STALE5%, STARTUP/FAULT0%. Fresh sample có monotonic timestamp; stale khi age≥500ms. Sensor error latch fault đến valid fresh sample cùng explicit reset. Nếu backend lỗi, latch FAULT và yêu cầu inactive một lần; nếu cả fallback lỗi, báo output UNKNOWN. Mock write acknowledgement không là physical measurement.

| Mode | Điều kiện | Duty yêu cầu | Ý nghĩa |
|---|---|---|---|
| STARTUP | Chưa có valid sample | 0% | Chưa healthy |
| NORMAL | Valid age <500ms | 20% | Input tốt |
| STALE | Age ≥500ms | 5% | Mất freshness |
| FAULT | Lỗi latched | 0% | Stop normal indication |

LED tắt có thể ambiguous với mất nguồn; cần telemetry lỗi ngoài LED, không coi LED sole safety indicator. Requirement thêm frequency tolerance, transition peak, polarity, safe board mode. Fixture chỉ software cap và stable trace. Hỏi nếu fault off làm người dùng hiểu nhầm? Giải thích indicator không là safety interlock. Requirement định nghĩa reset conditions, stale detection latency và expected physical level. Nếu không xác minh được hardware, chỉ kết luận policy model. Không chọn duty dựa cảm giác sáng.

## 3. Tách policy và mechanism

Logic sensor freshness, mode và mapping brightness không cần biết register. PWM driver biết period/polarity, API context và owner. Backend adapter nhận coherent state, trả result; mock inject errno, real adapter dùng ABI chuẩn. Khi đổi backend, giữ policy unit tests, thêm integration/measurement. Tách layer để debug: data stale là source/schedule, mode sai do timestamp, requested fault wrong do policy, output sai do backend or provider, physical dark do circuit. Không đổ lỗi PWM provider ngay khi indicator báo sai.

```flow
Input producer | Validity, sample và timestamp
Policy FSM | STARTUP/NORMAL/STALE/FAULT và latch
Output contract | Fixed period, bounded duty
Backend | Mock hoặc Linux standard interface
Provider | Ownership, apply, pinctrl/clock
Evidence | Acknowledgement và measurement riêng
```

Định nghĩa success của backend: accepted request, không đo output. Failure yêu cầu output uncertainty và review. Nếu adapter đọc cached state, ghi clearly. Mô hình software tốt để regression state transitions independent board. Hardware-specific defects only real provider or measured fixture. Để add future sensor T35/T36, giữ input events and timestamp boundary, không thay PWM logic. Nếu code policy tự mở sysfs ở nhiều branches, khó mock và test failure ordering.

## 4. FSM và ưu tiên fault

Fault priority over stale/normal. Startup until valid. Good sample at now sets last_sample; no sample checks age; bad sample latch. Reset accepted only fresh good in same call. Backwards timestamp now<last_now inconsistent: latch, clamp now previous, ignore sample; tránh unsigned underflow. Good sample while latched updates freshness nhưng không tự clear. Reset không good ignored. Restart policy cleared startup; must request off even if hardware retained previous brightness.

| Event | Điều kiện | Kết quả |
|---|---|---|
| First good | Không latch | NORMAL |
| No sample before threshold | Age<500 | NORMAL |
| Age exact threshold | Age≥500 | STALE |
| Sensor bad hoặc backwards | Latched | FAULT |
| Good after fault | Không reset | FAULT |
| Fresh good/reset | Latch clear | NORMAL nếu apply ok |

Age now-last_sample; inclusive ≥. Flag sample true là observation mới, không reread cached old. Timestamp domain thống nhất. Nếu sensor report source timestamp, receipt có thể mới nhưng measurement đã cũ vì queue delay; production validates source freshness. Fixture uses arrival time, no sensor. Nếu policy receives out-of-order events, reject or sort per contract; không silently calculate negative age unsigned.

## 5. Timebase và periodic expiry

CLOCK_MONOTONIC không trực tiếp chịu wall clock edits; CLOCK_BOOTTIME includes suspend, monotonic excludes system suspended duration. Nếu freshness phải tính sleep, dùng clock phù hợp hoặc force stale on resume. Model inject monotonic ms, không actual scheduler. Event loop must evaluate age even if producer stops; nếu chỉ update khi sample callback thì never stale khi sensor chết. Dùng timerfd/periodic timeout/workqueue tùy layer. Deadline latency requirement không guarantee exact 500ms vì scheduler. Nếu periodic100ms, worst detection includes sampling interval plus execution delay; xác định bound from constraints.

```formula
Age fresh :: 509 − 10 = 499 :: Dưới threshold
Age stale :: 510 − 10 = 500 :: STALE inclusive
Invalid :: now < last_now :: Fault, không unsigned wrap
```

No valid sample guarded by have_sample, không subtract uninitialized. uint64 ms fixture assumes no wrap in lifetime, reject backwards. Real time API correct width/wrap. Repeated sleep relative can drift due processing; absolute deadlines reduce drift but not real-time promise. Test exact boundary, long gap, backward and restart. In embedded Linux debug event time compare same timebase; not wall-clock log only.

## 6. Bounded duty và fixed period

T=1ms=1000000ns. Basis points 10000=100%, limit6000=60%. NORMAL2000bp, STALE500bp. Duty ns = period×bp/10000. Product fit u64; fixture period fixed divisible by10000, no fractional ns. State apply coherent, no dynamic frequency reduces intermediate invalid states. Hardware quantization can differ; cap physical hard needs margin and verify actual. Software limit not safety certification.

```formula
Normal duty :: frac(1000000 × 2000;10000) = 200000 :: ns
Stale duty :: frac(1000000 × 500;10000) = 50000 :: ns
Cap :: frac(1000000 × 6000;10000) = 600000 :: ns
Fault :: 0 :: Enabled true inactive model
```

Do not blindly brightness20 if max unspecified. If max255, floor 20%→51; 5%→12 (~4,7%). Document rounding. max=1 binary LED cannot realize intermediate brightness states, choose different design. Real PWM provider may support limited period/counter. Check 0/100 and cap. Code should validate bp at boundary before multiply, then validate period and duty in backend; defense in depth but tests independent. If driver clamps silently, actual requested policy mismatch still needs logged. For status indicator, fixed period and small duty levels adequate; performance tradeoff.

## 7. Calibration: độ sáng chủ quan và requested duty

LED luminance/current relation and human perception nonlinear. NORMAL20% vs STALE5% gives active-time contrast, not brightness 4× by perception. External circuit may invert. Production visibility requirement considers ambient light, measured photometric setup and power. Calibration mapping monotonic bounded, versioned per board, validate peak duty and distinct states. If stale indistinguishable, refine measured requirements and cap; don't maximize arbitrarily. Circuit current limiter per datasheet, not software only.

```formula
LED ratio :: frac(value;max) :: Logical brightness
max100 normal :: 100 × 0.20 = 20 :: Brightness
max255 stale :: floor(255 × 0.05) = 12 :: Floor
```

If stock pwm-leds period1ms max100, brightness20 maps duty200000ns assuming normal no active_low. Provider rounding still matters. In active-low circuit need map duty/polarity correctly, avoid two inversions. Compare expected pad voltage and LED current, not just scope high fraction. T29 taught quantization, calibration cannot eliminate need measurement. If requirement hard limit actual output choose margin. If measurement absent mark level unknown. Model omits photometric and clock hardware.

## 8. Stock driver vs custom mechanism

P4 status LED fits pwm-leds stock and LED class. Policy may user-space service writes brightness to verified class device; kernel consumer if tied to subsystem and appropriate context. Stock avoids custom char ABI, gives triggers, managed resources and usual lifecycle. Custom consumer justified only special waveform/aggregation not served by existing framework; then own resource/error/PM design. No simultaneous requests same PWM. Raw PWM sysfs useful isolated unowned channel, not when stock driver owner. GPIO software toggling scheduling jitter. Reuse as engineering decision, not inability to write driver.

| Method | Strength | Trade-off |
|---|---|---|
| pwm-leds + service | Standard brightness API | Driver mapping/provider constraints |
| Kernel custom | Exact desired state | More testing/lifetime |
| PWM sysfs | Direct isolated lab | Separate attrs, owner |
| GPIO bitbang | Conceptual | Scheduler timing |

One owner policy includes no competing trigger or other process rewriting LED. Verify trigger selection and actual parent before action. LED class core might update brightness from trigger even if service writes; coordinate with system config. No changing permissions on production. If two services need indicate state, create aggregator with priority, not last write wins. Policy state table explicitly defines precedence.

## 9. Device Tree stock pwm-leds

Linux v6.12 leds-pwm.yaml documents pwm-leds parent and child. Child pwms, max-brightness, common LED props. Provider cells determined schema. Synthetic compatible edu,t30-pwm-model no driver, #pwm-cells3 typical channel/period/flags. Consumer led-0 label, channel0 period1000000 flags0, max100, off. Illustrates mapping only, never boot. Real provider compatible/clocks/reg/pinctrl per actual platform. Board route and current limit review required.

```flow
Provider node | Binding-specific PWM chip
Specifier | Phandle/channel/period/flags
pwm-leds child | Max brightness/default state
LED class | Name, brightness, trigger
Policy | Converts state to brightness
```

DT period reference args, not measured waveform. active-low child boolean separate from PWM polarity. Source exact version. Verify consumer property format and singular owner; no auto fallback if missing device. Static fdtget checks same contract. Does not run schema/provider. Live tree and actual driver required for deployment. If request policy expects period1ms while DT points different period, brightness same ratio but frequency incorrect. Validate artifact before release.

## 10. Reading leds-pwm.c in Linux v6.12

Read source exact tag. Probe counts children and allocates priv array, iterates firmware nodes, parses label/name, active-low, max-brightness/default state. led_pwm_add requests child PWM via devm_fwnode_pwm_get, initializes cdev brightness/max/flags, brightness_set_blocking callback. Keep reads cached state, requires period, fallback off; otherwise pwm_init_state. Registers LED class, non-keep calls set. Callback calculates duty period×brightness/max, active_low compensates period−duty, sets enabled except LED_SUSPENDED, returns pwm_apply_might_sleep. Explain rather than paste whole source.

Nuance stock keeps PWM enabled during normal off because disabled level not guaranteed, but disables during suspend because provider may refuse suspend while enabled; comment explicitly possible LED stays/goes on. Design board safe state separately. Keep-derived brightness from PWM state not optical measurement. Error returned to LED core; sysfs brightness can be deferred work and caller write success not necessarily actual PWM backend success (T26). Review actual callback context and return path. Max-brightness valid nonzero required; runtime no division by zero in valid config. Don't assume vendor kernel behaves same.

## 11. Kernel custom consumer API

If custom needed in sleepable probe, devm_pwm_get(dev,"status"), IS_ERR/dev_err_probe, pwm_init_state, coherent period/duty/enabled, pwm_apply_might_sleep. Resource owner lifetime tied devres. Publish user interface only after prerequisites; managed release doesn't guarantee inactive. Quiesce work/IRQ before releasing; off action and errors according hardware. If callback returns error, propagate. Don't call sleepable apply under spinlock. No kernel driver reading sysfs of own PWM, use API.

```c
/* Illustrative fragment, not a loadable module. */
struct pwm_device *pwm = devm_pwm_get(dev, "status");
struct pwm_state s;
int ret;
if (IS_ERR(pwm))
    return dev_err_probe(dev, PTR_ERR(pwm), "PWM missing\n");
pwm_init_state(pwm, &s);
s.period = 1000000;
s.duty_cycle = 0;
s.enabled = true;
ret = pwm_apply_might_sleep(pwm, &s);
if (ret)
    return dev_err_probe(dev, ret, "initial state rejected\n");
```

No actual writes from this lesson. If hardware approved, exact binding and release. Kernel consumer must specify period/polarity limits, error unwind, PM state. Could choose stock instead, which avoids maintaining custom ABI. Application service uses proper LED sysfs rather than request same channel. Sleepable PWM calls require suitable context. Provider may round and output transitions not atomic, measurement separate.

## 12. Backend contract, acknowledgement and uncertainty

Mock validates fixed period, enabled true, cap, then fail_count injection. Stores actual state on success, failure doesn't mutate model. Actual hardware may partially change before return error; policy treats uncertain. Upon error latch FAULT, attempt fallback off once, keep initial errno even if fallback successful. If both fail mark output UNKNOWN. Good sample alone won't restore normal. Log desired mode/duty, primary result, fallback result and acknowledge/measurement. Backend not proof physical; state known in model only.

```flow
Desired request | Validate cap and mode
Apply | Backend returns result
Success | Acknowledge; measure separately
Failure | Latch FAULT, request off
Fallback success | Known in mock, retain primary errno
Fallback failure | UNKNOWN, stop normal indication
```

Real sysfs write may return bytes before backend work. Read brightness cached not actual. Distinguish accepted vs applied vs physically measured, vendor trace if supported. If repeated error avoid tight retry bus overload; bounded retries/backoff and telemetry escalate. Model update called by tests, no timing guarantee. If hardware output unknown unacceptable, independent fault mechanism needed. This model does not establish electrical safety.

## 13. Fail-safe is not an API flag

PWM disable can retain/drive/Hi-Z depending provider. Kernel docs recommend enabled true duty0 if inactive expected, still verify circuit and polarity. Some providers refuse suspend active. Power loss/reset/clock gating may change signal. System safety design independent hardware gate/watchdog/pulls and verification; indicator here is non-safety. Ask outcome at bootloader/reset/brownout, panic, crash, unbind, sensor timeout, PM. Software cannot act if CPU stopped. Don't apply to motor, heater, regulator, life-safety. Requirement needs explicit system design.

| Event | Request | Evidence |
|---|---|---|
| Startup | Inactive | Verify power-up |
| Stale | Low indication | Measure |
| Error | Fault + fallback | Results and measurement |
| Crash | Depends driver/service | Independent safety design |
| Suspend/remove | Quiesce and approved PM | Trace/scope |

If fault off ambiguous, telemetry separate. Senior engineer risk first. Actual output safe requires schematic, measured state, fault coverage; toy policy cannot certify. Never probe unknown pad or unsafe supply. If cap=60% software doesn't imply actual load within rating, clock rounding and circuit. Treat unsafe unknown as blocker. This includes release gate.

## 14. Mock versus real adapter and inventory

Mock is deterministic test double: accounts calls, stores accepted state, injects errno. Cannot test actual PM, PLL, shared channel, register, pinctrl, voltage or load. Real adapter translates bounded bp to brightness using verified device and owner; no hardcoded pwmchip index. Inspect max_brightness, trigger, parent driver and live DT on approved system. Errors like EACCES/ENODEV from file access not necessarily backend PWM error; log accurately. Restart must ask initial off and check, not assume output cleared. If no board, complete mock, static artifact and plan.

```bash
uname -r
for led in /sys/class/leds/*; do
    test -r "$led/max_brightness" || continue
    printf '%s ' "$led"
    cat "$led/max_brightness"
    readlink -f "$led"
done
test -d /sys/class/pwm && ls /sys/class/pwm
```

Read-only, no export, writes, unbind, privilege changes. A class name isn't proof of provider; follow verified symlink/tree. An adapter should refuse unexpected device, mode, source version. If stock trigger active, service cannot assume sole output policy. No commands writing actual device in lesson. To test approved board, prepare isolated environment and actual driver identity, observe signal and failures; do not adapt arbitrary devices based on brightness value alone.

## 15. Full C policy source

Model enum modes, backend struct, actual pwm (period/duty/enabled), fail_count/calls, policy booleans/timestamps. set checks cap and constructs request. apply verifies fixed T, enabled true and duty cap before accept/inject error. update validates time, sample, reset, calculates mode, applies; error latches and attempts zero, output_known true only fallback success. Test startup, normal, threshold, latch/reset, single vs double failure, later acknowledgement, backward, cap and restart. Predict first.

```c
// SPDX-License-Identifier: MIT
/* P4 output policy and fake PWM: no devices, sysfs, or real-time guarantees. */
#include <assert.h>
#include <errno.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

#define PERIOD_NS UINT64_C(1000000)
#define STALE_MS UINT64_C(500)
#define LIMIT_BP UINT64_C(6000)

enum mode { STARTUP, NORMAL, STALE, FAULT };
struct pwm { uint64_t period_ns, duty_ns; bool enabled; };
struct backend { struct pwm actual; unsigned fail_count, calls; };
struct policy {
    bool have_sample, latched, output_known;
    uint64_t last_sample, last_now;
    enum mode mode;
};

/* Mock validates the requested contract, then can inject a write failure.
 * Real devices may have partially changed even when apply returns an error. */
static int apply(struct backend *b, struct pwm s)
{
    ++b->calls;
    if (s.period_ns != PERIOD_NS || !s.enabled ||
        s.duty_ns > PERIOD_NS * LIMIT_BP / 10000)
        return -EINVAL;
    if (b->fail_count) {
        --b->fail_count;
        return -EIO;
    }
    b->actual = s;
    return 0;
}

static int set(struct backend *b, uint64_t bp)
{
    if (bp > LIMIT_BP)
        return -EINVAL;
    return apply(b, (struct pwm){PERIOD_NS, PERIOD_NS * bp / 10000, true});
}

static int update(struct policy *p, struct backend *b, uint64_t now,
                  bool sample, bool sensor_ok, bool reset)
{
    uint64_t bp;
    /* All events in this single-thread model use a monotonic timebase. */
    if (now < p->last_now) {
        p->latched = true;
        now = p->last_now;
        sample = false;
    }
    p->last_now = now;
    if (sample) {
        if (!sensor_ok)
            p->latched = true;
        else {
            p->have_sample = true;
            p->last_sample = now;
            if (reset)
                p->latched = false;
        }
    }
    if (p->latched) {
        p->mode = FAULT;
        bp = 0;
    } else if (!p->have_sample) {
        p->mode = STARTUP;
        bp = 0;
    } else if (now - p->last_sample >= STALE_MS) {
        p->mode = STALE;
        bp = 500;
    } else {
        p->mode = NORMAL;
        bp = 2000;
    }
    int rc = set(b, bp);
    if (rc) {
        p->mode = FAULT;
        p->latched = true;
        p->output_known = set(b, 0) == 0;
        return rc; /* Keep primary failure even if fallback works. */
    }
    p->output_known = true; /* Only mock write accepted, not measured hardware. */
    return 0;
}

static void test(void)
{
    struct policy p = {0};
    struct backend b = {0};
    assert(update(&p,&b,0,false,false,false) == 0 && p.mode == STARTUP);
    assert(b.actual.duty_ns == 0 && b.actual.enabled);
    assert(update(&p,&b,10,true,true,false) == 0 && p.mode == NORMAL);
    assert(b.actual.duty_ns == 200000);
    puts("NORMAL: 200000 ns / 1000000 ns");
    assert(update(&p,&b,509,false,false,false) == 0 && p.mode == NORMAL);
    assert(update(&p,&b,510,false,false,false) == 0 && p.mode == STALE);
    assert(b.actual.duty_ns == 50000);
    puts("STALE: 50000 ns / 1000000 ns");
    assert(update(&p,&b,511,true,false,false) == 0 && p.mode == FAULT);
    assert(b.actual.duty_ns == 0);
    assert(update(&p,&b,512,true,true,false) == 0 && p.mode == FAULT);
    assert(update(&p,&b,513,true,true,true) == 0 && p.mode == NORMAL);
    puts("FAULT: 0 ns; fresh valid sample + explicit reset recovers");

    b.fail_count = 1;
    assert(update(&p,&b,520,true,true,false) == -EIO);
    assert(p.latched && p.output_known && b.actual.duty_ns == 0);
    assert(update(&p,&b,521,true,true,true) == 0);
    b.fail_count = 2;
    assert(update(&p,&b,522,true,true,false) == -EIO);
    assert(p.latched && !p.output_known);
    puts("both apply and fallback fail: output UNKNOWN");
    assert(update(&p,&b,523,false,false,false) == 0);
    assert(p.mode == FAULT && p.output_known && b.actual.duty_ns == 0);
    assert(update(&p,&b,524,true,true,true) == 0);
    assert(update(&p,&b,500,false,false,false) == 0 && p.latched);
    assert(set(&b, LIMIT_BP+1) == -EINVAL);

    struct policy restarted = {0};
    assert(update(&restarted,&b,0,false,false,false) == 0);
    assert(restarted.mode == STARTUP && b.actual.duty_ns == 0);
    puts("PASS: boundary, fault latch, failure paths, monotonicity, restart");
}

int main(void)
{
    test();
    return 0;
}
```

Single-thread sequence, no actual sensor/clock/driver calls. Real queue synchronization and serialization needed. Good sample while latched updates last_sample, never resets except explicit flag. Acknowledgement doesn't measure hardware. In mock failure doesn't mutate actual, but policy treats unknown. Record actual vs desired. No timer in C; now injected deterministic. If production only calls update on sample, stale detection won't run; integration test timer and event-loop. Need gate traffic after failure. Input can represent bad sample invalid/no fresh. If service is restarted, policy initialized zero; initial update off. Separate startup action would be used before accepting input.

## 16. Walkthrough nominal path and boundary

Policy zero initialized, last_now0, no sample. update now0 no data -> STARTUP duty0 enabled true. at10 good -> NORMAL d200000. at509 age499 -> still NORMAL; at510 age500 STALE d50000. at511 bad sample latches fault, requests0. good512 no reset still FAULT. good+reset513 NORMAL. Age subtract only after have_sample, monotonic. Good while latched updates freshness but latch priority. Stale no fault clears on fresh good automatically. Requirement distinguishes stale vs fault. Don't change comparisons without test.

```formula
Sample time :: last_sample = 10 :: ms
Fresh :: 509 − 10 = 499 :: NORMAL
Stale :: 510 − 10 = 500 :: STALE
Duty levels :: 200000 > 50000 > 0 :: NORMAL, STALE, FAULT
```

Actual timer may evaluate at511 not exact510; detection latency design. If scheduler late, state machine correct but expiry late, so integration test includes scheduling. If system sleeps clock excludes, freshness mismatch; choose timebase per requirements. If reset with invalid sample, latched remains. If new backend fails during reset, fault re-latches. Design explicit acknowledgement to user, not automatic unsafe resume.

## 17. Error injection and fallback

At520 fail_count1: apply NORMAL fails EIO, fail_count decreases to0; latch FAULT, fallback0 succeeds, output_known true mock, return original EIO. At521 fresh+reset NORMAL. At522 fail_count2 both desired/fallback fail, output_known false; mock actual may still previous NORMAL, cannot claim inactive. At523 update remains FAULT, fallback-off request succeeds, output_known true; latch remains. At524 explicit reset fresh resumes. now500 backwards from524 latch and clamp time, ignore sample, FAULT. Invalid cap6001 rejected and restart startup off.

| Case | Return | State |
|---|---|---|
| Primary fail, fallback success | EIO | FAULT, acknowledged zero |
| Both fail | EIO | FAULT, UNKNOWN |
| Later off success | 0 | FAULT latched |
| Fresh valid + reset | 0 if apply works | NORMAL |

Fallback success not primary success. Preserve first errno and separate fallback outcome. Real device could partially mutate; don't infer b.actual semantics apply all. Fault retry bounded/backoff, no endless busy loop; alert if unknown. If hardware independent safe mechanism required, it must be reviewed outside toy model. Test both failures even if uncommon. Model repeat update on periodic tick; actual policy if error persistent may stop service until repair, requirements explicit.

## 18. Run and compare actual output

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
clean:
	rm -f model
.PHONY: dt-check
dt-check:
	sh dt-check.sh
```

```bash
cd labs/t30
make check
```

Expected NORMAL200000/1000000 ns, STALE50000/1000000, FAULT0 with valid reset, double error UNKNOWN and PASS boundary/fault latch/failure paths/monotonicity/restart. Record actual stdout and exit status. In copy change age inclusive to strict >, exact boundary assert fails. Remove latched guard, valid-after-fault test fails. Make output_known true on double failure, test fails. Allow cap+1, invalid test catches. Add reset-without-good negative check. Read -Werror flags and ensure asserts not removed NDEBUG. Test backend call delta: nominal one apply, primary failure two attempts (unless design changes). Record before/after calls and assert same behavior. Do not use real I/O for fail injection. Model pure CPU/RAM. Use debugger break at update; inspect flags, time and state. Explain why startup does not reuse persisted sample freshness. If restart clock domain persistent versus process uptime, policy still requires fresh input per requirement.

## 19. DT fixture and validation

Synthetic provider edu,t30-pwm-model has no driver, do not boot. Consumer uses pwm-leds binding shape: phandle + channel0 + period1e6 ns + flags0, max brightness100, default off. dt-check compile and fdtget exact cells; static artifact verifier not actual provider compatibility/schema/driver.

```dts
/dts-v1/;
/ {
    compatible = "edu,t30-offline-only";
    pwm_model: pwm {
        /* Synthetic provider with no matching driver. Do not boot. */
        compatible = "edu,t30-pwm-model";
        #pwm-cells = <3>;
    };
    leds {
        compatible = "pwm-leds";
        led-0 {
            label = "elm-p4-status-fixture";
            pwms = <&pwm_model 0 1000000 0>;
            max-brightness = <100>;
            default-state = "off";
        };
    };
};
```

```bash
#!/bin/sh
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
dtc -I dts -O dtb -o "$tmp/pwm.dtb" pwm-leds.dts
dt="$tmp/pwm.dtb"
phandle=$(fdtget -t u "$dt" /pwm phandle)
test "$(fdtget -t u "$dt" /pwm '#pwm-cells')" = 3
test "$(fdtget -t u "$dt" /leds/led-0 pwms)" = "$phandle 0 1000000 0"
test "$(fdtget -t u "$dt" /leds/led-0 max-brightness)" = 100
test "$(fdtget -t s "$dt" /leds/led-0 default-state)" = off
test "$(fdtget -t s "$dt" /leds compatible)" = pwm-leds
echo "PASS: synthetic pwm-leds consumer mapping"
```

In a copy change period to1000, common µs/ns confusion, or flags1 inverted; syntax may compile but verifier reject. Check phandle from provider node actual, never hard-code generated number. If tools unavailable, SKIP, not tested. Real board binding actual provider, clocks, reg, pinctrl, load true; review full tree for duplicate consumer (fixture single only). dtc pass not binding/probe. Default off maps desired initialization; no proof output. Tie T21-T26 device model and T29 provider mapping. Store artifact and source hash per T25 release. No flash or live overlay. If actual provider lacks supported period, request errors need propagate, not treat LED missing as normal.

## 20. Waveform test and measurement matrix

Three modeled values: STARTUP/FAULT0, STALE50µs, NORMAL200µs; period1ms. Cap600µs. T29 capture.py default synthetic50%, don't grade P4 20% with wrong expected. Build independent trace using requested contract and timestamps; label mode, period, duty, result. 0% constant no repeating edges; check level not frequency. Approved scope: nonzero modes capture ≥100 full cycles, transition marker, constant inactive evidence. Quantization and jitter derive expected tolerances based requirement and instrumentation. Don't reuse synthetic ±200ns as hardware acceptance unless justified.

```formula
Normal ratio :: frac(200000;1000000) × 100 = 20 :: %
Stale ratio :: frac(50000;1000000) × 100 = 5 :: %
Cap :: 600000 :: ns max requested
Capture length :: 100 × 1 = 100 :: ms, 100 cycles at 1kHz
```

Synthetic can compare model actual struct to independent calculation, not waveform. If measured actual high >cap, examine quantization and actual safety requirement, add margin; no claim. Add anomaly one cycle high too long even when mean okay. T29 oracle per-cycle tests. If logic analyzer rate insufficient, report missing. Need pad routing from T27–28 and polarity at load from schematic, not assumed normal. Document full evidence.

## 21. Test matrix and release rollback

P4 output only; full P4 later. Track model commit, source/DT fixture hashes, board revision, provider, service version, logs. T25 staging identity. Matrix fresh/stale/bad/reset, exact age/backward, restart, cap invalid, primary/double error, PM, owner conflict, wrong DT, measured mismatch. Distinguish host verified vs guest/HW pending. A/B known-good output policy A vs B; one variable, boot marker, same measurement. If B violates requirement or unknown output, stop and restore known-good via safe process, no flash in lab. If real safety gate missing, escalation not proceeding.

| Layer | Evidence | Not proved |
|---|---|---|
| Host model | State/cap/errors | Kernel/pin |
| Static DT | Cells/identity | Probe |
| Guest | Driver API if run | Voltage |
| Board | Scope/approved load | All untested faults |
| Release | Version and rollback | Safety certification |

Do not fake passes. Failed test preserve reproduction, then fix/rerun old and new. Journal actual commands, outputs, assumptions. Review config across all runtime stages. Service restart should return startup off until fresh valid, and must not assume previous PWM released. Multiple users may change state, so source owner mapping. Real release acceptance requires evidence gate beyond unit tests. Architecture testable means future sensor input can be mocked, not require board for policy regression.

## 22. Debug scenario: status remains NORMAL after producer dies

Hypothetical log last valid10ms, 1000ms output still20%. Hypothesis A update only triggered by sample; B periodic expiry delayed/no timer; C timebase mismatch ns/ms; D mode STALE but backend error; E trigger/service competition; F provider/pin retains old state. Inspect last input and update events, chosen mode, desired command, apply result. If no update after producer stops, scheduler design bug. If age wrong units, arithmetic. If stale request failed, backend owner. If ack5% but measured20%, trigger/provider/route and capture. No random delays/force writes.

Model reproduces calling update at510 no sample. If fails, unit regression catches. If passes but integration stops invoking, not FSM error. Repair periodic checks and explicit expiration. Inject double error ensure UNKNOWN and not healthy. Compare actual runtime in approved environment, release identity. Don't call hypothetical observations real. Write RCA: expected, actual, hypotheses, decisive test, cause, fix, regression and limits. Do not measure only LED visual; compare policy logs with actual waveform timing. If timer event scheduled but worker blocked, analyze queue latency and context. A nonblocking producer cannot guarantee timely consumer update if worker starved.

## 23. Engineering Mindset – Tư duy kỹ sư

Independent: state table, predict boundary and recovery, read source v6.12, run model, inject faults before hints. Guided: policy→desired→backend→fallback→physical, progressive hints. AI-assisted: prompt “review this P4 FSM for monotonic time, latch, cap, failure and acknowledgement; provide counterexamples and tests; source Linux v6.12; no invented waveform.” Challenge claim “disable safe, sysfs success confirms waveform, latch clears on next valid.” Review source and negative tests. No internal company data. Senior tradeoffs stock vs custom, fixed frequency reduces intermediate risk, latch explicit reset burden vs reliability, polling latency/power, cap margin, measurement uncertainty. Missing evidence can block release.

Ask why mechanism exists: keep policy independent provider, enable verification before hardware. What assumptions? same time domain, one owner, mock applies coherent state, cap only request. What could go wrong? input stops, wrong clock, errors, partial update, competing trigger, retention. How debug without AI? state table, expected log, controlled vector, source and actual measurement. What would change on board? provider rounding, polarity, power, external circuit. Review generated code against independent tests.

## 24. Independent challenge: fault handling with new policy

Copy model add retry budget or DEGRADED state for intermittent input. Preserve old tests; define new priority, cap, acknowledgement, until explicit reset, restart behavior. Add negative primary fail, double fail, reset missing valid, backward, stale boundary. Provide three synthetic records and arithmetic; 0% level-only. Compare naive “last state forever” vs periodic expiry robust. Explain stock pwm-leds adequate, no custom raw char driver. Plan approved board test but optional, mark physical missing. Avoid writing unknown device commands. Test fallback not busy loop, preserves initial errno. Record call counts. If near cap and rounding, design margin. If restart retains hardware, initial off action and verification. Document design decision and constraints.

Additional challenge: desired vs acknowledged distinction. Extend backend struct with sequence and last accepted; test detection of stale acknowledgement if asynchronous. This is hypothetical, no actual kernel sysfs guarantee. A good design stores generation ID rather than interpreting old ack as current. Do not overcomplicate stock LED indicator if no async reporting requirement, but state tradeoff. Test if event reordered timestamps, latch fault per model; production maybe reorder buffered events, document.

## 25. Interview and review

Explain policy/mechanism separation, stale timer vs event-only, monotonic vs boottime, cap and integer math, fault latch/reset, preserve primary errno, unknown both fail, disabled not safe, stock pwm-leds lifecycle and context, singular owner/trigger conflict, DT period reference vs waveform, test levels. Answer with examples and draw state transitions. If asked verify without board, model/static/CSV and missing actual, not invent. With board, schematic, owner, pad safe, load, scope. Explain what tests prove and not. Review one code path from good sample to backend result including error path. If can't derive why age=500 stale, revisit table. If can't explain error fallback, step through update at520/522.

A senior interview follow-up: if fallback writes zero but error returned, why not clear latch? Error indicates underlying malfunction; next fresh valid alone doesn't repair dependency or prove output. Requirement explicit operator/reset and valid sample, no guessing. If requirement different, write new transition and tests. No universal rule, important define and verify. Production design may include watchdog/hardware gate not implemented by LED indicator.

## 26. Tổng kết and next chapter

P4 output policy STARTUP/NORMAL/STALE/FAULT, fixed bounded request, mock, expiry/latched fault/error fallback, stock pwm-leds DT fixture, measurement and release plan. T27–28 route lifecycle, T29 PWM math, T30 integration. Host tests not hardware. P4 continues T31–36 sensor/bus/boot, no complete project yet. Six sessions: requirement/truth table, exact stock driver source, policy math, model negatives, static DT and measurement, challenge/interview/quiz/flashcards. Store actual outputs and limitations. Linux host/VM for C, browser terminal simulator not actual. No AI API needed. Next T31 Boot ROM tới U-Boot, boot source/DRAM, image identity, serial log and recovery. Output must behave from boot/reset, state safety relevant. Retain all stable user progress.

Final check: can you explain every transition and unit, independently predict output, identify current owner, read actual driver and distinguish success from measured? If yes, you have a reusable testable design pattern rather than memorized PWM commands. If no, repeat negative tests and derive error semantics. Don't move toward hardware until provider and board evidence are available.
