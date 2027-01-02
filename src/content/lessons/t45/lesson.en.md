## 01 · Bring up a target in evidence-driven layers

Correct driver source may fail to probe because of power, clock, pinmux, Device Tree or wrong deployed image. Bring-up means proving each dependency in order rather than guessing at a register. The lesson uses synthetic I2C/TMP102 address bits and boot records; no actual board model or voltage is assumed. Confirm exact revision, schematic, datasheet, TRM and image before touching hardware. Preserve the known-good system, and distinguish host, guest and hardware evidence.

## 02 · Map the bring-up layers

A useful record links electrical setup, boot artifact identity, live topology, driver binding, protocol observation and functional sample. A visible prompt is not proof of the correct DTB; enabled DT is not bound hardware; valid-looking data is not calibrated measurement. Record independent checkpoints from the known-good baseline and isolate one variable at each stage; use physical measurements only when planned and authorized.

```flow
Board identity and power | Know the exact board revision and electrical prerequisites first.
Boot chain and artifact identity | A console line does not prove correct DTB, kernel or rootfs.
Live Device Tree and pin ownership | Enabled topology does not guarantee binding or correct mux.
I2C electrical behavior and framing | SDA/SCL open-drain signaling and ACK have specific electrical and protocol roles.
Adapter, client, driver and hwmon | Linux separates controller, addressed client and functional driver.
UART, SPI and GPIO by layer | Each bus has a different protocol and ownership contract.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| Board identity and power | Know the exact board revision and electrical prerequisites first. | Use the revision schematic and approved power/console procedure; preserve baseline. |
| Boot chain and artifact identity | A console line does not prove correct DTB, kernel or rootfs. | Compare manifest, serial capture, boot ID, kernel and app identity. |
| Live Device Tree and pin ownership | Enabled topology does not guarantee binding or correct mux. | Compare live properties, driver link, adapter, probe and documented pin ownership. |
| I2C electrical behavior and framing | SDA/SCL open-drain signaling and ACK have specific electrical and protocol roles. | Decode documented address and ninth bit; preserve capture/timebase and verify physical separately. |
| Adapter, client, driver and hwmon | Linux separates controller, addressed client and functional driver. | Compare hwmon name, device path, driver link, adapter, sample time and units. |
| UART, SPI and GPIO by layer | Each bus has a different protocol and ownership contract. | Compare config, clock, framing and owner; select a discriminating observation. |
| Incremental checkpoints and QEMU | VM verifies software but not physical wiring. | Label tier, boot ID, build hash and timestamps; promote tier only with actual tests. |
| Rollback and evidence package | Preserve the known-good system before change. | Compare artifact/configuration diff, controlled baseline and recovery; list unresolved risks. |

## 03 · Board identity and electrical prerequisites

Read exact board revision, component population, schematic, connector names and vendor procedure. Revision affects rails, clocks, straps, routing and pin use. SoC TRM cannot establish board wiring. TTL/CMOS UART and RS-232 voltage levels differ; no universal connector voltage or pull-up rail can be assumed. Verify ground, direction and levels while following the approved setup, and don't connect arbitrary supply pins. Stop if the identity or voltage limits remain unknown.

## 04 · Boot chain and artifact identity

Trace ROM/xPL, bootloader selection, kernel initialization, DT handoff, rootfs and PID1 with a specific boot ID. Capture bootloader version, kernel build/configuration, DT compatible/chosen, rootfs manifest and service identity. Live DT may include fixups/overlays, so byte equality to the on-disk DTB is not automatic. No console text could mean power/reset, earlier boot failure or missing console configuration. Record identity before branching to driver debugging.

## 05 · Live Device Tree and pin ownership

The live DT describes configured topology and resources; status=okay permits consideration but does not guarantee driver match, successful probe or correct pin state. Check compatible, reg, interrupts, clocks, regulators, pinctrl and unresolved dependencies; inspect actual device and driver links and deferred-probe evidence. Pinmux/ownership may differ from source DTS. Read back the expected live topology and compare artifacts before proposing changes.

## 06 · I2C electrical behavior and framing

Open-drain I2C signaling relies on compatible pull-ups; voltage, bus capacitance, timing and device support matter. START, address plus R/W, ACK/NACK, data and STOP have distinct meanings. A 7-bit address 0x48 becomes 0x90 write or 0x91 read in the first address byte. ACK is SDA low in the ninth clock; high is NACK and needs transaction context. Decoding synthetic bits does not measure real rise time, voltage or clock; avoid arbitrary device probing.

## 07 · Adapter, client, driver and hwmon

The controller/adapter implements bus transfers, a client represents an addressed device, and a functional driver binds using matching and initialization. hwmon exposes documented attributes and units, such as temp*_input in millidegrees. Numbered hwmon directories need not stay stable after reboot; resolve by name plus device identity. A missing node can mean mismatch, missing dependency, failed probe or configuration. Inspect documented read-only evidence before changing anything.

## 08 · UART, SPI and GPIO by layer

UART has framing, baud and electrical requirements; SPI has chip select, clock mode, bit order and device-specific protocol, not I2C-style universal ACK. A read of all 0xFF is a symptom that needs protocol, MISO and selection evidence. GPIO line offset, active polarity and pinmux are distinct; check line ownership. Do not apply an I2C scan or write arbitrary registers to diagnose SPI/GPIO, and never infer a physical fault from a single software symptom.

## 09 · Incremental checkpoints and QEMU

Use the smallest reproducible setup: established board identity and power, known-good boot, exact artifact inventory, live bus topology, bound driver, validated data and repeat boots. QEMU can check image/ABI/init and selected virtual devices, not real pull-ups, pin routing, DDR training or sensor conversion. Capture a separate run ID, version and outcome for every checkpoint. Repeating a saved log is not repeating a boot.

## 10 · Rollback and evidence package

Keep the known-good image and recovery procedure with documented revision, expected artifact hashes and access boundaries. Preserve original logs, configuration, live DT, adapter/client binding, capture and functional sample, plus timestamps/clock context and uncertainties. Redact private identifiers. Use independent boot identifiers to establish separate runs; do not relabel a synthetic capture as hardware. A structured package is useful only when backed by real observations and review.

## 11 · Decode I2C bits and measurement units

For a 7-bit addressed transaction, shift address left and set R/W. Decode 0x92 as 0x49 write; ACK is a low ninth bit. At nominal 100 kHz the period is 10 microseconds, but the synthetic capture has no timebase. Convert hwmon 22000 millidegrees to 22 °C. Keep address representation, data byte, acknowledgement and voltage/timing evidence distinct.

```formula
Address byte :: byte = 2 addr + R/W :: 0x48 times two gives 0x90; read is 0x91.
Decode :: addr = floor(byte / 2) :: 0x92 shifted right is 0x49.
```

```formula
ACK :: ACK iff SDA_bit9 = 0 :: High ninth bit is NACK; address/data context matters.
Clock interval :: T = frac(1;f) :: Nominal 100 kHz implies 10 microseconds; fixture has no timebase.
Temperature :: C = frac(temp_milli;1000) :: 22000 becomes 22 C according to hwmon units.
```

## 12 · Scenario matrix and oracle

Test revision uncertainty, boot/DT mismatch, no binding, address NACK, unstable sysfs numbering, ambiguous SPI result and reused or relabeled evidence. Each case has an expected knowledge boundary and an investigation to narrow it. Do not interpret a fixture record as authorization for changes on hardware.

| Condition | Expected outcome | Misconception to reject |
| --- | --- | --- |
| Board revision unknown | Stop before wiring | Use similar board pinout. |
| New boot log, old DT | Identity not established | Matching uname is enough. |
| Enabled node, no binding | Investigate match/resources/defer | Try writing registers. |
| 0x92 address byte, ACK high | NACK for 0x49 write | NACK proves broken sensor. |
| hwmon numbering changes | Resolve name and device identity | Fix hwmon0 across boots. |
| SPI read FF | Root cause unknown | I2C scan diagnoses SPI. |
| Three logs share boot ID | Not three independent boots | Three copies equal three runs. |
| Complete fixture labeled HW | No hardware qualification | Renaming SIM to HW proves measurement. |

## 13 · Case: unknown board revision

Stop before wiring or changing target configuration. Confirm board identity, revision-specific schematic, connector/level requirements and vendor procedure. Similar marketing names can hide hardware differences. Document the identity and recovery prerequisites; if unavailable, continue with source review or synthetic fixture only.

## 14 · Case: new boot log but an old DTB

A matching uname alone does not establish the intended hardware description. Compare configured boot artifacts and manifest, actual boot ID, live compatible/chosen properties and relevant node resources. Fixups and overlays may legitimately change the live tree; explain provenance rather than comparing an unrelated file or assuming source equals runtime.

## 15 · Case: enabled Device Tree node but no driver binding

status=okay is a prerequisite, not a probe result. Inspect bus/device identity, compatible match, configuration, driver availability, resource dependencies and deferred-probe/error logs. Check the live driver symlink or relevant subsystem state. Preserve baseline and investigate in order rather than writing registers to force a device.

## 16 · Case: address byte 0x92 and ACK high

For the fixture 0x92 represents 7-bit address 0x49 and write direction. A high ninth SDA bit is NACK, whereas the expected example address is 0x48. Check address representation, configured device, transaction stage and electrical context. It is not proof of a dead chip. The bit decoder cannot establish bus voltage or timing.

## 17 · Case: hwmon numbering changes

Use the documented hwmon name and underlying device identity to find the intended sensor, not a hardcoded hwmon0 directory. Multiple same-type devices require an additional stable path/identity. Check units and freshness separately. Test with reordered fake sysfs entries and identify failure when there is no unique match.

## 18 · Case: SPI receives FF

All-one data can arise from the device, floating/inactive lines, chip-select, mode, framing or another cause. Compare the documented transaction and selected peripheral, controller logs and permitted capture rather than assuming a universal ACK or probing with I2C tools. Record ambiguous evidence until a discriminating observation is available.

## 19 · Case: three logs with the same boot ID

Three copies of a single run do not count as three boots. Require distinct run/boot identifiers, matching artifact identity and distinct observed checkpoints. Validate consistency, capture context and provenance. A structured log record cannot independently prove an actual power cycle; report how the evidence was acquired.

## 20 · Case: a complete fixture labeled HW

Schema completeness does not transform synthetic input into measured hardware data. Mark the fixture SIM/HOST as appropriate and require actual authorized measurement, board revision and run provenance for HW. A policy check can reject wrong declared tier but cannot independently authenticate arbitrary claims.

## 21 · Complete C decoder and Python evidence fixture

The C model checks address direction, bit count/ACK and a controlled identity contract; Python exercises structured evidence and separate boot identities. Read the lab source and expected negative cases, then build in a disposable copy. These inputs are synthetic: no actual bus sampling, voltage measurement, physical reboot, pin configuration or driver probing occurs.

```c
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
/* Digital capture fixture: one address byte, then ACK/NACK. */
struct address { unsigned addr; bool read, ack; };
static bool decode(const unsigned bits[9], struct address *out)
{
    unsigned byte = 0;
    for (unsigned i = 0; i < 9; i++) if (bits[i] > 1) return false;
    for (unsigned i = 0; i < 8; i++) byte = (byte << 1) | bits[i];
    *out = (struct address){ byte >> 1, (byte & 1) != 0, bits[8] == 0 };
    return true;
}
int main(void)
{
    unsigned write_ok[9] = {1,0,0,1,0,0,0,0,0};
    unsigned read_ok[9]  = {1,0,0,1,0,0,0,1,0};
    unsigned wrong[9]    = {1,0,0,1,0,0,1,0,1};
    struct address a;
    assert(decode(write_ok, &a) && a.addr == 0x48 && !a.read && a.ack);
    assert(decode(read_ok, &a) && a.addr == 0x48 && a.read && a.ack);
    assert(decode(wrong, &a) && a.addr == 0x49 && !a.read && !a.ack);
    wrong[8] = 2; assert(!decode(wrong, &a));
    puts("PASS: 0x90 write, 0x91 read, 0x92 NACK fixture; invalid level rejected");
}
```

```python
"""Validate run identity and evidence *shape*, never certify a board."""
from copy import deepcopy

