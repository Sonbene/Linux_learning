## 01 · From binary output to pulse-width modulation

PWM repeatedly switches an output between active and inactive phases, allowing control of average energy or information through timing. Hardware PWM uses a clocked counter rather than scheduling an application for every edge. Define the timing and electrical requirements first; a working software request alone does not establish the waveform.

## 02 · Period, active time, frequency and units

Period is the complete cycle, duty_cycle in Linux is the active time in nanoseconds, not a percentage. Frequency is reciprocal period in seconds. Duty ratio is active time divided by period; validate that both units and bounds are correct. At 1 kHz and 50 percent, the nominal active interval is 500 microseconds.

```formula
One-kilohertz period :: T_ns = frac(1000000000;1000) = 1000000 :: 1 ms
Ten percent :: t_on = 1000000 × 0.10 = 100000 :: active time in ns
Fifty percent :: t_on = 1000000 × 0.50 = 500000 :: active time in ns
Ninety percent :: t_on = 1000000 × 0.90 = 900000 :: active time in ns
```

## 03 · Polarity and waveform

With normal polarity the active interval generally corresponds to high; inversed polarity represents activity as low under the PWM contract. The temporal duty ratio remains the same. External circuitry may invert again, so document the physical measurement reference and active level. Do not assume the word enabled tells whether an LED is illuminated.

| Polarity | Active level | Active duty | High-time fraction |
| --- | --- | --- | --- |
| Normal | High | 20% | 20% |
| Inversed | Low | 20% | 80% |
| Normal zero | Never active | 0% | 0% if correctly enabled |
| Inversed zero | Never active | 0% | 100% if correctly enabled |

## 04 · PWM, average power and perceived intensity

For an ideal unloaded square wave switching between zero and 3.3 V, the mean voltage scales with high fraction. This does not say every load behaves like a DC source at that voltage; current, filtering, switching losses and LED perception are nonlinear. Use suitable circuits and calibrated measurements for actual brightness or power.

```formula
Ideal mean voltage :: V_avg = 3.3 × 0.20 = 0.66 :: high 3.3 V, low zero
Active interval :: d = D × T :: ratio between zero and one
Bound :: 0 ≤ d ≤ T :: positive period
```

## 05 · Clock, prescaler, counter and comparator

A clock source and divider establish tick duration. A counter repeats over a period count and a comparator or equivalent logic determines active width, with hardware-specific counting conventions. Pinctrl routes the signal to a pad and the board drives the load. Verify timer mode, register encoding and clock rate in the provider documentation.

```flow
Clock | oscillator/PLL, rate and gate
Prescaler | divide clock
Counter | repeat or wrap
Comparator | active interval
Pinctrl | route signal
Board and instrument | load and measurement
```

## 06 · Compute ticks and counter capacity

The example 24 MHz input has a nominal 41.667 ns tick before prescaling. A 1 ms period needs 24000 ticks, and a 50 percent active interval needs 12000. A 10 ms period at divisor four requires 60000 ticks, fitting the illustrative 16-bit limit. Real hardware may use N-1 or center-aligned counting.

```formula
Tick duration :: frac(1000000000;24000000) ≈ 41.667 :: divisor one
One-ms count :: 1000000 × 0.024 = 24000 :: period ticks
Half duty :: 24000 × 0.50 = 12000 :: active ticks
Ten-ms with divisor four :: frac(240000;4) = 60000 :: within 65535 limit
```

## 07 · Quantization and timing error

Requested nanoseconds generally do not align exactly to hardware ticks. The synthetic model rounds to nearest for period and active time independently, then checks constraints. For 1001 ns and 333 ns at 24 MHz, 24 and 8 ticks represent approximately 1000 and 333.333 ns. Document error, rounding policy and provider-specific behavior.

```formula
Period count :: round(1001 × 0.024) = 24 :: nearest model
Duty count :: round(333 × 0.024) = 8 :: nearest model
Actual period :: frac(24;24000000) × 1000000000 = 1000 :: ns
Actual active time :: frac(8;24000000) × 1000000000 ≈ 333.333 :: ns
Period error :: 1000 − 1001 = −1 :: ns
```

## 08 · Safe integer conversion

Use explicit wide unsigned types and proven bounds before multiplication; reject invalid period, frequency, duty and clock instead of allowing overflow. Basis points represent ratio using integers from 0 to 10000. Calculate quotient and remainder safely for rounding. The example bounds are part of this model's contract, not universal PWM limits.

