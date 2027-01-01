#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
enum state { INIT, RUNNING, DEGRADED, FAULT, RECOVERING, STOPPED };
enum { STALE = 500, LIMIT = 800, GOOD = 3 };
struct policy {
    enum state state;
    uint64_t now, last_ts, retry_at;
    unsigned last_seq, streak, delay, rejects;
    bool have, storage_ok;
};
static void advance(struct policy *p, uint64_t now)
{
    assert(now >= p->now && now <= UINT64_MAX - LIMIT);
    p->now = now;
    if (p->state == STOPPED || p->state == FAULT) return;
    if (!p->storage_ok) { p->state = FAULT; p->streak = 0; return; }
    if ((!p->have && now >= STALE) ||
        (p->have && now - p->last_ts >= STALE)) {
        p->state = DEGRADED; p->streak = 0;
    }
}
static bool sample(struct policy *p, unsigned seq, uint64_t ts, bool valid)
{
    if (p->state == STOPPED || p->state == FAULT) return false;
    if (!valid || ts > p->now || p->now - ts >= STALE ||
        (p->have && (seq <= p->last_seq || ts < p->last_ts))) {
        p->rejects++; p->streak = 0;
        if (p->state != INIT) p->state = DEGRADED;
        return false;
    }
    p->have = true; p->last_ts = ts; p->last_seq = seq;
    if (p->state != RUNNING) {
        p->state = RECOVERING;
        if (++p->streak == GOOD) { p->state = RUNNING; p->delay = 100; }
    }
    return true;
}
static bool retry(struct policy *p)
{
    if (p->state != DEGRADED || p->now < p->retry_at) return false;
    p->retry_at = p->now + p->delay;
    if (p->delay < LIMIT) p->delay *= 2;
    return true;
}
static bool health(const struct policy *p)
{
    return p->state == RUNNING && p->storage_ok && p->have &&
        p->now - p->last_ts < STALE;
}
int main(void)
{
    struct policy p = { .state = INIT, .delay = 100, .storage_ok = true };
    assert(!health(&p));
    struct policy empty = p;
    advance(&empty, 499); assert(empty.state == INIT);
    advance(&empty, 500); assert(empty.state == DEGRADED && retry(&empty));
    for (unsigned i = 1; i <= 3; ++i) {
        advance(&p, i * 10); assert(sample(&p, i, i * 10, true));
    }
    assert(p.state == RUNNING && health(&p));
    advance(&p, 529); assert(health(&p));
    advance(&p, 530); assert(p.state == DEGRADED && !health(&p));
    assert(retry(&p) && !retry(&p));
    advance(&p, 630); assert(retry(&p) && p.delay == 400);
    advance(&p, 830); assert(retry(&p) && p.delay == 800);
    advance(&p, 1230); assert(retry(&p) && p.delay == LIMIT);
    assert(!sample(&p, 4, 730, true)); /* exact expiry */
    assert(sample(&p, 4, 1230, true) && p.state == RECOVERING);
    assert(!sample(&p, 4, 1230, true) && p.state == DEGRADED);
    assert(!sample(&p, 5, 1231, true)); /* future */
    assert(!sample(&p, 5, 1229, true)); /* backwards */
    assert(sample(&p, 5, 1230, true));
    advance(&p, 1240); assert(sample(&p, 6, 1240, true));
    advance(&p, 1250); assert(sample(&p, 7, 1250, true));
    assert(health(&p) && p.delay == 100 && p.rejects == 4);
    p.storage_ok = false; advance(&p, 1251);
    assert(p.state == FAULT && !health(&p));
    p.state = STOPPED; advance(&p, 1252);
    assert(!sample(&p, 8, 1252, true) && !retry(&p));
    puts("PASS: six states, expiry boundary, bounded retry, ordered recovery, safe stop");
}
