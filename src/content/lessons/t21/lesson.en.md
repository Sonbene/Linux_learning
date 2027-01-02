## 01 · From a single LED to Device Tree

A GPIO LED looks simple, but its wiring, controller, offset and active level vary by board revision. A driver must not hard-code one board's physical address or assume that high means light. Device Tree (DT) describes this topology to reusable software. It is data, not a program; a binding specifies the contract and a driver implements behavior.

## 02 · Machine, SoC, board and driver

The machine specifies the boot environment and CPU architecture; the SoC description records integrated controllers and address windows; a board description connects those controllers to actual components, supplies and pads. Keep hardware facts in the lowest appropriate layer. The compiled DTB is the handoff, not proof that the hardware matches the drawing.

```flow
Design evidence | schematic/revision, TRM, datasheet and net
SoC | mapped controllers, clocks and IRQ fabric
Board | wiring, consumers, supplies, pinmux
Build artifact | merged DTB
Kernel OF | decode, translation and devices
Driver and hardware | probe, operate and measure
```

## 03 · Discoverable versus described devices

PCI and USB provide enumeration protocols, while many integrated SoC devices cannot announce their existence. Firmware describes their location, interrupts and dependencies. I2C devices usually need explicit enumeration because electrical acknowledgement does not identify a chip safely. DT allows the same kernel to boot multiple boards without treating arbitrary probing as discovery.

## 04 · Nodes, properties, names and paths

A rooted tree contains named nodes, optional unit addresses and properties represented as byte arrays. The full path identifies a node in that tree; labels are source conveniences. A unit address normally corresponds to the first reg address according to the parent bus binding. A property with no value can represent a boolean by presence.

```dts
gpio0: gpio@10000 {
    compatible = "edu,gpio-model";
    reg = <0x10000 0x1000>;
    gpio-controller;
    #gpio-cells = <2>;
    status = "disabled";
};
```

## 05 · DTSpec, bindings and compatible strings

DTSpec defines generic structure and encoding. A subsystem or device binding defines legal properties and semantics, while compatible identifies hardware programming models, usually most-specific first. Match a real compatible to the binding and driver; neither an arbitrary identifier nor a module filename establishes compatibility.

## 06 · Status and the parent bus

A present node need not correspond to an available Linux device. Status absent or okay generally means available to OF helpers, whereas disabled prevents normal population. A child marked okay under a disabled bus still cannot normally be instantiated by that bus. Inspect the ancestor chain, provider registration and actual device objects before investigating callbacks.

| I2C controller | Sensor child | What DTB demonstrates |
| --- | --- | --- |
| okay | okay | Description permits operation, not proof of probe |
| disabled | okay | Child remains, normal enumeration blocked at controller |
| okay | disabled | Child marked unavailable |
| status absent | okay | Check controller default availability |

## 07 · Bus address versus CPU address

A reg value belongs to its parent's address space. The bus may map a child window to a different physical address, or interpret reg as a bus identifier rather than memory. In this synthetic model the GPIO window begins at child offset 0x10000; translate through ranges before constructing the resource. MMIO mapping subsequently produces a kernel virtual address.

```flow
CPU physical space | window at 0x48000000
Child bus space | starts at zero
GPIO reg | offset 0x10000, size 0x1000
Translated resource | 0x48010000 through 0x48010fff
Driver mapping | appropriate MMIO API on verified hardware
```

## 08 · Big-endian cells and wide addresses

A cell is a 32-bit unsigned big-endian value, independent of host endianness. Multiple cells concatenate in order, high word first. Decode bytes explicitly or use OF helpers, not an unaligned native integer cast. This matters on little-endian hosts and when two cells represent an address larger than 4 GiB.

```formula
32-bit cell :: pow(2;32) = 4294967296 :: unsigned values from 0 to 0xffffffff
Combine two cells :: address = high × pow(2;32) + low :: high then low, yielding 64-bit value
Example high 1 and low 0x23456789 :: address = 0x123456789 :: bytes 00 00 00 01 23 45 67 89
```

