## 01 · P1: from bytes to trustworthy records

P1 is a bounded binary-stream collector. A producer emits frames, a transport supplies bytes, a stateful parser validates them, a queue holds complete records and a sink produces exact output. A test oracle built independently compares the resulting records with the input fixtures. A passing pipe test is not a UART hardware measurement.

```flow
Producer | Encode complete records according to the wire contract.
Transport | Deliver arbitrary chunks of bytes.
Parser | Retain partial state and validate before emitting.
Queue | Own complete record values; handle capacity.
Sink | Write exact output and separate diagnostics.
Oracle | Compare record sequence and bytes with independent expectations.
```

## 02 · Logical record, wire frame and stream

A logical record is the application's data object. A frame is its serialized representation with defined fields and validation. A byte stream contains consecutive frames without preserving read-call boundaries. The collector cannot infer a frame boundary from a single read result.

Define exact widths, byte order, maximum length and error policy before implementation. Avoid native struct serialization, strlen for binary payloads and implicit padding. A complete record is published only after validation succeeds.

## 03 · Wire format: specify every byte

The learning protocol uses a magic byte, one-byte payload length L, two-byte little-endian sequence, L payload bytes and one checksum byte. L is in [0,32]; total frame size is L+5, so it ranges from five through 37 bytes. Sequence wraps modulo 65536.

| Field | Size | Contract |
|---|---:|---|
| Magic | 1 | Marker defined in the source |
| Length | 1 | 0–32 |
| Sequence | 2 | Little-endian uint16 |
| Payload | L | Binary, including NUL |
| Checksum | 1 | Sum of length, sequence, payload and checksum modulo 256 is zero |

For length 3, sequence 0x1234 and payload 41 00 42, the pre-checksum sum is 0xCC; checksum 0x34 completes the low-byte sum to zero. This checksum does not cover the magic or establish cryptographic authenticity.

```formula
Total frame size :: frame_bytes = L + 5 :: 0 ≤ L ≤ 32, so total is 5–37 octets.
Next sequence :: next = (seq + 1) mod 65536 :: 16-bit counter wrap under the wire protocol.
```

```formula
Sum before checksum :: 0x03 + 0x34 + 0x12 + 0x41 + 0x00 + 0x42 = 0xCC :: Add length, sequence bytes and payload; exclude magic.
Checksum byte :: (−0xCC) mod 256 = 0x34 :: Choose it so the low eight bits of the sum equal zero.
Verify sum :: (0xCC + 0x34) mod 256 = 0 :: A valid checksum does not prove correct sequence.
```

## 04 · Serialization, endian and length validation

Encode sequence low byte then high byte; reconstruct it explicitly from those bytes. Use unsigned operations with suitable widths. Validate length before using it as an index or allocation size. The allowed frame size is bounded before the parser collects payload.

A payload may contain the magic value or NUL. While inside a validated length-delimited payload, these are ordinary data, not restart markers. Test zero, exact maximum, and one beyond the allowed maximum.

```c
#include <stdint.h>
uint16_t decode_sequence(uint8_t lo, uint8_t hi)
{
    return (uint16_t)((uint16_t)lo | ((uint16_t)hi << 8));
}
```

## 05 · Checksum and integrity

The additive checksum detects some accidental corruptions, including a single changed byte within the protected region where the resulting low-order sum changes. It is weak: exchanging bytes or balancing opposite changes can preserve the sum. It does not guarantee freshness, sequence correctness, or authentication.

The parser checks the sum separately from sequence progression. Construct a collision deliberately on a synthetic frame, and compare the independent oracle. Do not upgrade a weak checksum into a claim of reliable or secure transport.

## 06 · Finite state machine preserves state across read calls

```flow
WAIT_MAGIC | Ignore bytes until the frame marker.
LEN | Check payload length before accepting it.
SEQ | Read both sequence bytes in wire order.
PAYLOAD | Accumulate exactly L bytes, or skip this state for L=0.
CHECK | Validate checksum; emit only on success and reset.
```