def issues(runs, tier):
    failures = []
    if tier not in ("SIM", "HW") or len(runs) != 3:
        return ["required tier and three runs"]
    ids = set()
    for r in runs:
        if r["boot"] in ids:
            failures.append("duplicate boot")
        ids.add(r["boot"])
        if r["tier"] != tier or r["board"] != "fixture-revA" or r["image"] != "fixture-v1":
            failures.append("identity mismatch")
        if not all(r.get(k) for k in ("power", "console", "live_dt", "binding", "sample")):
            failures.append("missing layer")
        if tier == "HW" and not r.get("actual_capture"):
            failures.append("no physical capture")
    return failures

def main():
    runs = [dict(boot=f"synthetic-{i}", tier="SIM", board="fixture-revA",
                 image="fixture-v1", power="model only", console="fixture",
                 live_dt="fixture", binding="fixture", sample="synthetic") for i in range(3)]
    assert not issues(runs, "SIM")
    assert issues(runs, "HW")
    wrong = deepcopy(runs)
    wrong[1]["image"] = "other"
    assert "identity mismatch" in issues(wrong, "SIM")
    wrong = deepcopy(runs)
    wrong[2]["boot"] = wrong[0]["boot"]
    assert "duplicate boot" in issues(wrong, "SIM")
    del wrong[0]["sample"]
    assert "missing layer" in issues(wrong, "SIM")
    print("PASS: three synthetic runs; missing layer, identity and duplicate rejected; HW not qualified")