## 09 · The parent defines cell counts

The immediate parent supplies #address-cells and #size-cells for its children's reg tuple format. The defaults specified by DTSpec are not a license to guess; bus nodes should state counts explicitly. A child may define a different format for its own children; size-cells zero omits the size field, as on many serial buses.

```dts
/ {
    #address-cells = <2>;
    #size-cells = <2>;
    soc@48000000 {
        #address-cells = <1>;
        #size-cells = <1>;
        ranges = <0x0 0x0 0x48000000 0x00100000>;
        i2c@20000 {
            reg = <0x20000 0x1000>;
            #address-cells = <1>;
            #size-cells = <0>;
            sensor@48 {
                reg = <0x48>;
            };
        };
    };
};
```

| Node | Parent | Address cells | Size cells | Tuple bytes |
| --- | --- | --- | --- | --- |
| gpio@10000 | soc | 1 | 1 | 8 |
| i2c@20000 | soc | 1 | 1 | 8 |
| sensor@48 | i2c | 1 | 0 | 4 |
| MMIO child of root | root | 2 | 2 | 16 |

## 10 · Multiple resources and inclusive boundaries

Validate tuple length against the parent cell counts, then decode every tuple and check nonzero length where required. The last address of a memory resource is start plus size minus one, not the next byte after the region. reg-names may identify resources under the binding; never infer semantics solely from position without reading it.

```formula
Tuple bytes :: tuple_bytes = 4 × (A + S) :: eight for A=1 S=1, sixteen for A=2 S=2
Tuple count :: count = frac(property_bytes;tuple_bytes) :: require exact division and positive tuple length
Inclusive last byte :: last = start + length − 1 :: positive length and overflow checked
Child GPIO example :: 0x10000 + 0x1000 − 1 = 0x10fff :: 0x11000 is first byte outside window
```

## 11 · Ranges and address translation

Each ranges entry describes child base, parent base and span using the corresponding cell counts. A resource must be fully contained in a window; translate its offset rather than adding the parent base to an already translated address. Empty ranges denotes identity mapping; missing ranges is not generally equivalent. Follow each intervening bus.

```dts
ranges = <0x0 0x0 0x48000000 0x00100000>;
```

```formula
Offset in window :: delta = addr − child_base :: require addr at least child_base
Full containment :: size ≤ span − delta :: require delta below span and positive size
Translate :: parent_addr = parent_base + delta :: check overflow and complete containment
Fixture GPIO :: 0x48000000 + 0x10000 = 0x48010000 :: CPU physical start in model
Last byte :: 0x48010000 + 0x1000 − 1 = 0x48010fff :: not a virtual pointer or individual register
```

## 12 · I2C addresses are not MMIO

The sensor at 0x48 is a seven-bit bus client in this fixture. The controller itself has a separate memory resource. At wire level the read/write bit is appended to the seven-bit address; do not put the shifted eight-bit value into reg. The adapter driver manages the physical transfer and timing.

```flow
Sensor client | 7-bit bus address 0x48
I2C subsystem | i2c_client on registered adapter
Adapter driver | messages to transfers
Controller | separate translated MMIO resource
SDA and SCL | physical bus, address, ACK and timing
```

```formula
Write wire address :: 0x48 × 2 = 0x90 :: shift 7-bit address and append zero
Read wire address :: 0x90 + 1 = 0x91 :: append one, reg remains 0x48
```

## 13 · Phandles express cross-tree relationships

A GPIO consumer can belong to the LED subsystem while referencing a controller elsewhere. The source &label is resolved to a numeric phandle plus provider arguments in the DTB. The provider binding defines the argument count and interpretation; values may change across builds. Resolve the relationship rather than persisting a numeric phandle.

```flow
Consumer | gpios references gpio0 offset 21 and flags 1
Source resolution | dtc finds label
DTB cells | phandle and arguments
Provider | phandle and argument format
Subsystem | resolve and interpret binding
Descriptor | request only when provider and line available
```

