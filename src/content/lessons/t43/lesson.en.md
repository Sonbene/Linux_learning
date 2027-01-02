## 01 · From sensor readings to trustworthy durable data

An embedded gateway must do more than read a sensor: turn heterogeneous input into validated records, buffer within a fixed memory budget, persist in batches, publish health and account for every valid sample. This lesson implements a sequential C teaching program using 24-byte wire records, 64 FIFO slots, 16-record segments and retention of three committed segments. It performs real host file and pipe I/O with synthetic input; it does not run actual sensor drivers, concurrent threads, reboot or physical power-cut tests.

## 02 · Architecture and contracts between layers

Follow the physical source through driver/adapter, parser, queue, writer and health. Each boundary has a separate identity, error and ownership contract. A successful read is not validated data; validated data is not queue acceptance; queued data is not committed storage; retention is not random loss. Keep cumulative counters and independent readback evidence so that a later engineer can reconcile the outcome.

```flow
Physical source | Sensor conversion or MCU bytes, with separate bus/driver timing.
Adapter | Normalize hwmon, UART, SPI or replay and report source errors.
Parser and validation | Assemble frame, check version/checksum/range/order.
Bounded queue | Copy values; preserve until ack; track peak and loss.
Segment writer | Stage, sync file, close, rename, sync directory, then acknowledge.
Health and evidence | Snapshot counters, sequence, freshness, storage and readback.
```

| Boundary | Data | Contract |
| --- | --- | --- |
| Sensor to adapter | Conversion or bytes | Value, source error or timeout; not fake zero degrees. |
| Adapter to parser | Byte stream and length | Ordered bytes; chunk is not frame. |
| Parser to queue | Sample with identity | Only valid samples with increasing sequence in one session. |
| Queue to writer | Oldest FIFO batch | Queue retains ownership until ack. |
| Writer to storage | Verified segment | File and namespace sync, not merely write. |
| Storage to health | Counters and sequence | Distinguish cumulative committed and retained. |

## 03 · Sensor abstraction

Make the adapter translate source-specific transport into a stable sample interface including valid status, clock/session, sequence, units and error. hwmon may return textual millidegrees; IIO may require channel scaling; UART may provide a byte stream or framing defined by a remote MCU. Use a deterministic replay adapter to test service logic without devices. Never turn an I/O failure into a plausible zero-temperature measurement. Keep ownership and device lifetime outside business logic.

```c
enum source_result { DATA, AGAIN, END, SOURCE_ERR };
struct sample_view {
    uint32_t source_id, session_id, seq;
    uint64_t acquired_mono_ms;
    int32_t temp_milli;
    bool valid;
};
/* Contract illustration only, not an implementation. */
enum source_result read_sample(void *ctx, struct sample_view *out);
```

## 04 · UART, I2C and SPI sources

UART is a byte stream without automatic record boundaries; reads can split or combine frames, and termios timeout behavior differs from pipe EOF. I2C uses addressed bus transactions including ACK/NACK and may require combined write/read. SPI is a clocked transfer with chip select and device-specific framing; it has no universal acknowledgement mechanism. Nominal 115200 baud 8N1 means ten line bits per byte, at best 480 24-byte records per second ignoring idle and software/device overhead. Confirm the real bus contract before extrapolating throughput.

```formula
8N1 theoretical rate :: frac(115200 bit/s;10 bit/byte) = 11520 byte/s :: Ignores idle time and overhead.
Wire record :: 24 × 10 = 240 bit :: 24-byte frame with ten bits per line byte.
Ideal record rate :: frac(115200;240) = 480 record/s :: Not measured driver or storage throughput.
```

## 05 · Timestamp, sequence and scaling

A value is not a sample without identity and observation time. Use fixed units (signed millidegrees), a documented monotonic clock and a session identifier to distinguish reboot domains. Sequence increases within a bounded session; define wrap policy explicitly. Replay seq123 has timestamp 12300 ms and temperature 25123 millidegrees, or 25.123 °C. A gap from 79 to 81 indicates one absent source sequence; it does not prove queue drop. Validate range before conversion or use sufficiently wide arithmetic.

```formula
First sample :: seq = 0; t = 0 ms :: Replay clock, not wall time.
Sample 123 :: 123 × 100 ms = 12300 ms :: Fixture value is 25123 millidegrees.
Unit conversion :: frac(25123;1000) = 25.123 °C :: Keep wire value an integer.
Sequence gap :: 81 − 79 − 1 = 1 :: One missing source sequence, not automatically queue drop.
```

## 06 · Wire format versus RAM layout

A compiler may introduce padding, alignment and target-specific endianness; writing sizeof(struct sample) does not establish a portable protocol. Encode exactly 24 bytes with explicit little-endian numeric fields, magic EL, version 1, valid flag and 32-bit FNV-1a over bytes 0..19. Signed temperature uses a defined two's-complement wire representation, not a native struct dump. FNV-1a is a teaching checksum, not cryptographic authentication. The independent golden byte vector and boundary tests catch accidental ABI changes.