```formula
Product bound :: pow(10;9) × 200000000 = 200000000000000000 :: fits unsigned 64-bit
Basis points :: 10000 = 100% :: integer ratio
Example 33 percent :: frac(1000000 × 3300;10000) = 330000 :: active time ns
```

## 09 · PWM subsystem and ownership

The consumer requests a PWM channel through firmware mapping or supported lookup. The PWM core tracks ownership and accepted request state, then invokes the provider's operation to program hardware. A PWM chip/channel is not a GPIO line number. Avoid competing sysfs and kernel consumers; the route and circuit are independently configured.

```flow
Consumer | request mapped channel
Core | resolve ownership and state
Provider | apply and configure clocks/counters
Hardware | generate signal
Pinctrl | route pad
Board | load and measurement
```

## 10 · Device Tree specifiers and provider cells

A PWM property references a provider phandle followed by provider-defined arguments, commonly channel, period and flags. Read #pwm-cells and the binding rather than applying a universal layout. Period and polarity may seed consumer arguments. DT can express intent but cannot guarantee that quantization, clock or pad matches the request.

```dts
/* Conceptual consumer, not a board-specific binding. */
consumer {
    pwms = <&pwm0 1 1000000 0>;
    pwm-names = "status";
};
```

## 11 · Linux 6.12 pwm_state API

Obtain the correct PWM handle with error checks, initialize state using the documented helper and set period, duty_cycle, polarity and enabled coherently. pwm_apply_might_sleep handles providers that may sleep; atomic operation requires supported capability. Check status and avoid assuming cached pwm_get_state is actual hardware readback.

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

## 12 · Read pwm/core.c in v6.12

Follow __pwm_apply validation, handling of an uninitialized or identical state, provider apply and return status. Successful application caches the accepted request. An unchanged state may be a no-op. Actual provider rounding and waveform are separate; debug config may add checks but is not a general physical measurement.

```flow
Validate | period and duty
Compare | identical cache may no-op
Provider | convert and program
Return | status
Cache | last accepted request
Observe | actual waveform separately
```

## 13 · Sysfs attributes and coherent updates

PWM sysfs, when configured, exposes chip export and per-channel period, duty_cycle, polarity and enable. Each attribute changes state separately and can fail during an intermediate invalid combination. For example reducing period below old duty is invalid; reason about safe transition order. Use only an unowned authorized lab channel and prefer a coherent kernel API where appropriate.

| Step | Period ns | Duty ns | Verdict |
| --- | --- | --- | --- |
| Old | 1000000 | 800000 | Valid |
| Period first | 500000 | 800000 | Invalid |
| Duty first | 1000000 | 250000 | Valid intermediate |
| Target | 500000 | 250000 | Valid |

## 14 · Enabled zero, disabled and electrical safety

A disabled PWM's electrical output is not generally specified. The kernel documentation recommends an enabled state with zero duty when an inactive signal is required, subject to provider capability and circuit verification. Full duty and zero duty may produce no edges. Power loss, reset and polarity can still affect the pad; neither setting alone is a system safety guarantee.

| Request | Model | Caveat |
| --- | --- | --- |
| enabled, d=0 | Inactive | Verify provider and load |
| enabled, d=T | Active | Special boundary |
| disabled | Unspecified | Not automatically safe |
| d>T | Invalid | Do not apply |

## 15 · Measurement instruments and their limits

An oscilloscope observes voltage versus time; bandwidth and probing affect edge observations. A logic analyzer samples thresholded digital levels and may miss short pulses or overshoot. Match sample rate, capture length and timebase accuracy to expected waveform. Only measure a documented safe node; log threshold, polarity and instrument settings.

```formula
Sampling interval :: frac(1;1000000) = 0.000001 :: one microsecond
Capture length :: 100 × 1 = 100 :: 100 ms
Nominal count :: 100000 × 1 = 100000 :: one sample per microsecond
```

## 16 · Calculate frequency, duty and jitter

For normal polarity use rising-to-next-rising as period and rising-to-falling as high interval. A complete 100-cycle capture needs 101 rising and 100 falling edges, strictly ordered. Reject missing or invalid transitions instead of averaging incomplete cycles. Compute duty percent per period and peak-to-peak period variation; report units and tolerance.