## 14 · GPIO provider, offset and polarity

This example uses two GPIO argument cells: controller-local line offset and flags. The entry includes a preceding phandle. Offset 21 is not a global GPIO number or package pin number. Active-low means logical active maps to raw low; the descriptor handles polarity. Verify the provider-specific binding before applying that interpretation elsewhere.

```formula
GPIO entry size :: 4 × (1 + 2) = 12 :: one phandle cell plus two argument cells
Offset :: 0x15 = 21 :: fdtget hexadecimal 15 means decimal 21
Active-low :: raw = logical xor 1 :: logical-to-physical conversion, avoid double inversion
```

## 15 · Interrupt providers and specifiers

Interrupts travel through a controller that maps a hardware source to a Linux IRQ. interrupt-parent can select the provider; #interrupt-cells defines the specifier shape. interrupts-extended can encode provider references directly. Trigger and numbering are controller-specific. A hardware IRQ number is not necessarily the Linux virtual IRQ; use the resource API.

```dts
interrupt-parent = <&intc>;
interrupts = <5>;
```

## 16 · Clocks and reset dependencies

A correct MMIO address is insufficient when the peripheral clock is gated or reset asserted. Clock providers implement oscillators, muxes, dividers and gates; reset providers manage reset lines. Consumer names are binding-defined. Enable resources in datasheet order and balance successful acquisitions. The fixture oscillator rate is illustrative, not every peripheral's effective clock.

```formula
Example oscillator period :: T = frac(1;24000000) s :: approximately 41.7 ns if rate truly 24 MHz, not universal
```

## 17 · Regulators, pinctrl and the schematic

A named supply property points to a regulator provider. pinctrl states describe routing and electrical configuration under the pin controller binding. Follow the schematic from the component supply and signal nets to the SoC package, then consult TRM mappings. DT cannot measure whether power, voltage or pad state actually matches the intended setup.

| Evidence | Describes | Does not prove |
| --- | --- | --- |
| Schematic net | Consumer-to-pad wiring | Runtime mux |
| TRM pin table | Pad/function/controller line | Correct board revision |
| Pinctrl binding | Group/state encoding | Correct voltage or signal |
| Regulator binding | Provider and supply | Enabled rail with adequate current |
| Logs and measurement | Observed runtime state | All failure cases |

## 18 · Aliases, chosen and memory

Aliases map short names to full paths and may influence numbering in subsystems that use them. chosen carries boot-time selections such as bootargs or stdout-path. Memory nodes describe available memory; reserved-memory excludes or reserves areas under defined contracts. Do not equate aliases with device file names or copy reservation addresses from another board.

## 19 · Trace schematic and TRM into a verified description

For the hypothetical ELM board, LED_N connects to GPIO0 line 21 active-low. GPIO0 occupies child 0x10000 with length 0x1000 inside a window at 0x48000000, interrupt argument 5, oscillator 24 MHz. Record the source of every fact and differentiate assumed fixture bindings from real documentation. Verify final binary fields and board revision.

| Property | Real evidence source | Fixture |
| --- | --- | --- |
| compatible | Binding and part/revision | edu,gpio-model |
| reg/ranges | TRM memory and bus maps | 0x10000/0x1000 → 0x48010000 |
| gpios | Schematic, pad table and binding | GPIO0 line 21 flags 1 |
| interrupts | TRM IRQ route and binding | intc, 5 |
| clocks/resets | Clock/reset chapters and binding | osc, rst argument 2 |
| status | Routing/BOM and parent | GPIO okay |
| pinctrl/vdd-supply | Mux and power tree | Pin group marker and vdd reference |

## 20 · DTS, DTSI, includes and overrides

DTS is text; DTSI commonly contains reusable descriptions. dtc native /include/ and kernel C-preprocessor #include are distinct mechanisms. Later definitions may update existing nodes; common SoC disabled defaults can be overridden at board level. Inspect the merged result, not just the file you edited. Keep board-specific connections away from reusable SoC declarations.

