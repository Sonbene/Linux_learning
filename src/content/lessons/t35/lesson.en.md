## 01 · The sensor side of P4

A temperature sensor is more than a text file. The electrical bus, address, protocol, register encoding, kernel adapter/client and hwmon interface each have distinct prerequisites. Use a standard kernel driver where available rather than competing for raw access. The TMP102 normal-mode example applies datasheet encoding to a synthetic adapter model, not a claim about a connected board.

## 02 · Map the sensor chain

Trace a measured quantity through sensor conversion, register format, bus transaction, kernel client, hwmon attribute, application parser and validity/time policy. A syntactically valid temperature is not necessarily fresh or from the intended device. Keep wiring, driver binding, data decoding and application acceptance as separate evidence layers.

```flow
I2C open-drain | SDA/SCL normally require pull-ups; devices pull low or release.
I2C address and ACK | The seven-bit address is distinct from the R/W bit.
I2C adapter and client | Controller is adapter; addressed peripheral is client.
Register protocol | Sensor register contains a data encoding, not Celsius directly.
hwmon ABI | Standard driver exposes temperature in millidegrees Celsius.
Sample validity | Separate last valid value, timestamp and validity.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| I2C open-drain | SDA/SCL normally require pull-ups; devices pull low or release. | Read schematic/datasheet; measure only approved hardware. |
| I2C address and ACK | The seven-bit address is distinct from the R/W bit. | Compare wiring and transaction capture; no blind bus scans. |
| I2C adapter and client | Controller is adapter; addressed peripheral is client. | Inspect sysfs and tmp102.c, parent, driver and compatible. |
| Register protocol | Sensor register contains a data encoding, not Celsius directly. | Calculate positive/negative steps, check mode and byte order. |
| hwmon ABI | Standard driver exposes temperature in millidegrees Celsius. | Check name, parent, attribute unit, errors and driver ownership. |
| Sample validity | Separate last valid value, timestamp and validity. | Test missing data, wrong identity, overflow and stale boundary. |
| SPI and UART | Transports differ in wiring and framing. | Review timing, binding, mode and clock. |
| Bus errors and physical evidence | Userspace errno does not establish bus root cause. | Compare topology, return status, kernel log and authorized waveform. |

## 03 · I2C open-drain signaling

I2C SDA and SCL are normally open-drain lines held high by appropriate pull-ups. Devices pull low or release; any active low dominates. Rise time depends on resistance, capacitance and topology, while sink current and voltage limits constrain the design. Consult actual components and schematic for compatible timing and voltage; a model cannot verify electrical behavior.

## 04 · Address, read/write and acknowledgement

A seven-bit address differs from the wire byte including the R/W bit. START, address, data, ACK/NACK and STOP are protocol events. ACK means the receiver pulls SDA low during the acknowledgement clock; NACK can indicate an unavailable address, device state or normal end of read. Use the address form required by the Linux API, not a pre-shifted value.

## 05 · Adapter, client and driver

An adapter represents an I2C controller/bus, a client represents an addressed peripheral. Firmware may describe compatible and reg for clients, and driver matching follows device model rules. Bus numbers can change with adapters and muxes. i2c_transfer returns a count or negative error; check expected completion and device capability rather than assuming any nonnegative result means all messages transferred.

## 06 · Decode the register protocol

The TMP102 normal mode reports signed 12-bit two's-complement data in the upper bits of a two-byte word, with 0.0625 degrees Celsius per step. Extended mode uses a different encoding. Assemble wire bytes in specified order, isolate bits and sign-extend deliberately. A raw register value is not Celsius and host endianness must not determine the decoding.

## 07 · The hwmon text ABI

A typical temperature input attribute temp1_input reports integer millidegrees Celsius, for example 25000 represents 25 degrees. This is a sysfs value, not a continuous event stream; driver refresh/cache behavior may affect age. Identify the sensor using name and stable parent identity, not merely enumeration number. Handle unreadable, missing and malformed data as invalid rather than fresh.

## 08 · Sample validity and freshness

Keep identity, value, monotonic timestamp and validity separate. The lab accepts a bounded signed decimal value in a chosen product range of -40000 through 125000 m°C. Check conversion errno, end pointer and full trailing format. Reject backward time; age of 500 ms or more is stale. Never attach a fresh timestamp to a previously failed observation.

## 09 · Contrast I2C, SPI and UART

SPI commonly uses clock, chip select and separate or combined data lines; mode governs clock polarity/phase and there is no universal I2C-like address/ACK. UART uses asynchronous frames, baud and agreed start/stop/parity settings. Compare topology, throughput, pin needs, timing, protocol and component support. Transport success does not prove interpretation of register data.

## 10 · Bus errors and physical evidence

A user-space ENOENT for a missing hwmon path is not an electrical NACK. Controller and driver errors may reflect NACK, timeout, power state, wiring or transfer constraints; errno interpretation is implementation-dependent. Start with identity and binding, then exact transaction/log evidence and approved measurements. Avoid raw polling or scanning a bus with an active owner.

## 11 · Calculate signed temperature and age

Extract the upper 12-bit field, then subtract 4096 when its sign bit is set. Multiply steps by 0.0625 degrees to get Celsius; hwmon text is already in millidegrees and must not be scaled twice. For elapsed time compare nondecreasing timestamps within a common monotonic clock. Predict fresh and stale boundaries before executing the model.

```formula
Write address byte :: 0x48 × 2 = 0x90 :: wire byte, not client ID
Signed raw :: 4080 − 4096 = −16 :: normal 12-bit field
```

```formula
Temperature :: −16 × 0.0625 = −1 :: degrees Celsius
Freshness :: 600 − 100 = 500 :: ms, stale at boundary
```

## 12 · Scenario table and acceptance oracle

Separate decoding, text parsing, identity, stale time and transport hypotheses. Use independent expected values for positive 25°C and negative -1°C, valid 25000-m°C text, invalid path/identity and exact expiry age. Observe that numeric parsing, freshness and device identity are separate validity gates; a passing host model does not establish any physical transaction.

| Condition | Expected result | False claim to challenge |
| --- | --- | --- |
| Raw 0x1900 normal mode | 400 steps, 25°C | 0x1900 means 6400°C. |
| Raw 0xff00 normal mode | -16 steps, -1°C | 4080 positive steps. |
| temp1_input 25000 newline | 25000 m°C, 25°C | 25000°C. |
| Wrong identity or missing file | Invalid sample | Refresh timestamp on stale data. |
| Timestamp 100, now 599/600 | Fresh at 599, stale at 600 | Age 500 still fresh. |
| Text 25C or overflow | Reject | strtol prefix means success. |
| I2C NACK | Investigate transaction | Scan all addresses. |
| hwmon0 changes after restart | Discover by stable identity | Hard-coded index always valid. |

## 13 · Case: normal raw word 0x1900

Shift the word right four to get 0x190, decimal 400 steps. The sign bit is clear, so multiply by 0.0625°C to obtain 25°C. Treating 0x1900 as a direct integer temperature gives an incorrect result. Verify a second value and compare mode-specific field positioning from the datasheet.

## 14 · Case: normal raw word 0xff00

The upper field 0xff0 equals 4080 unsigned; the 12-bit sign bit is one, so subtract 4096 to get -16 steps. That corresponds to -1°C. Unsigned conversion produces a large false positive and could trigger policy incorrectly. Use an explicit signed conversion and a negative fixture to test it.

## 15 · Case: temp1_input contains 25000 and newline

Interpret the decimal text as 25000 millidegrees Celsius, or 25°C. Validate the complete allowed representation, range and file identity. Do not multiply by 1000 again or treat the value as raw sensor register bits. Record the input bytes and converted units separately when debugging application thresholds.

## 16 · Case: wrong identity or missing attribute

A different sensor with the same attribute name does not satisfy the expected identity. A missing or unreadable file yields invalid input even if a last value remains in memory. Mark validity false and propagate appropriate evidence; never present cached data as newly measured. Test identity and read errors separately.

## 17 · Case: timestamps 100, 599 and 600 ms

At now 599 the last observation at 100 has age 499 ms and is fresh under the model. At now 600 age equals 500 and is stale. A time earlier than 100 is invalid. This exact inclusive boundary prevents stale data from being accepted for an extra evaluation; test both sides and regression.

## 18 · Case: malformed text and overflow

A conversion routine may parse a valid prefix such as 25 from 25C while leaving unconsumed characters. Check the end pointer, errno and allowed suffix and range. An overflowing integer is invalid regardless of its prefix. The fixture accepts a simple signed decimal text contract, not an exhaustive strict lexical grammar.

## 19 · Case: NACK on I2C

A NACK during address or data phase is evidence about a particular transaction, not proof of a missing sysfs file. Check addressing convention, power state, timing, driver status and actual bus trace where authorized. A blind probe of every address can have unintended side effects, especially with bound drivers. Preserve the first observed error.

## 20 · Case: hwmon number changes on restart

Enumeration can change when devices register in another order. Discover the intended hwmon device via expected name and parent topology, handle ambiguous matches and revalidate before use. Avoid hard-coding hwmon0. Simulate two directory identities and test that the adapter refuses a wrong or duplicate match rather than returning another sensor's plausible value.

## 21 · Complete model source and build

The host fixture includes raw_steps, text decoding and freshness helpers with assertion-based tests. Read the exact C/Makefile and compare positive and negative samples to independently computed results. It runs without accessing an I2C controller, sensor, kernel or board. The real driver already implements register access; the model teaches conversion and policy.

```c
/* Offline contract: bounded hwmon text, stable identity, monotonic freshness. */
#include <assert.h>
#include <errno.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct sample { int64_t milli; uint64_t when; bool valid; };
static bool decode(const char *id, const char *text, uint64_t now, struct sample *s)
{
    *s=(struct sample){.when=now};
    if (!id || strcmp(id,"tmp102@fixture0") || !text || !*text) return false;
    char *end;
    errno=0;
    long v=strtol(text,&end,10);
    if (end==text || errno || strcmp(end,"\n") || v < -40000 || v > 125000)
        return false; /* product fixture limit, not driver datasheet limits */
    s->milli=v; s->valid=true;
    return true;
}
static bool fresh(struct sample s,uint64_t now)
{
    return s.valid && now>=s.when && now-s.when<500;
}
/* TMP102 12-bit normal mode, two's-complement, upper 12 bits. */
static int raw_steps(uint16_t raw)
{
    unsigned u=raw>>4;
    return (u & 0x800u) ? (int)u-4096 : (int)u;
}
int main(void)
{
    struct sample s;
    assert(raw_steps(0x1900)==400); /* 25 C */
    assert(raw_steps(0xff00)==-16); /* -1 C */
    assert(decode("tmp102@fixture0","25000\n",100,&s) && s.milli==25000);
    assert(fresh(s,599) && !fresh(s,600) && !fresh(s,99));
    assert(decode("tmp102@fixture0","-1000\n",101,&s) && s.milli==-1000);
    assert(!decode("wrong","25000\n",102,&s) && !s.valid);
    assert(!decode("tmp102@fixture0",NULL,103,&s) && !s.valid);
    assert(!decode("tmp102@fixture0","25C\n",104,&s) && !s.valid);
    assert(!decode("tmp102@fixture0","9999999999999999999999\n",105,&s));
    assert(!decode("tmp102@fixture0","130000\n",106,&s));
    assert(!decode("tmp102@fixture0","\n",107,&s));
    puts("PASS: signed raw conversion, identity, strict text/range and freshness");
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
cd labs/t35
make check
```

## 22 · Walk through validity and parsing

decode initializes output invalid with a timestamp, checks expected fixture identity, conversion, trailing newline and product range before marking valid. strtol permits sign and leading whitespace; the documented model is not a byte-perfect lexical grammar. raw_steps decodes the upper twelve bits using subtraction for sign. Review assertions for malformed, backward and boundary input.

```flow
Contract | SDA/SCL normally require pull-ups; devices pull low or release.
Implementation | Controller is adapter; addressed peripheral is client.
State | Sensor register contains a data encoding, not Celsius directly.
Verification | Test missing data, wrong identity, overflow and stale boundary.
Regression | Run an independent negative oracle in an isolated copy.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| Raw 0x1900 normal mode | 400 steps, 25°C | Test raw_steps and scale. |
| Raw 0xff00 normal mode | -16 steps, -1°C | Check negative sign extension. |
| temp1_input 25000 newline | 25000 m°C, 25°C | Check ABI and parsing. |
| Wrong identity or missing file | Invalid sample | Test wrong ID and NULL. |

## 23 · Connect to source and real environment

Read the TMP102 datasheet and Linux v6.12 drivers/hwmon/tmp102.c, hwmon sysfs ABI and I2C protocol. Observe only an authorized guest/board's existing hwmon names and parent links; read the exact intended attribute when permitted. Use fixture instead if unavailable. Do not bypass an owned sensor using raw register operations or indiscriminate scans.

## 24 · Debug identity changes and RCA

If an application works before restart but reads another value afterward, compare actual parent/name, artifact identity, selected attribute and validity log. Refute the claim that hwmon0 is permanent. Separate identity failure from malformed data, stale cache and bus error. Reproduce with synthetic directory fixtures, fix the smallest responsible layer, retest and document limitations.

```flow
Symptom | hwmon0 changes after restart
Unsupported claim | Hard-coded index always valid.
Contract | Discover by stable identity
Discriminator | Read-only inventory and unique identity match; otherwise explicitly invalid.
Regression | Remove sign subtraction, inclusive expiry or identity check separately in a copy; negative, boundary or identity assertion must catch each.
Evidence | Report host, guest and hardware limitations.
```

## 25 · Engineering mindset

Independent: derive raw step conversion and exact age before running; design duplicate-identity and interrupted-read cases. Guided: inspect identity, bytes, conversion, range and timestamp in order. AI-assisted: review code for unsigned sign errors, partial conversions, stale timestamp refresh and unsafe raw access; verify against datasheet and the documented hwmon ABI.

## 26 · Interview and next step

Explain open-drain, pull-ups, 7-bit address/RW bit, ACK/NACK and adapter/client. Decode a signed sensor word and convert hwmon millidegrees; distinguish validity, time and identity. Compare I2C with SPI/UART and plan safe evidence for missing data. Use the official driver and datasheet references. T36 integrates temperature input with bounded P4 PWM output.