Every received byte advances a well-defined state. State persists across read calls. EOF mid-frame is a truncated frame, not clean completion. Use named states and bounded indexes; avoid speculative accesses to missing bytes.

## 07 · Walkthrough: a frame split across three reads

Take the example frame with length 3, sequence 0x1234, payload 41 00 42 and checksum 34. First deliver marker and length. The parser knows L but has no completed record. Deliver sequence bytes and 41; it now holds sequence and one of three payload bytes. Deliver 00, 42 and checksum; only then is the record eligible for publication.

| After chunk | Known data | Published |
|---|---|---|
| Marker + length | Length | No |
| Sequence + first payload | Sequence, used=1 | No |
| Remaining payload + checksum | Complete validated frame | Yes |

The same sequence must result whether delivered one byte at a time or in one read.

## 08 · Resynchronization and error policy after byte loss

A malformed length or checksum is evidence that the current candidate cannot be accepted. Define how the parser resets and searches for the next marker. A marker inside corrupted payload can lead to a false candidate; bounded length/checksum reduce but do not eliminate ambiguity.

Do not claim that the simple teaching protocol always recovers the earliest possible frame. Record discarded bytes, rejected frames and sequence gaps separately. A stronger production protocol may use escaping, stronger checks or explicit synchronization strategy; validate it against actual channel failure modes.

## 09 · Reader, producer, consumer and queue ownership

The parser's working record can be overwritten on its next frame. Queue complete values or establish a slot-ownership transfer so the consumer never sees mutable parser scratch storage. A bounded FIFO separates parsing and output; the chosen full policy must preserve documented behavior.

If the same thread drains the queue when necessary, that design is not a concurrent lock-free queue. In a multi-threaded expansion, protect state and publication ordering. Track accepted, emitted and pending counts.

## 10 · Sequence number is not a timestamp

The protocol's sequence is a 16-bit counter that wraps modulo 65536. It identifies expected progression within a session; a gap indicates a difference relative to that expected progression, not necessarily a particular physical cause. A checksum-correct frame may still have an unexpected sequence.

Do not assume sequence number equals wall time, globally unique identity or packet age. Define initial and wrap behavior and distinguish reordering, duplication, restart and observed gaps. Test around 65535 to 0 independently of timing.

## 11 · poll, readiness and the kernel wait path

poll monitors descriptor readiness and exceptional events. The underlying object can register wait queues and return a current event mask. Because state can change after poll returns, use I/O return values as authoritative. A ready descriptor may deliver a partial frame.

A collector should process available bytes, preserve parser state and recompute timing decisions from the selected clock. Handle interrupts without losing a partial frame. A single event flag is not proof of message completion.

## 12 · EOF, HUP and I/O failures

| Observation | Collector action |
|---|---|
| Positive read | Feed exactly those bytes |
| Zero pipe/file read with positive request | End-of-stream policy; check partial frame |
| EINTR | Retry/recompute deadline as specified |
| EAGAIN | Wait for readiness rather than clearing state |
| POLLIN + POLLHUP | Drain remaining readable bytes |
| Fatal I/O error | Record and terminate according to policy |

POLLHUP can coexist with readable data. Never stop solely because the hangup bit is present. A final incomplete frame is a separate protocol failure and must not be emitted as a valid record.

## 13 · Monotonic deadlines and timeout

An idle timeout is based on time since relevant input activity. An inter-byte timeout limits gaps within partial frames; a total-session deadline limits the entire session. They are different policies. Use a monotonic clock for elapsed time rather than wall-clock changes.

After EINTR or spurious readiness, recompute remaining duration from a deadline rather than restarting the full timeout. Check conversions between time units and the poll timeout's range. The original collector implements its documented idle-input policy, not a general real-time scheduling guarantee.

```c
int remaining_ms(int64_t last, int64_t now, int idle)
{
    int64_t left = idle - (now - last);
    return left > 0 ? (int)left : 0;
}
```

