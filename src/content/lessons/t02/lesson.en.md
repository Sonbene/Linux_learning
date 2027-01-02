## The nature of C in embedded Linux

C describes operations on typed objects. A compiler translates those operations into instructions for a chosen architecture and ABI. It does not automatically manage object ownership, allocation lifetime or synchronization. This control is valuable in embedded software, but it makes an inaccurate length, invalid pointer or data race a serious defect.

Separate what the C language guarantees from behavior observed on one machine. Undefined behavior is not a predictable exception that can be handled after the fact; optimization may exploit the assumption that invalid operations never happen. Use precise API contracts, explicit lengths and tests at boundaries. For hardware registers additional rules come from the architecture and driver API, not from ordinary pointer syntax.

## C objects, CPU data and compiler contracts

The C abstract machine models objects with types, values, storage duration and lifetime. The ABI determines calling conventions, alignment and representation on a target. CPU registers and memory contain encoded values; the source-level name may not exist after optimization. A compiler may remove or reorder operations while preserving the observable behavior of a valid program.

```flow
C source | Express valid operations on objects.
Compiler | Apply the language rules and optimize.
ABI | Choose representation, register use and calling conventions.
Machine instructions | Execute loads, stores and arithmetic.
Observation | Compare specified behavior, not a guessed instruction sequence.
```

Inspect preprocessed source, assembly and the resulting binary with the provided commands. A pointer is not defined by an assumed 64-bit integer width.

```bash
getconf LONG_BIT
cc --version
printf '' | cc -dM -E - | grep -E '__SIZEOF_(INT|LONG|POINTER)__|__CHAR_BIT__|__BYTE_ORDER__'
```

## Bits, bytes, integer types and arithmetic

CHAR_BIT is the number of bits in a C byte; ordinary Linux targets use eight. In unsigned binary, bit k has weight 2 to the power k. 0x35 is 00110101 binary, decimal 53. Fixed-width integer types express representations where the exact type exists; size_t represents object sizes and ssize_t can carry signed I/O results.

Check range and conversions before arithmetic. Unsigned arithmetic wraps modulo the type's range; signed overflow is undefined. Check addition using the available remainder, and multiplication using division before allocating. If converting a signed syscall result to an unsigned length, first handle negative values. A wrap that is useful for a sequence counter is a bug when it shortens an allocation.

```formula
Weight of bit k :: pow(2;k) :: An asserted bit k contributes two to the power k.
Example byte 0x35 :: 32 + 16 + 4 + 1 = 53 :: Binary 00110101: bits 5, 4, 2 and 0 are set.
Values in an eight-bit byte :: pow(2;8) = 256 :: Unsigned range 0 to 255.
```

```formula
Guard before addition :: payload ≤ SIZE_MAX − header :: Calculate header + payload only after the guard succeeds.
Guard before multiplication :: count ≤ ⌊frac(SIZE_MAX;sizeof_element)⌋ :: Integer division; use positive sizeof *ptr as denominator and guard before allocation.
Unsigned N-bit value :: result = value mod pow(2;N) :: Modulo describes unsigned conversion; it does not define signed overflow.
```

```c
uint32_t flags = UINT32_C(0x08);
uint32_t mask = UINT32_C(1) << 3;
int enabled = (flags & mask) != 0;
flags |= UINT32_C(1) << 1;   /* set bit 1 */
flags &= ~mask;             /* clear bit 3 */
flags ^= UINT32_C(1) << 0;   /* toggle bit 0 */
```

## Binary masks, shifts and integer promotion

A mask selects bits; for the initial word 0x35, bit 3 has mask 0x08. Test by AND and compare to zero, set by OR, clear by AND with the complemented mask, toggle by XOR. Setting and clearing are idempotent, unlike toggling. Use unsigned operands and verify the shift count is below the width of the promoted operand.

Small integer types are promoted before arithmetic and bitwise operations. Cast at the correct stage when assembling a little-endian field; do not assume that a uint8_t expression stays eight bits. Avoid shifting a signed 1 into its sign bit. For device registers, consult access semantics first: a write-one-to-clear register must not be treated as ordinary RAM.

```c
#include <stdint.h>
uint32_t value = UINT32_C(0x35);
unsigned bit = 3;
if (bit < 32) {
    uint32_t mask = UINT32_C(1) << bit;
    value |= mask;     /* set */
    value &= ~mask;    /* clear */
}
```