```formula
Wire length :: 2 + 1 + 1 + 4 + 8 + 4 + 4 = 24 byte :: Protocol does not depend on native struct size.
Negative signed encoding :: 4294967296 − 40000 = 4294927296 :: Unsigned representation 0xFFFF63C0.
RAM payload :: 64 × sizeof(sample) :: Measure actual target ABI; wire and RAM differ.
```

| Offset | Bytes | Field | Meaning |
| --- | --- | --- | --- |
| 0 | 2 | Magic | ASCII EL |
| 2 | 1 | Version | 1; reject others |
| 3 | 1 | Valid | 1 |
| 4 | 4 | Sequence | uint32 little endian |
| 8 | 8 | Timestamp | uint64 little endian, session milliseconds |
| 16 | 4 | Temperature | signed 32-bit millidegrees, two's complement |
| 20 | 4 | Checksum | FNV-1a modulo 2^32 over bytes 0–19 |

## 07 · Incremental parser and resynchronization

Keep a bounded WIRE-byte buffer and the count used. For 31 input bytes, finish one 24-byte record and retain seven bytes for the next. Copy min(remaining frame capacity, available bytes), advance both source and destination counts, decode only when complete, reset parser state and continue. At EOF a partial frame is invalid, never zero-pad it. This fixture assumes fixed alignment; corrupted insertion/deletion would require an explicit bounded resynchronization protocol, not arbitrary unlimited scanning.

```flow
used = 0 | No partial frame.
read(chunk) | Positive n can be smaller or larger than WIRE.
Copy minimum | Fill to at most 24; advance input pointer and remaining count.
used = WIRE | Decode one record and reset even if invalid.
Remaining bytes | Consume exactly once.
EOF | Partial frame increments invalid; do not invent bytes.
```

## 08 · Validation order and error taxonomy

Check magic/version/valid and checksum before decoding semantic fields; validate temperature range, then strictly increasing sequence and nondecreasing time. Reject before mutating the last-good watermark. Distinguish malformed/duplicate input from source gaps and a valid record dropped because of queue capacity. CRC or checksum success alone doesn't imply semantic validity. Use exact expected counters for negative vectors, including a seven-byte EOF.

| Input | Parser result | Counter |
| --- | --- | --- |
| Incorrect checksum | Reject frame | invalid +1 |
| Duplicate/decreasing sequence | Reject | invalid +1 |
| Decreasing session timestamp | Reject | invalid +1 |
| Source seq79 to81 | Accept seq81 | gaps +1, produced +1 |
| Full queue, valid frame | Reject enqueue | produced +1, dropped +1 |
| EOF with seven bytes | Incomplete sample | invalid +1 |

## 09 · FIFO, circular indices and reservation

The ring stores sample values, head identifies oldest and used determines empty versus full. A computed tail equal to head can mean either full or empty, so use used. A writer peeks a batch and retains ownership in Q until commit ack. For CAP=8, head=6, used=4, seq10–13 occupy 6,7,0,1. Commit three moves head to 1 and used to 1; enqueue seq14 at slot2. The actual fixture uses CAP64; sequence identity is independent of slot address.

```formula
Initial state :: head = 6; used = 4; tail = (6 + 4) mod 8 = 2 :: seq10–13 occupy slots 6,7,0,1.
Reservation :: n = 3; head = 6; used = 4 :: Peek without dequeue.
Commit :: head = (6 + 3) mod 8 = 1; used = 4 − 3 = 1 :: seq13 is now oldest.
Enqueue :: tail = (1 + 1) mod 8 = 2 :: Append seq14 and increment used to two.
```

## 10 · Data conservation and retention

Within one session P counts every semantically valid produced sample, C cumulative acked committed samples, Q pending including in-flight and D overflow drops; P=C+Q+D. Invalid frames and source gaps are distinct. Retired records were committed, then intentionally removed by retention; retained equals C minus retired when pruning is reconciled. Count conservation alone cannot detect a duplicate paired with an omission: compare independent expected IDs and validity for every batch. An uncertain publication outcome must be reconciled rather than blindly classified as dropped or committed.

```formula
Conservation :: P = C + Q + D :: Produced, cumulative committed, queued and dropped in one session.
Bounds :: 0 ≤ Q ≤ 64; 0 ≤ retired ≤ C :: Queue stays within capacity.
Retention :: R = C − retired :: Records remaining after successful pruning.
Fault run :: 81 = 65 + 0 + 16 :: 81 produced, 16 dropped and three invalid separately.
```

## 11 · Backpressure sizing

A finite buffer cannot absorb an infinite outage. At 10 arrivals/s over five seconds with no consumer and 32 of 64 slots already occupied, only 32 new values fit; about 18 drop depending on arrival phase. After recovery at 60 records/s with 10/s arrivals, net drain is 50/s and backlog 64 drains in about 1.28 seconds under ideal steady rates. Real scheduling, burstiness and durability latency alter the result. Select a loss policy, timeout, peak and counter budget in advance.

```formula
Free capacity :: 64 − 32 = 32 record :: Starting used=32.
Five-second outage :: 10 × 5 = 50 record :: Assume periodic source and no consumption.
Approximate drops :: max(0, 50 − 32) = 18 record :: Consumer stopped throughout outage.
Net drain :: 60 − 10 = 50 record/s :: 64 queued drain in about 1.28 s at constant rates.
```