## 14 · UART from wire to user space

```flow
Wire | Electrical signaling with baud and framing rules.
UART controller | Sample serial bits and assemble received characters.
IRQ / DMA | Move data and notify software according to the driver.
TTY subsystem | Buffer and process according to termios/line discipline.
Application | Read a byte stream and parse its own protocol.
```

Parity/framing/overrun errors, electrical levels and timing require real hardware evidence. A PTY or pipe validates software stream behavior but not physical UART signal integrity.

## 15 · TTY, line discipline and termios

TTY input/output behavior depends on termios configuration. Canonical input accumulates lines and may process special characters; a binary protocol usually needs an appropriately configured raw/noncanonical path. Flags affect echo, transformations, flow control, data bits, baud and read behavior.

VMIN and VTIME control noncanonical read completion according to documented cases; nonblocking behavior may interact with them. Verify actual configuration and every return count. Do not assume setting baud alone produces transparent binary data.

## 16 · PTY: a laboratory without a physical board

A pseudo-terminal provides master and slave endpoints through the kernel's TTY infrastructure. The process writing to the master can drive a controlled stream for a reader using the slave. Configure the intended raw behavior and verify binary bytes including NUL.

The sample creates and configures a private PTY. It can demonstrate TTY processing and chunked reads, but it has no physical serial pins, actual baud waveform or real UART hardware errors. Keep those test tiers separate.

```c
#define _DEFAULT_SOURCE
#include <assert.h>
#include <pty.h>
#include <stdio.h>
#include <string.h>
#include <termios.h>
#include <unistd.h>
int main(void)
{
    int master, slave;
    struct termios original, raw;
    unsigned char sent[] = {0x00, 0x0d, 0x11, 0x7f, 0xa5};
    unsigned char got[sizeof sent];
    if (openpty(&master, &slave, NULL, NULL, NULL) < 0) return 1;
    if (tcgetattr(slave, &original) < 0) goto fail;
    raw = original;
    cfmakeraw(&raw);
    raw.c_cc[VMIN] = 1;
    raw.c_cc[VTIME] = 0;
    if (tcsetattr(slave, TCSANOW, &raw) < 0) goto fail;
    if (write(master, sent, sizeof sent) != (ssize_t)sizeof sent) goto fail;
    size_t used = 0;
    while (used < sizeof got) {
        ssize_t n = read(slave, got + used, sizeof got - used);
        if (n <= 0) goto fail;
        used += (size_t)n;
    }
    if (memcmp(sent, got, sizeof got) || tcsetattr(slave, TCSANOW, &original) < 0)
        goto fail;
    close(slave);
    close(master);
    puts("PASS: PTY raw preserves 5 bytes");
    return 0;
fail:
    close(slave);
    close(master);
    return 1;
}
```

## 17 · Complete collector program

The provided collector source combines the incremental FSM, bounded record storage, sequence/checksum validation, readiness loop, timeout handling, and output contract. Read its constants and state structure before the event loop. Look for the precise point at which a frame is accepted and copied, the point at which queue data is drained and how errors map to exit status.

Predict behavior for length zero, maximum length, NUL data, malformed checksum, interrupted transport and a truncated end. Compile the same source used by the existing lab; do not treat expected output as an actual result until you run it.

