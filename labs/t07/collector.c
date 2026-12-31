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
