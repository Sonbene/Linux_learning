## 01 · From LED class to the silicon pad

A correct GPIO or peripheral request may produce no external signal if the pin is multiplexed to another function. Pinctrl connects internal controller signals to pads and configures electrical characteristics. This lesson uses a synthetic pad table to teach mapping, field validation and evidence; it never writes physical registers.

## 02 · Pads, signals and multiplexers

A peripheral generates or samples an internal signal. An I/O mux routes a supported alternate function to a physical pad; pad control regulates electrical attributes. The package ball and PCB net then connect to a load or external controller. Distinguish internal signal, pin controller identifier, package pin and GPIO line.

```flow
Peripheral | internal UART, PWM or GPIO signal
Mux | alternate function selection
Pad control | bias, drive, input and slew
Package | revision-specific ball
PCB net | routing and components
Load | permitted voltage domain
```

## 03 · Map schematic to Linux identifiers

Start from the connector and revision-specific net, follow components to the SoC package ball, then use the datasheet and TRM to find pad, function group and GPIO mapping. The Linux provider binding translates these into firmware cells and states. Record each namespace explicitly; similar numbers are not evidence of identity.

| Synthetic net | Pad | Offset | Functions | Decision |
| --- | --- | --- | --- | --- |
| CONSOLE_TX | P0 | 0x20 | GPIO, UART | Reserved |
| TEST_LED | P1 | 0x24 | GPIO, PWM | Model |
| AUX_IN | P2 | 0x28 | GPIO | Model |

## 04 · Alternate functions and mux fields

A pad may support UART TX, PWM or GPIO in different encodings. A mux field selects only supported alternatives; the actual register width and bit positions are silicon-specific. The fixture uses three mux bits and additional pinconf fields. Memorize the masking principle, not the teaching values; validate against the real register definition.

```formula
Mux mask :: pow(2;3) − 1 = 7 :: three low bits
Bias mask :: 3 × pow(2;3) = 24 :: bits three and four
Configuration mask :: 7 + 24 + 32 + 192 = 255 :: fixture bits zero through seven
```

## 05 · Base, offset and double addition

A register offset is relative to a mapped block; an absolute register address already includes its base. Add the base once and ensure alignment, width and resource bounds. In the model 0x1000 plus 0x24 gives 0x1024. Do not treat a pin number as an offset or use this example on real MMIO.

```formula
Correct address :: 4096 + 36 = 4132 :: base 0x1000 plus offset 0x24
Incorrect :: 4096 + 4132 = 8228 :: base added twice
Alignment :: 36 mod 4 = 0 :: hypothetical 32-bit register
```

## 06 · Bias and floating inputs

An unbiased input can float and sample noisy transitions when no driver determines its level. Pull-up and pull-down provide weak defined bias, subject to electrical design. An external driver, resistor or voltage domain may require a different configuration. Pinconf describes requested bias; actual voltage needs measurement and documentation.

| Condition | Electrical state | Meaning |
| --- | --- | --- |
| Floating | No defined DC path | Unstable reading possible |
| Pull-up | Weak path to rail | High unless driven otherwise |
| Pull-down | Weak path to ground | Low unless driven otherwise |
| Driven | Output buffer active | Check contention and voltage |

## 07 · Drive strength, slew and input enable

Drive strength is a supported physical setting, often discrete rather than arbitrary current; slew controls edge rate and affects EMI and signal integrity. Input enable determines input buffer behavior, not necessarily output direction. Consider board load, voltage and timing. The fixture codes represent arbitrary supported levels rather than real mA ratings.

## 08 · Pinctrl provider and consumer

The provider exposes groups, functions and electrical operations; the consumer selects named states describing requirements. Core resolves mappings and manages claims before invoking provider operations. The binding defines the actual cells and their semantics. Pinctrl controls routing/configuration while a GPIO or peripheral subsystem controls functional I/O.

```flow
Firmware | config nodes and references
Consumer | named states
Core | maps and claims
Mux provider | function on group
Pinconf provider | supported electrical configuration
Silicon | actual routing, verify independently
```

## 09 · Pin groups and function constraints

Providers group pins according to supported hardware routing. A valid function enum may still be invalid for a particular group. A UART may need both TX and RX with a compatible group. Validate group capability and ownership as a unit rather than assuming every pad supports every alternate function.