```c
uint8_t a = 250, b = 10;
int sum = a + b;               /* 260 on common Linux targets */
uint8_t narrow = (uint8_t)sum; /* 4 */
uint8_t inv = (uint8_t)~a;      /* 5 for 8-bit byte */
printf("%d %u %u\n", sum, (unsigned)narrow, (unsigned)inv);
```

```c
if (count > SIZE_MAX / sizeof *p) return ERROR;
size_t bytes = count * sizeof *p;
if (payload > SIZE_MAX - header) return ERROR;
size_t total = header + payload;
```

## Pointers, arrays and memory bounds

An object has a type, size and lifetime. A pointer refers to a suitable object or has a special value such as null or one-past the end of an array. It does not contain an array length. Address-of obtains a pointer; dereference requires a valid, live object and appropriate type/alignment.

Pass both pointer and size to a buffer API. Validate the size before accessing a header, including the null/empty cases defined by the contract. A pointer check alone does not prove a range is readable. Use size_t for valid byte sizes and retain signed error results until checked. The sample demonstrates correct indexing and how to avoid reading beyond the supplied object.

```c
#include <stdio.h>
#include <stdint.h>
static void inspect(const uint16_t *p, size_t n) {
    for (size_t i = 0; i < n; ++i)
        printf("%zu: %u\n", i, (unsigned)p[i]);
}
int main(void) {
    uint16_t a[] = {10, 20, 30};
    printf("bytes=%zu elements=%zu\n",
           sizeof a, sizeof a / sizeof a[0]);
    inspect(a, sizeof a / sizeof a[0]);
    return 0;
}
```

## Pointer arithmetic, array decay and one-past-end

For uint32_t a[4], an expression a usually converts to a pointer to a[0]. Incrementing that pointer advances by one uint32_t, not one byte. If a is at byte address B and uint32_t is four bytes, a+1 corresponds to B+4. The pointer a+4 may be formed and compared; it must not be dereferenced.

| Expression | Meaning |
|---|---|
| a[0] | First element |
| a + 1 | Pointer to second element |
| a + 3 | Pointer to last element |
| a + 4 | One-past-end pointer |
| *(a + 4) | Invalid access |
| sizeof a | Array size when the expression still has array type |
| sizeof p | Size of the pointer object |

A parameter declared as an array is adjusted to pointer type. Do not use sizeof on that parameter to infer the caller's array capacity.

```c
static size_t sum_bytes(const uint8_t *p, size_t n)
{
    size_t s = 0;
    for (size_t i = 0; i < n; ++i)
        s += p[i];
    return s;
}
/* caller: uint8_t b[] = {1,2,3,4};
 * sum_bytes(b, sizeof b) -> 10 */
```

## Object representation, alignment and aliasing

Each object has a byte representation. Inspecting representation through unsigned char is permitted; reading four arbitrary bytes through a uint32_t pointer may violate alignment, lifetime or effective-type rules. On some targets a misaligned access is costly or faults; on others it seems to work, but that does not make invalid C valid.

Use memcpy into an appropriately typed live object when representing a native value, and explicit byte assembly when decoding a specified endian format. Consider padding bytes and their unspecified values when comparing structs or producing serialized data. A native struct is not a wire format. Run the sample and compare observed layout without assuming it is a universal ABI.

```c
static uint32_t load_le32(const uint8_t *b)
{
    return (uint32_t)b[0] |
           ((uint32_t)b[1] << 8) |
           ((uint32_t)b[2] << 16) |
           ((uint32_t)b[3] << 24);
}
```

## Scope, object lifetime and allocation

Scope is where an identifier can be used. Lifetime is the time during which its object exists. Ownership is a software contract defining who is responsible for a resource. Automatic objects typically cease to exist when their block ends. Static-storage objects live for the program lifetime. Allocated memory lives until freed, regardless of the scope of the variable that originally held the pointer.

After free, aliases to the allocation cannot be safely dereferenced; setting one pointer to null does not invalidate another. Returning a pointer to a local array is invalid even if it has const-qualified type. Every allocation should have a clear release path and an explicit ownership transfer when needed.

