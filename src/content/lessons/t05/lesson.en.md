## Debugging means finding a cause with evidence

Debugging starts with a violated contract, not a guess about a fix. Write the expected behavior, exact observed behavior, environment and reproducible input. Identify competing hypotheses and collect a measurement that distinguishes them. The first incorrect transition is often earlier than the function where a crash becomes visible.

A good RCA includes the root cause, evidence, smallest corrective change, regression case and limitations. A passing run without knowing the mechanism is weak evidence.

## Classify failures by when they occur

| Stage | Possible symptom | First evidence |
|---|---|---|
| Preprocessing/compilation | Missing header, type error | Compiler diagnostic and command |
| Linking | Undefined symbol | Object symbols and link order |
| Loading | Executable rejected | ELF, interpreter, architecture |
| Initialization | Resource acquisition fails | Return code, ownership state |
| Execution | Wrong data, crash, deadlock | Input, trace, stack, invariants |
| Teardown | Leak, dangling reference | Resource paths and repeated runs |

Do not choose GDB for a compile-time error or change kernel settings for a user-space parser mistake.

## Scientific debugging: hypothesis, measurement and counterexample

```flow
Observe | Record expected and actual behavior.
Reproduce | Fix input, build and environment.
Hypothesize | Propose at least two plausible explanations.
Discriminate | Measure a result that differs between hypotheses.
Correct | Modify the first violated contract.
Regress | Repeat the original and boundary cases.
```

A hypothesis should predict a measurable outcome. If changing several things makes a fault disappear, the root cause remains uncertain. Keep a controlled comparison and record negative results too.

## Prepare the binary and reproduction

Pin the source version, compiler flags, binary identity and exact input. A debug build with -g and a suitable optimization level improves source mapping and stepping, but a release-only bug may require debugging the optimized binary itself. Keep builds separate.

Use a small fixture rather than reproducing with an entire device system. Record exit status and relevant logs. The supplied decoder contains two independent defects; proving one fixed does not prove the other fixed.

```bash
cc -std=c11 -Wall -Wextra -Wpedantic -Og -g decoder.c -o decoder_dbg
file decoder_dbg
readelf -SW decoder_dbg
nm decoder_dbg
```

## Debug information, symbols and optimization

Debug information such as DWARF maps machine-code ranges and variable locations to source concepts. Symbol tables describe named objects and functions; a stripped binary may retain only necessary dynamic information. Match separate debug information to the exact built executable.

Optimization may inline functions, merge source locations, remove variables or keep values temporarily in registers. GDB's optimized out indicates that available debug information cannot recover a value at that point; it does not automatically mean the object was uninitialized. Inspect build identity, instructions and surrounding code.

```bash
cd labs/t05
cc -std=c11 -Wall -Wextra -g3 -Og -fno-inline -DBUG_LAB decoder.c -o broken
cc -std=c11 -Wall -Wextra -g -O2 decoder.c -o fast
file broken fast
readelf -SW broken | grep -E 'debug|symtab'
readelf -sW broken | grep decode
readelf -n broken
objdump -d broken | head -60
sha256sum broken fast
```

## Basic GDB: breakpoint, stepping and program state

Run GDB with the intended executable and arguments. Break at a meaningful function or line, run the fixture, inspect backtrace, select a valid frame and print relevant variables. next attempts to step over calls, step may enter them, and continue resumes execution. Source stepping can differ under optimization.

Predict the variables before inspecting them. Examine only valid memory within a live object; the debugger's ability to print an address is not proof of safe program access. Use the original command session to observe the decoder.

```bash
gdb -q ./decoder_dbg
```

```text
break main
run
list
next
step
bt
info args
info locals
print n
finish
continue
quit
```

## Under the debugger: instructions, breakpoints and frames

