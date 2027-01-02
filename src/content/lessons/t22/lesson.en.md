## 01 · Syntax success is not device success

A DTB can compile perfectly while a mandatory property is missing or the address describes the wrong hardware. A driver, binding, device instance and physical board are distinct contracts. T22 introduces schema validation plus independent artifact and runtime evidence using a synthetic marker so the difference is experimentally observable.

## 02 · A layered chain of contracts

The schematic determines physical identity; the binding defines software-facing constraints; DTS instantiates those constraints. dtc encodes the tree and dt-schema validates machine-checkable rules. Firmware selects and may modify an artifact. The kernel interprets the live tree and the subsystem controls hardware. Each stage needs its own observation.

```flow
Hardware | correct schematic and revision
Binding | hardware-software constraints
DTS | instance, wiring and provider
dtc and schema | structural and machine-checkable rules
Firmware | choose and possibly fix up DTB
Live OF | kernel-visible data
Driver and measurement | actual functionality
```

## 03 · What dtc validates

dtc checks parsing, references and structural conventions, including selected address-related warnings. It does not automatically validate every device-specific property, numeric range or physical connection. Warnings require investigation; absence of warnings is not acceptance evidence. Use dt-schema and a driver-side validator for contracts beyond generic structure.

| Question | Tool | Evidence |
| --- | --- | --- |
| Can source compile? | dtc/kernel build | DTB and warnings |
| Is binding valid? | dt-doc-validate/dt_binding_check | Meta-schema and examples |
| Does node meet contract? | dt-validate/dtbs_check | Schema diagnostics |
| Which value booted? | Live OF tree | Guest property |
| Does sensor work? | Driver and measurement | Observed behavior |

## 04 · Read a binding as an API contract

Start from compatible, required properties, property cardinality, types, special conditions and examples. Inspect inherited schemas and definitions, not only the example block. Bindings are stable interfaces between firmware descriptions and operating systems. Do not make a private driver requirement that undocumented existing DTBs cannot satisfy.

```bash
# Trong kernel source v6.12 đã được chuẩn bị:
git grep -n 'gpio-leds' -- Documentation/devicetree/bindings/leds
sed -n '1,220p' Documentation/devicetree/bindings/leds/leds-gpio.yaml
```

## 05 · YAML schema and constraints

A binding includes metadata, schema identifiers, a description, properties and required lists; constraints may depend on compatible and other properties. additionalProperties or unevaluatedProperties restrict unexpected fields depending on composition. Values such as an integer range or number of cells are machine-testable, but a schema cannot validate arbitrary hardware behavior.

```yaml
properties:
  compatible:
    const: edu,elm-marker
  edu,build-id:
    $ref: /schemas/types.yaml#/definitions/uint32
    minimum: 1
    maximum: 999
required:
  - compatible
  - edu,build-id
additionalProperties: false
```

## 06 · Compatibility and fallback

A compatible list can name a precise implementation followed by a genuinely backward-compatible programming model. Vendor prefixes identify the namespace; fallback is not a way to force an unrelated driver to match. Extending a binding must consider already deployed DTBs and existing kernels. Document new mandatory semantics instead of silently changing old ones.

## 07 · Cells are not native integers

A four-byte property containing 00 00 00 2a encodes the unsigned cell 42, not a C string and not the little-endian integer 0x2a000000. Check the exact size before decoding with unsigned shifts. Strings are NUL-terminated and stringlists have multiple terminated entries; interpret according to the property contract.

```formula
Decode unsigned cell :: value = (b0 << 24) + (b1 << 16) + (b2 << 8) + b3 :: cast each byte before shifting
Example 42 :: 0x00 × pow(256;3) + 0x00 × pow(256;2) + 0x00 × 256 + 0x2A = 42 :: final byte 0x2a, not native 0x2a000000
```

| Property | Data | Interpretation |
| --- | --- | --- |
| compatible | edu,elm-marker plus NUL | String or stringlist |
| edu,build-id | 00 00 00 2a | One BE cell |
| Empty boolean | 0 bytes | Presence |
| reg | One or more cells | Parent format |

## 08 · The original FDT and the live tree

The build artifact may not be the FDT passed by boot firmware. The latter can differ through fixups and chosen properties; the unflattened live tree can additionally reflect dynamic changes. If exposed, /sys/firmware/fdt concerns the initial flattened data, while /sys/firmware/devicetree/base exposes live nodes. Hash and inspect each relevant stage.

```flow
Build artifact | identity and manifest hash
Boot medium | actual available copy
Bootloader | selection and fixups
Unflatten | live OF objects
Sysfs | inspect identity, property and status
Driver | APIs, logs and functional result
```

## 09 · Read-only inspection of live properties

Inspect a known node path and property names first. Binary cells should be inspected as bytes or decoded using a type-aware tool; do not print them as ordinary strings. Compatible is a stringlist. A missing export, permission failure or absent path is different evidence from a valid property with a wrong value.