## 12 · Concurrency and disk I/O

The fixture is sequential. In a real two-worker service, acquisition should not hold a lock through slow writes or fsync. A writer reserves/copies a batch under a lock, releases it for I/O, then verifies token, head and generation before acking. A producer can append only within the capacity policy and must not overwrite reserved data. Define shutdown, errors and exactly one writer or ordered commit protocol; volatile is not a synchronization primitive or lifetime guarantee.

## 13 · write(), partial writes and errors

write accepts at most the requested length. Positive n is progress, possibly short; advance pointer and reduce remaining. EINTR before progress permits retry of the remaining region; zero with nonzero remaining is no progress, not success. EAGAIN on nonblocking streams requires bounded readiness handling. ENOSPC/EIO/EDQUOT cannot be retried forever. A mock writes 7 and 4 bytes before ENOSPC: 11 bytes reached a staged file, nothing is acknowledged, and the FIFO remains unchanged.

```formula
Initial request :: remaining = 24; offset = 0 :: One wire record.
EINTR :: remaining = 24; offset = 0 :: Pointer does not advance.
Seven bytes written :: remaining = 17; offset = 7 :: Prefix accepted.
Four more bytes :: remaining = 13; offset = 11 :: Wrapper reaches fault boundary.
ENOSPC :: return failure; queue unchanged :: Partial staged bytes are not a committed record.
```

## 14 · VFS, page cache and block I/O

A write syscall finds the open file, checks access/length/position and dispatches through VFS to filesystem-specific operations; refer to Linux v6.12 fs/read_write.c. Ordinary buffered regular-file I/O often dirties page cache and metadata. Writeback and the block stack issue device operations later; direct I/O, network filesystems and pseudo-files differ. Reading back the bytes could hit cache. Trace the selected filesystem path and use synchronization/error checking to establish only the documented durability contract.

```flow
Userspace buffer | write syscall takes fd, buffer, length.
VFS | Validate and dispatch; may return partial or error.
Filesystem | Buffered write often dirties page cache and metadata.
Writeback | Map extents and submit filesystem/block I/O.
Device | Controller/cache/media and device-specific flush semantics.
fsync | Filesystem-specific synchronization and separate namespace check.
```

## 15 · File sync and namespace durability

Separate byte acceptance, current visibility, file synchronization and name persistence. fsync(file) requests data and metadata synchronization as implemented by the filesystem/device; fdatasync can omit metadata not needed for retrieval. Atomic rename within one filesystem makes a namespace transition, not a complete application transaction or guaranteed power-loss commit. Synchronize the containing directory after publication where supported and check every return; hardware caches and filesystem semantics constrain guarantees.

| Operation | What it supports | What it does not establish |
| --- | --- | --- |
| write completes n | Kernel accepted n bytes on FD | Power-loss durability |
| Read back matches | Current contents are readable | Bytes reached physical media |
| fsync(file) OK | File sync under filesystem/device semantics | Published name survives |
| rename OK | Atomic namespace within same FS | Application transaction or durability |
| fsync(dir) OK | Namespace sync where supported | Exactly-once or universal hardware guarantee |

## 16 · Immutable segment commit protocol

Peek up to 16 pending records. Create a new private .part file with exclusive creation within the chosen directory, encode and write all bytes, sync and close, then rename to .bin and synchronize the directory. Only then ack/pop and increment C. Prune old committed segments as a separate step. If failure occurs before publication, clean only the owned staged file; if publication happened but directory synchronization failed, stop and reconcile identity instead of blindly retrying. Model has one writer and a private temp directory, no cross-reboot naming contract.

```flow
Peek n records | Keep FIFO state unchanged; in-flight belongs to Q.
Create .part | Exclusive new file in destination directory.
write_all and fsync | Encode each record, check writes, sync and close.
Rename .part to .bin | Atomic namespace publication; not ack yet.
Synchronize directory | Only successful sync meets commit boundary.
Ack and prune | Dequeue n, increase committed; reconcile later retention errors.
```

## 17 · Rotation and disk limits

Sixteen 24-byte records equal 384 B payload per segment. Three retained full segments contain 48 records and 1152 B payload; before pruning, four segments can temporarily occupy 1536 B plus filesystem/metadata overhead. In the 10000-record replay, 625 full segments commit, 622 retire, leaving seq9952–9999. Real segments should carry identity/version/count and a manifest or footer; file size divisible by 24 is insufficient proof of completeness. Compare binary, NDJSON and transactional storage against query needs, write amplification and bounded quotas.

```formula
One batch :: 16 × 24 = 384 B :: Maximum segment payload.
Steady retention :: 3 × 384 = 1152 B :: At most 48 full records.
Transient occupancy :: 4 × 384 = 1536 B :: Three committed plus staged or four committed.
Replay :: frac(10000;16) = 625 segment :: 622 retired segments and three retained.
Retired records :: 622 × 16 = 9952 record :: 10000 cumulatively committed, 48 retained.
```

## 18 · Torn-tail detection and crash consistency