```c
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <poll.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

enum { CAP = 32, QCAP = 8, MAGIC = 0xa5 };
enum { SYNC, LENGTH, SEQ_LO, SEQ_HI, PAYLOAD, CHECK };
struct frame { uint16_t seq; uint8_t len, bytes[CAP]; };
struct parser { int state; unsigned pos; uint8_t sum; struct frame f; };
struct queue { struct frame data[QCAP]; unsigned head, tail, count; };

static int push(struct queue *q, const struct frame *f)
{
    if (q->count == QCAP) return -1;
    q->data[q->tail] = *f;
    q->tail = (q->tail + 1) % QCAP;
    ++q->count;
    return 0;
}
static int pop(struct queue *q, struct frame *f)
{
    if (!q->count) return 0;
    *f = q->data[q->head];
    q->head = (q->head + 1) % QCAP;
    --q->count;
    return 1;
}
/* 1: complete frame, 0: need more, -1: reject frame. */
static int feed(struct parser *p, uint8_t b)
{
    switch (p->state) {
    case SYNC:
        if (b == MAGIC) {
            memset(&p->f, 0, sizeof p->f);
            p->pos = 0;
            p->state = LENGTH;
        }
        return 0;
    case LENGTH:
        if (b > CAP) { p->state = SYNC; return -1; }
        p->f.len = b;
        p->sum = b;
        p->state = SEQ_LO;
        return 0;
    case SEQ_LO:
        p->f.seq = b;
        p->sum = (uint8_t)(p->sum + b);
        p->state = SEQ_HI;
        return 0;
    case SEQ_HI:
        p->f.seq |= (uint16_t)((uint16_t)b << 8);
        p->sum = (uint8_t)(p->sum + b);
        p->state = p->f.len ? PAYLOAD : CHECK;
        return 0;
    case PAYLOAD:
        p->f.bytes[p->pos++] = b;
        p->sum = (uint8_t)(p->sum + b);
        if (p->pos == p->f.len) p->state = CHECK;
        return 0;
    case CHECK:
        p->state = SYNC;
        return (uint8_t)(p->sum + b) == 0 ? 1 : -1;
    default:
        return -1;
    }
}
static int64_t now_ms(void)
{
    struct timespec t;
    if (clock_gettime(CLOCK_MONOTONIC, &t) < 0) return -1;
    return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}
static int emit(const struct frame *f)
{
    if (printf("%u %u ", (unsigned)f->seq, (unsigned)f->len) < 0) return -1;
    for (unsigned i = 0; i < f->len; ++i)
        if (printf("%02x", (unsigned)f->bytes[i]) < 0) return -1;
    return putchar('\n') == EOF ? -1 : 0;
}
static int drain(struct queue *q, uint16_t *next, unsigned long *ok)
{
    struct frame f;
    while (pop(q, &f)) {
        if (f.seq != *next) {
            fprintf(stderr, "sequence expected=%u got=%u\n",
                    (unsigned)*next, (unsigned)f.seq);
            return 3;
        }
        if (emit(&f) < 0) return 5;
        *next = (uint16_t)(*next + 1u);
        ++*ok;
    }
    return 0;
}
/* Input is a private pipe or regular file, not a TTY. */
int main(int argc, char **argv)
{
    char *end;
    if (argc != 2) { fprintf(stderr, "usage: collector idle-ms\n"); return 2; }
    errno = 0;
    long idle = strtol(argv[1], &end, 10);
    if (errno || end == argv[1] || *end || idle < 1 || idle > 60000) return 2;
    int flags = fcntl(STDIN_FILENO, F_GETFL);
    if (flags < 0 || fcntl(STDIN_FILENO, F_SETFL, flags | O_NONBLOCK) < 0) {
        perror("fcntl"); return 5;
    }
    struct parser p = {0};
    struct queue q = {0};
    uint16_t next = 0;
    unsigned long ok = 0;
    int rc = 0;
    int64_t last = now_ms();
    if (last < 0) rc = 5;
    while (!rc) {
        int64_t now = now_ms();
        if (now < 0) { rc = 5; break; }
        int64_t left = idle - (now - last);
        if (left <= 0) { rc = 4; break; }
        struct pollfd fd = { .fd = STDIN_FILENO, .events = POLLIN };
        int ready = poll(&fd, 1, (int)left);
        if (ready < 0 && errno == EINTR) continue;
        if (ready < 0 || (fd.revents & POLLNVAL)) { rc = 5; break; }
        if (ready == 0) continue;
        if (fd.revents & (POLLIN | POLLHUP | POLLERR)) {
            uint8_t buf[64];
            ssize_t n = read(fd.fd, buf, sizeof buf);
            if (n < 0 && errno == EINTR) continue;
            if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
                if (fd.revents & POLLERR) rc = 5;
                continue;
            }
            if (n < 0) { perror("read"); rc = 5; break; }
            if (!n) { if (p.state != SYNC) rc = 3; break; }
            last = now_ms();
            if (last < 0) { rc = 5; break; }
            for (ssize_t i = 0; i < n; ++i) {
                int result = feed(&p, buf[i]);
                if (result < 0) { rc = 3; break; }
                if (result == 1) {
                    if (q.count == QCAP) rc = drain(&q, &next, &ok);
                    if (rc || push(&q, &p.f) < 0) { if (!rc) rc = 5; break; }
                }
            }
            /* Keep accepted prefix even when a later frame is malformed. */
            int flushed = drain(&q, &next, &ok);
            if (!rc) rc = flushed;
        }
    }
    if (fcntl(STDIN_FILENO, F_SETFL, flags) < 0 && !rc) rc = 5;
    if (fflush(stdout) == EOF && !rc) rc = 5;
    fprintf(stderr, "accepted=%lu status=%d\n", ok, rc);
    return rc;
}
```