```flow
Executable and symbols | Load the matching artifact and debug information.
Breakpoint | Stop at a selected instruction or event.
Exception / debug trap | Kernel/debug facilities notify GDB.
Registers and stack | Recover program state and unwind frames where possible.
Resume | Restore execution and collect the next observation.
```

Software breakpoints typically temporarily replace an instruction with a trap on supported architectures; hardware breakpoints use limited debug resources. Stack unwinding depends on frame/debug information and valid stack state. Frame zero is the current stopped function and may merely be where an earlier defect is detected.

```bash
gdb -q -nx ./broken
# trong GDB:
# break decode
# run
# info args
# print n
# x/1xb src
# bt
# next
# finish
# continue
# quit
```

## Complete decoder.c: two independent defects

The fixture encodes length in its first byte and payload in the remainder. For a one-byte heartbeat {0}, declared length zero equals n-1 and must be accepted. A malformed frame {3,65} advertises three payload bytes but contains one. Guard n>0 before subtracting or reading the header.

Inspect the full intentionally faulty decoder and predict its behavior. One defect concerns heartbeat/boundary handling and the other concerns an allocated buffer on an early-return path. Correctness requires both return-code checks and independent resource evidence. Do not mistake a functional result that happens to print OK for leak freedom.

```c
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

/* This lab format has one length byte, then 0..4 bytes of payload.
 * A zero-length payload is a valid heartbeat.
 */
static int decode(const uint8_t *src, size_t n)
{
    if (!src || n == 0) return -1;
    uint8_t *scratch = malloc(4);
    if (!scratch) return -2;
    if (src[0] > 4 || src[0] != n - 1) {
#ifndef LEAK_LAB
        free(scratch);
#endif
        return -1;
    }
    for (size_t i = 0; i < src[0]; ++i) scratch[i] = src[i+1];
    int len = src[0];
    free(scratch);
#ifdef BUG_LAB
    if (len == 0) return -1;
#endif
    return len;
}

int main(void)
{
    const uint8_t heartbeat[] = {0}, good[] = {2, 65, 66}, short_frame[] = {3, 65};
    int a = decode(heartbeat, sizeof heartbeat);
    int b = decode(good, sizeof good);
    int c = decode(short_frame, sizeof short_frame);
    printf("heartbeat=%d normal=%d short=%d\n", a, b, c);
    return (a != 0 || b != 2 || c != -1);
}
```

```formula
Valid fixture length :: len = n − 1 :: Subtract only after n > 0; first byte stores length.
Heartbeat {0} :: n = 1; len = 0 :: Valid with no payload.
Truncated frame {3,65} :: n − 1 = 1 ≠ 3 :: Declares three bytes but contains one; reject.
```

```bash
cc -std=c11 -g3 -Og -fno-inline -Wall -Wextra -DBUG_LAB decoder.c -o broken
./broken; printf 'status=%s\n' "$?"
cc -std=c11 -g3 -Og -fno-inline -Wall -Wextra decoder.c -o fixed
./fixed; printf 'status=%s\n' "$?"
gdb -q -nx -batch -x inspect.gdb ./broken
```

## Crash, signals and core files

A process can receive a signal as a result of an invalid access, arithmetic fault or an external request. SIGSEGV commonly indicates a memory protection/address fault, not necessarily the location of the original bug. Kernel fault handling and signal delivery are architecture-dependent.

A core file may contain program memory and other sensitive data. Use only disposable fixtures and follow the system's core-dump policy. Match the executable and libraries when inspecting a core; avoid changing global system settings merely to obtain one.

## From CPU exception to signal and crash report

A faulting instruction enters architecture-specific exception handling. The kernel determines whether a recoverable condition such as a valid demand-page fault exists; otherwise it can arrange signal delivery to the affected user-space task. Default signal disposition may terminate the process. Debuggers can observe these stops.

Use the sample commands to inspect the exact signal, program counter, backtrace and input. Diagnose the precondition that failed before the fault. A backtrace with mismatched symbols or corrupt frames is not authoritative.

