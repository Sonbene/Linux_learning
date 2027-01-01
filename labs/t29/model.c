// SPDX-License-Identifier: MIT
/* A bounded, ideal counter model, not any real PWM provider. */
#include <assert.h>
#include <errno.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>

#define NS UINT64_C(1000000000)
#define CAP UINT64_C(65535)
#define MAX_CLOCK UINT64_C(200000000)
#define BP UINT64_C(10000)
struct request { uint64_t period_ns, duty_ns; };
struct plan { uint64_t divisor, period_ticks, duty_ticks; };

static uint64_t nearest(uint64_t a, uint64_t b)
{
    /* a + b/2 is not needed, avoiding addition overflow. */
    return a / b + (a % b >= (b / 2 + b % 2));
}

static int from_hz(uint64_t hz, uint64_t duty_bp, struct request *r)
{
    if (!hz || hz > NS || duty_bp > BP)
        return -EINVAL;
    r->period_ns = nearest(NS, hz);
    r->duty_ns = nearest(r->period_ns * duty_bp, BP);
    return 0;
}

static int plan(uint64_t clock_hz, struct request r, struct plan *p)
{
    static const uint64_t divisors[] = {1, 2, 4, 8, 16, 64, 256};
    if (!clock_hz || clock_hz > MAX_CLOCK || !r.period_ns ||
        r.period_ns > NS || r.duty_ns > r.period_ns)
        return -EINVAL;

    for (size_t i = 0; i < sizeof divisors / sizeof divisors[0]; ++i) {
        uint64_t div = divisors[i];
        uint64_t scale = div * NS;
        /* Products bounded by 2e17, denominator nonzero. */
        uint64_t n = nearest(r.period_ns * clock_hz, scale);
        uint64_t m = nearest(r.duty_ns * clock_hz, scale);
        if (n && n <= CAP && m <= n) {
            *p = (struct plan){div, n, m};
            return 0;
        }
    }
    return -ERANGE;
}

static void test(void)
{
    const uint64_t v[] = {1000, 5000, 9000};
    struct request r;
    struct plan p;
    for (size_t i = 0; i < sizeof v / sizeof v[0]; ++i) {
        assert(from_hz(1000, v[i], &r) == 0);
        assert(plan(24000000, r, &p) == 0);
        assert(r.period_ns == 1000000 && p.divisor == 1);
        assert(p.period_ticks == 24000 && p.duty_ticks == 24000*v[i]/BP);
        printf("1 kHz duty=%" PRIu64 " bp -> %" PRIu64 "/%" PRIu64 " ticks\n",
               v[i], p.duty_ticks, p.period_ticks);
    }
    assert(from_hz(0, 5000, &r) == -EINVAL);
    assert(from_hz(1000, 10001, &r) == -EINVAL);
    assert(plan(24000000, (struct request){100,101}, &p) == -EINVAL);
    assert(plan(24000000, (struct request){1,0}, &p) == -ERANGE);
    assert(plan(24000000, (struct request){1000000000,0}, &p) == -ERANGE);
    assert(plan(24000000, (struct request){1001,333}, &p) == 0);
    assert(p.period_ticks == 24 && p.duty_ticks == 8);
    printf("1001/333 ns -> %" PRIu64 "/%" PRIu64 " ticks at 24 MHz\n",
           p.duty_ticks, p.period_ticks);
    assert(plan(24000000, (struct request){10000000,5000000}, &p) == 0);
    assert(p.divisor == 4 && p.period_ticks == 60000);
    assert(plan(24000000, (struct request){1000000,0}, &p) == 0 && p.duty_ticks == 0);
    assert(plan(24000000, (struct request){1000000,1000000}, &p) == 0 && p.duty_ticks == p.period_ticks);
    puts("PASS: bounded conversions, quantization, invalid vectors, 0/100%");
}

int main(void)
{
    test();
    return 0;
}