```bash
base=/sys/firmware/devicetree/base
test -d "$base" && ls "$base"
# Chỉ chạy nếu đã boot guest có marker từ bài này.
od -An -tx1 "$base/elm-marker/edu,build-id"
tr '\000' '\n' < "$base/elm-marker/compatible"
# Optional, nếu dtc hỗ trợ input fs:
dtc -I fs -O dts -o live.dts "$base"
```

## 10 · Overlays as tree transformations

A plugin overlay modifies the target tree using fragments, labels or paths. External fixups resolve references to base symbols; local fixups adjust internal phandles when necessary. dtc -@ enables symbol metadata. Offline merging constructs a new blob; dynamic application additionally involves device lifecycle and restrictions on removal. It is not executable firmware.

```flow
Base DTB | symbols map labels to paths
Plugin | fragments and fixups
Resolver | locate target and remap references
Merged tree | updated nodes and properties
Consumer | correct device creation and binding
```

## 11 · Ordering and overlay conflicts

Two overlays changing one property need not commute. Applying A then B can yield a different tree than B then A. Preserve artifact identity and explicit overlay order and compare merged output. Do not expect removal to be unrestricted, particularly where later overlays or consumers depend on affected nodes.

```formula
Order matters :: B(A(T)) ≠ A(B(T)) :: two overlays on one property can differ
Marker progression :: 42 → 43 → 44 :: base then two ordered overlays
```

## 12 · A complete marker binding fixture

The synthetic edu marker requires a compatible and a numeric marker in the range 1 through 999. The valid and missing-property DTS files intentionally differ in one property: both may compile, only one satisfies that schema. Predict results for dtc, schema validation and the independent checker before running any tools.

```dts
/dts-v1/;
/ {
    model = "ELM teaching fixture (not bootable)";
    compatible = "edu,marker-board";
    #address-cells = <1>;
    #size-cells = <1>;
    mark: elm-marker {
        compatible = "edu,elm-marker";
        edu,build-id = <42>;
    };
};
```

```dts
/dts-v1/;
/ {
    model = "ELM teaching fixture (not bootable)";
    compatible = "edu,marker-board";
    #address-cells = <1>;
    #size-cells = <1>;
    elm-marker {
        compatible = "edu,elm-marker";
    };
};
```

```yaml
# SPDX-License-Identifier: (GPL-2.0-only OR BSD-2-Clause)
%YAML 1.2
---
$id: http://devicetree.org/schemas/misc/edu,elm-marker.yaml#
$schema: http://devicetree.org/meta-schemas/core.yaml#
title: Synthetic ELM marker for learning
maintainers:
  - ELM example <elm@example.invalid>
description: |
  Educational marker, not an upstream hardware binding or a real device.
properties:
  compatible:
    const: edu,elm-marker
  edu,build-id:
    description: Numeric teaching release marker.
    $ref: /schemas/types.yaml#/definitions/uint32
    minimum: 1
    maximum: 999
required:
  - compatible
  - edu,build-id
additionalProperties: false
```

## 13 · Kernel schema checking workflow

dt_binding_check checks the YAML binding and its examples against meta-schema rules; dtbs_check validates built DTBs. Invalid schemas can be skipped during DTB checks, so first verify the schema itself. Use DT_SCHEMA_FILES to narrow the investigation, correct tool versions and the matching kernel tree, and retain diagnostics.

```bash
# Ví dụ từ repo kernel, chỉ kiểm binding thật đã đọc:
make dt_binding_check DT_SCHEMA_FILES=leds/leds-gpio.yaml
# Chọn ARCH, CROSS_COMPILE và config thích hợp trước khi build target:
make ARCH=arm dtbs_check DT_SCHEMA_FILES=leds/leds-gpio.yaml
```

## 14 · Lab one: compile versus validate

Run the supplied script in labs/t22, which creates and cleans its own temporary directory. It leaves the boot media untouched. Compare the positive and missing-property binaries using dtc and fdtget; record which check passes and which fails. When schema tooling is unavailable, label validation pending rather than claiming success.

```bash
#!/bin/sh
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
dtc -@ -I dts -O dtb -o "$tmp/base.dtb" marker.dts
dtc -I dts -O dtb -o "$tmp/missing.dtb" missing.dts
dtc -@ -I dts -O dtb -o "$tmp/change.dtbo" change.dtso
fdtoverlay -i "$tmp/base.dtb" -o "$tmp/merged.dtb" "$tmp/change.dtbo"
test "$(fdtget -t u "$tmp/base.dtb" /elm-marker edu,build-id)" = 42
test "$(fdtget -t u "$tmp/merged.dtb" /elm-marker edu,build-id)" = 43
if fdtget -t u "$tmp/missing.dtb" /elm-marker edu,build-id; then exit 1; fi
echo 'PASS: compile syntax, missing required property, offline overlay'
```

