## From a board block diagram to a program

An embedded application is the top of a chain involving processor, memory, bus/interconnect, peripherals, board wiring and software. A GPIO-controlled LED needs controller configuration, pad mux, output settings, power and the correct electrical polarity. An application may request a logical value without directly manipulating a register. Draw the complete path and identify which layers your experiment actually observes.

## MCU, MPU, SoC, board and instruction architecture

An MCU typically integrates a CPU, memory and peripherals for control-oriented firmware; an MPU often runs a richer OS with external memory. SoC describes integration on a chip and may incorporate several processors and controllers; the board contains the SoC together with power, connectors, storage and external devices. These categories overlap rather than defining strict Linux compatibility.

| Term | Question it answers |
|---|---|
| ISA | Which instructions and architectural semantics exist? |
| Microarchitecture | How does a particular core implement them? |
| SoC | Which processors, interconnect and peripherals are integrated? |
| Board | How are the chip, power, pins and external devices connected? |
| ABI | How do binaries exchange arguments, data and calls? |

## What does the CPU actually execute?

The CPU fetches, decodes and executes target instructions. The linker and loader produce/make available an executable image; the program counter and architecture state choose the next instruction. Register names and instruction encodings vary by architecture. C expressions may correspond to many, one or zero machine instructions after optimization.

Use the sample commands to inspect the generated assembly, executable and machine field. Interpret instructions in the context of the compiler options and target ABI. A source variable may not reside in memory at every point.

```bash
uname -m
lscpu
printf 'int add(int a,int b){return a+b;}\n' > add.c
cc -O2 -S add.c -o add.s
cat add.s
```

## Instruction fetch, loads, stores and exceptions

```flow
Fetch | Read the next instruction through the architecture's instruction path.
Decode | Determine the operation and operands.
Execute | Compute values or an address.
Memory access | Translate/check access and use the hierarchy or device path.
Commit | Update architecturally visible state.
Exception | On a fault or trap, transfer control according to architecture rules.
```

A load/store instruction references an address; virtual-memory translation and access permissions may prevent a transaction before it reaches RAM or a peripheral. Interrupts, exceptions and system calls change execution context through architecture-defined entry paths. Pipeline details are implementation-dependent.

```c
int add_get(const int *p, int x)
{
    return *p + x;
}
```

## Memory systems and why an MMU matters

An MMU enables process address-space isolation, controlled mapping, protection and shared memory. Different processes may map the same virtual address to different physical pages. The CPU performs translation with page tables and translation caches; the kernel manages those mappings and handles faults.

A process can use a large virtual address range without all pages being resident. The existence of a pointer value does not prove a live C object, present page or permitted access. Embedded targets without an MMU have different constraints; do not assume the full Linux virtual-memory model on every MCU.

## Cache, DRAM, flash and the memory hierarchy

Registers, CPU caches, DRAM and nonvolatile storage have different latency, capacity and access properties. Cache exploits temporal/spatial locality; a cache hit may satisfy an ordinary load without a DRAM transaction. DRAM needs refresh and loses contents without power. Flash is nonvolatile but has erase/program constraints and limited endurance.

A program's observed memory latency includes architecture and workload effects. A software loop is not a controlled bus measurement. Treat cache coherency, persistence and device access as separate contracts; DMA-capable devices need a correct shared-buffer protocol.

## Virtual address, physical address, page tables and TLB

Assume a 4 KiB page. Split virtual address 0x00403abc into VPN 0x403 and offset 0xabc. If a teaching page-table mapping supplies frame base 0x81234000, the translated physical address is 0x81234abc. The page offset is preserved. Real mappings depend on architecture, process, page size and permissions.

```flow
Virtual address | Separate virtual page number and page offset.
TLB | Look for a cached valid translation.
Page-table walk | Resolve the mapping and permissions if needed.
Fault | No usable mapping or permission may enter a kernel fault handler.
Physical address | Combine the physical frame with unchanged page offset.
Access | Continue via the applicable normal or device-memory path.
```

A TLB miss does not itself mean a page fault; a cache miss is a different event again.

```formula
Page size :: pow(2;12) = 4096 :: Bytes, assuming a 4 KiB page.
Page offset :: 0x00403abc mod 0x1000 = 0xabc :: Offset in the page; the VA belongs to VPN 0x403.
Illustrative physical address :: 0x81234000 + 0xabc = 0x81234abc :: Combine the assumed physical frame base with the offset.
```

## Address space and ELF layout at runtime

ELF sections organize objects for the compiler/linker/debugger; program headers describe segments that a loader maps. The kernel represents virtual regions using VMAs. Actual physical pages may be allocated lazily, shared or copied; file offsets, virtual addresses and physical frames are different views.