```c
#include <stdlib.h>
#include <string.h>

int clone_bytes(const unsigned char *src, size_t n,
                unsigned char **out) {
    if (!out || (!src && n)) return -1;
    unsigned char *p = malloc(n ? n : 1);
    if (!p) return -2;
    if (n) memcpy(p, src, n);
    *out = p;
    return 0;
}
```

## Lifetime is not scope: trace ownership before free

A function can allocate a block, pass its pointer to a caller, and return while the allocation remains live. Conversely a local array becomes invalid after return even though an escaped pointer retains its numeric value. Do not infer validity from a pointer's address appearing mapped.

```flow
Acquire | Check whether allocation succeeds.
Use | Access only within the live object's bounds.
Transfer | State who owns the block and how long borrowers may use it.
Release | Free exactly once after users no longer need it.
Invalid state | All aliases are now invalid for access.
```

With asynchronous consumers, maintain ownership until completion or give each consumer an independent copy. Draw the lifetime interval and the owner at every transition. A memory checker helps detect some violations, but absence of a report does not prove correctness.

```c
/* reserve cho unsigned char buffer, new_cap > 0. */
if (new_cap > 0) {
    void *tmp = realloc(buf, new_cap);
    if (!tmp) {
        /* buf cũ vẫn thuộc owner; trả lỗi hoặc giữ nguyên */
    } else {
        buf = tmp;
        capacity = new_cap;
        /* mọi borrowed view cũ phải được tạo lại */
    }
}
```

## Error unwind and committing new state

A decoder can distinguish BAD_FRAME from NO_MEMORY so that a caller can choose a meaningful policy. If it replaces valid state before validating and acquiring the replacement, the failure path may lose good data. Prepare, validate, allocate and copy first; commit only when the operation can complete.

If replacing an owned object, leave the old state unchanged on validation or allocation failure. On success, swap ownership in a well-defined order and free the old object exactly once. This transactional behavior may be single-threaded; a concurrent version needs synchronization and reader lifetime protection, not simply swapping a pointer.

## C strings versus binary data

A C string is a sequence of bytes ending at an accessible NUL. strlen counts characters before the first NUL; it does not know the size of the backing object. A binary UART payload can contain zero anywhere and need not contain a terminator. memcpy operates on an explicit byte count.

Keep lengths separately from pointers and check destination capacity. When constructing a text string, reserve space for the terminator and ensure the source is actually text. When receiving a binary packet, compare using memcmp and print a bounded hexadecimal representation rather than %s. A correct string log does not prove the binary data has been preserved.

## Measure each byte, not formatted text

Consider wire bytes 03 00 41 00 42. The two-byte little-endian header declares a payload of three bytes: A, NUL, B. strlen on a properly accessible copy of those bytes returns one, while the valid binary payload length remains three. If no NUL exists in the accessible range, strlen and %s can read beyond it.

| Observable | Result |
|---|---|
| Declared payload size | 3 |
| Payload bytes | 41 00 42 |
| String interpretation | A |
| Binary comparison length | 3 |
| Space for an added terminator | At least 4 bytes |

The code sample prints explicit byte values. Predict their order; use a separate condition for text conversion.

```c
static void dump(const uint8_t *p, size_t n)
{
    for (size_t i = 0; i < n; ++i)
        printf("%02x%s", (unsigned)p[i], i + 1 == n ? "\n" : " ");
    if (!n) puts("(empty)");
}
```

## Structs, alignment, padding and endianness

A struct groups members in declaration order but the compiler may insert padding to satisfy alignment. A uint8_t tag followed by uint32_t value often occupies eight bytes on a typical ABI, not five. Endianness describes how bytes of a multi-byte scalar are stored; it is independent of whether struct padding exists.

Never serialize a native struct blindly across different architectures or versions. Define field widths, byte order, allowed values and total frame length. Use sizeof, _Alignof and offsetof for actual native layout. Avoid comparing whole structs with memcmp when value equality rather than representation equality is intended.

## Calculate struct ABI layout

Assume uint32_t alignment four and uint16_t alignment two. A struct with tag at offset zero, value at four and flags at eight consumes ten bytes of fields/padding and may round up to twelve for array alignment. Reordering fields as value, flags, tag often reduces the size to eight on that ABI. Neither layout is a portable wire definition.