## 18 · Build, fixtures and an independent oracle

Make compiles the collector and supporting fixture/PTY tools. Generate a known binary stream from a separate encoder; compare collector output to the original logical records, not to its own parser implementation. Capture stdout and stderr separately and check exit codes.

Run the supplied 100-record and boundary cases. Keep seed, input, expected output, actual output and binary identity. Test the host program first before cross-building it.

```makefile
CC ?= cc
CFLAGS ?= -O2 -g
WARN = -std=c11 -Wall -Wextra -Wpedantic -Werror
.PHONY: all check clean
all: collector pty_demo
collector: collector.c
	$(CC) $(CPPFLAGS) $(CFLAGS) $(WARN) $(LDFLAGS) $< $(LDLIBS) -o $@
pty_demo: pty_demo.c
	$(CC) $(CPPFLAGS) $(CFLAGS) $(WARN) $(LDFLAGS) $< $(LDLIBS) -lutil -o $@
check: all
	python3 test_collector.py ./collector 100
	timeout 5s ./pty_demo
clean:
	rm -f collector pty_demo
```

```bash
cd labs/t07
make check
printf '\245\003\000\000A\000B\172' | ./collector 1000
printf '\245\003\000' | ./collector 1000
echo "$?"
od -An -tx1 < /dev/null
```

## 19 · Boundary tests, fuzzing and audit

The Python fixture generator is independent of the C parser. Exercise lengths 0 through the accepted cap, invalid lengths, truncation at every boundary, checksum changes, unusual binary bytes and different chunk schedules. Compare exact logical output and error classification.

A deterministic seed allows reproduction. Random tests complement, not replace, targeted counterexamples. Preserve the minimal failing input, and do not label a pass as proof of every malformed-stream recovery behavior.

