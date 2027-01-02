## 01 · P4: make a PWM output trustworthy

A status indicator must communicate more than a brightness setting. It should distinguish fresh input, stale data, startup and faults, respect fixed output bounds and avoid falsely claiming success after a failed write. T30 develops a deterministic host policy and a stock PWM LED binding fixture as the output portion of P4.

## 02 · Requirements: define input and output

Specify what a valid sample means, how time is measured, what constitutes stale or invalid input and how explicit recovery works. The model uses a fixed 1 ms output period, bounded duty and a 500 ms freshness limit. Define acceptance in terms of state and request, not merely whether a function returned zero.

| Mode | Condition | Requested duty | Meaning |
| --- | --- | --- | --- |
| STARTUP | No valid sample | 0% | Not healthy yet |
| NORMAL | Valid and age less than 500 ms | 20% | Fresh |
| STALE | Age at least 500 ms | 5% | Expired |
| FAULT | Latched error | 0% | Stop normal indication |

## 03 · Separate policy from mechanism

The policy transforms valid samples, age and faults into a desired state. A backend applies that request through a mock or an appropriate Linux subsystem; provider, routing and circuit implement physical output. Keeping these layers separate permits deterministic tests and reuse of stock mechanisms. Model acknowledgement does not prove a waveform.

```flow
Producer | timestamped valid input
Policy | mode, freshness and latch
Output contract | fixed and bounded
Backend | mock or standard Linux interface
Provider | apply, ownership and routing
Evidence | acknowledgement separate from measurement
```

## 04 · FSM and fault priority

STARTUP represents no fresh sample, NORMAL valid recent input, STALE expired data and FAULT a latched invalid condition or backend failure. Validate time and samples before ordinary transitions. A fresh sample after FAULT alone is insufficient; recovery needs an explicit reset and valid conditions. Design precedence so a stale check cannot hide a fault.

| Event | Condition | Result |
| --- | --- | --- |
| First good | Not latched | NORMAL |
| No sample before expiry | Age less than 500 ms | NORMAL |
| Exact threshold | Age at least 500 ms | STALE |
| Bad sensor or backward time | Latched | FAULT |
| Good after fault | No reset | FAULT |
| Fresh good plus reset | Clear latch | NORMAL if apply succeeds |

## 05 · Timebase and independent expiration

Use a consistent monotonic timebase and validate nondecreasing observations before subtracting. The model considers age of 500 ms or greater stale: age 499 is fresh, 500 stale. A periodic timer or poll must invoke evaluation even without incoming samples. For systems that suspend, choose and document monotonic versus boottime semantics.

```formula
Fresh age :: 509 − 10 = 499 :: below threshold
Stale age :: 510 − 10 = 500 :: inclusive boundary
Invalid time :: now < last_now :: fault, avoid unsigned wrap
```

## 06 · Fixed period and bounded duty

Represent the ratio in basis points and convert against the fixed 1,000,000 ns period. NORMAL uses 20 percent, STALE five percent, cap sixty percent and startup/fault zero in the model. Check valid bounds before backend calls. A coherent request includes enabled state and polarity policy, not only a duty number.

```formula
Normal :: frac(1000000 × 2000;10000) = 200000 :: active time ns
Stale :: frac(1000000 × 500;10000) = 50000 :: active time ns
Cap :: frac(1000000 × 6000;10000) = 600000 :: maximum active time ns
Fault :: 0 :: enabled inactive request in model
```

## 07 · Calibration and perceived brightness

A stock PWM LED exposes logical brightness from zero to its actual max_brightness. A ratio can map to an integer brightness using deliberate rounding without exceeding the cap. Brightness steps and optical perception are not linear guarantees; component behavior and calibration matter. Verify the actual PWM ratio separately and retain the physical uncertainty.

```formula
Logical brightness :: frac(value;max) :: normalized ratio
Normal :: 100 × 0.20 = 20 :: max 100
Stale :: floor(255 × 0.05) = 12 :: max 255 with floor
```

## 08 · Stock driver versus custom policy mechanism

Prefer pwm-leds and LED class for a standard indicator unless a distinct requirement justifies a new driver. A userspace service or existing trigger can implement policy, while the kernel consumer manages PWM ownership and resource lifecycle. Do not mix direct PWM sysfs writes with an LED-class driver already owning the channel.

