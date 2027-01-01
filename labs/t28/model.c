// SPDX-License-Identifier: MIT
/* Model of ownership, state transitions and fallible rollback only. */
#include <assert.h>
#include <errno.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>

enum owner { FREE, HOG, BUS };
enum state { INIT, DEFAULT, SLEEP, UNKNOWN };
enum fn { GPIO, UART };

struct pad { enum owner owner; enum fn fn; bool pull_up; };
struct device { struct pad pad[2]; enum state state; bool quiesced; };
struct want { enum fn fn; bool pull_up; };

static const struct want configs[][2] = {
    [INIT] = { {GPIO, true}, {GPIO, true} },
    [DEFAULT] = { {UART, false}, {UART, true} },
    [SLEEP] = { {GPIO, true}, {GPIO, true} }
};

/* Policy model: preflight all owners. Real kernel has different commit internals. */
static int select_state(struct device *d, enum state target,
                        int fail_at, bool fail_restore)
{
    struct pad old[2];
    enum state old_state = d->state;
    if (target < INIT || target > SLEEP || !d->quiesced)
        return -EINVAL;
    for (size_t i = 0; i < 2; ++i)
        if (d->pad[i].owner != FREE && d->pad[i].owner != BUS)
            return -EBUSY;

    memcpy(old, d->pad, sizeof old);
    for (size_t i = 0; i < 2; ++i) {
        if ((int)i == fail_at) {
            if (fail_restore) {
                d->state = UNKNOWN;
                return -EIO;
            }
            memcpy(d->pad, old, sizeof old);
            d->state = old_state;
            return -EIO;
        }
        d->pad[i].owner = BUS;
        d->pad[i].fn = configs[target][i].fn;
        d->pad[i].pull_up = configs[target][i].pull_up;
    }
    d->state = target;
    return 0;
}

static void test(void)
{
    struct device d = { .state = UNKNOWN, .quiesced = true };
    assert(select_state(&d, INIT, -1, false) == 0);
    assert(d.state == INIT && d.pad[0].fn == GPIO);
    assert(select_state(&d, DEFAULT, -1, false) == 0);
    assert(d.pad[0].fn == UART && d.pad[1].fn == UART);
    puts("init -> default: two UART pads");

    d.quiesced = false;
    assert(select_state(&d, SLEEP, -1, false) == -EINVAL);
    d.quiesced = true;
    assert(select_state(&d, SLEEP, 1, false) == -EIO);
    assert(d.state == DEFAULT && d.pad[0].fn == UART);
    puts("partial apply failure: model restored old state");

    assert(select_state(&d, SLEEP, -1, false) == 0);
    assert(d.pad[0].fn == GPIO && d.pad[0].pull_up);
    assert(select_state(&d, DEFAULT, -1, false) == 0);
    puts("sleep -> default: restored UART");

    d.pad[1].owner = HOG;
    assert(select_state(&d, SLEEP, -1, false) == -EBUSY);
    assert(d.pad[0].fn == UART && d.state == DEFAULT);
    d.pad[1].owner = BUS;
    assert(select_state(&d, SLEEP, 1, true) == -EIO);
    assert(d.state == UNKNOWN && d.pad[0].fn == GPIO &&
           d.pad[1].fn == UART);
    puts("failed rollback: UNKNOWN, do not resume I/O");

    assert(select_state(&d, DEFAULT, -1, false) == 0);
    assert(d.pad[0].fn == UART && d.pad[1].fn == UART);
    puts("PASS: lifecycle, quiesce, conflict, partial failure and recovery model");
}

int main(void)
{
    test();
    return 0;
}
