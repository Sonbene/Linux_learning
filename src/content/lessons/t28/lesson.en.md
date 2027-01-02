## 01 · A valid DTS does not guarantee wakeup behavior

A UART can work after probe yet lose RX after suspend and resume. Named pin states represent configurations requested over time; power and driver lifecycle determine when those states are selected and restored. T28 models transitions, conflicts and failure recovery, then audits synthetic observations independently of desired configuration.

## 02 · Named states and setting lists

A pinctrl handle resolves named states for its device. A state contains settings that may include mux and pin configuration across groups or providers. Applying a state involves several operations and can fail partway; it is not a universally atomic hardware transaction. Distinguish requested state, published software state and measured signal.

```flow
Live DT | named state and references
Handle | resolve states
State | multiple mux/conf settings
Core | ownership and provider calls
Hardware | operations may fail partway
Observation | logs, debugfs and signals
```

## 03 · Device core selection around binding

The Linux device core can bind pinctrl before probe, obtain default and optional init states, select init if present or default otherwise, then complete initialization with default if appropriate. Consult the exact target source and errors; a missing optional state may be acceptable. Runtime transitions require the PM or driver paths to select them.

```flow
Match | prepare bind
pinctrl_bind_pins | obtain handle and states
Initial | init if present otherwise default
Probe | resources and initialization
pinctrl_init_done | default if still init
Runtime | driver or PM selects states
```

## 04 · Lookup APIs and handle lifetime

pinctrl_get or its managed counterpart obtains a device-associated handle; pinctrl_lookup_state resolves a named state and returns an error pointer on failure. pinctrl_select_state applies it and returns status. Keep state references only while their handle is valid. Managed lifetime releases resources, not arbitrary asynchronous work or electrical state.

```c
/* Fragment inside a real driver's sleepable probe path, not a module. */
struct pinctrl *pins = devm_pinctrl_get(dev);
struct pinctrl_state *active;
int ret;
if (IS_ERR(pins))
    return dev_err_probe(dev, PTR_ERR(pins), "pinctrl unavailable\n");
active = pinctrl_lookup_state(pins, "active");
if (IS_ERR(active))
    return dev_err_probe(dev, PTR_ERR(active), "no active state\n");
ret = pinctrl_select_state(pins, active);
if (ret)
    return dev_err_probe(dev, ret, "cannot select active\n");
```

## 05 · Default, init, idle, sleep and custom states

default describes active operation, init may enable a special probe sequence, idle and sleep represent particular power-management requirements. Drivers can choose documented custom states. No state name by itself tells the PM core exactly when to switch it. Review the device and bus PM implementation and explain missing optional states explicitly.

| State | Potential caller | Design |
| --- | --- | --- |
| init | Core before probe | Safe route |
| default | Core/driver | Operation |
| idle | PM if used | Latency |
| sleep | PM if used | Wake/safety |
| recovery | Driver policy | Quiesce |

## 06 · Power management sequencing

Prevent new transfers, quiesce or drain existing activity, select the required safe pin state and manage clocks or rails in the hardware-defined order. Resume restores dependencies and active configuration before reopening traffic. Sequence depends on controller and board; a spinlock cannot protect sleepable calls. Review both runtime and system sleep paths.

```flow
Stop producers | gate new transfers
Drain | finish or abort pending requests
Safe state | policy-defined idle or sleep
Power | documented clock and rail order
Resume | restore active resources and state
Traffic | reopen after verification
```

## 07 · Ownership, strict mux and hogs

A provider can reserve mappings as hogs, and GPIO and mux claims may conflict depending on provider strictness and hardware sharing. Core tracks claims, but permitted overlap is provider-specific. Review full group membership, consumer and potential conflicts. A second owner's success cannot be assumed merely because two firmware nodes compile.

| Evidence | Demonstrates | Insufficient for |
| --- | --- | --- |
| gpioinfo USED | GPIO owner | Actual mux |
| pinmux-pins | Owner record | Voltage |
| DT hog | Intent | Runtime success |
| Driver symlink | Binding | Functional signal |