Tail padding lets the next object in an array start at the required alignment. Measure actual sizeof and offsets in the host and target lab; do not hard-code the prediction as a result. Native ABI may differ when compiler options, architecture, attributes or member types change. Use explicit serialization for stable communication.

```c
struct sample {
    uint8_t tag;
    uint32_t value;
    uint16_t flags;
};
```

```c
printf("sizeof=%zu align=%zu value=%zu flags=%zu\n",
       sizeof(struct sample), _Alignof(struct sample),
       offsetof(struct sample, value),
       offsetof(struct sample, flags));
```

## Read the contract from pointer types

const uint8_t *p permits changing p but prohibits modifying the pointed-to bytes through p. uint8_t *const p prohibits assigning a different pointer while the pointed-to object can still be writable. Both qualifiers can be combined.

const does not establish ownership or extend lifetime. An alias might legally modify an originally writable object even while another pointer reads it through a const-qualified type. For APIs, specify source and destination bounds, aliasing restrictions, ownership and validity duration. API callers cannot infer those properties from const alone.

## const, volatile, atomic and unexpected changes

volatile is used for accesses that must be observable under the implementation's rules; it is not a mutex, a reference counter or an atomic read-modify-write operation. const restricts access through a type; it does not automatically promise that other agents cannot change data.

Ordinary shared memory between C threads needs synchronization or properly specified atomics. Atomic operations ensure their defined atomicity; memory ordering determines which other writes become visible across threads. Hardware MMIO requires architecture-appropriate kernel I/O accessors and ordering rules. Do not replace those with a volatile cast based only on a successful RAM experiment.

## A systematic way to read a C function and design tests

Document five things before using an unfamiliar function: inputs and lengths, preconditions, return and output semantics on every path, ownership and lifetime, and concurrency assumptions. Read declarations and implementation together. Check boundary cases: empty, minimum, exact maximum, one too large, truncated, trailing bytes and allocation failure.

Use a simple independent oracle to compare exact outputs. Avoid tests that reimplement the same potentially incorrect logic. Record compiler flags, platform and input; memory safety tools complement but cannot replace functional assertions. When a failure appears, reduce the input while preserving the observed failure.

## From received bytes to a complete packet

The learning protocol declares a two-byte little-endian length followed by a payload of at most four bytes. The exercise supplies exactly one packet, with no padding or trailing bytes; an empty payload is valid. Real UART is a stream, so later lessons introduce an incremental parser that handles arbitrary read boundaries.

First ensure that at least two input bytes are valid. Decode the header using explicit shifts and OR, compare the length to the cap and to n minus two, and expose the payload only after every condition holds. A short input is rejected before accessing byte one. The output is a borrowed view, not a newly allocated copy.

## Who owns a buffer, and for how long?

A view into the caller's array is valid only while that array lives and the referenced data continues to meet the contract. A receiver that overwrites its buffer may change the view without creating an invalid pointer. For delayed processing, either copy the bytes into owned storage or transfer exclusive ownership of a buffer slot until processing finishes.

State the contract in the API documentation: whether the caller can reuse the RX buffer immediately, whether output needs freeing, and which side may mutate data. An asynchronous queue storing borrowed pointers is especially vulnerable to lifetime and overwrite errors. The independent-copy experiment exposes this mechanism.

## Validate before calculating or indexing

Retain signed I/O results until errors have been handled; then convert valid counts to size_t. For a packet with a two-byte header, check n is at least two before subtracting two or accessing src[1]. Decode into a type that can represent the result; compare to the payload cap and the remaining size before committing the output.

Avoid checking offset+length if the addition could wrap. Check offset against capacity, then length against capacity minus offset. For the parser, require a writable output structure separate from the input, and keep its prior value unchanged on failure. Test each failed guard by constructing a minimal input.

```c
struct view { const uint8_t *data; size_t len; };

static int decode(const uint8_t *src, size_t n, struct view *out) {
    if (!src || !out || n < 2) return -1;
    size_t len = (size_t)src[0] | ((size_t)src[1] << 8);
    if (len > 4 || len != n - 2) return -1;
    *out = (struct view){src + 2, len};
    return 0;
}
```

## Memory, buses and hardware implications

