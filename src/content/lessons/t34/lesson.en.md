## 01 · Register semantics and recovery engineering

A TRM is a specification of access width, fields, reset state and side effects, not a list of addresses to experiment with. Build on T04 and T27 by modeling read-only, read-write, SET/CLEAR and write-one-to-clear behavior in RAM. Real bootloader recovery requires documented hardware identity, verified artifacts and a tested known-good path.

## 02 · Mechanism and evidence boundary

Trace a described register from manual to allowed operation, software request, hardware state and observation. Storage adds its own unit and persistence rules. An address calculation or returning zero does not prove a safe operation. The lab deliberately has no physical MMIO, block devices or persistent firmware state; all mutation occurs in a host struct.

```flow
Register map | TRM defines offset, width, fields and side effects.
RO/RW/W1C | Write semantics differ by field.
SET/CLEAR alias | Alias writes a mask rather than the entire word.
Alignment and width | Access must satisfy both offset and bus width.
Read side effects | Reads may affect device state.
Bytes and blocks | Storage offsets require explicit units.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| Register map | TRM defines offset, width, fields and side effects. | Compare correct revision and test invalid synthetic offsets. |
| RO/RW/W1C | Write semantics differ by field. | Calculate expected state and check manual and before/after values. |
| SET/CLEAR alias | Alias writes a mask rather than the entire word. | Compare mask and preserve unaffected bits. |
| Alignment and width | Access must satisfy both offset and bus width. | Reject invalid width/offset/bounds before mutation. |
| Read side effects | Reads may affect device state. | Consult semantics and an approved driver snapshot. |
| Bytes and blocks | Storage offsets require explicit units. | Check metadata, digest and ranges in offline files. |
| Persistent environment | RAM state and storage state have different lifetimes. | Plan recovery across identity, boot source and restore validation. |
| Recovery evidence | Restoration requires independent state and marker evidence. | Compare known-good and restored state; report missing hardware proof. |

## 03 · Register maps and namespace

An offset is a byte displacement from a documented block base and may have alignment, width and field constraints. GPIO line number or schematic pad is not a register offset. Reserved bits may require particular handling. Review the correct SoC revision and manual; this exercise's offsets and masks are synthetic, not a real peripheral map.

## 04 · RO, RW and W1C semantics

Read-only reflects state; writes may be ignored or fault on hardware. Read-write fields accept values under their contract. Write-one-to-clear clears each status bit corresponding to a written one while zero preserves that bit. Mixed-register fields can have different semantics. Rewriting the read value through a conventional RMW may clear unrelated pending status.

## 05 · SET and CLEAR aliases

Some devices supply write-only aliases for setting or clearing selected bits without reading a shared data register. Model SET ORs the mask into DATA, CLEAR ANDs its inverse. A mask specifies which bits change, not the complete new value. Not every SoC provides such an alias, and alias reads may be undefined; consult the actual manual.

## 06 · Alignment and access width

A bus or peripheral may require aligned 32-bit accesses and reject byte or halfword operations. A C type alone cannot establish hardware transaction width, ordering or endianness. Model validation rejects wrong size and misaligned offset before touching state. Do not attempt unsupported access on a board to see what happens.

## 07 · Reads can have side effects

A register read may clear status, pop FIFO data, acknowledge an event or latch an associated value. Polling or a debugger may therefore interfere with a running driver. Check the documented access semantics and owner before observing a device. In the fixture only defined readable offsets are accepted; SET/CLEAR write-only aliases are not readable state.

## 08 · Byte offsets versus block numbers

A block number requires multiplication by logical block size to produce a byte position, with overflow checks before arithmetic and bounds against the intended region. Erase granularity, image length, partition and filesystem are separate concepts. Use an ordinary file or synthetic calculation for exercises; never convert model block numbers into commands against real storage.

## 09 · Persistent environment and RAM state

Environment variables or register state in RAM may change or disappear on reset. A persistent U-Boot environment uses a configured backend whose write/erase and redundant-copy rules are platform-specific. Power loss and wrong revision may cause loss of boot access. Design verified fallback and recovery rather than modifying an unknown persistent environment.

## 10 · Recovery evidence

Restoring a RAM snapshot in the model demonstrates state restoration only. Real recovery needs a vendor-approved path, matching revision, verified image and backup, serial or other authorized evidence and acceptance after restart. Plan recovery before changing any real system. Use a disposable VM snapshot to practice repeated restoration without touching hardware.

## 11 · Quantitative register and storage examples

Use masks consistent with the fixture width: set bit zero using OR, clear bit one using AND with the complement and W1C clear only written ones. Keep offsets in bytes and block-size conversion explicit. Predict every old/new word by hand and check unchanged bits. Validate arithmetic bounds before multiplying or adding.

```formula
SET :: 0x42 OR 0x01 = 0x43 :: bit zero becomes one
CLEAR :: 0x43 AND NOT 0x02 = 0x41 :: bit one cleared
```

```formula
W1C :: 0x07 AND NOT 0x01 = 0x06 :: only clear bit zero
Block offset :: 8 × 512 = 4096 :: bytes
```

## 12 · Scenario oracle

The table distinguishes valid SET, W1C and CLEAR operations from rejected width, alignment and read/write permissions, and separates synthetic block arithmetic from restoration. Each row is an independent experiment; no row is a captured board log. Record expected old/new value, status and evidence tier, then compare actual host assertions.

| Condition | Expected result | False claim to challenge |
| --- | --- | --- |
| DATA 0x42, SET 1 | DATA 0x43 | Direct DATA=1 equivalent. |
| STATUS 7, W1C 1 | STATUS 6 | Rewrite 7 to preserve status. |
| DATA 0x43, CLEAR 2 | DATA 0x41 | XOR unrelated bits. |
| Width 2 or offset 3 | Reject, unchanged | Compiler fixes access width. |
| Direct write DATA offset 4 | Reject | Write directly for speed. |
| Read SET | Reject | Default to zero. |
| Block 8, size 512 | Offset 4096 bytes | Offset eight bytes. |
| Restore model twice | Fixture baseline restored | Board is recovered. |

## 13 · Case: SET bit zero from DATA 0x42

0x42 has bit zero clear. OR with 0x01 gives 0x43 and preserves every other bit. Writing DATA=1 would discard unrelated state if that write were permitted, and DATA is read-only in this fixture. Predict and verify the exact resulting word, not merely that a call succeeded.

## 14 · Case: W1C write one from STATUS 7

Three status bits are set. Writing mask one clears only bit zero, producing six. Writing back the entire observed status of seven would clear all three bits under W1C semantics. Use the explicit mask contract rather than treating status like ordinary RW state. Check a negative mask in the model.

## 15 · Case: CLEAR bit one from DATA 0x43

Apply AND with the complement of 0x02, yielding 0x41 while bits six and zero stay set. XOR is not equivalent: repeating XOR could set a previously clear bit, while clearing the same bit twice stays clear. Verify the fixture invariant that bits outside the mask do not change.

## 16 · Case: wrong width or misaligned offset

The model accepts four-byte aligned accesses under its synthetic contract. Width two or offset three is rejected before mutation. C casts do not repair alignment or make a peripheral support an access size. Check return status and compare all fields against the before snapshot, not merely the destination field.

## 17 · Case: direct DATA write

The fixture defines DATA at offset four as read-only while dedicated SET/CLEAR paths update its value. An attempted direct write must fail with unchanged state even when the input is a legal mask. This tests permission independently of numeric validity. Do not generalize the fixture permission to actual hardware registers.

## 18 · Case: reading SET alias

SET is a write-only operation in this model, not an alternate readable mirror of DATA. Reject an attempted read instead of returning invented zero. Preserve caller output on error. For a real device the manual might describe different behavior or side effects; the lab deliberately avoids testing unknown hardware reads.

## 19 · Case: block eight with size 512

Multiply the synthetic block index eight by 512 bytes per logical block to get byte offset 4096. The number eight itself is not a byte offset. Check whether multiplication and subsequent extent fit the numeric and region limits; this is an offline calculation and does not designate a physical disk location.

## 20 · Case: restore baseline twice

Copying the saved known-good structure back restores the synthetic state consistently, including after another mutation. Verify all fields and return behavior, not just the first register. Repeated host restoration is not evidence of a bootloader recovery, storage durability or cold-boot readiness. Record the actual scope of restoration.

## 21 · Complete source and build

The host model includes read_reg and write_reg guards, explicit synthetic register offsets and a baseline struct. Inspect the exact distributed C and Makefile; run the provided checks without privilege. Negative operations exercise width, alignment, mask and access policy. No register pointer points to physical memory and no firmware is modified.

```c
/* RAM-only synthetic register bank; no physical addresses. */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>