```bash
make dt-check
# Tùy chọn: khi đã cài công cụ dtschema phù hợp
dt-doc-validate edu,elm-marker.yaml
dt-mk-schema -j edu,elm-marker.yaml > /tmp/elm-marker-schema.json
dtc -I dts -O dtb -o /tmp/elm-good.dtb marker.dts
dtc -I dts -O dtb -o /tmp/elm-bad.dtb missing.dts
dt-validate -s /tmp/elm-marker-schema.json -l edu,elm-marker /tmp/elm-good.dtb
dt-validate -s /tmp/elm-marker-schema.json -l edu,elm-marker /tmp/elm-bad.dtb
```

## 15 · Lab two: merge an overlay offline

Compile the base with symbols, apply change.dtso to its marker label and inspect the merged marker value. The expected change is 42 to 43. The guest overlay targets root by path instead, illustrating that target-path may avoid dependence on a particular source label. Do not confuse a merged file with runtime device creation.

```dts
/dts-v1/;
/plugin/;
&mark {
    edu,build-id = <43>;
};
```

```dts
/dts-v1/;
/plugin/;
&{/} {
    elm-marker {
        compatible = "edu,elm-marker";
        edu,build-id = <42>;
    };
};
```

```bash
work=$(mktemp -d)
dtc -@ -I dts -O dtb -o "$work/base.dtb" marker.dts
dtc -@ -I dts -O dtb -o "$work/overlay.dtbo" change.dtso
fdtoverlay -i "$work/base.dtb" -o "$work/merged.dtb" "$work/overlay.dtbo"
fdtget -t u "$work/base.dtb" /elm-marker edu,build-id
fdtget -t u "$work/merged.dtb" /elm-marker edu,build-id
sha256sum "$work/base.dtb" "$work/merged.dtb"
```

## 16 · Lab three: defensive C property decoding

The checker reads an expected node identity and a binary cell from a configurable root such as a synthetic directory. It enforces the complete compatible including its terminator, exact property length, big-endian decoding and range. Compare the independently supplied expected ID. Fail closed on malformed data rather than accepting any four bytes as success.

```c
/* Read only: validate a teaching node in a supplied tree directory. */
#include <errno.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int exact(const char *root, const char *prop, unsigned char *b, size_t n)
{
    char path[4096];
    int len = snprintf(path, sizeof path, "%s/elm-marker/%s", root, prop);
    if (len < 0 || (size_t)len >= sizeof path)
        return -1;
    FILE *f = fopen(path, "rb");
    if (!f)
        return -1;
    size_t got = fread(b, 1, n, f);
    int extra = fgetc(f);
    int ok = got == n && extra == EOF && !ferror(f);
    if (fclose(f))
        ok = 0;
    return ok ? 0 : -1;
}

int main(int argc, char **argv)
{
    static const char compatible[] = "edu,elm-marker";
    unsigned char type[sizeof compatible], bytes[4];
    if (argc != 3 || !argv[2][0] || argv[2][0] == '-') {
        fprintf(stderr, "usage: marker TREE EXPECTED_DECIMAL_ID\n");
        return 2;
    }
    for (const char *p = argv[2]; *p; ++p)
        if (*p < '0' || *p > '9')
            return 2;
    char *end;
    errno = 0;
    unsigned long expected = strtoul(argv[2], &end, 10);
    if (errno || *end || expected < 1 || expected > 999)
        return 2;
    if (exact(argv[1], "compatible", type, sizeof type) ||
        memcmp(type, compatible, sizeof type) ||
        exact(argv[1], "edu,build-id", bytes, sizeof bytes)) {
        fprintf(stderr, "FAIL: marker missing or malformed\n");
        return 1;
    }
    uint32_t id = ((uint32_t)bytes[0] << 24) | ((uint32_t)bytes[1] << 16)
                | ((uint32_t)bytes[2] << 8) | bytes[3];
    if (id < 1 || id > 999 || id != expected) {
        fprintf(stderr, "FAIL: observed=%" PRIu32 " expected=%lu\n", id, expected);
        return 1;
    }
    printf("PASS: marker=%" PRIu32 "\n", id);
    return 0;
}
```

## 17 · Regression tests and malformed fixtures

The Python test creates synthetic directories matching the simple property layout, then invokes the C checker against controlled valid and invalid byte sequences. Observe return codes as well as text. Add a missing property, invalid length, wrong compatible and out-of-range value; a test oracle must reject independently known bad input.