Typical user-space mappings include executable code, read-only data, writable/zero-filled data, shared libraries, heap and stack. ASLR can vary addresses between executions. Do not infer a physical address from a printed pointer.

## ELF section, program header, VMA and physical page

```flow
C object | Compiler emits data, instructions or zero-initialized representation.
ELF section | Linker groups inputs and symbols.
Program segment | PT_LOAD describes runtime file/memory ranges and flags.
VMA | Kernel establishes a virtual region with mapping and permissions.
Physical page | Backing is resolved or created when required.
```

The example prints addresses of several C objects. Run readelf and inspect /proc/PID/maps while the program is alive. Correlate addresses with mapped ranges without assuming section and VMA boundaries match one-to-one. For a PIE executable the load bias can change; verify offsets and permissions rather than fixed absolute addresses.

```c
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>

static int initialized = 42;
static int zeroed;
static const char label[] = "SENSOR";

static int locate(const char *name, const void *p)
{
    char line[1024], perms[5];
    uintptr_t lo, hi, addr = (uintptr_t)p;
    FILE *maps = fopen("/proc/self/maps", "r");
    if (!maps) {
        perror("maps");
        return 1;
    }
    while (fgets(line, sizeof line, maps)) {
        if (sscanf(line, "%" SCNxPTR "-%" SCNxPTR " %4s", &lo, &hi, perms) == 3 &&
            lo <= addr && addr < hi) {
            printf("%s %p %s in %s", name, p, perms, line);
            return fclose(maps) != 0;
        }
    }
    fclose(maps);
    return 1;
}

int main(void)
{
    int local = 7;
    void *buf = malloc(64);
    if (!buf) return 1;
    int fail = locate("init", &initialized);
    fail |= locate("zero", &zeroed);
    fail |= locate("ro", label);
    fail |= locate("local", &local);
    fail |= locate("alloc", buf);
    free(buf);
    return fail;
}
```

```bash
cd labs/t04
cc -std=c11 -Wall -Wextra -Werror -fPIE -pie -g maps.c -o maps
readelf -hW maps
readelf -SW maps
readelf -lW maps
nm -n maps | grep -E 'initialized|zeroed|label'
./maps
./maps
```

## Experiment: MAP_PRIVATE, fork and mprotect

A MAP_PRIVATE mapping may initially refer to shared backing pages; writes create private changes according to copy-on-write behavior. fork gives the child a logically separate address space, while private pages may remain physically shared until modification. mprotect changes protection on pages within a mapping; an invalid access may raise SIGSEGV.

Predict what parent and child see before and after changing a private mapping. The isolated child in the supplied program tests the protected access and the parent observes the result. Do not run deliberate fault experiments inside kernel code or essential processes.

```c
#define _GNU_SOURCE
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <unistd.h>

static int wait_child(pid_t child, int *status)
{
    pid_t n;
    do { n = waitpid(child, status, 0); } while (n < 0 && errno == EINTR);
    return n == child ? 0 : -1;
}

int main(void)
{
    long page = sysconf(_SC_PAGESIZE);
    if (page <= 0) return 1;
    size_t len = (size_t)page;
    void *map = mmap(NULL, len, PROT_READ | PROT_WRITE,
                     MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (map == MAP_FAILED) { perror("mmap"); return 1; }
    volatile unsigned char *p = map; /* force the lab's actual load/store */
    p[0] = 42;
    int status, rc = 1;

    pid_t child = fork();
    if (child < 0) goto out;
    if (child == 0) {
        p[0] = 99;
        _exit(p[0] == 99 ? 0 : 5);
    }
    if (wait_child(child, &status) || !WIFEXITED(status) ||
        WEXITSTATUS(status) != 0 || p[0] != 42) goto out;
    printf("private mapping: parent=%u child changed its own byte\n", (unsigned)p[0]);

    child = fork();
    if (child < 0) goto out;
    if (child == 0) {
        struct rlimit no_core = {0, 0};
        if (setrlimit(RLIMIT_CORE, &no_core) != 0 ||
            mprotect(map, len, PROT_READ) != 0) _exit(6);
        /* This disposable child intentionally triggers a protection fault. */
        p[0] = 7;
        _exit(7);
    }
    if (wait_child(child, &status) || !WIFSIGNALED(status) ||
        WTERMSIG(status) != SIGSEGV || p[0] != 42) goto out;
    puts("read-only mapping: child SIGSEGV, parent unchanged");
    rc = 0;
out:
    if (munmap(map, len) != 0) rc = 1;
    return rc;
}
```