## 08 · State switching in Linux 6.12 source

Follow pinctrl_select_state into state commit: old mux claims may be dropped, new mux settings enabled and pinconf applied. On error the core attempts appropriate cleanup and restoration, but arbitrary hardware changes are not guaranteed reversible. Compare software bookkeeping with provider implementation and actual observation; never infer atomicity from one API call.

```flow
Old state | keep setting reference
Drop old mux claims | update software ownership
Enable new mux | claim group and set
Apply pinconf | electrical settings
Success | publish selected state
Failure | unwind, attempt restore and verify
```

## 09 · Partial failure at the second setting

Suppose a two-pad UART group needs both TX and RX, but RX is owned by a hog. A preflight model rejects the entire change before touching either pad. Real providers/core can fail mid-application. Test the policy separately and keep an UNKNOWN state when restoration is not established; don't continue I/O based on a stale pointer.

```formula
Required pads :: N = 2 :: TX and RX
One pad claimed by hog :: valid_count = 1 :: incomplete group
Apply gate :: valid_count = N :: model requires every pad
```

## 10 · State machine for a hypothetical bus

Model INIT, DEFAULT, SLEEP and UNKNOWN with a transition gate requiring quiesced traffic and compatible claims. Apply target settings only after validation, track failure and attempt bounded restore. On failure to restore, enter UNKNOWN and block traffic until recovery. This is an application policy model, not a drop-in implementation of Linux pinctrl.

| Transition | Precondition | Result |
| --- | --- | --- |
| INIT → DEFAULT | Quiesced | UART pair |
| DEFAULT → SLEEP | Drain | GPIO profile |
| SLEEP → DEFAULT | Resources ready | Restore |
| HOG conflict | Other owner | EBUSY unchanged |
| Partial failure and failed restore | Fault | UNKNOWN |

## 11 · Snapshot time and consistency

A snapshot before and after a transition establishes those observations at specific times, not everything in between. Record release, device, state request, timestamp and ownership; gather related entries together as closely as practical. A transient glitch may occur between snapshots, requiring instrumentation or trace data. Avoid claiming atomicity from two successful samples.

```formula
Before :: t0 < t1 :: observation before transition
After :: t2 > t1 :: observation after transition
Observation interval :: t2 − t0 :: cannot prove every intermediate instant
```

## 12 · Live OF tree and driver links

Where enabled, /sys/firmware/devicetree/base exposes live binary properties; pinctrl-names is a stringlist. Platform device links to driver and of_node identify binding and firmware instance. Compare the exact device path and actual state references with expected release identity. A bound driver does not prove a particular pad electrical setting.

```bash
uname -r
ls /sys/bus/platform/devices
# Set DEV only after identifying an approved device on a disposable guest.
if test -n "${DEV:-}" && test -d "$DEV"; then
    readlink -f "$DEV/driver" || true
    readlink -f "$DEV/of_node" || true
    if test -r "$DEV/of_node/pinctrl-names"; then
        tr '\000' '\n' < "$DEV/of_node/pinctrl-names"
    fi
fi
```

## 13 · Pinctrl debugfs and limits

Read controller-specific pinmux-pins, pinconf, groups, functions and gpio-ranges plus handles/maps if available. Debugfs depends on configuration, permissions and provider support and is not a stable userspace ABI. Its software ownership view is helpful but not a voltage measurement. Capture actual file contents around transitions and correlate by device.

```bash
root=/sys/kernel/debug/pinctrl
if test -d "$root"; then
    ls "$root"
    find "$root" -name pinmux-pins -print
    find "$root" -name pinconf-pins -print
else
    echo 'pinctrl debugfs unavailable; record limitation'
fi
```

## 14 · Read pinctrl-single source

