## 01 · Read kernel incidents as engineering evidence

An Oops is not a synonym for a null pointer bug. Review exception type, fault address, PC, context, call trace and exact kernel artifact before hypothesizing cause. A trace is an observation at one point rather than complete history. This chapter uses benign synthetic symbol mapping and a small host program, not deliberate real kernel crashes.

## 02 · Map an incident from observation to RCA

Capture raw logs with run identity, classify warning or exception, associate the precise kernel/module build, normalize addresses under the architecture, map symbols and examine code/context. Then seek reproducible evidence for root cause and a minimal regression test. Source line mapping narrows investigation but does not establish what corrupted state earlier.

```flow
Oops, WARN, panic | Severity and effects differ; not every trace is panic.
PC, LR and registers | PC identifies instruction, registers show machine state.
Call trace | Unwind shows recoverable frames, not entire history.
Symbol + offset | Symbol-relative offset differs from absolute address/source line.
vmlinux and modules | Use exact matching unstripped artifacts.
KASLR and normalization | Runtime address can be relocated.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| Oops, WARN, panic | Severity and effects differ; not every trace is panic. | Read bug-hunting and parameters, identify first fault and config. |
| PC, LR and registers | PC identifies instruction, registers show machine state. | Compare architecture, instruction, exception and exact build. |
| Call trace | Unwind shows recoverable frames, not entire history. | Review caller/callee, context, ownership and unwind confidence. |
| Symbol + offset | Symbol-relative offset differs from absolute address/source line. | Check build ID, offset, size, symbol and module. |
| vmlinux and modules | Use exact matching unstripped artifacts. | Compare SHA256, readelf build ID and paths. |
| KASLR and normalization | Runtime address can be relocated. | Use applicable decoder and verified mapping; preserve private addresses. |
| Taint and log provenance | Taint is context, not necessarily cause. | Compare version-specific flags and first occurrence. |
| Crash capture and RCA | Missing capture and symbol mismatch can mislead. | Preserve first error, exact build, safe reproduction and regression. |

## 03 · WARN, Oops and panic

WARN reports a diagnostic condition and may include trace; kernel may continue depending on policy such as panic_on_warn. An Oops denotes a serious exception or detected error; continuation depends on context and settings and may leave compromised state. Panic stops normal kernel execution and may trigger configured recovery. Preserve severity and context rather than assuming all reports behave identically.

## 04 · PC, LR, exception registers and fault address

The program counter identifies the executing instruction, while the fault address can be the memory address that instruction attempted to access. ARM/AArch64 logs can report LR or ELR and architecture-specific exception registers; x86 has different nomenclature. Decode the instruction and operand with the actual architecture and build. A zero address suggests a class of problems but is not itself an RCA.

## 05 · Call trace and unwind limitations

An unwind represents recoverable stack frames, often with symbol names/offsets. Compiler inlining, optimization, unwinder configuration, frame pointers and stack corruption can hide or distort frames. Return addresses may refer to after a call rather than its exact source statement. Use the trace as a lead alongside first failure, register context and source, not as a definitive causal sequence.

## 06 · Symbol plus offset

A frame such as reader+0x20/0x80 describes a byte displacement from a reported symbol start and size. Require offset smaller than size under the fixture contract, and match artifact identity. DWARF may map one address to multiple inlined source frames or none. Symbol offsets are not absolute runtime addresses or guaranteed source-line numbers.

## 07 · vmlinux and module artifacts

Use exact matching unstripped vmlinux and module ELF files with symbols and debug information where available. A compressed boot Image is not a substitute. Modules can relocate separately from the core kernel. Preserve build ID, revision, config, compiler and artifact hash; matching symbol name or uname release string alone does not guarantee an identical layout.

## 08 · KASLR and address normalization

Kernel relocation and KASLR can alter runtime addresses between boots. Already symbolized offsets may be useful, while raw addresses require trustworthy mapping for that specific boot and module/section. Never guess a relocation base from a different log or disable protection just to get an address. Use authorized existing evidence and version-specific tools to calculate the appropriate mapping.

## 09 · Taint and log provenance

Taint flags annotate conditions such as particular module provenance or a previous warning, according to the kernel's versioned taint table. They may remain until reboot even if a module unloads. A flag is diagnostic context, not a verdict about the bug. Preserve timestamp, boot ID, complete prefix and exact artifact evidence before interpreting.

## 10 · Capture, preservation and root cause

pstore can preserve selected crash records with configured platform backend; kdump needs appropriate crash kernel and reserved memory setup. Neither guarantees a complete trace for every failure. Use approved existing logs or official examples, preserve raw data and redact unrelated sensitive records. Compare reproduction, first observable divergence and alternative hypotheses before changing code.

## 11 · Address and offset arithmetic

Calculate normalized symbol address only after validating matching identity, known symbol range and non-overflowing arithmetic. Under this fixture, an offset equal to reported size lies outside the half-open range. Address arithmetic can locate an instruction, but does not establish the source of invalid data or object lifetime. Predict positive and negative matches first.

```formula
Reader offset :: 0x20 = 32 :: bytes
Reader size :: 0x80 = 128 :: bytes
```

```formula
Range :: 32 < 128 :: accept if build/name/size match
Boundary :: 128 = 128 :: reject exclusive end
```

## 12 · Scenario matrix and interpretation

Distinguish warning severity, invalid data address, valid and invalid offsets, mismatched build, raw module runtime mapping and taint. Each example is synthetic, not a captured event. The matching oracle validates build, symbol, size and offset; a correct mapping is necessary for analysis but insufficient proof of cause or fix.

| Condition | Expected result | False claim to challenge |
| --- | --- | --- |
| WARN, guest continues | Investigate invariant | No panic means no error. |
| Fault address zero, PC reader+0x20 | Need instruction/register evidence | PC must be zero. |
| reader+0x20/0x80 build A | Valid fixture range | Exact source line already proven. |
| reader+0x80/0x80 | Reject | Exclusive end is valid. |
| Same symbol and offset in build B | Reject identity mismatch | Name and offset enough. |
| Module raw address | Need module and mapping | vmlinux alone sufficient. |
| Taint flag | Context; find first event | Taint equals root cause. |
| Two frame fixture passes | Matcher only | Release real kernel fix. |

## 13 · Case: WARN with guest still running

A warning can be emitted without immediate panic; behavior depends on context and configuration. Continued execution does not prove a healthy or supported state. Preserve the warning and its preceding logs. Determine whether later failures could be consequences, and record any policy that promotes warnings to panic.

## 14 · Case: fault address zero, PC reader+0x20

Zero may indicate a null-derived access, but verify the instruction and relevant register/operand. PC identifies the execution site, not the referenced address. An earlier lifetime or validation bug may have supplied the bad pointer. Form alternative hypotheses and inspect the matching code instead of immediately adding a null check to the reported frame.

## 15 · Case: reader+0x20/0x80 from build A

Offset 0x20 is within a symbol of size 0x80. With the exact build identity and symbol table, the model permits mapping. Calculate the address and compare the instruction/disassembly when real symbols are available. Even a valid map does not imply every source line or caller is uniquely recoverable.

## 16 · Case: reader+0x80/0x80

The offset equals the size, outside the half-open symbol extent in the model. Reject the match rather than attributing it to the final byte. In real unwinding, return addresses and symbolization conventions need precise interpretation, so keep the original trace and tool context. The fixture intentionally enforces a simple bounded contract.

## 17 · Case: same symbolic frame in build B

Two builds can contain equal symbol names and reported sizes yet differ in instruction addresses, compiler decisions or source mapping. Reject a mismatched identity even if offset appears valid. Compare hashes/build IDs before mapping. A wrong symbol file may produce a plausible but entirely unrelated source location.

## 18 · Case: raw module runtime address

Unlike a normalized symbol offset, a module address requires its corresponding boot/runtime load mapping and section-relative information. Verify module identity, address range and relocation evidence before converting it to a meaningful object address. Do not assume vmlinux covers all module code or that core KASLR relocation also describes module placement.

## 19 · Case: tainted crash log

Decode taint bits against the running kernel version, then record them as context. A prior warning or external module flag may be relevant to investigation, but the fault can originate elsewhere. Establish actual reproducer and first failing invariant. Removing the module does not necessarily clear historical taint before reboot.

## 20 · Case: two synthetic frames map successfully

A passing model verifies its local matching contract. It has no actual Oops, unwind, kernel symbols or runtime relocation. Do not ship a fix merely because two fixture frames matched. Use the separate benign host symbols exercise to practice ELF tools, then apply the method to authorized real evidence when available.

## 21 · Complete mapping model and tools

Read the source and Makefile for the bounded matching logic and separate symbols.c host program. Predict two successful frame matches and rejected identity/range cases before compiling. Inspect the supplied output and actual status. The code contains no kernel fault injection and does not establish runtime Linux addresses or architecture-specific unwind behavior.

```c
/* Synthetic symbol fixture; no kernel crash or live address lookup. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

struct symbol { const char *build,*name; uint64_t size; };
static bool match(const struct symbol *s,const char *build,const char *name,
                  uint64_t off,uint64_t reported_size)
{
    return !strcmp(s->build,build) && !strcmp(s->name,name) &&
           s->size==reported_size && off<s->size;
}
int main(void)
{
    const struct symbol a={"fixture-A","reader",0x80};
    const struct symbol b={"fixture-A","worker",0x120};
    assert(match(&a,"fixture-A","reader",0x20,0x80));
    assert(match(&b,"fixture-A","worker",0x40,0x120));
    assert(!match(&a,"fixture-B","reader",0x20,0x80));
    assert(!match(&a,"fixture-A","reader",0x80,0x80));
    assert(!match(&a,"fixture-A","reader",0x20,0x90));
    puts("PASS: 2 frames mapped to synthetic identities; wrong build rejected");
}
```

```c
/* Userspace, debug symbol inspection only. */
#include <stdio.h>
static int worker(int n) { return n + 1; }
int main(void) { printf("%d\n", worker(41)); return 0; }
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
.PHONY: symbols-check
symbols: symbols.c
	$(CC) -std=c11 -O0 -g -Wall -Wextra -Werror $< -o $@
