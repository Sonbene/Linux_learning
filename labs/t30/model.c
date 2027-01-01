// SPDX-License-Identifier: MIT
/* P4 output policy and fake PWM: no devices, sysfs, or real-time guarantees. */
#include <assert.h>
#include <errno.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

#define PERIOD_NS UINT64_C(1000000)
#define STALE_MS UINT64_C(500)
#define LIMIT_BP UINT64_C(6000)

enum mode { STARTUP, NORMAL, STALE, FAULT };
struct pwm { uint64_t period_ns, duty_ns; bool enabled; };
struct backend { struct pwm actual; unsigned fail_count, calls; };
struct policy {
    bool have_sample, latched, output_known;
    uint64_t last_sample, last_now;
    enum mode mode;
};

/* Mock validates the requested contract, then can inject a write failure.
 * Real devices may have partially changed even when apply returns an error. */
static int apply(struct backend *b, struct pwm s)
{
    ++b->calls;
    if (s.period_ns != PERIOD_NS || !s.enabled ||
        s.duty_ns > PERIOD_NS * LIMIT_BP / 10000)
        return -EINVAL;
    if (b->fail_count) {
        --b->fail_count;
        return -EIO;
    }
    b->actual = s;
    return 0;
}

static int set(struct backend *b, uint64_t bp)
{
    if (bp > LIMIT_BP)
        return -EINVAL;
    return apply(b, (struct pwm){PERIOD_NS, PERIOD_NS * bp / 10000, true});
}

static int update(struct policy *p, struct backend *b, uint64_t now,
                  bool sample, bool sensor_ok, bool reset)
{
    uint64_t bp;
    /* All events in this single-thread model use a monotonic timebase. */
    if (now < p->last_now) {
        p->latched = true;
        now = p->last_now;
        sample = false;
    }
    p->last_now = now;
    if (sample) {
        if (!sensor_ok)
            p->latched = true;
        else {
            p->have_sample = true;
            p->last_sample = now;
            if (reset)
                p->latched = false;
        }
    }
    if (p->latched) {
        p->mode = FAULT;
        bp = 0;
    } else if (!p->have_sample) {
        p->mode = STARTUP;
        bp = 0;
    } else if (now - p->last_sample >= STALE_MS) {
        p->mode = STALE;
        bp = 500;
    } else {
        p->mode = NORMAL;
        bp = 2000;
    }
    int rc = set(b, bp);
    if (rc) {
        p->mode = FAULT;
        p->latched = true;
        p->output_known = set(b, 0) == 0;
        return rc; /* Keep primary failure even if fallback works. */
    }
    p->output_known = true; /* Only mock write accepted, not measured hardware. */
    return 0;
}

static void test(void)
{
    struct policy p = {0};
    struct backend b = {0};
    assert(update(&p,&b,0,false,false,false) == 0 && p.mode == STARTUP);
    assert(b.actual.duty_ns == 0 && b.actual.enabled);
    assert(update(&p,&b,10,true,true,false) == 0 && p.mode == NORMAL);
    assert(b.actual.duty_ns == 200000);
    puts("NORMAL: 200000 ns / 1000000 ns");
    assert(update(&p,&b,509,false,false,false) == 0 && p.mode == NORMAL);
    assert(update(&p,&b,510,false,false,false) == 0 && p.mode == STALE);
    assert(b.actual.duty_ns == 50000);
    puts("STALE: 50000 ns / 1000000 ns");
    assert(update(&p,&b,511,true,false,false) == 0 && p.mode == FAULT);
    assert(b.actual.duty_ns == 0);
    assert(update(&p,&b,512,true,true,false) == 0 && p.mode == FAULT);
    assert(update(&p,&b,513,true,true,true) == 0 && p.mode == NORMAL);
    puts("FAULT: 0 ns; fresh valid sample + explicit reset recovers");

    b.fail_count = 1;
    assert(update(&p,&b,520,true,true,false) == -EIO);
    assert(p.latched && p.output_known && b.actual.duty_ns == 0);
    assert(update(&p,&b,521,true,true,true) == 0);
    b.fail_count = 2;
    assert(update(&p,&b,522,true,true,false) == -EIO);
    assert(p.latched && !p.output_known);
    puts("both apply and fallback fail: output UNKNOWN");
    assert(update(&p,&b,523,false,false,false) == 0);
    assert(p.mode == FAULT && p.output_known && b.actual.duty_ns == 0);
    assert(update(&p,&b,524,true,true,true) == 0);
    assert(update(&p,&b,500,false,false,false) == 0 && p.latched);
    assert(set(&b, LIMIT_BP+1) == -EINVAL);

    struct policy restarted = {0};
    assert(update(&restarted,&b,0,false,false,false) == 0);
    assert(restarted.mode == STARTUP && b.actual.duty_ns == 0);
    puts("PASS: boundary, fault latch, failure paths, monotonicity, restart");
}

int main(void)
{
    test();
    return 0;
}