Source statements are not a reliable count of physical bus transactions. A compiler can optimize ordinary RAM operations, and the CPU may cache, reorder or combine memory accesses under the architectural rules. A peripheral register might require a particular access width, ordering and side-effect-aware semantics.

The C parser exercises use ordinary RAM. They do not demonstrate DMA coherency, external bus timing or MMIO safety. When working with a real driver, identify buffer ownership, mapping API and device specification before touching hardware. The same byte representation principles still apply when interpreting received data.

## Complete packet.c: a borrowed-view parser

The complete parser validates the two-byte header, accepts lengths zero through four, and rejects a mismatch between the declared length and the remaining frame. It assigns a view only on success; the output must be a live writable object independent of the input. No allocation occurs.

The fixtures include an empty payload, a one-byte truncated header, an exact upper-bound payload, an oversized payload, a payload containing NUL, and extra bytes. Predict the return for each before running. Confirm that the valid binary data is measured by explicit length and that no pointer arithmetic takes place before the required checks.

```c
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

struct view { const uint8_t *data; size_t len; };

/* On success borrow from src. One frame, no trailing bytes. */
static int decode(const uint8_t *src, size_t n, struct view *out) {
    if (!src || !out || n < 2) return -1;
    size_t len = (size_t)src[0] | ((size_t)src[1] << 8);
    if (len > 4 || len != n - 2) return -1;
    *out = (struct view){src + 2, len};
    return 0;
}
int main(void) {
    const struct { uint8_t bytes[7]; size_t size; int expected; } cases[] = {
        {{0,0},2,0}, {{2},1,-1}, {{4,0,1,2,3,4},6,4},
        {{5,0,1,2,3,4,5},7,-1}, {{3,0,65,0,66},5,3}, {{0,1},2,-1}
    };
    size_t ok = 0;
    for (size_t i=0; i<sizeof cases / sizeof cases[0]; ++i) {
        struct view v = {0};
        int rc = decode(cases[i].bytes, cases[i].size, &v);
        int actual = rc == 0 ? (int)v.len : -1;
        printf("case %zu: %d\n", i+1, actual);
        if (actual != cases[i].expected) continue;
        if (!rc && (v.data != cases[i].bytes+2 ||
                    memcmp(v.data,cases[i].bytes+2,v.len))) continue;
        ++ok;
    }
    printf("%zu/6\n",ok);
    return ok == 6 ? 0 : 1;
}
```

## Replace a borrowed view with an independently owned copy

The packet-copy design owns its allocation; the empty state is length zero and null data. Replacing the current packet first validates the input, obtains new storage for nonempty data, copies it, then commits. If preparation fails, the old valid packet remains unchanged. The design is single-threaded unless synchronization is added.

```flow
Validate | Reject invalid source without changing the destination.
Allocate | Obtain space for the replacement if required.
Copy | Preserve the exact binary payload.
Commit | Replace old state only after preparation succeeds.
Release | Free the old allocation exactly once.
Consumer | Use the new packet independently of future RX writes.
```

The complete program exercises allocation failure and source overwrite. Compare the view's first byte (which can change when RX is reused) with the independent copy. Document who calls destroy and how repeated cleanup is handled.

```c
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum result { OK, BAD_FRAME, NO_MEMORY };
struct packet { uint8_t *data; size_t len; };
typedef void *(*allocator)(size_t);

/* p initialized and exclusively owned; src has n readable bytes.
 * On error p is unchanged; success owns a copy (or an empty packet).
 * allocate returns new malloc-compatible storage or NULL, does not
 * modify p or src. Callers cannot keep old aliases across success.
 */
static enum result replace(struct packet *p, const uint8_t *src,
                           size_t n, allocator allocate)
{
    if (!p || !src || !allocate || n < 2) return BAD_FRAME;
    size_t len = (size_t)src[0] | ((size_t)src[1] << 8);
    if (len > 4 || len != n - 2) return BAD_FRAME;
    uint8_t *next = NULL;
    if (len) {
        next = allocate(len);
        if (!next) return NO_MEMORY;
        memcpy(next, src + 2, len);
    }
    free(p->data);
    *p = (struct packet){next, len};
    return OK;
}

static void destroy(struct packet *p)
{
    free(p->data);
    *p = (struct packet){0};
}
static void *reject(size_t n) { (void)n; return NULL; }

int main(void)
{
    struct packet p = {0};
    uint8_t frame[] = {3, 0, 'A', 0, 'B'};
    const uint8_t invalid[] = {3, 0, 'X'}, empty[] = {0, 0};
    int rc = 1;

    if (replace(&p, frame, sizeof frame, malloc) != OK ||
        p.len != 3 || memcmp(p.data, frame + 2, 3)) goto out;
    frame[2] = 'X';
    if (p.data[0] != 'A') goto out;
    uint8_t *old = p.data;
    if (replace(&p, invalid, sizeof invalid, malloc) != BAD_FRAME ||
        p.data != old || p.len != 3) goto out;
    if (replace(&p, frame, sizeof frame, reject) != NO_MEMORY ||
        p.data != old || p.len != 3 || p.data[0] != 'A') goto out;
    printf("owned=%02x %02x %02x; errors kept old value\n",
           (unsigned)p.data[0], (unsigned)p.data[1], (unsigned)p.data[2]);
    if (replace(&p, empty, sizeof empty, malloc) != OK ||
        p.len != 0 || p.data != NULL) goto out;
    puts("empty packet: OK");
    rc = 0;
out:
    destroy(&p);
    destroy(&p);
    return rc;
}
```

