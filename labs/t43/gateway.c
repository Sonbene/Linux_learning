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
