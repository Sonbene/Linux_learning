## 01 · A diagnostic command with an explicit contract

U-Boot commands are compiled into firmware and may operate before Linux exists. This lesson builds a harmless labinfo command that reports one of two synthetic bank IDs. It teaches command registration, argument validation, usage/error status and test evidence without reading or modifying actual registers, environment or storage. Use a separate U-Boot v2025.01 sandbox checkout.

## 02 · Map the mechanism and its boundary

Follow token parsing to command lookup, argument limits, handler, output and return code. Configuration and build select the object and registration metadata. Observe both host-model semantics and the actual sandbox dispatcher; either can fail independently. A command that works in sandbox has not automatically been validated on any target architecture.

```flow
U-Boot sandbox | Host-native U-Boot checks generic logic, not full silicon.
Command table | Macro registers metadata and callback, not a Linux syscall.
argc and argv | argc includes command name, argv contains parsed tokens.
CMD_RET_USAGE | Return status is a CLI contract.
Command expansion | CLI parses tokens before the handler.
Kconfig and Kbuild command | Configuration, object and linker list must agree.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| U-Boot sandbox | Host-native U-Boot checks generic logic, not full silicon. | Inspect arch/sandbox, config and version; test board separately. |
| Command table | Macro registers metadata and callback, not a Linux syscall. | Find U_BOOT_CMD and built object; verify sandbox help. |
| argc and argv | argc includes command name, argv contains parsed tokens. | Test missing, excess and exact a/b matches. |
| CMD_RET_USAGE | Return status is a CLI contract. | Read common/command.c and check conditional script behavior in sandbox. |
| Command expansion | CLI parses tokens before the handler. | Read command syntax and run sandbox-only parsing cases. |
| Kconfig and Kbuild command | Configuration, object and linker list must agree. | Check defconfig, effective config, build log and executable path. |
| Read-only contract | Specify permitted observations and side effects. | Review exact-token checks and absence of raw device access. |
| Command test | Host lookup and real dispatcher are separate checks. | Preserve host logs; mark sandbox integration pending if untested. |

## 03 · U-Boot sandbox

CONFIG_SANDBOX builds U-Boot as a native host program using sandbox drivers and emulated interfaces. It is excellent for testing command semantics and build integration. It does not run the target CPU reset sequence or prove board-specific MMIO, storage, timing or power behavior. Keep lab files and build outputs isolated from production artifacts.

## 04 · The command table and linker list

U_BOOT_CMD defines a command registration with name, maximum argument count, repeatability, callback, usage and help. Build/link registration permits dispatcher lookup according to configured commands. A macro in an uncompiled source file registers nothing. Inspect the target version's include/command.h and common command lookup path and check actual help output.

## 05 · argc, argv and exact token checks

argc includes the command name. For labinfo a, argc is two, argv[0] is labinfo and argv[1] is a. Validate argument count before dereferencing the bank token and use exact string comparisons. Missing, extra, empty or unsupported tokens must not accidentally reach a default action. Preserve the output value on failure in the host model.

## 06 · Usage, failure and success

U-Boot's CMD_RET_SUCCESS, CMD_RET_FAILURE and CMD_RET_USAGE communicate different outcomes to the dispatcher; the usage return requests the appropriate usage handling. Negative Linux errno is not automatically a valid command return. A diagnostic message is useful for humans but cannot replace the status used by scripts. Match the actual callback ABI of the target version.

## 07 · Command expansion and parsing

The CLI tokenizes and expands variables before the handler receives argv. The simple or hush parser depends on configuration and differs from full Bash syntax. The handler cannot trust an unvalidated token simply because it came from environment expansion. Separate parser tests from command validation and use exact banks rather than accepting unbounded strings or arbitrary addresses.

## 08 · Kconfig and Kbuild for commands

A symbol/config controls inclusion through Kbuild, compiling and linking the object containing the registration. The sandbox-only lab patch includes labinfo.o under CONFIG_SANDBOX in a separate copy. A production command would need a suitable dedicated Kconfig option, dependencies and maintainable help. Verify source, config, artifact and actual command list.

## 09 · Read-only diagnostics and side effects

The model returns constant bank identifiers and performs no storage or MMIO access. Real hardware reads can have clear-on-read, FIFO pop or latch effects, so a read-only command is not necessarily harmless. Define exactly what can be observed, under what ownership and state, and never add arbitrary address access to this diagnostic.

## 10 · Host unit test versus sandbox integration

The host parser tests pointer/count preconditions, exact match, return status and output preservation. It cannot establish actual command registration or shell parsing. Build the sandbox variant and check help, valid banks and invalid inputs there. Keep host and integration logs separately; compare expected return and printed output for each case.

## 11 · Calculate and represent command state

The model counts the command name in argc, so exactly one bank gives count two. Bank a and b map to independent IDs 101 and 202, not offsets in hardware. Treat result as a small state transition: only valid input writes output. Predict output before and after each trial, including a sentinel retained on rejection.

```formula
Valid token count :: argc = 1 + 1 = 2 :: command name and bank
Bank A :: id = 101 :: model constant
```

```formula
Bank B :: id = 202 :: model constant
Error after bank B :: id = 202 :: reject without changing output
```

## 12 · Scenario oracle table

Each case isolates one property: valid bank a or b, missing/extra arguments, near-match token, missing registration, misleading output or untested integration. The oracle should be independent of the handler implementation. Distinguish model return codes from actual U-Boot command status and reject the tempting assumption that printing an ID proves registration elsewhere.

| Condition | Expected result | False claim to challenge |
| --- | --- | --- |
| labinfo a | OK, ID 101 | Prefix a0 should also succeed. |
| labinfo b | OK, ID 202 | Both banks should use the same ID. |
| Missing bank | USAGE | maxargs catches missing argument automatically. |
| labinfo a b | USAGE in model | Ignore excess tokens. |
| labinfo a0 | FAIL, output unchanged | Default to an unknown bank. |
| Command missing in help | Check build identity and object/config | Change parser before verifying build. |
| Success status with error text | Fix status contract | Error text is sufficient. |
| Host test passes, sandbox not built | Host model only | Board release verified. |

## 13 · Case: labinfo a

Predict OK and ID 101 for exact token a with argc two. Verify that the output changes from its sentinel only on successful lookup. The value is an educational constant, not a bank register. Compare both return status and output, then test another token to ensure the match is not an unconditional fallback.

## 14 · Case: labinfo b

Predict OK and ID 202. This discriminates the second branch from a parser that always returns 101 or accepts any token. Use the same context and input count as the first case. A model with two valid distinct results is more diagnostic than one success-only fixture.

## 15 · Case: missing bank argument

With argc one, argv[1] is not guaranteed accessible. Predict usage rather than a crash or default bank selection. The parser checks count and pointers before examining the argument. Add a test that leaves output unchanged after a previously successful call; compare actual sandbox usage behavior and status separately.

## 16 · Case: extra argument

labinfo a b supplies three tokens, violating the exactly-one-bank contract. The model returns usage; upstream dispatcher may reject it before handler because maxargs is two. Do not silently ignore extra configuration. Test the model and real CLI, recording which layer performed rejection and that output was not changed.

## 17 · Case: near-match a0

Exact comparison rejects a0 rather than accepting the prefix a; the previous output remains unchanged. Prefix matching would create ambiguous identifiers, particularly if new banks were later added. Check empty string, uppercase and overlong strings separately against the intended contract. No unknown token should silently select a valid bank.

## 18 · Case: command absent from help

A correct host parser does not guarantee the registration object is in the sandbox binary. Check selected config, Makefile inclusion, build output, object/link registration and which executable is actually running. Compare help output after rebuilding in a separate output directory. Avoid modifying the handler just because CLI lookup never reached it.

## 19 · Case: error text accompanied by success status

If the command prints failure but returns success, an automation that checks status may continue incorrectly. Treat text and machine-readable result as distinct interfaces. Test bad inputs through the actual dispatcher and correct the return value, not only the message. Preserve the output sentinel in the model to detect accidental mutation.

## 20 · Case: host PASS without sandbox build

The host test can establish lookup semantics but not command callback ABI, registration or parser behavior. Label it HOST evidence only. To claim sandbox integration, run the exact compiled sandbox and collect help, success and failure cases. Board readiness still requires its own target test; don't upgrade evidence tier based on confidence.

## 21 · Complete model and build

The downloadable lab contains standalone model.c, Makefile and labinfo.c for the U-Boot adapter. Read the pure lookup, argument guards, output publication and assertions before running. No kernel code, physical address or live peripherals are used. Compare actual stdout and exit codes with the expected test oracle after compilation.

```c
/* Host model, not the U-Boot command ABI. */
#include <assert.h>
#include <stdio.h>
#include <string.h>