```bash
cd labs/t02
cc -std=c11 -Wall -Wextra -Werror owned_packet.c -o owned_packet
./owned_packet
cc -std=c11 -Wall -Wextra -g -fno-omit-frame-pointer \
  -fsanitize=address,undefined owned_packet.c -o owned_check
./owned_check
```

```text
owned=41 00 42; errors kept old value
empty packet: OK
```

## Controlled experiment

Run the decoder cases from the T02 lab and verify the expected six results: length 0, error, length 4, error, length 3, error. The fixture reports 6/6 when every assertion agrees. The independent-copy example preserves A (0x41) even after the receive buffer is changed to X (0x58), whereas the borrowed view observes the replacement.

Compare actual output with the expected contract. Use a memory checker if available, but keep functional validation separate. Test an unexpected extra byte, incomplete header and failed allocation as separate experiments.

```bash
cc -std=c11 -Wall -Wextra -g packet.c -o packet
./packet
cc -std=c11 -Wall -Wextra -g borrow.c -o borrow
./borrow
```

## Investigate intermittent results

A parameter written as uint8_t buf[32] is actually adjusted to a pointer in a function parameter list; sizeof buf then measures the pointer, not the hidden caller capacity. This can produce different symptoms across host and ARM builds. Pass an explicit length.

An incorrect value can also result from a dangling view, mistaken endian decoding, signed/unsigned conversion or race. Add sequence IDs and exact byte dumps immediately before and after the suspected boundary. Disable no compiler warnings to hide a defect. Change one assumption at a time and use an independent reference.

## Debug walkthrough: data disappears when RX wraps

A receiver reads into rx[64], parses a view and enqueues pointer plus length. The parser log is correct but a consumer reads different data later. Compare the hypotheses that the decoder's endian arithmetic is wrong and that a later read overwrites a still-borrowed buffer.

Capture sequence, declared length and raw bytes at publication and consumption. Hold producer input constant versus deliberately reuse the buffer. A copy or explicit slot-ownership transfer should preserve the earlier record. Avoid treating const as synchronization or lifetime extension. Confirm the improvement with a regression test that overwrites the input before consumption.

## Six study sessions and checks

1. Practice binary arithmetic, promotions and overflow guards.
2. Draw arrays, pointer arithmetic, object lifetime and ownership; read the cited C language sections.
3. Measure struct layouts and explicit LE16 decoding.
4. Implement the borrowed parser and run all boundary fixtures.
5. Implement the independently owned packet, inject allocation failure and verify prior state.
6. Reproduce the RX reuse bug, write an RCA and review a misleading AI explanation.

For every experiment record the assumed type width, exact input, predicted return and observed result.

## Summary and next steps

A correct binary packet depends on a correct representation, validated range and live storage. C syntax does not automatically carry size or ownership. A borrowed view is useful for zero-copy processing with a strict lifetime contract; an independent copy decouples producer lifetime at the cost of memory and copying.

T03 combines these principles with finite queues, producer/consumer synchronization and the build system. Be able to explain where the data lives, whether the queue stores values or references, and what happens when it fills.