```flow
board.dts | version and includes
SoC DTSI | controllers, clock, IRQ, ranges and defaults
Board common | consumer wiring and status overrides
Disabled variant | same topology with parent I2C disabled
dtc | merge, resolve and encode
fdtget | inspect final binary without boot
```

## 21 · DTB, FDT handoff and live tree

The flattened blob uses offsets and a header magic 0xd00dfeed, plus reservation, structure and strings blocks; it contains no valid process pointers. Firmware may select and modify the blob before boot; Linux unflattens it into live OF objects. Compare build output, actual boot selection and live data separately.

## 22 · Complete fixture inventory

The lab uses deliberately synthetic addresses and providers with edu bindings. Read the common board, SoC include, board and disabled variant together. Predict the resulting status and address before compiling. Use the shipped sources under labs/t21 on Linux, WSL2 or a VM; do not boot this incomplete DTB on any board.

```dts
// Synthetic topology only. These addresses do not describe real hardware.
/ {
    compatible = "edu,soc-model";
    #address-cells = <2>;
    #size-cells = <2>;

    osc: clock-24000000 {
        compatible = "fixed-clock";
        #clock-cells = <0>;
        clock-frequency = <24000000>;
    };

    soc@48000000 {
        compatible = "simple-bus";
        #address-cells = <1>;
        #size-cells = <1>;
        ranges = <0x0 0x0 0x48000000 0x00100000>;

        gpio0: gpio@10000 {
            compatible = "edu,gpio-model";
            reg = <0x10000 0x1000>;
            gpio-controller;
            #gpio-cells = <2>;
            interrupt-parent = <&intc>;
            interrupts = <5>;
            clocks = <&osc>;
            resets = <&rst 2>;
            status = "disabled";
        };

        i2c0: i2c@20000 {
            compatible = "edu,i2c-model";
            reg = <0x20000 0x1000>;
            #address-cells = <1>;
            #size-cells = <0>;
            status = "disabled";
        };

        intc: interrupt-controller@30000 {
            compatible = "edu,irq-model";
            reg = <0x30000 0x1000>;
            interrupt-controller;
            #interrupt-cells = <1>;
            #address-cells = <0>;
        };

        rst: reset-controller@40000 {
            compatible = "edu,reset-model";
            reg = <0x40000 0x1000>;
            #reset-cells = <1>;
        };

        pinctrl@50000 {
            compatible = "edu,pinctrl-model";
            reg = <0x50000 0x1000>;
            led_pins: led-pins {
                edu,pins = <21>;
            };
        };
    };
};
```

```dts
// Fictional board wiring, deliberately not a bootable board description.
/ {
    model = "ELM synthetic teaching board";
    compatible = "edu,board-model", "edu,soc-model";

    aliases {
        i2c0 = &i2c0;
    };

    vdd: regulator-vdd {
        compatible = "regulator-fixed";
        regulator-name = "vdd-model";
        regulator-min-microvolt = <3300000>;
        regulator-max-microvolt = <3300000>;
    };

    leds {
        compatible = "gpio-leds";
        pinctrl-names = "default";
        pinctrl-0 = <&led_pins>;

        led-0 {
            // Fixture convention: provider offset, standard GPIO flags.
            // 1 denotes GPIO_ACTIVE_LOW in the common two-cell GPIO binding.
            gpios = <&gpio0 21 1>;
            default-state = "off";
        };
    };
};

&gpio0 {
    status = "okay";
};

&i2c0 {
    status = "okay";
    sensor@48 {
        compatible = "edu,sensor-model";
        reg = <0x48>;
        vdd-supply = <&vdd>;
        status = "okay";
    };
};
```

```dts
/dts-v1/;
/include/ "soc.dtsi"
/include/ "board-common.dtsi"
```

```dts
/dts-v1/;
/include/ "soc.dtsi"
/include/ "board-common.dtsi"

&i2c0 {
    status = "disabled";
};
```