In Linux 6.12 inspect drivers/pinctrl/pinctrl-single.c for register width, function mask, DT cells, groups and set_mux implementation. Register layouts and optional pinconf vary across supported hardware. Follow the provider-specific binding before interpreting offsets or cell count. Do not extrapolate this provider's encoding to every SoC.

## 15 · A safe runtime transition protocol

Serialize transitions with the I/O gate, quiesce work, select state and check errno, verify relevant observations, then reopen traffic only after success. On uncertainty use explicit recovery rather than blind retries. Examine lock ordering around PM APIs because a resume callback may acquire a lock already held by its caller.

```flow
Serialize | transition lock and I/O gate
Quiesce | stop and drain
Select | check errno
Verify | owner/config and relevant evidence
Success | reopen
Failure | unknown and recovery
```

## 16 · A/B comparison for default and sleep mismatch

Use known-good A and a separate B with one deliberately changed sleep configuration in an authorized fixture. Keep source, release and other conditions constant. Compare after probe, before suspend and after resume along with PM traces. If both fail, revise the hypothesis; if only B fails, investigate that changed state.

| Run | Variable | Evidence |
| --- | --- | --- |
| A | Known-good contract | Stable default/resume |
| B | One wrong mapping | Snapshot mismatch |
| B repaired | Restore source | Audit passes |

## 17 · Complete C lifecycle and rollback model

The supplied model represents two pads, FREE/HOG/BUS claims and named states. It verifies target validity, quiescence and complete ownership, snapshots prior values, applies sequentially and injects failures. Restoration either restores the snapshot or marks state unknown. Read assertions for conflict, partial failure, successful resume and failed rollback.

```c
// SPDX-License-Identifier: MIT
/* Model of ownership, state transitions and fallible rollback only. */
#include <assert.h>
#include <errno.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>

enum owner { FREE, HOG, BUS };
enum state { INIT, DEFAULT, SLEEP, UNKNOWN };
enum fn { GPIO, UART };

struct pad { enum owner owner; enum fn fn; bool pull_up; };
struct device { struct pad pad[2]; enum state state; bool quiesced; };
struct want { enum fn fn; bool pull_up; };

static const struct want configs[][2] = {
    [INIT] = { {GPIO, true}, {GPIO, true} },
    [DEFAULT] = { {UART, false}, {UART, true} },
    [SLEEP] = { {GPIO, true}, {GPIO, true} }
};

/* Policy model: preflight all owners. Real kernel has different commit internals. */
static int select_state(struct device *d, enum state target,
                        int fail_at, bool fail_restore)
{
    struct pad old[2];
    enum state old_state = d->state;
    if (target < INIT || target > SLEEP || !d->quiesced)
        return -EINVAL;
    for (size_t i = 0; i < 2; ++i)
        if (d->pad[i].owner != FREE && d->pad[i].owner != BUS)
            return -EBUSY;

    memcpy(old, d->pad, sizeof old);
    for (size_t i = 0; i < 2; ++i) {
        if ((int)i == fail_at) {
            if (fail_restore) {
                d->state = UNKNOWN;
                return -EIO;
            }
            memcpy(d->pad, old, sizeof old);
            d->state = old_state;
            return -EIO;
        }
        d->pad[i].owner = BUS;
        d->pad[i].fn = configs[target][i].fn;
        d->pad[i].pull_up = configs[target][i].pull_up;
    }
    d->state = target;
    return 0;
}

static void test(void)
{
    struct device d = { .state = UNKNOWN, .quiesced = true };
    assert(select_state(&d, INIT, -1, false) == 0);
    assert(d.state == INIT && d.pad[0].fn == GPIO);
    assert(select_state(&d, DEFAULT, -1, false) == 0);
    assert(d.pad[0].fn == UART && d.pad[1].fn == UART);
    puts("init -> default: two UART pads");

    d.quiesced = false;
    assert(select_state(&d, SLEEP, -1, false) == -EINVAL);
    d.quiesced = true;
    assert(select_state(&d, SLEEP, 1, false) == -EIO);
    assert(d.state == DEFAULT && d.pad[0].fn == UART);
    puts("partial apply failure: model restored old state");

    assert(select_state(&d, SLEEP, -1, false) == 0);
    assert(d.pad[0].fn == GPIO && d.pad[0].pull_up);
    assert(select_state(&d, DEFAULT, -1, false) == 0);
    puts("sleep -> default: restored UART");

    d.pad[1].owner = HOG;
    assert(select_state(&d, SLEEP, -1, false) == -EBUSY);
    assert(d.pad[0].fn == UART && d.state == DEFAULT);
    d.pad[1].owner = BUS;
    assert(select_state(&d, SLEEP, 1, true) == -EIO);
    assert(d.state == UNKNOWN && d.pad[0].fn == GPIO &&
           d.pad[1].fn == UART);
    puts("failed rollback: UNKNOWN, do not resume I/O");

    assert(select_state(&d, DEFAULT, -1, false) == 0);
    assert(d.pad[0].fn == UART && d.pad[1].fn == UART);
    puts("PASS: lifecycle, quiesce, conflict, partial failure and recovery model");
}

int main(void)
{
    test();
    return 0;
}
```