## 10 · GPIO and pinctrl cooperate

GPIO offset and pinctrl pin identifiers belong to different namespaces mapped via provider information such as gpio-ranges. Requesting GPIO may interact with mux ownership depending on provider support and strictness. Correct direction or logical output alone does not prove correct pad routing. Inspect both claims and electrical configuration.

## 11 · DT state phandles and names

pinctrl-names declares the names corresponding to pinctrl-0, pinctrl-1 and subsequent state references. Each state can contain multiple provider configuration nodes. Numeric phandles are build-generated; trace references and provider binding rather than hard-coding them. Names express intent, not raw register writes or guaranteed electrical behavior.

```dts
/* Conceptual snippet: not a binding for a specific SoC. */
consumer {
    pinctrl-names = "default", "sleep";
    pinctrl-0 = <&active_pins>;
    pinctrl-1 = <&sleep_pins>;
};
```

## 12 · Default, init and sleep states

Reset configuration comes from silicon or firmware. init can support pre-probe setup; default represents normal operation and sleep expresses a low-power requirement. Firmware and kernel may change states at different stages. Choose each pin's function, bias and direction based on device requirements; names alone do not enforce safe transitions.

| Phase | Goal | Evidence |
| --- | --- | --- |
| Reset | Avoid contention | TRM, circuit, measurement |
| Init | Safe before probe | Device core/trace |
| Default | Correct routing | Live DT/owner/waveform |
| Sleep | Save power or wake | PM and measurement |
| Resume | Restore before I/O | Trace and data |

## 13 · Bitfield read-modify-write in the model

The synthetic register starts at 0xa5a500ff. Clear only the low byte mask, encode the selected mux/bias/input/drive fields, then OR the new configuration. PWM default gives 0xa5a50042, sleep 0xa5a50030. Preserve upper bits. Real registers may have write-one-to-clear or other special semantics; generic RMW is not universally safe.

```formula
Default config :: 2 + pow(2;6) = 66 :: 0x42
Sleep config :: 2 × pow(2;3) + pow(2;5) = 48 :: 0x30
Invariant :: old_high = new_high :: modify only low eight bits
```

## 14 · Read Linux 6.12 pinmux.c

Follow the setting's group and function selectors into pinmux_enable_setting. The core enumerates requested pins, checks ownership and calls the provider's set_mux. If acquisition fails partway, it unwinds appropriate claims. This software ownership mechanism does not guarantee atomic rollback of arbitrary hardware configuration. Read error paths and provider operations together.

```flow
Mapping | resolve group and function
Enumerate | group pins
Request | ownership and strict policy
Provider | configure mux
Failure | unwind core claims as appropriate
Observation | inspect owner and measure electrical behavior
```

## 15 · Pinconf operations and generic binding

Generic pinconf defines parameters like bias and drive strength, while each provider maps supported parameters to silicon-specific values. Some support pull enable only; others have discrete strengths. A requested 7 mA may not exist. Check provider capabilities and error handling; don't infer a physical setting from a generic enum or fixture code.

## 16 · Select state from real requirements

Assign one functional owner for each signal: PWM consumer for a PWM LED, receive/transmit group for UART, safe bias and IRQ path for buttons. Preserve essential console and recovery routing. Trace power domain and voltage restrictions from real documentation. Establish safe inactive state and transition requirements before proposing a DT edit.

## 17 · Debugfs is observation, not an ABI

On an authorized guest with debugfs enabled and accessible, read pinctrl controller, groups, functions, mux owners, pinconf and GPIO ranges where provided. Files and formats vary with configuration and providers. Treat absent debugfs as unavailable evidence rather than proof of missing pinctrl. Do not write arbitrary debug controls to force routing.

```bash
uname -r
test -d /sys/firmware/devicetree/base && ls /sys/firmware/devicetree/base
if test -d /sys/kernel/debug/pinctrl; then
    ls /sys/kernel/debug/pinctrl
    find /sys/kernel/debug/pinctrl -name pinmux-pins -print
else
    printf '%s\n' 'No accessible pinctrl debugfs'
fi
```

## 18 · Complete C lab: validate a synthetic pad table