## 23 · C model of byte order and ranges

The host model decodes up to two cells using explicit byte shifts and validates the exact length. Its translation checks lower bound, positive size, complete containment and arithmetic overflow before producing an address. Inspect every negative test to understand why a simple unchecked start-plus-size expression is insufficient. No real MMIO or firmware is accessed.

```c
#include <assert.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

/* A bounded teaching model for ordinary 0..2-cell unsigned values.
 * Not a general DTB parser or a Linux bus translator. */
static bool cells(const uint8_t *p, size_t len, unsigned n, uint64_t *out)
{
    if (!out || n > 2 || len != (size_t)n * 4 || (len && !p))
        return false;
    uint64_t v = 0;
    for (unsigned i = 0; i < n; ++i) {
        uint32_t c = ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16)
                   | ((uint32_t)p[2] << 8) | (uint32_t)p[3];
        v = (v << 32) | c;
        p += 4;
    }
    *out = v;
    return true;
}

struct window {
    uint64_t child, parent, span;
};

/* Translate an entire nonempty byte resource in one simple-bus window.
 * Validate inclusive last bytes without overflowing addition. */
static bool translate(struct window w, uint64_t addr, uint64_t size,
                      uint64_t *out)
{
    if (!out || !size || !w.span ||
        w.span - 1 > UINT64_MAX - w.child ||
        w.span - 1 > UINT64_MAX - w.parent ||
        addr < w.child)
        return false;
    uint64_t delta = addr - w.child;
    if (delta >= w.span || size > w.span - delta)
        return false;
    *out = w.parent + delta;
    return true;
}

int main(void)
{
    const uint8_t addr64[] = {0, 0, 0, 1, 0x23, 0x45, 0x67, 0x89};
    const uint8_t reg[] = {0, 1, 0, 0, 0, 0, 0x10, 0};
    uint64_t addr = 0, size = 0, phys = 0;
    assert(cells(addr64, sizeof addr64, 2, &addr));
    assert(addr == UINT64_C(0x123456789));
    printf("two cells = 0x%" PRIx64 "\n", addr);
    assert(cells(reg, 4, 1, &addr));
    assert(cells(reg + 4, 4, 1, &size));
    assert(addr == 0x10000 && size == 0x1000);
    struct window bus = {0, 0x48000000, 0x100000};
    assert(translate(bus, addr, size, &phys));
    assert(phys == 0x48010000);
    printf("GPIO resource = 0x%" PRIx64 "..0x%" PRIx64 "\n",
           phys, phys + size - 1);
    assert(translate(bus, 0xfffff, 1, &phys) && phys == 0x480fffff);
    assert(!translate(bus, 0xfffff, 2, &phys));
    assert(phys == 0x480fffff); /* failure leaves output unchanged */
    assert(!translate(bus, 0x100000, 1, &phys));
    assert(!translate(bus, 0, 0, &phys));
    assert(!translate((struct window){10, 20, 4}, 9, 1, &phys));
    assert(!translate((struct window){0, UINT64_MAX, 2}, 0, 1, &phys));
    assert(!translate((struct window){UINT64_MAX, 0, 2}, UINT64_MAX, 1, &phys));
    assert(translate((struct window){UINT64_MAX, UINT64_MAX, 1},
                     UINT64_MAX, 1, &phys) && phys == UINT64_MAX);
    uint64_t sentinel = 42;
    assert(!cells(reg, 3, 1, &sentinel) && sentinel == 42);
    assert(!cells(reg, sizeof reg, 3, &sentinel) && sentinel == 42);
    assert(!cells(NULL, 4, 1, &sentinel) && sentinel == 42);
    assert(cells(NULL, 0, 0, &sentinel) && sentinel == 0);
    puts("PASS: big-endian cells, translation, boundary and overflow model");
    return 0;
}
```

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check dt-check clean
cells: cells.c
	$(CC) $(CFLAGS) $< -o $@
check: cells
	./cells
dt-check:
	sh dt-check.sh