## 18 · Walkthrough and failure cases

Predict INIT to DEFAULT applying both UART pads, a conflict rejecting without mutation, injected partial failure with successful restore, SLEEP to DEFAULT and failed restore entering UNKNOWN. Run the provided check and record actual stdout. Add an assertion preventing I/O for UNKNOWN; this model does not prove kernel provider rollback.

```bash
cd labs/t28
make check
```

## 19 · Python snapshot audit: expected versus observed

The auditor defines independent release and expected mapping for named states and TX/RX pads. Synthetic fixture generation represents observations, not hardware results. Validation requires recognized state, exact pad set and matching configuration and owner. It catches a wrong owner even when pad count and requested state look correct.

```python
#!/usr/bin/env python3
"""Audit synthetic snapshots. Not a parser for kernel debugfs text."""
import argparse
import json
from pathlib import Path

EXPECTED = {
    "init": ("gpio", "up"),
    "default": ("uart", "none"),
    "sleep": ("gpio", "up"),
}
PADS = {"TX", "RX"}


def check(snapshot):
    errors = []
    state = snapshot.get("requested_state")
    if state not in EXPECTED:
        return ["unknown state"]
    if snapshot.get("release") != "t28-fixture-a":
        errors.append("wrong release identity")
    if snapshot.get("live_state") != state:
        errors.append("live state differs")
    rows = snapshot.get("pads", [])
    if len(rows) != len(PADS) or {r.get("pad") for r in rows} != PADS:
        errors.append("missing or duplicated pad")
    mux, bias = EXPECTED[state]
    for row in rows:
        expected_bias = "up" if state == "default" and row.get("pad") == "RX" else bias
        if row.get("owners") != ["bus"]:
            errors.append(f"{row.get('pad')}: owner conflict")
        if (row.get("mux"), row.get("bias")) != (mux, expected_bias):
            errors.append(f"{row.get('pad')}: mux/bias mismatch")
    return errors


def fixture(state):
    return {"release": "t28-fixture-a",
            "requested_state": state, "live_state": state,
            "pads": [{"pad": p, "owners": ["bus"],
                      "mux": EXPECTED[state][0],
                      "bias": "up" if state == "default" and p == "RX"
                      else EXPECTED[state][1]}
                     for p in sorted(PADS)]}


def test():
    for state in EXPECTED:
        assert check(fixture(state)) == []
    bad = fixture("default")
    bad["pads"][0]["owners"].append("hog")
    bad["pads"][1]["mux"] = "gpio"
    assert len(check(bad)) == 2
    print("negative:", "; ".join(check(bad)))
    bad["pads"][0]["owners"] = ["bus"]
    bad["pads"][1]["mux"] = "uart"
    assert check(bad) == []
    bad["live_state"] = "sleep"
    assert check(bad) == ["live state differs"]
    bad["release"] = "t28-fixture-b"
    assert len(check(bad)) == 2
    print("PASS: synthetic snapshot identities, owner/mux mismatch and repair")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--test", action="store_true")
    parser.add_argument("--sample", choices=EXPECTED)
    parser.add_argument("--audit", type=Path)
    args = parser.parse_args()
    if args.test:
        test()
    elif args.sample:
        print(json.dumps(fixture(args.sample), indent=2))
    elif args.audit:
        errors = check(json.loads(args.audit.read_text()))
        print("; ".join(errors) if errors else "PASS: synthetic contract")
        raise SystemExit(bool(errors))
    else:
        parser.error("choose --test, --sample or --audit")
```