The model validates legal field values, word alignment, known offset, reserved-pad policy and per-pad capability before changing a RAM word. Predict rejection of unsupported UART on P1, reserved pad and unknown or misaligned offset. Check that forbidden bits never change. The fixture is not a hardware register map.

```c
// SPDX-License-Identifier: MIT
/* Synthetic register layout, not a real chip or MMIO API. */
#include <assert.h>
#include <errno.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

enum function { GPIO = 0, UART = 1, PWM = 2 };
enum bias { NONE = 0, UP = 1, DOWN = 2 };
#define MUX_MASK UINT32_C(0x7)
#define BIAS_MASK UINT32_C(0x18)
#define INPUT_MASK UINT32_C(0x20)
#define DRIVE_MASK UINT32_C(0xc0)
#define CONFIG_MASK (MUX_MASK | BIAS_MASK | INPUT_MASK | DRIVE_MASK)
#define BIT(n) (UINT32_C(1) << (n))

struct pad { uint32_t offset, functions; bool safe; };
static const struct pad pads[] = {
    { 0x20, BIT(GPIO) | BIT(UART), false }, /* reserved console */
    { 0x24, BIT(GPIO) | BIT(PWM), true },   /* synthetic test net */
    { 0x28, BIT(GPIO), true }
};

static int encode(unsigned mux, unsigned pull, unsigned input,
                  unsigned drive, uint32_t *bits)
{
    if (mux > PWM || pull > DOWN || input > 1 || drive > 3)
        return -EINVAL;
    *bits = mux | (pull << 3) | (input << 5) | (drive << 6);
    return 0;
}

static int configure(uint32_t *reg, uint32_t offset, uint32_t bits)
{
    if ((offset & 3u) || (bits & ~CONFIG_MASK))
        return -EINVAL;

    for (size_t i = 0; i < sizeof(pads) / sizeof(pads[0]); ++i) {
        const struct pad *p = &pads[i];
        unsigned fn = bits & MUX_MASK;
        unsigned bias = (bits & BIAS_MASK) >> 3;
        if (offset != p->offset)
            continue;
        if (!p->safe)
            return -EPERM;
        if (fn > PWM || !(p->functions & BIT(fn)) || bias > DOWN)
            return -EINVAL;
        *reg = (*reg & ~CONFIG_MASK) | bits;
        return 0;
    }
    return -ENOENT;
}

static void test(void)
{
    uint32_t reg = UINT32_C(0xa5a500ff), bits, old;

    assert(encode(PWM, NONE, 0, 1, &bits) == 0);
    assert(bits == UINT32_C(0x42));
    assert(configure(&reg, 0x24, bits) == 0);
    assert(reg == UINT32_C(0xa5a50042));
    printf("default offset=0x24 value=0x%08" PRIx32 "\n", reg);

    assert(encode(GPIO, DOWN, 1, 0, &bits) == 0);
    assert(bits == UINT32_C(0x30));
    assert(configure(&reg, 0x24, bits) == 0);
    assert(reg == UINT32_C(0xa5a50030));
    printf("sleep   offset=0x24 value=0x%08" PRIx32 "\n", reg);

    old = reg;
    assert(encode(UART, NONE, 1, 1, &bits) == 0);
    assert(configure(&reg, 0x24, bits) == -EINVAL);
    assert(configure(&reg, 0x20, bits) == -EPERM);
    assert(configure(&reg, 0x25, bits) == -EINVAL);
    assert(configure(&reg, 0x34, bits) == -ENOENT);
    assert(configure(&reg, 0x24, UINT32_C(0x100)) == -EINVAL);
    assert(configure(&reg, 0x24, UINT32_C(0x18)) == -EINVAL);
    assert(encode(GPIO, 3, 0, 0, &bits) == -EINVAL);
    assert(reg == old);
    puts("PASS: routing, field encoding, RMW, reserved pads and invalid requests");
}

int main(void)
{
    test();
    return 0;
}
```

## 19 · Walk the code and expected output

UINT32_C makes mask width explicit; the pad table associates safe offsets with capability bitsets and policy. The encoder validates fields before shifts; configure checks alignment and exact membership. Confirm the default and sleep word results, then compare negative errno and old word preservation. Record actual results, not merely expected text.

```bash
cd labs/t27
make check
```

## 20 · Offline DT phandle and encoding fixture