```python
import pathlib
import subprocess
import tempfile

with tempfile.TemporaryDirectory() as tmp:
    node = pathlib.Path(tmp) / "elm-marker"
    node.mkdir()
    (node / "compatible").write_bytes(b"edu,elm-marker\0")
    prop = node / "edu,build-id"
    def check(data, expected, ok):
        if data is None:
            prop.unlink(missing_ok=True)
        else:
            prop.write_bytes(data)
        p = subprocess.run(["./marker", tmp, str(expected)], capture_output=True)
        assert (p.returncode == 0) == ok, p
    check((42).to_bytes(4, "big"), 42, True)
    check((43).to_bytes(4, "big"), 42, False)
    check(None, 42, False)
    check(b"\0\0\x2a", 42, False)
    check(b"\0\0\0\x2a\0", 42, False)
    check((42).to_bytes(4, "little"), 42, False)
    check((1000).to_bytes(4, "big"), 42, False)
    (node / "compatible").write_bytes(b"edu,elm-marker")
    check((42).to_bytes(4, "big"), 42, False)
print("PASS: marker directory fixture, stale/missing/length/endian/range/type")
```

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check dt-check clean
marker: marker.c
	$(CC) $(CFLAGS) $< -o $@
check: marker
	python3 test_marker.py
dt-check:
	sh dt-check.sh
clean:
	rm -f marker
```

```bash
make check
make clean
```

## 18 · Move the experiment into a real QEMU guest

Use a known-booting machine, kernel, rootfs and original DTB from T09. Hash the original and generate a separate merged copy containing the marker. The standalone synthetic marker lacks essential machine nodes and is not a bootable system. Inspect the guest's live tree and compare against the expected marker with actual output.

```bash
# Chạy ở thư mục lab; đặt BASE tới DTB gốc của guest đã xác minh.
test -f "$BASE"
work=$(mktemp -d)
sha256sum "$BASE"
dtc -@ -I dts -O dtb -o "$work/guest.dtbo" guest-marker.dtso
fdtoverlay -i "$BASE" -o "$work/guest.dtb" "$work/guest.dtbo"
fdtget -t u "$work/guest.dtb" /elm-marker edu,build-id
sha256sum "$work/guest.dtb"
```

## 19 · Debug: edited DTS but the property is missing

Start with discriminating hypotheses: wrong include or override, stale build output, firmware choosing a different partition, a boot fixup, or the driver inspecting another node. Check the artifact hash, path, actual boot selection and live bytes in that order. Do not immediately patch the parser or force a driver match.

| Observation | Next check |
| --- | --- |
| Edited source but old DTB value | Build/include/target |
| Good output but wrong boot hash | Packaging/partition selection |
| Good boot medium but old live marker | Boot config/fixup/overlay |
| Correct live marker but missing driver property | Path/fwnode/log |
| Correct property but wrong hardware | Binding and wiring |

## 20 · Schema validation cannot measure voltage

A seven-bit I2C address of 0x49 may be legal yet conflict with the schematic strap that selects 0x48. Similarly, a GPIO specifier may pass structural tests with incorrect electrical polarity. Validate the actual revision and component datasheet. Use safe measurements and the intended driver rather than indiscriminate bus scanning.

## 21 · Review binding and DTS patches

Require a clear description of new hardware and revision, a compatible with documented semantics and evidence that existing DTBs still work. Compare dependencies and required property changes, test examples and relevant boards, and review the final binary. A good patch is small and separates new hardware facts from driver implementation details.

## 22 · Independent marker challenge

Create three isolated cases: valid marker 42, an overlay setting 43, and a four-byte malformed or out-of-range marker. Predict each result for dtc, schema validation, fdtget and checker, then compare observations. Explain why artifact inspection alone cannot establish the independent expected identity. Preserve the original fixture.

## 23 · Engineering mindset

Independent mode: map each contract and predict positive and negative outcomes. Guided mode: investigate source, binary, handoff and parser in order. AI-assisted mode: ask for counterexamples to claims that valid dtc syntax establishes correctness or that all overlays are removable; verify against kernel overlay notes and an offline fixture.

## 24 · Interview and quiz preparation

Explain why a numeric phandle must not be hard-coded, how binding and DTB validation differ, why a property may appear in a build but not live, and how 00 00 00 2a becomes 42. Describe a realistic overlay conflict and the evidence that separates the chosen order from a faulty parser.

## 25 · Evidence handoff

Deliver exact source and schema versions, dtc and dt-schema versions, compile commands, exit status, diagnostics and hashes of original and merged blobs. Record decoded property bytes and expected ID; guest evidence includes the kernel version and live path. Mark unexecuted stages as pending. A successful host fixture is not a board acceptance result.

## 26 · References and next steps

Consult Linux v6.12 Writing Devicetree Bindings in json-schema, Devicetree Overlay Notes, Device Tree Usage Model and DTSpec flattened format. Read an upstream LED binding and its inherited schema; reproduce the validation workflow in a disposable environment. T23 moves from a described device to actual Linux driver matching and lifecycle.