```bash
cc -std=c11 -Wall -Wextra -Werror pages.c -o pages
./pages
```

```text
private mapping: parent=42 child changed its own byte
read-only mapping: child SIGSEGV, parent unchanged
```

## Buses, peripherals and memory-mapped I/O

A bus/interconnect connects masters (CPU or DMA engine) and addressable targets (RAM or peripherals). Memory-mapped I/O assigns address ranges to registers, but register accesses can have side effects unlike ordinary memory. With a hypothetical base P and byte offset 0x10, the register address is P+0x10. Bit 3 has mask 0x08.

The device specification defines access width, alignment and semantics. An address derived from a datasheet is not a user-space pointer. The kernel normally maps resources and uses I/O accessors. The exercises use a RAM model rather than writing live hardware.

```formula
Register address :: P + 0x10 :: P is the hypothetical register base; offsets are in bytes.
Mask for bit 3 :: pow(2;3) = 8 = 0x08 :: In C: 1U << 3. This is arithmetic, not an actual hardware write.
```

## MMIO: a bus address is not an ordinary C pointer

```flow
Device description | Obtain the resource base and size from platform information.
Mapping | A driver obtains a suitable mapped I/O region.
Offset | Calculate byte offsets and check register width.
Accessor | Use architecture-aware read/write operations.
Device | Apply the register's documented side effects.
```

A uint32_t pointer indexed by 0x10 advances sixteen elements (64 bytes if uint32_t is four bytes), not sixteen bytes. Avoid blindly reading back write-only or write-one-to-clear registers. The supplied RAM model checks bit selection, register-offset calculation and SET/CLEAR behavior; it does not access MMIO.

```c
#include <inttypes.h>
#include <stdio.h>

enum { SET = 0x10, CLEAR = 0x14 };

/* A software model in RAM. Offsets are bytes; no device is mapped. */
static int apply(uint32_t *state, unsigned off, unsigned bit)
{
    if (!state || bit >= 32 || (off != SET && off != CLEAR))
        return -1;
    uint32_t mask = UINT32_C(1) << bit;
    if (off == SET) *state |= mask;
    else *state &= ~mask;
    return 0;
}

int main(void)
{
    uint32_t data = 0;
    const unsigned bits[] = {0, 15, 31};
    const uint32_t want[] = {1, 0x8001, UINT32_C(0x80008001)};
    for (size_t i = 0; i < 3; i++) {
        if (apply(&data, SET, bits[i]) || data != want[i]) return 1;
        printf("bit=%u state=%08" PRIx32 "\n", bits[i], data);
    }
    if (apply(&data, CLEAR, 15) || data != UINT32_C(0x80000001)) return 1;
    if (apply(&data, SET, 31) || data != UINT32_C(0x80000001)) return 1;
    if (apply(&data, SET, 32) != -1 || apply(&data, 0x11, 0) != -1 ||
        apply(&data, 0x18, 0) != -1 || data != UINT32_C(0x80000001)) return 1;
    printf("final=%08" PRIx32 " invalid=3\n", data);
    return 0;
}
```

## DMA, ordering and ownership

DMA allows a device to transfer data without the CPU copying each byte. The CPU and device must agree on which buffer is accessible, who owns it at each point, and when completed data becomes visible. A pointer from malloc is not a DMA address; physical contiguity, device address width and IOMMU translations matter.

Even coherent DMA memory does not by itself establish descriptor publication ordering. Drivers use the DMA API and documented barriers, and must not free or reuse buffers while devices can still access them. A streaming mapping may require synchronization when ownership moves between CPU and device.

## Three address domains and buffer ownership

```flow
CPU virtual address | The driver accesses a live mapped memory object.
Physical pages | Backing memory managed by the kernel.
DMA mapping | Obtain the address the device is allowed to use.
Device ownership | Publish the descriptor following ordering requirements.
Completion | Observe device completion and synchronize as required.
CPU ownership | Consume data and unmap/free only when references are gone.
```

These addresses may differ. The DMA API defines valid mapping and lifetime, not a guessed virtual-to-physical calculation. Record direction, size, mapping errors and completion before reuse.

## From a bit value to an electrical voltage

A software logical one may represent an asserted signal even when the physical voltage is low (active-low). Pin mux selects the controller function; pin configuration controls bias, drive or other electrical properties. Controller direction and output state are necessary but insufficient to predict measured voltage.

Use the board schematic and datasheet: supply voltage, polarity, LED resistor and allowable current/voltage matter. Do not energize an unknown board pin or infer safe settings from a generic GPIO number. The learning RAM model stops before electrical behavior.