```bash
# Chỉ khi có core fixture của mình và exact executable:
gdb -q -nx ./broken ./core.debug-fixture
# bt full
# info threads
# thread apply all bt
```

## Memory debugging tools complement each other

Compiler warnings and static analysis identify some invalid patterns without executing them. AddressSanitizer instruments selected memory accesses and detects many out-of-bounds or use-after-free operations. UndefinedBehaviorSanitizer detects configured classes of undefined behavior. Memcheck observes program execution and memory state using dynamic instrumentation.

Each tool has blind spots, runtime cost and platform constraints. Run fixtures with the appropriate build flags and preserve exact diagnostics. A clean result means no supported violation was detected on the executed paths, not that all paths are safe.

```bash
cc -g -O1 -fno-omit-frame-pointer -fsanitize=address,undefined \
    decoder.c -o decoder_san
./decoder_san
```

## ASan, UBSan and Memcheck at different layers

| Tool | Typical strength | Important limit |
|---|---|---|
| ASan | Redzones, out-of-bounds, use-after-free | Needs compatible instrumentation/runtime |
| UBSan | Selected invalid arithmetic/type operations | Not a complete UB detector |
| Memcheck | Invalid accesses, uninitialized data use, leak categories | Slower; platform and instruction support vary |
| GDB | Inspect exact stopped state | Not comprehensive memory checking |

Memcheck's definitely lost means no pointer to a block was found under its analysis; still reachable differs from a proven leak. Check a process's lifetime policy rather than classifying every reachable allocation as a defect. Follow the supplied commands; do not intentionally exhaust actual system memory.

```bash
cc -std=c11 -g -O1 -fno-omit-frame-pointer \
  -fsanitize=address,undefined decoder.c -o asan-fixed
./asan-fixed
cc -std=c11 -g -O0 -DLEAK_LAB decoder.c -o leaky
cc -std=c11 -g -O0 decoder.c -o clean
valgrind --leak-check=full --show-leak-kinds=definite \
  --errors-for-leak-kinds=definite --error-exitcode=77 ./leaky
valgrind --leak-check=full --show-leak-kinds=definite \
  --errors-for-leak-kinds=definite --error-exitcode=77 ./clean
```

## Error unwind as a resource state machine

```flow
Acquire A | Check success before recording ownership.
Acquire B | Requires valid A.
Operation | Validate and use owned resources.
Failure | Release only resources acquired so far.
Success | Transfer or release resources according to the contract.
Exit | Verify no unintended ownership remains.
```

The example models acquisition and controlled failure. Reverse order matters if B depends on A. Centralized cleanup labels often make the ownership states easier to audit than duplicated early-return cleanup. Inspect the code and output for every injected failure path, including successful acquisition followed by a later failure.

```c
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum outcome { SUCCESS, INJECTED, REAL_ERROR };
struct evidence { int alloc, freed, opened, closed; };

static enum outcome transaction(unsigned fail_after, struct evidence *e)
{
    unsigned char *header = NULL, *payload = NULL;
    FILE *fp = NULL;
    int fd = -1;
    enum outcome result = REAL_ERROR;
    header = malloc(2);
    if (!header) goto out;
    ++e->alloc;
    if (fail_after == 1) { result = INJECTED; goto out; }
    fp = tmpfile();
    if (!fp) goto out;
    ++e->opened;
    fd = fileno(fp);
    if (fd < 0) goto out;
    if (fail_after == 2) { result = INJECTED; goto out; }
    payload = malloc(4);
    if (!payload) goto out;
    ++e->alloc;
    if (fail_after == 3) { result = INJECTED; goto out; }
    memcpy(header, "H1", 2);
    memcpy(payload, "DATA", 4);
    if (fwrite(header, 1, 2, fp) != 2 ||
        fwrite(payload, 1, 4, fp) != 4 || fflush(fp) == EOF)
        goto out;
    result = SUCCESS;
out:
    if (payload) { free(payload); ++e->freed; }
    if (fp) {
        if (fclose(fp) == EOF) result = REAL_ERROR;
        else ++e->closed;
        /* Single-threaded fixture: no other open could reuse fd here. */
        if (fd >= 0 && (fcntl(fd, F_GETFD) != -1 || errno != EBADF))
            result = REAL_ERROR;
    }
    if (header) { free(header); ++e->freed; }
    return result;
}
int main(void)
{
    for (unsigned step = 0; step <= 3; ++step) {
        struct evidence e = {0};
        enum outcome r = transaction(step, &e);
        if (r != (step ? INJECTED : SUCCESS) ||
            e.alloc != e.freed || e.opened != e.closed)
            return 1;
        printf("step=%u state=%s allocations=%d/%d streams=%d/%d\n",
               step, step ? "injected" : "success",
               e.alloc, e.freed, e.opened, e.closed);
    }
    return 0;
}
```