```python
#!/usr/bin/env python3
"""Independent fixture encoder and byte-for-byte oracle, not a timing benchmark."""
import os
import random
import subprocess
import sys
import tempfile

exe = sys.argv[1:2] or ["./collector"]
count = int(sys.argv[2]) if len(sys.argv) > 2 else 100
# Optional QEMU runner as args following count (e.g. qemu-arm -L /sysroot).
cmd = sys.argv[3:] + exe + ["5000"]
random.seed(2026)

def frame(seq, payload):
    header = bytes([len(payload), seq & 255, (seq >> 8) & 255])
    return b"\xa5" + header + payload + bytes([(-sum(header + payload)) & 255])

payloads = [bytes(random.randrange(256) for _ in range(i % 33)) for i in range(count)]
wire = b"".join(frame(i % 65536, p) for i, p in enumerate(payloads))
oracle = b"".join(f"{i % 65536} {len(p)} {p.hex()}\n".encode()
                  for i, p in enumerate(payloads))

for chunk in (1, 7, 64):
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=out, stderr=err) as p:
            for i in range(0, len(wire), chunk):
                p.stdin.write(wire[i:i + chunk])
                p.stdin.flush()
            p.stdin.close()
            assert p.wait(timeout=60) == 0
            out.seek(0)
            err.seek(0)
            assert out.read() == oracle
            assert err.read() == f"accepted={count} status=0\n".encode()
    print(f"PASS: {count} frames, producer chunk={chunk}")

def case(data, status, accepted):
    result = subprocess.run(cmd, input=data, capture_output=True, timeout=10)
    assert result.returncode == status, (data, result.returncode, result.stderr)
    assert f"accepted={accepted} status={status}\n".encode() in result.stderr

assert count > 0
first = frame(0, b"A")
case(b"", 0, 0)
case(first, 0, 1)
for n in range(1, len(first)):
    case(first[:n], 3, 0)
case(b"\xa5\x21", 3, 0)
case(first[:-1] + bytes([first[-1] ^ 1]), 3, 0)
case(first + frame(2, b"B"), 3, 1)
case(b"\xff\x00" + first, 0, 1)
for _ in range(50):
    # Noise explicitly excludes magic; independently choose one valid suffix.
    noise = bytes(random.choice([0, 1, 127, 255]) for _ in range(random.randrange(40)))
    case(noise + first, 0, 1)
with subprocess.Popen(sys.argv[3:] + exe + ["100"], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, stderr=subprocess.PIPE) as p:
    assert p.wait(timeout=10) == 4
    assert b"status=4" in p.stderr.read()
print("PASS: EOF, truncation, malformed, sequence, seeded noise and idle timeout")
```

## 20 · Debug case: final record lost on sender close

Reproduce the failure using a known stream and a producer that closes immediately after writing. Capture poll event bits and read results. If the event loop sees HUP and breaks before processing readable data, the final bytes remain unconsumed.

Change only the event handling: allow reads to drain and classify EOF based on parser state. Run the valid final frame and a deliberately truncated final frame, checking the exact output. This distinguishes transport completion from protocol completion.

```bash
# Chỉ trong host/guest đã cài strace; fixture không nhạy cảm
printf '\245\000\000\000\000' > sample.bin
strace -o collector.trace -e trace=poll,read,fcntl,write ./collector 1000 < sample.bin
cat collector.trace
```

## 21 · Read source and connect to later drivers

Consult read, poll, termios and tty documentation. In the kernel, char-device and TTY paths register operations and readiness/wait mechanisms; the application still owns its protocol framing. The driver's returned byte count does not generally encode application record boundaries.

As T11 approaches, draw the producer/driver queue, user buffer and application parser separately. Decide which component stores partial data, assigns sequence and reports loss.

## 22 · Design alternatives and common mistakes

A collector can parse synchronously and emit directly, or buffer validated records to decouple phases. A queue adds memory and latency but can support controlled backpressure. Choose according to throughput and sink blocking requirements. Avoid borrowed pointers to reused parser memory, unlimited queues and checksum-only claims.

A common error is assuming one write equals one read. Another is treating timeout, EOF and malformed data as one condition. Distinct status codes and counters make the system diagnosable.

## 23 · Engineering Mindset

Explain why the FSM, length cap and independent oracle exist. Predict a collision in the checksum, and identify which extra evidence catches it. Review an AI suggestion to break on HUP or use strlen; disprove it with a binary NUL fixture and a preloaded pipe.

Document what is measured on host and what remains unverified on a board. Propose one controlled UART test only after identifying safe electrical and driver conditions.

## 24 · Six sessions and next steps

1. Calculate wire fields and sequence wrap manually.
2. Draw every FSM transition, then replay different chunk boundaries.
3. Verify poll/read/EOF behavior and deadline choice.
4. Compile and run the collector and independent 100-frame oracle.
5. Test invalid frames and PTY behavior; record hardware limitations.
6. Write the final evidence and RCA; prepare cross-build in T08.
