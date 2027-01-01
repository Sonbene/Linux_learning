/* Policy model only: no GPIO driver, device core, timing or electrical I/O. */
#include <assert.h>
#include <errno.h>
#include <stdbool.h>
#include <stdio.h>

enum owner { FREE, STOCK, CUSTOM };
struct line {
    enum owner owner;
    bool provider, low, published, logical, raw;
};
static void apply(struct line *l, bool logical)
{
    assert(l->owner != FREE);
    l->logical = logical;
    l->raw = logical != l->low;
}
static int acquire(struct line *l, enum owner owner, bool fail_publish)
{
    if (!l->provider)
        return -EAGAIN; /* Model token for probe deferral, not kernel errno. */
    if (l->owner != FREE)
        return -EBUSY;
    l->owner = owner;
    apply(l, false);
    if (fail_publish) {
        l->owner = FREE;
        return -ENOMEM;
    }
    l->published = true;
    return 0;
}
static int set(struct line *l, unsigned brightness)
{
    if (!l->published)
        return -ENODEV;
    if (brightness > 1)
        return -EINVAL; /* Model rejects; LED core can clamp values. */
    apply(l, brightness != 0);
    return 0;
}
static void remove_led(struct line *l)
{
    l->published = false;
    apply(l, false);
    l->owner = FREE;
}
int main(void)
{
    for (unsigned low = 0; low <= 1; ++low) {
        struct line l = { .low = low != 0 };
        assert(acquire(&l, STOCK, false) == -EAGAIN);
        l.provider = true;
        assert(acquire(&l, STOCK, true) == -ENOMEM);
        assert(l.owner == FREE && !l.published);
        assert(acquire(&l, STOCK, false) == 0);
        assert(l.raw == (low != 0));
        assert(acquire(&l, CUSTOM, false) == -EBUSY);
        assert(set(&l, 1) == 0 && l.raw == (low == 0));
        assert(set(&l, 2) == -EINVAL && l.logical);
        assert(set(&l, 0) == 0 && l.raw == (low != 0));
        assert(set(&l, 1) == 0);
        remove_led(&l);
        assert(set(&l, 1) == -ENODEV);
        assert(!l.logical && l.owner == FREE);
        assert(acquire(&l, CUSTOM, false) == 0);
        assert(set(&l, 1) == 0 && l.raw == (low == 0));
        remove_led(&l);
        printf("active_low=%u: off(raw=%u) on(raw=%u), ownership OK\n",
               low, low, !low);
    }
    puts("PASS: LED polarity and lifetime policy model");
    return 0;
}