```bash
cc -std=c11 -Wall -Wextra -Werror -g unwind.c -o unwind
./unwind
```

```text
step=0 state=success allocations=2/2 streams=1/1
step=1 state=injected allocations=1/1 streams=0/0
step=2 state=injected allocations=1/1 streams=1/1
step=3 state=injected allocations=2/2 streams=1/1
```

## Cleanup contract on every error path

List resources owned at each branch, the API that releases them and whether any reference has been published to another component. A returned error must not leak a local allocation or close a resource never acquired. Preserve the first meaningful error when cleanup itself can fail.

Use deterministic failure injection in a model or test wrapper. Verify normal success, failure before acquisition, failure after each acquisition and repeatability. Do not confuse cleanup of an allocation with safe concurrent teardown; publication and active references need additional handling.

```c
#include <stdio.h>
#include <stdlib.h>
int write_sample(const char *path) {
    int rc = -1;
    unsigned char *buf = malloc(4);
    FILE *f = NULL;
    if (!buf) return -1;
    f = fopen(path, "wb");
    if (!f) goto out;
    buf[0]=1; buf[1]=2; buf[2]=3; buf[3]=4;
    if (fwrite(buf, 1, 4, f) == 4) rc = 0;
out:
    if (f && fclose(f) == EOF) rc = -1;
    free(buf);
    return rc;
}
```

## strace, /proc, logs and system-call evidence

strace observes the system-call boundary, including arguments, results and errno as represented by the tracer. It can identify ENOENT, wrong fd, short I/O and unexpected blocking; it does not show all C operations or physical bus transactions. /proc provides changing process state, while application logs express code's own interpretation.

Use focused filters and record return values. Trace overhead can change timing, and sensitive paths or payloads may appear in logs. Keep only necessary public fixture evidence.

```bash
strace -f -yy -o unwind.trace -e trace=openat,close,write,read,fcntl,unlink ./unwind
grep -E 'EBADF|close\(|write\(' unwind.trace | tail -15
```

## Debugging on a target and measurement limits

A host debug result may differ from target due to architecture, ABI, optimization, kernel, timing or device behavior. Select the matching target executable and symbols. If remote debugging is used, connect only to an isolated controlled guest or approved development board.

Hardware watchdogs, real-time deadlines and peripherals can continue while a CPU is stopped. A breakpoint might alter the condition under investigation. Start with low-intrusion logs and counters where appropriate. Label host, guest and hardware evidence separately.

## Host debugger, remote target and timing

Remote GDB can control a target process through a debugger server while the host provides symbols. Confirm both binary identity and actual target architecture. A remote connection is not itself proof that the hardware timing is preserved.

Compare logs/counters before and after enabling tracing. For performance measurements use a monotonic clock and account for sampling, scheduling and tool overhead. Avoid deriving a production deadline from a paused debugging session.

## Two independent bugs behind one OK message