symbols-check: symbols
	./symbols
	nm -n symbols | grep ' worker$$'
```

```bash
cd labs/t37
make check
```

## 22 · Walkthrough and negative tests

match checks build, symbol, reported size and offset bounds before returning an address. main exercises known positive and negative frames. The separately built host worker function gives a benign ELF for nm, readelf, objdump and addr2line practice. Link-time addresses in that executable are not actual kernel addresses and must not be mixed across builds.

```flow
Contract | Severity and effects differ; not every trace is panic.
Implementation | Unwind shows recoverable frames, not entire history.
State | Symbol-relative offset differs from absolute address/source line.
Verification | Use applicable decoder and verified mapping; preserve private addresses.
Regression | Run an independent negative oracle in an isolated copy.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| WARN, guest continues | Investigate invariant | Check first warning and policy. |
| Fault address zero, PC reader+0x20 | Need instruction/register evidence | Inspect exact disassembly and access. |
| reader+0x20/0x80 build A | Valid fixture range | Match build, analyze debug info. |
| reader+0x80/0x80 | Reject | Assert boundary. |

## 23 · Offline symbol lab and source review

Run make check and make symbols-check in the lab copy. Compare readelf build information, nm symbol, objdump disassembly and addr2line source for the exact host file. Read Linux v6.12 bug-hunting and taint documentation; use official sample reports when no permitted log is available. Never generate a real panic to obtain practice data.