A scanner repeatedly reads a full frame. EOF at a record boundary is CLEAN; EOF after fewer than 24 bytes is TORN; bad validation or decreasing sequence is INVALID; read errors are separate. A 55-byte fixture contains two complete frames and seven trailing bytes, so valid prefix is 48 when those two frames pass. The scanner stops at the first invalid record. It does not infer missing whole records or verify cross-segment/session continuity; reconcile against expected IDs and manifest.

```formula
File size :: 2 × 24 + 7 = 55 B :: Torn-tail fixture.
Valid prefix :: 2 × 24 = 48 B :: If both full records pass decode/order.
Incomplete tail :: 55 − 48 = 7 B :: TORN; do not invent bytes.
```

## 19 · Event loop, IPC and poll

Readiness is not completion. poll may return POLLIN alongside POLLHUP when a pipe's writer has closed but buffered bytes remain. Drain readable data and observe read=0 for pipe EOF; breaking immediately on HUP loses the tail. Handle EAGAIN, errors/invalid descriptors and timeouts according to adapter semantics, including serial ports where zero can indicate timeout rather than EOF. Keep wait bounded and cancellation-aware. Poll events do not prove exact scheduler deadlines.

## 20 · Shutdown, lifecycle and workload

A controlled stop differs from a crash: stop or quiesce acquisition, finalize parser status, drain accepted records to the defined deadline, commit partial final batches, report known loss/uncertainty, close resources and preserve evidence. Avoid unbounded blocking on a stalled writer. A process restart needs durable session identity and reconciliation, not simply resetting counters. Test input below, at and above capacity, malformed and partial stream, shutdown with backlog and faults at persistence boundaries; use a known disposable workload.

## 21 · Complete portable teaching source

Read gateway.c and its Makefile in labs/t43. The program creates a private temporary directory and only manages its own named files. Assertions include side-effecting test calls, so the teaching build rejects NDEBUG; production code must not hide essential operations in assert. Use GCC/Clang and Make as an ordinary user. Commands and expected output below come from the canonical source; elapsed time and ABI-dependent queue payload remain measured values, not fixed promises.