## 20 · CLI snapshot experiments

Generate clean synthetic snapshots, audit them and introduce a mismatch into a temporary copy. Predict nonzero status for ownership or state errors, then restore a known-good snapshot and revalidate. Add duplicate-pad and wrong-release cases; verify the oracle rejects both. Keep expected definitions independent of the snapshot being judged.

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 audit.py --test
clean:
	rm -f model
```

```bash
cd labs/t28
make check
work=$(mktemp -d)
python3 audit.py --sample default > "$work/before.json"
python3 audit.py --audit "$work/before.json"
cp "$work/before.json" "$work/wrong.json"
python3 - "$work/wrong.json" <<'PYTEST'
import json,sys
from pathlib import Path
f=Path(sys.argv[1])
d=json.loads(f.read_text())
d["pads"][0]["owners"].append("hog")
f.write_text(json.dumps(d))
PYTEST
python3 audit.py --audit "$work/wrong.json"
```

## 21 · Debug: RX disappears after resume

Hypotheses include missing DEFAULT selection, lost provider configuration despite cached state, an unpowered external level shifter and wrong input bias. Compare pre-sleep and post-resume ownership/configuration, PM callbacks, supply and safely measured signal. If TX works, that narrows but does not eliminate power or routing hypotheses. Restore known-good behavior before experiments.

## 22 · Runtime misconceptions

A sleep node does not automatically establish a PM path; a successful state selection does not prove electrical safety. devm does not quiesce traffic or restore external signals. A sequence of provider calls cannot generally be treated as one atomic write. Verify each by source review, negative tests and appropriate measurements.

| False claim | Why false | Check |
| --- | --- | --- |
| Sleep applies automatically | PM path needs call | Callbacks |
| Zero return proves voltage | Optional/cache | Measure |
| devm guarantees safe output | Only resource lifetime | Quiesce |
| Commit is atomic | Multiple operations | Failure tests |
| Hog is a process | Provider/firmware | Inventory |
| Local DTB is live | Different boot selection | Marker |

## 23 · Engineering mindset

Independent: draw the state graph, predict fail and rollback results and form two testable RX hypotheses. Guided: follow preflight, apply, restore and unknown gating. AI-assisted: review lock ordering, partial transitions, state handle lifetime and failure recovery; check exact version source and model tests instead of accepting a generic PM callback.

## 24 · Independent challenge: owners and recovery

Add a third pad or new named state to a copy of the model. Inject a conflict on the final pad and verify no mutation in preflight; then inject partial application and both successful and failed restore. Corrupt independent snapshot observations with wrong release, duplicate pad and owner. Document how UNKNOWN prevents new transfers.

## 25 · Technical interviews

Explain core init/default timing, optional states and handle lifetimes; describe why sleep isn't guaranteed to apply automatically. Contrast strict mux ownership with GPIO sharing under provider rules. Describe how to diagnose a successful software state change with broken electrical behavior and how to gate I/O if rollback fails.

## 26 · Summary and bridge to PWM

T27 explains static mapping; T28 covers changing states, ownership, quiescence, PM callbacks, partial errors and observation. Host models and synthetic audits verify policy, not an actual kernel transition. Consult Linux pin control and PM documentation. T29 uses PWM to connect a routed peripheral to quantitative timing requirements.