```formula
Period :: T_i = r_next − r_i :: rising-to-rising interval ns
High time :: H_i = f_i − r_i :: normal polarity ns
Duty :: frac(H_i;T_i) × 100 :: percent
Peak-to-peak jitter :: T_max − T_min :: ns
```

## 17 · Complete C model for counter planning

The host model bounds clock and nanoseconds, converts frequency and ratio, then chooses the first supported divisor fitting positive period and duty ticks within the synthetic counter cap. It uses safe nearest rounding and rejects unrepresentable requests. Read the test cases for tiny periods, invalid ratios and cap overflow.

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

## 18 · Walk through deterministic test vectors

Predict 24000 ticks at 1 kHz with duty 2400, 12000 and 21600 for ten, fifty and ninety percent. The fixture's 10 ms case needs divisor four; a one-nanosecond period rounds to zero, and an oversized count is rejected. Check boundaries at zero and full duty. Compare actual output with hand calculations.

```bash
cd labs/t29
make check
```

## 19 · Python capture analysis implementation

The synthetic generator creates alternating rising and falling edges with controlled high-time variation. The observer validates sequence, timestamp ordering and complete cycles before computing timing metrics. The auditor checks every interval against expected tolerance instead of relying on an average that can hide outliers. This is a deterministic fixture, not instrument data.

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

## 20 · Lab: audit capture and deliberately wrong duty

Generate a known-good synthetic capture, verify the expected target, then make an isolated wrong-duty fixture with unchanged period. Predict rejection and observe the actual exit code. Also test truncation and nonmonotonic timestamps. Document source as synthetic; if using future hardware capture, preserve instrument calibration, polarity, acquisition settings and raw data.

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

## 21 · Debug: requested 1 kHz, observed 800 Hz

A cached 1 ms request and measured 1.25 ms period imply a timing mismatch. At 24000 ticks, a hypothetical effective clock is 19.2 MHz. Investigate clock tree, divider, count mode, channel routing and instrument timebase rather than adjusting duty blindly. Compare provider configuration and independently measured period before changing one variable.

```formula
Measured period :: frac(1000000000;800) = 1250000 :: ns
Hypothetical clock :: frac(24000;0.00125) = 19200000 :: Hz for unchanged count
Period error :: 1250000 − 1000000 = 250000 :: ns
```

## 22 · Misconceptions and AI code review

A duty value of 50 means 50 ns, not 50 percent. Cached state is not a scope trace, disabled is not necessarily low and GPIO offset is not PWM channel. Review generated code for unit errors, overflow, polarity, unsupported prescalers and unsafe intermediate updates; verify each through known vectors and provider documentation.

| False claim | Why false | Check |
| --- | --- | --- |
| duty_cycle 50 means 50% | Unit ns | Calculation |
| pwm_get_state is a scope | Cached request | Capture |
| Disable always low | Unspecified | Provider/circuit |
| GPIO offset equals channel | Different namespace | DT |
| Apply is glitch-free | Multiple provider steps | TRM |
| Mean proves worst case | Outliers | Per-cycle oracle |

## 23 · Engineering mindset

Independent: calculate five vectors, choose bounds and rounding and design a measurement plan before running. Guided: follow units, ticks, capacity and invalid-state handling. AI-assisted: ask for counterexamples involving rounding to zero, overflow and missing capture edges, then verify with tests and exact target APIs. Separate requested, accepted and measured state.

## 24 · Independent rounding and outlier challenge

Implement floor rounding in a copy of the C model, compare errors with nearest rounding for fractional ticks on either side of one half, and test zero and maximum duty. Add capture fixtures with single outliers and equal averages but unequal per-cycle bounds. Explain which rounding policy fits each engineering requirement.

## 25 · Technical interview

Contrast hardware PWM with software GPIO toggling and scheduler jitter. Explain period/duty units, polarity, prescaler and quantization. Why might an enabled zero-duty output differ from disabled? What does pwm_get_state report? Describe the independent evidence needed to prove a target frequency and worst-case duty tolerance on real hardware.

## 26 · Summary and P4 bridge

T29 provides the mathematical and API foundation for bounded PWM output: period, polarity, clock and tick arithmetic, ownership, measurement and uncertainty. The models prove arithmetic and a synthetic capture oracle, not Linux hardware behavior. Read Linux PWM and binding docs plus provider datasheet. T30 integrates the output into a fault-aware application policy.