```c
#define _POSIX_C_SOURCE 200809L
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <poll.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#ifdef NDEBUG
#error "This teaching fixture requires assertions"
#endif

enum { WIRE = 24, CAP = 64, BATCH = 16, KEEP = 3 };
struct sample { uint32_t seq; uint64_t ms; int32_t milli; };
struct queue { struct sample items[CAP]; size_t head, used, peak; };
struct counters { uint64_t produced, persisted, dropped, invalid, retired; };
struct parser {
    unsigned char bytes[WIRE];
    size_t used;
    bool have_last;
    uint32_t last;
    uint64_t last_ms, gaps;
};
struct gateway {
    struct queue q;
    struct counters c;
    struct parser p;
    int dir;
    unsigned next, oldest;
    size_t retained[KEEP + 1];
    bool uncertain;
};
struct fault { unsigned calls; size_t sent; bool short_io, enospc; };

static void put_le(unsigned char *p, uint64_t v, size_t n)
{
    for (size_t i = 0; i < n; ++i) p[i] = (unsigned char)(v >> (8*i));
}
static uint64_t get_le(const unsigned char *p, size_t n)
{
    uint64_t v = 0;
    for (size_t i = 0; i < n; ++i) v |= (uint64_t)p[i] << (8*i);
    return v;
}
static uint32_t checksum(const unsigned char *p, size_t n)
{
    uint32_t h = UINT32_C(2166136261);
    for (size_t i = 0; i < n; ++i) h = (h ^ p[i]) * UINT32_C(16777619);
    return h;
}
static void encode(unsigned char b[WIRE], struct sample s)
{
    b[0] = 'E'; b[1] = 'L'; b[2] = 1; b[3] = 1;
    put_le(b + 4, s.seq, 4);
    put_le(b + 8, s.ms, 8);
    put_le(b + 16, (uint32_t)s.milli, 4);
    put_le(b + 20, checksum(b, 20), 4);
}
static bool decode(const unsigned char b[WIRE], struct sample *s)
{
    if (b[0] != 'E' || b[1] != 'L' || b[2] != 1 || b[3] != 1 ||
        get_le(b + 20, 4) != checksum(b, 20)) return false;
    uint64_t raw = get_le(b + 16, 4);
    int64_t val = raw > INT32_MAX ? (int64_t)raw - INT64_C(4294967296)
                                 : (int64_t)raw;
    if (val < -40000 || val > 125000) return false;
    *s = (struct sample){ (uint32_t)get_le(b + 4, 4), get_le(b + 8, 8), (int32_t)val };
    return true;
}
static void invariant(const struct gateway *g)
{
    assert(g->q.used <= CAP && g->q.peak <= CAP);
    assert(g->c.produced == g->c.persisted + g->q.used + g->c.dropped);
    assert(g->c.retired <= g->c.persisted);
}
static void ingest(struct gateway *g, struct sample s)
{
    ++g->c.produced;
    if (g->q.used == CAP) ++g->c.dropped;
    else {
        size_t tail = (g->q.head + g->q.used) % CAP;
        g->q.items[tail] = s;
        ++g->q.used;
        if (g->q.used > g->q.peak) g->q.peak = g->q.used;
    }
    invariant(g);
}
static void feed(struct gateway *g, const unsigned char *p, size_t n)
{
    while (n) {
        size_t take = WIRE - g->p.used;
        if (take > n) take = n;
        memcpy(g->p.bytes + g->p.used, p, take);
        g->p.used += take; p += take; n -= take;
        if (g->p.used != WIRE) continue;
        struct sample s;
        bool ok = decode(g->p.bytes, &s);
        g->p.used = 0;
        if (!ok || (g->p.have_last && (s.seq <= g->p.last || s.ms < g->p.last_ms))) {
            ++g->c.invalid;
            continue;
        }
        if (g->p.have_last) g->p.gaps += (uint64_t)s.seq - g->p.last - 1;
        g->p.have_last = true; g->p.last = s.seq; g->p.last_ms = s.ms;
        ingest(g, s);
    }
}
static void finish(struct gateway *g)
{
    if (g->p.used) { ++g->c.invalid; g->p.used = 0; }
}
static struct sample fixture(uint32_t seq)
{
    return (struct sample){seq, (uint64_t)seq * 100, 25000 + (int32_t)(seq % 500)};
}

static ssize_t writer(int fd, const void *buf, size_t len, struct fault *f)
{
    if (!f) return write(fd, buf, len);
    ++f->calls;
    if (f->short_io && f->calls == 1) { errno = EINTR; return -1; }
    if (f->enospc && f->sent >= 11) { errno = ENOSPC; return -1; }
    if (f->short_io && len > 7) len = 7;
    if (f->enospc && len > 11 - f->sent) len = 11 - f->sent;
    ssize_t n = write(fd, buf, len);
    if (n > 0) f->sent += (size_t)n;
    return n;
}
static int write_all(int fd, const unsigned char *buf, size_t len, struct fault *f)
{
    while (len) {
        ssize_t n = writer(fd, buf, len, f);
        if (n > 0) { buf += (size_t)n; len -= (size_t)n; }
        else if (n < 0 && errno == EINTR) continue;
        else { if (n == 0) errno = EIO; return -1; }
    }
    return 0;
}
static void name(char out[32], unsigned i, const char *suffix)
{
    int n = snprintf(out, 32, "seg-%08u.%s", i, suffix);
    assert(n > 0 && n < 32);
}
/* 0: nothing to do or committed; -1: pre-rename failure; -2: stop/reconcile.
 * Single writer in a new private directory; no concurrent access or restart.
 */
static int commit(struct gateway *g, size_t n, struct fault *f)
{
    if (g->uncertain) { errno = EIO; return -2; }
    if (!n) return 0;
    assert(n <= BATCH && n <= g->q.used && g->next - g->oldest <= KEEP);
    char tmp[32], final[32];
    name(tmp, g->next, "part"); name(final, g->next, "bin");
    int fd = openat(g->dir, tmp, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0600);
    if (fd < 0) return -1;
    for (size_t i = 0; i < n; ++i) {
        unsigned char b[WIRE];
        encode(b, g->q.items[(g->q.head + i) % CAP]);
        if (write_all(fd, b, sizeof b, f) < 0) goto failed;
    }
    if (fsync(fd) < 0) goto failed;
    if (close(fd) < 0) { fd = -1; goto failed; }
    fd = -1;
    if (renameat(g->dir, tmp, g->dir, final) < 0) goto failed;
    /* Name may now exist, but commit evidence is not established until dir fsync. */
    if (fsync(g->dir) < 0) { g->uncertain = true; return -2; }
    g->retained[g->next % (KEEP + 1)] = n;
    ++g->next;
    g->q.head = (g->q.head + n) % CAP;
    g->q.used -= n;
    g->c.persisted += n;
    invariant(g);
    if (g->next - g->oldest > KEEP) {
        char old[32]; name(old, g->oldest, "bin");
        if (unlinkat(g->dir, old, 0) < 0 || fsync(g->dir) < 0) {
            g->uncertain = true;
            return -2;
        }
        g->c.retired += g->retained[g->oldest % (KEEP + 1)];
        ++g->oldest;
    }
    return 0;
failed: {
        int saved = errno;
        if (fd >= 0) (void)close(fd);
        if (unlinkat(g->dir, tmp, 0) < 0 || fsync(g->dir) < 0) {
            g->uncertain = true; return -2;
        }
        errno = saved;
        return -1;
    }
}
static void drain(struct gateway *g, struct fault *f)
{
    while (g->q.used) {
        size_t n = g->q.used < BATCH ? g->q.used : BATCH;
        assert(commit(g, n, f) == 0);
    }
}
enum scan_state { CLEAN, TORN, INVALID, IO_ERROR };
/* Read exact records without casting a byte array to a struct. No repair. */
static enum scan_state scan(int fd, uint32_t *first, uint32_t *last, size_t *count)
{
    unsigned char b[WIRE];
    size_t used = 0; *count = 0;
    for (;;) {
        ssize_t n = read(fd, b + used, sizeof b - used);
        if (n == 0) return used ? TORN : CLEAN;
        if (n < 0) { if (errno == EINTR) continue; return IO_ERROR; }
        used += (size_t)n;
        if (used != sizeof b) continue;
        struct sample s;
        if (!decode(b, &s) || (*count && s.seq <= *last)) return INVALID;
        if (!*count) *first = s.seq;
        *last = s.seq; ++*count; used = 0;
    }
}
static void verify_retained(struct gateway *g, uint32_t expected_first, uint32_t expected_last)
{
    uint32_t prev = 0;
    bool have = false;
    size_t total = 0;
    for (unsigned i = g->oldest; i < g->next; ++i) {
        char file[32]; name(file, i, "bin");
        int fd = openat(g->dir, file, O_RDONLY | O_CLOEXEC);
        assert(fd >= 0);
        uint32_t first, last; size_t count;
        assert(scan(fd, &first, &last, &count) == CLEAN && count > 0);
        assert(close(fd) == 0);
        if (!have) assert(first == expected_first);
        else assert(first > prev);
        prev = last; have = true; total += count;
    }
    assert(have && prev == expected_last);
    assert(total == g->c.persisted - g->c.retired);
}
static void feed_fixture(struct gateway *g, uint32_t i)
{
    unsigned char b[WIRE]; encode(b, fixture(i));
    /* Deterministic split, cycling every possible internal boundary. */
    size_t split = 1 + i % (WIRE - 1);
    feed(g, b, split); feed(g, b + split, WIRE - split);
}
static void report(const char *label, const struct gateway *g)
{
    printf("%s produced=%" PRIu64 " persisted=%" PRIu64 " queued=%zu dropped=%" PRIu64
           " invalid=%" PRIu64 " retired=%" PRIu64 " peak=%zu segments=%u\n",
           label, g->c.produced, g->c.persisted, g->q.used, g->c.dropped,
           g->c.invalid, g->c.retired, g->q.peak, g->next - g->oldest);
}
static void verify_batch(const struct gateway *g, uint32_t last_seq)
{
    char file[32]; name(file, g->next - 1, "bin");
    int fd = openat(g->dir, file, O_RDONLY | O_CLOEXEC);
    assert(fd >= 0);
    uint32_t first, last; size_t count;
    assert(scan(fd, &first, &last, &count) == CLEAN);
    assert(count == BATCH && first == last_seq - BATCH + 1 && last == last_seq);
    assert(close(fd) == 0);
}
static void replay(struct gateway *g)
{
    struct timespec a, b;
    assert(clock_gettime(CLOCK_MONOTONIC, &a) == 0);
    for (uint32_t i = 0; i < 10000; ++i) {
        feed_fixture(g, i);
        if (g->q.used == BATCH) {
            assert(commit(g, BATCH, NULL) == 0);
            verify_batch(g, i);
        }
    }
    finish(g); drain(g, NULL); invariant(g);
    assert(g->c.produced == 10000 && g->c.persisted == 10000 &&
           g->c.dropped == 0 && g->c.invalid == 0 && g->q.peak == BATCH);
    assert(g->p.gaps == 0 && g->next == 625 && g->next - g->oldest == KEEP);
    assert(g->c.retired == 9952);
    verify_retained(g, 9952, 9999);
    assert(clock_gettime(CLOCK_MONOTONIC, &b) == 0);
    double seconds = (double)(b.tv_sec - a.tv_sec) + (double)(b.tv_nsec - a.tv_nsec) / 1e9;
    report("REPLAY", g);
    printf("elapsed=%.6f s, queue_payload=%zu B, wire=%d B, optional RSS via /usr/bin/time\n",
           seconds, sizeof g->q.items, WIRE);
}
static void faults(struct gateway *g)
{
    for (uint32_t i = 0; i < BATCH; ++i) feed_fixture(g, i);
    struct fault f = {.short_io=true, .enospc=true};
    assert(commit(g, BATCH, &f) == -1 && errno == ENOSPC);
    assert(g->q.used == BATCH && g->c.persisted == 0 && !g->uncertain);
    assert(f.sent == 11);
    char file[32]; name(file, 0, "part");
    assert(faccessat(g->dir, file, F_OK, 0) == -1 && errno == ENOENT);
    for (uint32_t i = BATCH; i < 80; ++i) feed_fixture(g, i);
    assert(g->q.used == CAP && g->c.dropped == 16);
    struct fault recover = {.short_io=true};
    drain(g, &recover);
    assert(g->c.persisted == 64 && g->c.retired == 16 && recover.calls > 1);
    verify_retained(g, 16, 63);
    /* Invalid checksum, duplicate, and missing tail count separately. */
    unsigned char b[WIRE]; encode(b, fixture(80)); b[9] ^= 1;
    feed(g, b, WIRE); feed_fixture(g, 79); feed_fixture(g, 81);
    encode(b, fixture(82)); feed(g, b, 7); finish(g);
    drain(g, NULL);
    assert(g->c.invalid == 3 && g->p.gaps == 1 && g->c.persisted == 65 &&
           g->c.produced == 81 && g->c.retired == 32 && g->q.peak == 64);
    verify_retained(g, 32, 81);
    report("FAULT", g);
    puts("PASS: EINTR, short write, staged ENOSPC, FIFO, malformed/duplicate/EOF");
}
static void pipe_case(struct gateway *g)
{
    int p[2]; assert(pipe(p) == 0);
    unsigned char bytes[2 * WIRE + 7];
    encode(bytes, fixture(0)); encode(bytes + WIRE, fixture(1));
    unsigned char b[WIRE]; encode(b, fixture(2)); memcpy(bytes + 2*WIRE, b, 7);
    assert(write_all(p[1], bytes, sizeof bytes, NULL) == 0);
    assert(close(p[1]) == 0);
    for (;;) {
        struct pollfd x = {.fd=p[0], .events=POLLIN};
        int r = poll(&x, 1, 1000);
        if (r < 0 && errno == EINTR) continue;
        assert(r > 0 && !(x.revents & (POLLERR | POLLNVAL)));
        if (x.revents & (POLLIN | POLLHUP)) {
            unsigned char chunk[31];
            ssize_t n = read(p[0], chunk, sizeof chunk);
            if (n < 0 && errno == EINTR) continue;
            assert(n >= 0);
            if (n == 0) break;
            feed(g, chunk, (size_t)n);
        }
    }
    assert(close(p[0]) == 0);
    finish(g); drain(g, NULL);
    assert(g->c.produced == 2 && g->c.persisted == 2 && g->c.invalid == 1);
    verify_retained(g, 0, 1); report("PIPE", g);
    puts("PASS: drain readable bytes even on POLLHUP; EOF detects incomplete record");
}
static void codec_case(void)
{
    /* Independent golden vector: Python struct.pack("<2sBBIQi", ...), FNV-1a. */
    const unsigned char golden[WIRE] = {
        0x45, 0x4c, 0x01, 0x01, 0x04, 0x03, 0x02, 0x01,
        0x08, 0x07, 0x06, 0x05, 0x04, 0x03, 0x02, 0x01,
        0xc0, 0x63, 0xff, 0xff, 0x49, 0x42, 0x7e, 0x44
    };
    unsigned char b[WIRE];
    struct sample s = {UINT32_C(0x01020304), UINT64_C(0x0102030405060708), -40000};
    encode(b, s);
    assert(memcmp(b, golden, WIRE) == 0);
    struct sample decoded;
    assert(decode(golden, &decoded) && decoded.seq == s.seq &&
           decoded.ms == s.ms && decoded.milli == s.milli);
    s.milli = 125000; encode(b, s); assert(decode(b, &decoded) && decoded.milli == 125000);
    s.milli = -40001; encode(b, s); assert(!decode(b, &decoded));
    s.milli = 125001; encode(b, s); assert(!decode(b, &decoded));
    memcpy(b, golden, WIRE); b[2] = 2; put_le(b + 20, checksum(b, 20), 4);
    assert(!decode(b, &decoded));
    puts("PASS: independent wire golden vector, signed scaling, bounds, version");
}
static void tail_case(struct gateway *g)
{
    int fd = openat(g->dir, "tail.fixture", O_RDWR | O_CREAT | O_EXCL | O_CLOEXEC, 0600);
    assert(fd >= 0);
    unsigned char b[WIRE];
    for (uint32_t i = 0; i < 3; ++i) {
        encode(b, fixture(i));
        assert(write_all(fd, b, i == 2 ? 7 : WIRE, NULL) == 0);
    }
    assert(lseek(fd, 0, SEEK_SET) == 0);
    uint32_t first, last; size_t count;
    assert(scan(fd, &first, &last, &count) == TORN && count == 2 && first == 0 && last == 1);
    /* Corrupt second complete record, verify scanner fails, not silent repair. */
    assert(lseek(fd, WIRE + 8, SEEK_SET) == WIRE + 8);
    unsigned char bad = 0xff; assert(write_all(fd, &bad, 1, NULL) == 0);
    assert(lseek(fd, 0, SEEK_SET) == 0);
    assert(scan(fd, &first, &last, &count) == INVALID && count == 1);
    assert(close(fd) == 0 && unlinkat(g->dir, "tail.fixture", 0) == 0);
    puts("PASS: 2 complete + 7-byte torn tail; checksum fault stops after first record");
}
int main(int argc, char **argv)
{
    if (argc != 2 || (strcmp(argv[1],"replay") && strcmp(argv[1],"fault") &&
        strcmp(argv[1],"pipe") && strcmp(argv[1],"tail") && strcmp(argv[1],"codec"))) {
        fprintf(stderr, "usage: %s replay|fault|pipe|tail|codec\n", argv[0]); return 2;
    }
    if (!strcmp(argv[1],"codec")) { codec_case(); return 0; }
    char dir[] = "/tmp/elm-t43-XXXXXX";
    assert(mkdtemp(dir));
    struct gateway g = {0};
    g.dir = open(dir, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    assert(g.dir >= 0);
    if (!strcmp(argv[1],"replay")) replay(&g);
    else if (!strcmp(argv[1],"fault")) faults(&g);
    else if (!strcmp(argv[1],"pipe")) pipe_case(&g);
    else tail_case(&g);
    invariant(&g);
    for (unsigned i = g.oldest; i < g.next; ++i) {
        char file[32]; name(file, i, "bin"); assert(unlinkat(g.dir, file, 0) == 0);
    }
    assert(close(g.dir) == 0 && rmdir(dir) == 0);
    return 0;
}
```

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
gateway: gateway.c
	$(CC) $(CFLAGS) $< -o $@
