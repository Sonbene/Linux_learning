/* Offline range audit: synthetic physical ranges, not board addresses. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <inttypes.h>
#include <stdio.h>
#include <limits.h>

struct span {
    const char *name;
    uint64_t lo;
    uint64_t size;
};

static bool end(struct span s, uint64_t *hi)
{
    if (s.size == 0 || s.size > UINT64_MAX - s.lo)
        return false;
    *hi = s.lo + s.size;
    return true;
}

/* Half-open intervals. Invalid intervals are rejected before comparison. */
static bool disjoint(struct span a, struct span b)
{
    uint64_t ae, be;
    return end(a, &ae) && end(b, &be) &&
           (ae <= b.lo || be <= a.lo);
}

static bool contained(struct span outer, struct span inner)
{
    uint64_t oe, ie;
    return end(outer, &oe) && end(inner, &ie) &&
           inner.lo >= outer.lo && ie <= oe;
}

static bool audit(struct span ram, const struct span *a, size_t n)
{
    for (size_t i = 0; i < n; ++i) {
        if (!contained(ram, a[i])) return false;
        for (size_t j = 0; j < i; ++j)
            if (!disjoint(a[i], a[j])) return false;
    }
    return true;
}

int main(void)
{
    const struct span ram = {"RAM", 0x10000000, 0x08000000};
    const struct span pass[] = {
        {"compressed", 0x11000000, 0x00400000},
        {"output",     0x12000000, 0x01000000},
        {"dtb",        0x13000000, 0x00010000},
        {"initramfs",  0x14000000, 0x00800000},
        {"reserved",   0x17f00000, 0x00100000},
    };
    assert(audit(ram, pass, sizeof(pass) / sizeof(pass[0])));
    assert(disjoint(pass[1], pass[2])); /* touch, not overlap */

    struct span overwrite = {"bad-dtb", 0x12fff000, 0x10000};
    assert(!disjoint(pass[1], overwrite));
    struct span outside = {"outside", 0x17ffffff, 2};
    assert(!contained(ram, outside));
    struct span wrap = {"wrap", UINT64_MAX - 3, 8};
    uint64_t hi;
    assert(!end(wrap, &hi));
    struct span empty = {"empty", 0x13000000, 0};
    assert(!end(empty, &hi));

    for (size_t i = 0; i < sizeof(pass) / sizeof(pass[0]); ++i) {
        assert(end(pass[i], &hi));
        printf("%-12s [0x%08" PRIx64 ", 0x%08" PRIx64 ")\n",
               pass[i].name, pass[i].lo, hi);
    }
    puts("PASS: adjacency, overlap, bounds, wrap, empty spans");
    return 0;
}