enum result { OK, USAGE, FAIL };
struct bank { const char *name; unsigned id; };
static const struct bank banks[] = { {"a", 101}, {"b", 202} };

static enum result lookup(int argc, const char *const argv[], unsigned *out)
{
    if (argc != 2 || !argv || !argv[0] || !argv[1] || !out)
        return USAGE;
    for (size_t i = 0; i < sizeof(banks)/sizeof(banks[0]); ++i) {
        if (!strcmp(argv[1], banks[i].name)) {
            *out = banks[i].id;
            return OK;
        }
    }
    return FAIL;
}

int main(void)
{
    const char *const a[] = {"labinfo", "a"};
    const char *const b[] = {"labinfo", "b"};
    const char *const invalid[] = {"labinfo", "a0"};
    const char *const too_many[] = {"labinfo", "a", "b"};
    const char *const missing[] = {"labinfo"};
    unsigned val = 999;
    assert(lookup(2,a,&val)==OK && val==101);
    assert(lookup(2,b,&val)==OK && val==202);
    assert(lookup(2,invalid,&val)==FAIL && val==202);
    assert(lookup(3,too_many,&val)==USAGE && val==202);
    assert(lookup(1,missing,&val)==USAGE && val==202);
    puts("PASS: a=101, b=202; invalid, excess and missing rejected");
}
```

```c
/* U-Boot v2025.01 sandbox-only teaching command. Build in sandbox checkout. */
#include <command.h>
#include <stdio.h>
#include <linux/string.h>