check: gateway
	./gateway codec
	./gateway replay
	./gateway fault
	./gateway pipe
	./gateway tail
clean:
	rm -f gateway
```

## 22 · Walk through codec, parser, writer and replay

put_le/get_le use unsigned shifts of appropriate width; signed decode uses a wide intermediate. Golden vector and range/version tests validate the codec. Parser copies bounded chunks, short-circuits on invalid decode before reading the sample, and updates watermark only after acceptance. Writer peeks modulo CAP, performs write/sync/rename/dir-sync and then ack; retention is independent. verify_batch scans every newly committed segment, comparing expected first/last/count with strictly increasing sequence. Replay checks all 625 batches plus the retained 48. It does not compare every physical sensor value or establish power-loss, concurrent or restart correctness.

## 23 · Three guided labs

Lab 1 predicts golden bytes and tests codec and pipe, then changes sequence endian or breaks early on HUP in a copy and expects failure. Lab 2 predicts 625 commits, 9952 retired and 48 retained, runs replay and optionally measures RSS with GNU time. Lab 3 runs fault, tail and make check; mock EINTR, partial writes and ENOSPC before ack must preserve pending data. In a suitable guest optionally trace actual calls; injected errno is generated by the wrapper, so strace need not show kernel ENOSPC. Read official syscall/VFS source and record actual output and tool availability.

```bash
cd labs/t43
make gateway
./gateway codec
./gateway pipe
```

```text
PASS: independent wire golden vector, signed scaling, bounds, version
PIPE produced=2 persisted=2 queued=0 dropped=0 invalid=1 retired=0 peak=2 segments=1
PASS: drain readable bytes even on POLLHUP; EOF detects incomplete record
```

```bash
./gateway replay
# Optional: only when GNU time is installed
/usr/bin/time -v ./gateway replay
```

```text
REPLAY produced=10000 persisted=10000 queued=0 dropped=0 invalid=0 retired=9952 peak=16 segments=3
elapsed=<varies> s, queue_payload=<ABI-dependent> B, wire=24 B, optional RSS via /usr/bin/time
```

```bash
./gateway fault
./gateway tail
make check
```

```text
FAULT produced=81 persisted=65 queued=0 dropped=16 invalid=3 retired=32 peak=64 segments=3
PASS: EINTR, short write, staged ENOSPC, FIFO, malformed/duplicate/EOF
PASS: 2 complete + 7-byte torn tail; checksum fault stops after first record
```

```bash
strace -f -e trace=write,read,openat,fsync,renameat,unlinkat,poll,close ./gateway fault
```

## 24 · Debugging scenario: received 10000, only 48 records remain

Retention and lost ingestion are different. For P10000,C10000,Q0,D0,retired9952, retained48 is expected. The fault case P81,C65,Q0,D16,retired32 retains33; sixteen valid samples really failed enqueue due to full queue, while retirement was deliberate. If an actual run has only 30 retained, inspect manifest, scanner, pruning phase and counters for that session. Use negative fault fixtures to distinguish checksum failure, overflow, staged-write failure and uncertain publication. Preserve evidence before making a change.

| Hypothesis | Observation | Discriminator |
| --- | --- | --- |
| Invalid source | invalid/gaps | Golden bytes, checksum, partial EOF and source sequence |
| Overflow | dropped, peak=CAP | Inject slow writer, measure queue |
| Write error before ack | Error phase and queued data | Staged ENOSPC, owned part cleanup and invariant |
| Uncertain after rename | Commit evidence absent | Stop/reconcile identity, no blind retry |
| Retention | retired + retained = C | Count and segment first/last sequence |
| Corruption | TORN/INVALID or missing | Independent readback and manifest |

## 25 · Engineering mindset

Independent: design source/session IDs, segment manifest, durability ADR; predict enqueue0–47, commit16, enqueue48–79, then drop80. Verify each segment before retirement and add valid-checksum/out-of-range and decreasing-time tests. Guided: trace head/used/tail/P/C/D and publication steps with hidden hints. AI-assisted: review the assertion that a nonnegative write of a native struct followed by rename is durable and volatile used enables threads. Demand two counterexamples, exact expected states, syscall references and independent tests rather than immediately accepting a patch.

## 26 · Summary, interviews and next steps

Explain transport-specific contracts, timestamps, sequence wrap, wire ABI, head/tail on wrap, partial write, EINTR, file versus directory sync, loss and retention and why 10000 sequence checks do not prove real power-loss durability. Six sessions: adapter and ABI, parser, FIFO/accounting, VFS and commit, replay/negative tests, source review and RCA. Keep host, guest and hardware evidence distinct. T44 adds state-machine recovery and restart scanning.