The edu,t27-pin-model provider is synthetic and has no real driver. Compile default and sleep nodes containing model offsets and values; inspect state names and resolve the actual phandle using fdtget. Compare encoded cells with the C model. Do not boot this incomplete tree or assume phandle numbering stays constant.

```dts
/dts-v1/;
/ {
    compatible = "edu,t27-offline-only";
    pin-controller {
        /* Synthetic binding: not a supported real Linux provider. */
        compatible = "edu,t27-pin-model";
        t27_default: default-pins {
            edu,pad-offset = <0x24>;
            edu,pad-config = <0x42>;
        };
        t27_sleep: sleep-pins {
            edu,pad-offset = <0x24>;
            edu,pad-config = <0x30>;
        };
    };
    consumer {
        compatible = "edu,t27-consumer";
        pinctrl-names = "default", "sleep";
        pinctrl-0 = <&t27_default>;
        pinctrl-1 = <&t27_sleep>;
    };
};
```

```bash
#!/bin/sh
# Static artifact test only; never boot or apply this synthetic tree.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
dtc -I dts -O dtb -o "$tmp/fixture.dtb" fixture.dts
dt="$tmp/fixture.dtb"
test "$(fdtget -t s "$dt" /consumer pinctrl-names)" = "default sleep"
for n in 0 1; do
    if [ "$n" = 0 ]; then node=default-pins; value=42
    else node=sleep-pins; value=30; fi
    path="/pin-controller/$node"
    test "$(fdtget -t x "$dt" "$path" edu,pad-offset)" = 24
    test "$(fdtget -t x "$dt" "$path" edu,pad-config)" = "$value"
    test "$(fdtget -t u "$dt" /consumer "pinctrl-$n")" =          "$(fdtget -t u "$dt" "$path" phandle)"
done
echo "PASS: default/sleep phandles and exact synthetic cells"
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
.PHONY: dt-check
dt-check:
	sh dt-check.sh
```

## 21 · Debug UART clocked but no TX at connector

If write succeeds and FIFO drains but a scope sees no signal, consider wrong revision/net, wrong default mux, flow control or level-shifter power, and measurement setup. Compare pinctrl mappings and ownership with the schematic and known-good baseline. Do not change drive settings randomly; identify which evidence distinguishes hypotheses.

## 22 · Misconceptions and counterexamples

A GPIO offset is not always a pinctrl identifier, mux code zero is not universally GPIO, and a successful GPIO output operation does not guarantee external routing. A drive code of three is not necessarily 3 mA. For each claim find a counterexample from a provider binding or mapping table and test the relevant invariant.

| False claim | Counterexample | Check |
| --- | --- | --- |
| GPIO offset equals pinctrl pin | Sparse ranges | Inventory |
| GPIO output guarantees GPIO mux | UART mux | Owner |
| Mux zero always GPIO | Different SoC encoding | TRM |
| Drive code 3 means 3mA | Different enum | Binding/TRM |
| DTB compiles so pin works | Provider absent | Live kernel |
| Sleep node automatically safe | PM not called | Trace and measurement |

## 23 · Engineering mindset

Independent: draw the signal route, compute masks and predict failure cases. Guided: inspect namespace mapping, state reference, ownership and provider configuration before measuring. AI-assisted: request review for unsupported functions, reserved register bits and double-added bases; verify the proposal against the exact TRM and model rather than trusting plausible register names.

## 24 · Independent mapping challenge

Copy the model and change the mask to omit bit seven. Predict which drive configuration exposes the bug and add an invariant that the upper 24 bits remain unchanged. Corrupt a DT state reference in a separate fixture and confirm the verifier rejects it. Explain why a passing compile is insufficient.

## 25 · Technical interview

Explain a GPIO success with a low physical pad, differences between reset/default/sleep, mux versus pinconf, group capabilities and provider ownership. Describe how to calculate a bounded register offset and preserve unrelated fields in a safe RMW model. Give a case where RMW is inappropriate and where a measured signal contradicts cached software state.

## 26 · Summary and next step

Competence means tracing signal, pad and net; distinguishing provider, consumer and pin namespaces; decoding state phandles and respecting capability and electrical constraints. The model and offline DT inspection verify teaching rules only. Consult Linux pin control and binding documentation plus the actual TRM. T28 deals with runtime state lifecycle and power management.