static int do_labinfo(struct cmd_tbl *cmdtp, int flag, int argc, char *const argv[])
{
    unsigned int id;
    (void)cmdtp;
    (void)flag;
    if (argc != 2)
        return CMD_RET_USAGE;
    if (!strcmp(argv[1], "a"))
        id = 101;
    else if (!strcmp(argv[1], "b"))
        id = 202;
    else
        return CMD_RET_FAILURE;
    printf("bank=%s id=%u\n", argv[1], id);
    return CMD_RET_SUCCESS;
}
U_BOOT_CMD(labinfo, 2, 1, do_labinfo,
           "show fixed teaching-bank ID",
           "a|b - select one simulated bank");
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
cd labs/t33
make check
```

## 22 · Walkthrough and negative tests

The model checks pointer and count validity, compares the exact bank strings and writes the result only on match. main starts with sentinel 999, observes 101 then 202 and confirms rejection preserves 202. The U-Boot adapter maps its handler result to the command ABI. Test malformed arguments and explain which guard catches each.

```flow
Contract | Host-native U-Boot checks generic logic, not full silicon.
Implementation | argc includes command name, argv contains parsed tokens.
State | Return status is a CLI contract.
Verification | Check defconfig, effective config, build log and executable path.
Regression | Run an independent negative oracle in an isolated copy.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| labinfo a | OK, ID 101 | Compare exact strings a and a0. |
| labinfo b | OK, ID 202 | Verify distinct mapping. |
| Missing bank | USAGE | Test argc=1 at the lookup. |
| labinfo a b | USAGE in model | Check maxargs and handler separately. |

## 23 · Sandbox integration and build evidence

Use an isolated U-Boot v2025.01 checkout. Build sandbox_defconfig and baseline, copy the educational adapter into the local cmd directory and add its sandbox-only rule, then rebuild with the exact output tree. Follow the supplied commands, inspect help and valid/invalid calls. Do not flash any image or treat missing tools as a passed integration.

## 24 · Debug and root cause analysis

A colleague claims board release is verified because the host test passed. Counter with a staged evidence chain: correct source, config, object, running sandbox, invocation behavior and target-specific acceptance. For a missing command isolate build/lookup from parser logic; for a wrong return isolate handler from dispatcher. Record a minimal reproduction and regression test.

```flow
Symptom | Host test passes, sandbox not built
Unsupported claim | Board release verified.
Contract | Host model only
Discriminator | Build the v2025.01 sandbox and test help and arguments; record actual results.
Regression | In a copy, replace exact match with prefix match; the a0 assertion must fail. Restore and recheck a, b and argument count.
Evidence | Report host, guest and hardware limitations.
```

## 25 · Engineering mindset

Independent: design parser from its argument/output/status contract first, then predict uppercase, empty and extra-token behavior. Guided: follow parser, lookup, count guard and exact match before viewing the solution. AI-assisted: review failure status, pointer validity and configuration assumptions using v2025.01 headers and tests; reject arbitrary diagnostic hardware access.

## 26 · Interview and next step

Explain sandbox versus board, U_BOOT_CMD versus Kconfig, why argc includes name, when to return usage and how command expansion precedes handler. Demonstrate negative input preserving output and distinguish host from sandbox and board evidence. Consult U-Boot command and sandbox docs. T34 revisits register semantics and recovery without unsafe target writes.