| Method | Strength | Trade-off |
| --- | --- | --- |
| pwm-leds + service | Standard brightness interface | Mapping and provider constraints |
| Custom kernel | Coherent desired state | More lifetime and testing |
| PWM sysfs | Isolated lab | Separate attributes and ownership |
| GPIO bitbang | Conceptual | Scheduler timing |

## 09 · Device Tree fixture for pwm-leds

The offline synthetic provider declares provider-specific cells, and the stock consumer references channel, period and flags with max brightness. Match the actual board's provider and LED bindings for real use. The synthetic provider has no driver and this fixture cannot boot a machine. Inspect final specifier and logical settings using dtc.

```flow
Provider | binding-specific PWM chip
Specifier | phandle, channel, period and flags
pwm-leds child | max brightness and default
LED class | name and ABI
Policy | state to brightness
```

## 10 · Read leds-pwm.c in Linux 6.12

Follow the stock driver's firmware parsing, PWM acquisition, LED registration and brightness callback. Examine how requested brightness maps to active interval and how polarity, initial state and PM interact. Review exact target implementation rather than assuming each LED driver treats disabled and zero duty identically. Use upstream interfaces to avoid unnecessary custom code.

## 11 · Kernel custom consumer API contract

If a custom consumer is justified, request its PWM via the managed device API, construct a complete validated pwm_state and use the correct sleepable or atomic apply operation. Propagate errors and ensure teardown quiesces producers. Maintain one channel owner and use the actual binding; never bypass a standard driver's ownership or modify real registers in this lab.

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

## 12 · Backend acknowledgements and uncertainty

The mock validates period, enabled flag and duty cap then injects controlled failures. On primary error the policy latches FAULT and attempts a zero-duty fallback; preserve the primary errno even after successful fallback. If both fail, mark output unknown. Real hardware can partially change before returning failure, so neither cached values nor intentions establish physical state.

```flow
Desired request | validate cap and mode
Apply | backend returns status
Success | acknowledge, measure separately
Failure | latch fault and request inactive
Fallback success | retain original error
Fallback failure | UNKNOWN
```

## 13 · Fail-safe is not a flag

Disabled PWM may retain state or become high impedance depending on provider. Enabled zero duty is a requested inactive behavior, not a universal electrical guarantee, particularly across power loss or reset. Define the actual safe state with circuit analysis and verification. A safety-critical system requires independent mitigations beyond a status LED policy.

| Event | Request | Evidence |
| --- | --- | --- |
| Startup | Inactive | Power-up verification |
| Stale | Low indication | Measure |
| Error | Fault plus fallback | Status and measurement |
| Crash | Driver/service dependent | Independent safety design |
| Suspend/remove | Quiesce and approved PM | Trace and scope |

## 14 · Mock versus real adapter

The deterministic backend counts applies, validates bounded requests and stores accepted states. It does not model clocks, pinmux, PM, contention or electrical output. A real adapter must confirm the target's identity, owner and capabilities, translate using actual max brightness if applicable, report errors and use independent observations. Label model results distinctly.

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

## 15 · Complete C policy source

Study the mode enum, timestamps, latch, backend state and apply failure counter. update evaluates time and validity, chooses state and desired request, then records successful acknowledgement or attempts fault fallback. Separate policy invariants from backend behavior; inspect tests for boundary, reset, monotonicity, cap and both failure paths before running the model.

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

## 16 · Walk the nominal path and stale boundary

Starting without data requests inactive. A valid sample at time 10 selects NORMAL. At 509 its age is 499 and still fresh; at 510 age reaches the inclusive threshold and selects STALE. A bad sample latches FAULT and later good input does not clear it without explicit reset. Hand-calculate each requested duty and expected mode.

```formula
Sample time :: last_sample = 10 :: ms
Fresh :: 509 − 10 = 499 :: NORMAL
Stale :: 510 − 10 = 500 :: STALE
Requested levels :: 200000 > 50000 > 0 :: normal, stale and fault
```

## 17 · Inject backend errors and fallback

With one injected failure the desired NORMAL apply fails, FAULT latches and the zero-duty fallback succeeds; return the original EIO. With two consecutive failures neither request can be acknowledged, so output_known is false. The mock retains its previously accepted state, but real hardware may differ. Test explicit valid reset and recovery as separate events.