## 24 · Debug and RCA workflow

If a model passes but a proposed real fix is unverified, record incident/build identity and separate hypotheses for mapping, failing access and earlier lifetime/concurrency. Identify evidence that falsifies each hypothesis. Trace first divergence, capture reproduction safely if authorized, make one minimal correction and add a focused regression. State untested kernel/guest/hardware layers.

```flow
Symptom | Two frame fixture passes
Unsupported claim | Release real kernel fix.
Contract | Matcher only
Discriminator | If available inspect an existing approved guest trace and exact build; otherwise pending.
Regression | Remove build identity guard in a copy; mismatch fixture must fail. Restore and test exclusive end.
Evidence | Report host, guest and hardware limitations.
```

## 25 · Engineering mindset

Independent: resolve two host symbols and their offsets with artifact hash, then show a different build is not acceptable. Guided: classify log, verify build, normalize, map and inspect instruction and object lifetime. AI-assisted: challenge a confident diagnosis from one frame or taint flag; request alternatives and verify against exact source and preserved evidence.

## 26 · Interview and next step

Explain WARN/Oops/panic, PC versus fault address, call trace limitations, symbol+offset and build identity. Describe when raw module addresses need relocation evidence and what taint does not prove. Design a root-cause workflow with official docs, benign tools and regression. T38 investigates interrupt execution context and asynchronous teardown where many lifetime failures begin.