## GPIO controller, pad, supply and LED

```flow
Application / driver | Request logical state.
GPIO controller | Select line and configure direction/value.
Pinmux / pad | Route the signal and apply electrical configuration.
Board circuit | Supply, resistor, load and polarity determine behavior.
Observation | Check the physical measurement against the schematic.
```

An LED can remain dark when the logical software state is correct because the wrong pad is muxed, direction is input, a regulator is off or active-low is misunderstood. Never treat the LED as a direct proof of a particular register bit.

## LED remains dark after a successful software test

A test passing in a register model shows that the model's rules held. It does not establish that the driver bound to the right hardware, obtained the correct resources, configured clocks or pinmux, or drove a valid electrical signal. Identify the first boundary where expected evidence is missing.

Inspect driver binding and logical line identity in a safe target, compare Device Tree and schematic, and obtain appropriate measurement evidence. Keep unknown hardware parameters explicit rather than assigning plausible-looking values.

## Trace one CPU memory read

An instruction computes a virtual address; translation and protection decide whether the access is allowed. For ordinary cacheable RAM, a cache may satisfy it without an external transaction. For device memory the architectural mapping attributes and accessors govern behavior. The return data reaches a CPU register and is interpreted according to the instruction and subsequent C operations.

At each layer ask which state is shared and which event can fail. A page fault, cache miss, bus error and invalid object access are distinct concepts.

## Three views of the same variable

The source type defines C operations; ELF symbols/sections describe static artifacts; a live process mapping describes virtual addresses and access permissions. The physical backing is not normally exposed merely by printing an address. Compare the five objects in the sample against maps and ELF information while accounting for PIE and ASLR.

Record observed output and architecture, and avoid claiming that heap, stack or global objects are physically contiguous based on their virtual addresses.

```bash
cc -std=c11 -Wall -Wextra -g -fPIE -pie maps.c -o maps
readelf -SW maps
readelf -lW maps
./maps
./maps
```

## Register addresses and bit indexes

Separate byte offset from index in a typed array. In a RAM model a uint32_t register at byte offset 0x10 corresponds to element four when each element occupies four bytes. A mask for bit k must use an appropriate unsigned type and valid shift count. The value of bit 31 requires attention to type width.

Check SET/CLEAR semantics using separate model operations; a write-only register cannot safely be read-modify-written. Do not reproduce hardware register writes from the example outside the RAM model.

```c
if (!state || bit >= 32 || (off != SET && off != CLEAR))
    return -1;
uint32_t mask = UINT32_C(1) << bit;
if (off == SET) *state |= mask;
else *state &= ~mask;
```

## Why drivers require special APIs

Device drivers handle address resources, access widths, required ordering, shared ownership and context. Ordinary C pointers, volatile and casts cannot express the whole MMIO/DMA contract. The kernel provides accessors, mapping APIs, bus frameworks and resource management to coordinate these activities.

Select the API by the device and context, and read its documentation for sleeping constraints and ordering. The RAM exercise is a test of arithmetic and state transitions, not permission to bypass driver ownership.

## Investigate the path from controller to LED

Start with the exact board revision, schematic and target configuration. Verify the pin mapping, logical polarity, mux function, GPIO controller availability, direction, power and load. Collect evidence one layer at a time, beginning with non-invasive observations.

If you cannot access or identify actual voltage/current limits, stop at the software model and mark hardware evidence pending. A passing unit test cannot substitute for a board-specific measurement.

## Layered debugging: correct register model, hardware unresponsive

Hypotheses include wrong byte offset, incorrect line mapping, missing clock/power, mismatched pinmux, active-low inversion or unsuitable electrical conditions. For each hypothesis identify a discriminating observation, such as a RAM-model state test, matching DT resource, live binding, pin state or a safe physical measurement.

Change one variable at a time. Keep software model output and actual hardware observations in different evidence categories. Write an RCA that locates the earliest failed contract.

## Six sessions for hardware-software engineering

1. Draw the CPU/SoC/board architecture and interpret the instruction example.
2. Calculate address translation and inspect ELF plus live mappings.
3. Measure the fork/private mapping experiment and explain protection faults.
4. Test register offsets and bit operations in RAM.
5. Draw DMA addresses, ownership transitions and barriers.
6. Analyze a board schematic and LED path; document known/unknown electrical evidence.

## End of the first month

You should now be able to follow a program from source through CPU and memory into a device, explain virtual versus physical versus DMA addresses, and distinguish a model from physical hardware evidence. Continue with T05, where we develop a disciplined approach to reproducing faults and choosing the correct debugging tool.