enum { OE=0, DATA=4, SET=8, CLEAR=12, STATUS=16 };
struct bank { uint32_t oe, data, status; };
static const uint32_t valid = UINT32_C(0xff);
static int write_reg(struct bank *b, unsigned off, unsigned width, uint32_t v)
{
    if (width != 4 || (off & 3) || (v & ~valid)) return -1;
    switch(off) {
    case OE: b->oe = v; break;
    case SET: b->data |= v; break;
    case CLEAR: b->data &= ~v; break;
    case STATUS: b->status &= ~v; break; /* W1C */
    default: return -1; /* DATA is read-only */
    }
    return 0;
}
static int read_reg(const struct bank *b, unsigned off, uint32_t *v)
{
    switch(off) {
    case OE: *v=b->oe; return 0;
    case DATA: *v=b->data; return 0;
    case STATUS: *v=b->status; return 0;
    default: return -1; /* write-only aliases */
    }
}
int main(void)
{
    const struct bank baseline = {0xff, 0x42, 0x07};
    struct bank b=baseline;
    uint32_t v=0;
    assert(write_reg(&b,SET,4,0x01)==0 && b.data==0x43);
    assert(write_reg(&b,CLEAR,4,0x02)==0 && b.data==0x41);
    assert(write_reg(&b,STATUS,4,0x01)==0 && b.status==0x06);
    assert(write_reg(&b,DATA,4,0)==-1 && b.data==0x41);
    assert(write_reg(&b,SET,2,0)==-1);
    assert(write_reg(&b,3,4,1)==-1);
    assert(write_reg(&b,SET,4,0x100)==-1);
    assert(read_reg(&b,SET,&v)==-1);
    b=baseline; assert(b.data==0x42 && b.status==7);
    b=baseline; assert(read_reg(&b,DATA,&v)==0 && v==0x42);
    puts("PASS: SET/CLEAR, W1C, RO, width, offset, mask, alias, two restores");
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
cd labs/t34
make check
```

## 22 · Walkthrough and negative testing

write_reg verifies width, alignment and legal mask before selecting an operation. OE is RW, DATA read-only, SET/CLEAR aliases manipulate DATA and STATUS is W1C. read_reg rejects write-only aliases. main performs positive operations, negative calls and two restorations. Add a test for each untouched field and document omitted concurrency, ordering and hardware behavior.

```flow
Contract | TRM defines offset, width, fields and side effects.
Implementation | Alias writes a mask rather than the entire word.
State | Access must satisfy both offset and bus width.
Verification | Check metadata, digest and ranges in offline files.
Regression | Run an independent negative oracle in an isolated copy.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| DATA 0x42, SET 1 | DATA 0x43 | Calculate OR and compare all bits. |
| STATUS 7, W1C 1 | STATUS 6 | Compare 7 & ~1 versus 7 & ~7. |
| DATA 0x43, CLEAR 2 | DATA 0x41 | Check binary result. |
| Width 2 or offset 3 | Reject, unchanged | Check guards precede mutation. |

## 23 · Source reading and recovery practice

Read U-Boot v2025.01 cmd/mem.c and memory command documentation to understand width and count without executing writes on real hardware. Use a permitted TRM to make a read-only offline semantics table. In a disposable VM test snapshot restoration with artifact identity and markers; never write persistent boot environment or flash for this exercise.

## 24 · Debug and root cause analysis

If a W1C status disappears after a broad RMW, compare issued mask, prior status and documented per-bit semantics. If model restore succeeds, do not conclude the board is recovered. Form distinct hypotheses for access contract, persistent artifact and environment. Trace expected and actual state, restore safe baseline and add a focused regression.

```flow
Symptom | Restore model twice
Unsupported claim | Board is recovered.
Contract | Fixture baseline restored
Discriminator | Identify scope, baseline hash/marker and separate guest recovery.
Regression | In a model copy replace STATUS clear with assignment; W1C test must fail. Restore then test reserved bits and unchanged state after invalid width.
Evidence | Report host, guest and hardware limitations.
```

## 25 · Engineering mindset

Independent: extend the model with bit zero, bit seven and reserved-mask vectors, then predict unchanged fields and invalid operations. Guided: map permitted offset, width, access and mask before calculation. AI-assisted: challenge generic RMW suggestions for W1C/read side effects and require official TRM semantics. Use synthetic RAM only for this challenge.

## 26 · Interview and next step

Explain offset versus address, RO/RW/W1C, why SET/CLEAR can avoid RMW, access alignment and read side effects. Calculate block-to-byte units with bounds and distinguish RAM restoration from persistent recovery. Consult the exact TRM and U-Boot documentation. T35 transfers contract-first thinking into I2C devices and the Linux hwmon ABI.
