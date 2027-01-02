## 01 · Integrate P4 as a monitoring service

T35 supplies validated temperature and observation time; T30 supplies a bounded PWM request. P4 combines them as explicit input, policy, output and evidence contracts rather than a loop that blindly reads a file and changes brightness. The model includes STARTUP, NORMAL, HOT, STALE and latched FAULT with independent thresholds.

## 02 · Map the end-to-end architecture

Trace sensor and hwmon identity into a sample adapter, then freshness, hysteresis and fault state into the desired duty, backend acknowledgement and observed output. Keep mode and actual physical state separate, especially after an output error. Service readiness, configuration and artifact identity bind the pipeline into a deployable system.

```flow
P4 architecture | Separate input, policy, output and evidence contracts.
Hysteresis | Two thresholds avoid chatter.
Freshness and sample interval | Detect missing new samples by time.
Fault latch | Persist fault until explicit valid recovery.
Output mapping | Map logical mode to bounded duty.
Service lifecycle | Init manages ordered startup and shutdown.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| P4 architecture | Separate input, policy, output and evidence contracts. | Draw ownership and separate host model from guest adapter. |
| Hysteresis | Two thresholds avoid chatter. | Test exact boundaries and previous state. |
| Freshness and sample interval | Detect missing new samples by time. | Check inclusive expiry and timestamp source. |
| Fault latch | Persist fault until explicit valid recovery. | Test sequence and preserved errors; verify physical output separately. |
| Output mapping | Map logical mode to bounded duty. | Check period, cap, backend result and physical observation separately. |
| Service lifecycle | Init manages ordered startup and shutdown. | Inspect readiness, dependencies, quiescence and logs. |
| Soak and restart | Acceptance includes duration and independent runs. | Distinguish synthetic state reset from actual restart and soak. |
| Release gate | Link requirements to evidence and rollback. | Review acceptance matrix, boot identity and measured behavior. |

## 03 · Separate application contracts

The adapter returns a validated temperature in millidegrees Celsius with monotonic timestamp. The policy only consumes this abstract sample and time; the output backend applies a fixed period and cap under T30's rules. Observability should record sequence, time, mode, desired request and result. This makes tests independent of a particular GPIO/PWM path.

## 04 · Hysteresis reduces threshold chatter

When not hot, enter HOT at 60000 m°C or above; when hot, exit at 55000 m°C or below. Values between retain prior hot state. This hysteresis avoids repeated switching for small fluctuations around one threshold. It is amplitude-dependent memory, unlike debounce based on duration. Verify equality at both boundaries and define units.

## 05 · Freshness and sample interval

An input producer may disappear without sending an error. Evaluate age independently of arrival, using a compatible monotonic clock; age 500 ms or more means STALE unless fault has higher priority. Sampling interval, bus latency and scheduling delay must fit freshness budget. Do not retain NORMAL indefinitely because no event triggered the loop.

## 06 · Fault latching and explicit recovery

An invalid event or backwards time latches FAULT. Subsequent valid input alone does not clear it; explicit reset on a valid event is necessary. Fault precedence must dominate ordinary stale/hot evaluation. Keep evidence for primary error and recovery rather than hiding the fault when a later function succeeds. Design restart behavior deliberately.

## 07 · Output mapping and bounded requests

The teaching mapping is STARTUP zero, NORMAL 20%, HOT 60%, STALE 5%, FAULT zero with 1 ms fixed period and 60% cap. The physical inactive or illuminated state depends on polarity and provider. Use a single appropriate backend; software zero duty is not a safety guarantee. Handle backend return and fallback independently of policy.

## 08 · Service startup and shutdown

The init system starts a service with required dependencies, validated configuration and sensor/output discovery. Initialize STARTUP state before accepting input; poll or use bounded event/timer mechanisms and retain errors. During shutdown stop producers and release backend in documented order. A process existing or a service starting does not prove its initialization or output acceptance.

## 09 · Soak and restart evidence

Test intended fresh, stale, hot, reset and invalid cases, then three independent restarts and a 30-minute soak on an authorized guest or hardware when available. Host synthetic cycles execute quickly and do not represent real elapsed time or power cycles. Record actual timestamps, build identity, loss and resource trends rather than extrapolating a successful loop.

## 10 · Release gate and rollback

Link requirements to versioned thresholds, sampling budget, sensor identity, output mapping and failure behavior. Preserve coherent release artifacts from T25 and service dependencies from T32. Acceptance needs independent host, guest and hardware evidence where applicable, plus a known-good recovery plan. Do not claim board readiness from the fixture alone.

## 11 · Quantitative mode and timing examples

Calculate age from nondecreasing monotonic samples, use inclusive temperature and expiry boundaries, and convert duty ratio to nanoseconds under the fixed period. At 60 percent of 1 ms the active interval is 600000 ns. Check the cap for each mode and preserve state across values inside the hysteresis band.

```formula
Hysteresis band :: 60000 − 55000 = 5000 :: millidegrees, five Celsius degrees
Stale age :: 504 − 4 = 500 :: ms
```

```formula
HOT duty :: 1000000 × 0.60 = 600000 :: requested ns
NORMAL duty :: 1000000 × 0.20 = 200000 :: requested ns
```

## 12 · Scenario matrix and oracle

Use separate synthetic cases for startup, threshold crossings, hysteresis memory, stale time, fault persistence and output cap. Compare expected mode and requested duty, not just one result. A restart model checks reinitialized variables and invariants but is not an actual service restart, cold boot or long-duration soak.

| Condition | Expected result | False claim to challenge |
| --- | --- | --- |
| Startup without sample | STARTUP, duty zero | Default NORMAL. |
| Sample 59000 then 60000 | NORMAL then HOT | 60000 remains NORMAL. |
| HOT at 57000 | Remain HOT | Exit below 60000. |
| HOT at 55000 | NORMAL | Must be below 55000. |
| Last valid t4, now 504 | STALE | Replace timestamp to reset age. |
| Invalid event then fresh | FAULT until valid explicit reset | Fresh sample auto-clears latch. |
| HOT 60%, period 1 ms | Request 600000 ns | Safe waveform already measured. |
| Three model restarts pass | Deterministic FSM only | P4 production board ready. |

## 13 · Case: startup without valid input

Before receiving a valid sample, STARTUP is not NORMAL and requests zero duty. The absence of a fault flag does not establish healthy operation. Verify initialization of have, timestamp and hot flag, then test a first valid sample separately. Output request acknowledgement remains another contract under T30.

## 14 · Case: 59000 then 60000 m°C

With the previous mode not hot, 59000 m°C is below the entry threshold and remains NORMAL. At exactly 60000, enter HOT. The equality test is important: a strict greater-than comparison would delay the transition. Verify both expected modes and the associated 20 and 60 percent requests.

## 15 · Case: HOT at 57000 m°C

A system already hot remains HOT when temperature falls to 57000 because it is above the 55000 exit threshold. The same temperature from a non-hot state is NORMAL. This demonstrates state-dependent hysteresis rather than one threshold comparison. Test both histories with identical current temperature to catch a stateless implementation.

## 16 · Case: HOT at 55000 m°C

At exactly 55000 the hot state exits and becomes NORMAL if valid and fresh. The inclusive exit threshold differs from entry by five degrees. Verify 55001 stays hot and 55000 exits, using the same timestamps and input validity. Hysteresis does not override fault or stale precedence.

## 17 · Case: last valid time 4, now 504 ms

The age is 500 ms; the stale threshold is inclusive. The policy reports STALE and requests five percent duty unless a latched fault takes precedence. Independent timer evaluation is essential when no new samples arrive. Test 503 and 504 with the same last valid timestamp and no synthetic new data.

## 18 · Case: invalid event then fresh input

Invalid input latches FAULT and requests zero duty. A later valid event can update information under the model but does not silently release the fault. Only the specified explicit reset with a valid sample clears it. Preserve fault precedence and verify bad reset, good reset and backwards timestamp cases.

## 19 · Case: HOT duty 60% in a 1 ms period

The requested active interval is 600000 ns out of 1000000, exactly the cap. This is a coherent desired value, not measured light output. Check that every other mode maps below or equal to this cap and that T30 backend errors can still mark output uncertain. Use waveform evidence if physical validation is authorized.

## 20 · Case: three synthetic restarts pass

Resetting a C structure three times verifies initialization and deterministic scenarios. It does not restart an actual daemon, power-cycle a board, persist data or exercise hardware callbacks. Document HOST tier and plan separate guest service restarts, recovery and soak. Avoid labeling the entire P4 release production ready.

## 21 · Complete C integration model

The supplied C program includes sample validity, timestamp, hysteresis state, fault latch and duty table, with fixed vectors and independent assertions. Read each input transition and precedence before running. It does not access actual sensor/PWM, systemd or GPIO. Use the lab Makefile and retain actual result; backend fault integration follows T30.

```c
/* P4 policy; simulator only. Time in ms, temperature in millidegree C. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

enum mode { STARTUP, NORMAL, HOT, STALE, FAULT };
struct state { bool have, hot, latched; uint64_t when; };
static enum mode update(struct state *s, uint64_t now, bool event,
                        bool valid, int temp, bool reset)
{
    if (event) {
        if (!valid || (s->have && now < s->when)) s->latched=true;
        else {
            s->have=true; s->when=now;
            if (temp >= 60000) s->hot=true;
            else if (temp <= 55000) s->hot=false;
            if (reset) s->latched=false;
        }
    }
    if (s->latched) return FAULT;
    if (!s->have) return STARTUP;
    if (now < s->when) { s->latched=true; return FAULT; }
    if (now-s->when >= 500) return STALE;
    return s->hot ? HOT : NORMAL;
}
static unsigned duty(enum mode m)
{
    static const unsigned vals[]={0,20,60,5,0};
    return vals[m];
}
int main(void)
{
    for (int i=0;i<3;++i) {
        struct state s={0};
        assert(update(&s,0,false,false,0,false)==STARTUP);
        assert(update(&s,1,true,true,59000,false)==NORMAL);
        assert(update(&s,2,true,true,60000,false)==HOT);
        assert(update(&s,3,true,true,57000,false)==HOT);
        assert(update(&s,4,true,true,55000,false)==NORMAL);
        assert(update(&s,504,false,false,0,false)==STALE);
        assert(update(&s,505,true,false,0,false)==FAULT);
        assert(update(&s,506,true,true,50000,false)==FAULT);
        assert(update(&s,507,true,true,50000,true)==NORMAL);
        assert(duty(HOT)==60 && duty(FAULT)==0 && duty(STALE)==5);
    }
    puts("PASS: hysteresis, freshness, latch, explicit recovery, three restarts");
}
```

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
```

```bash
cd labs/t36
make check
```

## 22 · Walkthrough and negative tests

update records have, when and hot only for valid samples; invalid events and backwards time latch fault. Reset only acts on valid input. Mode priority is FAULT, STARTUP, STALE then HOT/NORMAL. The indexed duty table maps these modes. Examine boundary and restart assertions and extend tests without modifying existing expectations to accommodate bugs.

```flow
Contract | Separate input, policy, output and evidence contracts.
Implementation | Detect missing new samples by time.
State | Persist fault until explicit valid recovery.
Verification | Inspect readiness, dependencies, quiescence and logs.
Regression | Run an independent negative oracle in an isolated copy.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| Startup without sample | STARTUP, duty zero | Test zero state/no event. |
| Sample 59000 then 60000 | NORMAL then HOT | Trace exact inclusive entry. |
| HOT at 57000 | Remain HOT | Compare identical temp with different history. |
| HOT at 55000 | NORMAL | Assert exact exit. |

## 23 · Plan guest service and acceptance labs

Design the guest service around T35 input and T30 output adapters, and review the exact rootfs init system and dependencies. Record startup readiness after actual initialization. On an isolated authorized guest test temperature fixtures, stale, fault recovery, three restarts and timed soak with logs; otherwise keep the integration plan pending. Do not modify production services.

## 24 · Debug and root cause analysis

A host PASS for restarts is not P4 board qualification. If a service shows NORMAL after stale or bad input, trace the last valid sample, expiry invocation, fault latch, desired mode, backend result and physical observation. Establish which layer violates contract, change one element, restore known-good release and add a regression with exact timestamps.

```flow
Symptom | Three model restarts pass
Unsupported claim | P4 production board ready.
Contract | Deterministic FSM only
Discriminator | Separate deterministic reset from guest restart, cold cycle and timed soak.
Regression | In a copy set exit threshold to 60000; HOT at 57000 must fail. Auto-clearing latch must fail fault regression.
Evidence | Report host, guest and hardware limitations.
```

## 25 · Engineering mindset

Independent: construct ten oracle sequences with exact 499/500 ms, temperature thresholds, backwards time and invalid/reset events. Guided: follow input validation, policy priority, output apply and evidence. AI-assisted: review generated service for event-only expiry, implicit latch reset and hidden backend errors. Require source, model tests and distinct physical evidence.

## 26 · Interview and bridge to debugging

Explain adapter separation, hysteresis versus debounce, stale versus fault, priority, fixed cap, service dependencies, restart and acceptance. Describe why a host loop cannot establish 30-minute soak and how to connect a measured waveform to software mode. Consult hwmon, PWM, init and timing references. T37 begins kernel incident diagnosis.