| Case | Return | State |
| --- | --- | --- |
| Primary fails, fallback succeeds | EIO | FAULT, acknowledged zero |
| Both fail | EIO | FAULT, UNKNOWN |
| Later inactive succeeds | 0 | FAULT latched |
| Fresh valid plus reset | 0 if apply succeeds | NORMAL |

## 18 · Run and compare actual model output

The supplied host check should confirm NORMAL 200000 ns, STALE 50000 ns, zero-duty FAULT, inclusive expiry, latched recovery, backward-time detection and unknown output on double failure. Record stdout and exit status rather than copying predicted text. In a model copy change the inclusive age comparison and ensure the boundary test detects regression.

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

## 19 · Validate the offline DT fixture

The synthetic edu,t30-pwm-model has no real provider driver. The stock-shaped consumer references channel zero, period 1000000 ns and flags zero; max brightness is 100 with default off. Compile and inspect raw cells and consumer properties using the supplied checks. This establishes only static fixture encoding, not actual kernel binding or waveform.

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

## 20 · Waveform test and measurement matrix

For the model's fixed 1 kHz request, NORMAL active interval is 200 microseconds, STALE 50, startup/fault zero, and maximum request 600. T29's default 50-percent synthetic capture is not a P4 oracle. Generate independent expected traces for each mode; constant zero may have no edges and needs separate observation. Record capture settings and tolerance.

```formula
Normal ratio :: frac(200000;1000000) × 100 = 20 :: percent
Stale ratio :: frac(50000;1000000) × 100 = 5 :: percent
Cap :: 600000 :: maximum requested nanoseconds
Capture length :: 100 × 1 = 100 :: ms for 100 cycles at 1 kHz
```

## 21 · Test matrix and release rollback

Cover fresh, stale, invalid, exact age, backwards time, valid reset, restart, cap rejection, primary failure and double failure. Real integration additionally needs ownership, PM, hardware safe-state and measurement evidence. Tie source and DT hashes and service version to the T25 release set. Preserve a known-good configuration and recovery path.

| Layer | Evidence | Not proved |
| --- | --- | --- |
| Host model | State/cap/errors | Kernel/pin |
| Static DT | Cells/identity | Probe |
| Guest | API if executed | Voltage |
| Board | Scope/approved load | Untested faults |
| Release | Version and rollback | Safety certification |

## 22 · Debug: remains NORMAL after producer disappears

If the last sample was at 10 ms but output still indicates NORMAL at 1000 ms, investigate event-only evaluation, missing/delayed expiry, inconsistent ns/ms timebase, backend apply failure or competing trigger. Distinguish mode, desired request, acknowledgement and measured output in logs. A periodic expiry checkpoint separates timing policy from provider behavior.

## 23 · Engineering mindset

Independent: write the transition table and predict faults before running. Guided: trace policy, desired state, backend and fallback through physical evidence. AI-assisted: request a review of monotonic arithmetic, latched fault reset, cap, preserved errno and unknown output; test each counterexample. Do not accept claims of safe hardware solely from a mock result.

## 24 · Independent challenge: define a new fault policy

Extend a copy with a retry budget or DEGRADED state for intermittent input. Specify precedence, cap, recovery, acknowledgement and behavior on restart before modifying code. Preserve old tests and add primary/double failure, invalid reset, backward time and exact expiry cases. Explain why retrying forever or clearing a latch implicitly violates requirements.

## 25 · Interview and review

Explain mechanism-policy separation, timer-driven versus event-only expiry, monotonic and boottime clocks, bounded integer duty, fault latching, preserving primary errors and unknown output. Distinguish enabled zero from guaranteed safe output. Describe stock pwm-leds ownership and what evidence a reviewer needs beyond cached brightness or passing host tests.

## 26 · Summary and next chapter

T30 integrates T27–T29 routing, runtime pin states and timing into a fault-aware output policy with deterministic mock, bounded request, stale deadline, explicit recovery and evidence plan. Read Linux PWM and LED class documentation and stock sources. Host and offline DT checks cannot replace guest or physical tests. Continue integrating P4 inputs in later lessons.