Suppose the heartbeat case is rejected incorrectly while a malformed path leaks a buffer. A change that hardcodes n==1 to succeed may conceal another malformed single-byte input and leaves the allocation defect untouched. Separate the protocol's validity predicate from the resource cleanup predicate.

Define independent tests for the valid heartbeat, invalid short input, normal data and each early-return path. Require matching return values and memory evidence. Do not let a single console line determine overall success.

## Preserve the evidence

Record the input byte array, declared length, actual n, expected output, source hash, executable and build flags. Save selected GDB observations and memory diagnostic summaries from the same run. Remove private data from logs before sharing.

A screenshot detached from the input and binary version is difficult to reproduce. When debugging a moving target, create an isolated baseline and compare only one changed variable at a time.

```bash
cc -Og -g -fno-inline -DBUG_LAB decoder.c -o broken
cc -Og -g -fno-inline decoder.c -o fixed
cc -O2 -g decoder.c -o fast
./broken
echo $?
./fixed
./fast
```

## Investigate one debugger stop

Select the caller and decoder frames. Inspect the argument n and input only within the live range; for the heartbeat n is one and input[0] is zero. Step to the length check and observe the branch. If a compiler optimized away a variable, inspect the source-level contract and generated instruction rather than guessing.

The goal is to establish which predicate first rejects valid data. Avoid writing to process memory to force a passing result.

```bash
gdb -q -nx -batch -x inspect.gdb ./broken > debug.log
cat debug.log
```

## Find the first branch violating the contract

Validate the minimum input before accessing the length byte; then compare the declared length with n-1. The heartbeat is a valid zero-payload frame. A one-byte frame with a nonzero length remains invalid, so an unconditional n==1 success path is incorrect.

Construct both inputs and predict their different outcomes. Change the guard narrowly, run all existing fixtures and add the counterexample as a regression test.

```c
if (!src || n == 0) return -1;
uint8_t *scratch = malloc(4);
if (!scratch) return -2;
if (src[0] > 4 || src[0] != n - 1) {
    free(scratch);
    return -1;
}
```

## The remaining fault is on an early return

Follow the successful malloc path. Once the decoder owns a block, any subsequent invalid-frame branch must free it or explicitly transfer ownership. A direct error return may bypass cleanup. Memcheck or suitable sanitizer leak diagnostics can reveal the missing release.

Use a small malformed frame that reaches precisely the leaking branch. Fix cleanup and repeat; verify allocation failure does not attempt to use or free an invalid pointer. Confirm the valid path still returns the correct data.

## Select a tool and environment

For missing paths or permissions use syscall evidence; for a wrong return predicate use source-level debugging; for invalid memory access use an appropriate memory tool; for concurrency/timing use low-overhead traces and synchronization-aware checks. Compile and run the deterministic host fixture before involving hardware.

A tool can answer only the question its measurement supports. Use a trace of read as proof of a syscall result, not proof of a bus transaction or successful sensor operation.

## Read saved traces

When revisiting a saved log, identify the input, executable, time base and layer. Locate the first unexpected return value, compare the preceding state and determine whether the diagnosis follows directly from evidence. Reproduce the failure with a controlled input before changing implementation.

Keep expected outputs clearly labeled. Trace entries from different runs or different binary builds cannot automatically be combined into one causal sequence.

## Six sessions and a Root Cause Analysis report

1. Classify failures and produce a minimal decoder reproduction.
2. Compare debug and optimized builds; inspect symbols.
3. Use GDB to derive the heartbeat root cause.
4. Identify the independent leak with a memory tool.
5. Exercise resource failure injection and focused syscall tracing.
6. Write the RCA, verify two separate fixes and run regression fixtures.

## From symptom to regression test

A verified fix changes a specific violated contract, and a regression fixture fails before the fix and passes afterward. Keep functional, memory, timing and environment claims separate. T06 applies this methodology to system calls, file descriptions, IPC and stream framing, where partial results and asynchronous events are expected behavior rather than exceptions.