if __name__ == "__main__":
    main()
```

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 evidence.py
clean:
	rm -f model
```

```bash
cd labs/t45
make check
```

## 22 · Walk through decoding and identity

Trace the eight address bits into a byte, separate R/W from the address, then interpret the ninth bit as ACK/NACK. Compare the expected sample identity and functional range. Inspect evidence.py for required stage fields, tier validation and distinct boot IDs; a fixture may satisfy format without supporting true hardware claims. In a copy change address/ACK or repeat a boot ID and verify independent rejection. Restore the source and preserve results.

```flow
Adapter, client, driver and hwmon | Compare hwmon name, device path, driver link, adapter, sample time and units.
UART, SPI and GPIO by layer | Compare config, clock, framing and owner; select a discriminating observation.
Incremental checkpoints and QEMU | Label tier, boot ID, build hash and timestamps; promote tier only with actual tests.
Rollback and evidence package | Compare artifact/configuration diff, controlled baseline and recovery; list unresolved risks.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| Board revision unknown | Stop before wiring | Verify schematic, revision and safe levels. |
| New boot log, old DT | Identity not established | Compare manifest, boot log and live compatible/node. |
| Enabled node, no binding | Investigate match/resources/defer | Driver link, probe logs and pin ownership. |
| 0x92 address byte, ACK high | NACK for 0x49 write | Decode fixture and compare documented address; measure separately. |

## 23 · Connect guest evidence and real-board planning

Lab 2: prepare a read-only inventory of a designated guest or authorized board's boot identity, live DT, device/driver links and hwmon name/units; no arbitrary register writes or scans. If no target, build a fixture inventory. Lab 3: design an approved physical capture plan with exact revision and schematic, safe level/pull-up checks and transaction interpretation, three independent boot checkpoints and rollback. Use only provided compatible equipment; mark unavailable measurements NOT RUN.

## 24 · Debugging scenario: fixture mislabeled hardware proof

An apparently complete evidence package has no physical measurements or independent boots. Locate the origin of each item, compare run IDs and artifacts, and separate schema checks from hardware measurements. The same rule applies when wrong-address NACK is used to claim a defective chip. Investigate identity and protocol first, then documented electrical checks. Keep the original evidence and report unresolved hypotheses rather than forcing a conclusion.

```flow
Symptom | Complete fixture labeled HW
Unsupported claim | Renaming SIM to HW proves measurement.
Contract | No hardware qualification
Discriminator | Review origin and tier.
Regression | Isolate one mutation in a disposable copy and rerun the relevant independent oracle.
Evidence | Report actual tier, limitations and remaining tests.
```

## 25 · Engineering mindset

Independent: design a five-layer evidence checklist and a comparison of expected 0x48 and observed 0x49 transactions, plus distinct boot identity checks. Guided: move from documented prerequisites to boot, DT, binding, protocol and sample. AI-assisted: demand exact board revision and official references before accepting a suggested pinout or diagnosis; review assumptions, negative evidence and safe recovery. Do not upload private device logs or identifiers.

## 26 · Interviews and next steps

Explain why board revision matters, how image/live DT identity differs, how probe and binding work, how 7-bit I2C address and ACK differ, why hwmon numbering may change, how SPI FF remains ambiguous, and why repeated saved logs do not prove repeated boots. Six sessions: board prerequisites, identity, DT/binding, protocol fixture, target evidence plan, review/rollback. T46 builds a measurable performance budget.