clean:
	rm -f cells board.dtb disabled.dtb roundtrip.dts
```

```bash
cd labs/t21
make check
make clean
```

## 24 · Compile, inspect and decompile a DTB

Use the supplied dtc commands and fdtget to check the raw properties, status, phandles and cells. Decompilation permits inspection of the final merged tree, not recovery of comments or original source labels. Compare disabled and enabled variants and explain why an unchanged child property does not make a disabled parent operational.

```bash
cd labs/t21
dtc -I dts -O dtb -i . -o board.dtb board.dts
dtc -I dts -O dtb -i . -o disabled.dtb disabled.dts
fdtget -t x board.dtb /soc@48000000 ranges
fdtget -t x board.dtb /soc@48000000/gpio@10000 reg
fdtget -t x board.dtb /soc@48000000/gpio@10000 phandle
fdtget -t x board.dtb /leds/led-0 gpios
fdtget -t s board.dtb /aliases i2c0
fdtget -t s disabled.dtb /soc@48000000/i2c@20000 status
fdtget -t s disabled.dtb /soc@48000000/i2c@20000/sensor@48 status
dtc -I dtb -O dts -o roundtrip.dts board.dtb
```

```bash
#!/bin/sh
# Read-only inspection of generated teaching artifacts; never boot them.
set -eu
export LC_ALL=C
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
dtc -I dts -O dtb -i . -o "$tmp/board.dtb" board.dts
dtc -I dts -O dtb -i . -o "$tmp/disabled.dtb" disabled.dts
dtb="$tmp/board.dtb"
bus=/soc@48000000
gpio="$bus/gpio@10000"
i2c="$bus/i2c@20000"
sensor="$i2c/sensor@48"
test "$(fdtget -t s "$dtb" / compatible)" = "edu,board-model edu,soc-model"
test "$(fdtget -t x "$dtb" "$bus" ranges)" = "0 0 48000000 100000"
test "$(fdtget -t x "$dtb" "$gpio" reg)" = "10000 1000"
test "$(fdtget -t x "$dtb" "$sensor" reg)" = "48"
phandle=$(fdtget -t x "$dtb" "$gpio" phandle)
test "$(fdtget -t x "$dtb" /leds/led-0 gpios)" = "$phandle 15 1"
test "$(fdtget -t s "$dtb" /aliases i2c0)" = "$i2c"
test "$(fdtget -t s "$dtb" "$i2c" status)" = "okay"
test "$(fdtget -t s "$tmp/disabled.dtb" "$i2c" status)" = "disabled"
test "$(fdtget -t s "$tmp/disabled.dtb" "$sensor" status)" = "okay"
dtc -I dtb -O dts -o "$tmp/roundtrip.dts" "$dtb"
dtc -I dts -O dtb -o "$tmp/roundtrip.dtb" "$tmp/roundtrip.dts"
test "$(fdtget -t x "$tmp/roundtrip.dtb" "$gpio" reg)" = "10000 1000"
test "$(fdtget -t x "$tmp/roundtrip.dtb" /leds/led-0 gpios)" = "$phandle 15 1"
printf 'PASS: DTB properties, GPIO phandle, disabled parent, roundtrip\n'
```

```bash
make dt-check
make clean
```

## 25 · Debug an LED with evidence

If an LED stops working after a DT change, first verify the final DTB and the live node, then provider/consumer binding, direction, polarity and safe measurements. Changing reg to the CPU address may break bus translation rather than fix it. Independent: predict outputs and trace each provider. Guided: inspect the binary before the driver. AI-assisted: challenge suggested address arithmetic against documentation.

## 26 · Knowledge checklist and bridge to T22

Explain each cell in reg and ranges, follow a provider phandle, distinguish label, path and alias, and justify supply, reset and pinctrl dependencies. Submit model output and actual DTB inspection (or state tools unavailable). The DT specification and kernel documentation are the reference for these contracts; T22 adds machine-checkable bindings and artifact verification.
