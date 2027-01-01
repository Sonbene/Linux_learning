#include <assert.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

/* A bounded teaching model for ordinary 0..2-cell unsigned values.
 * Not a general DTB parser or a Linux bus translator. */
static bool cells(const uint8_t *p, size_t len, unsigned n, uint64_t *out)
{
    if (!out || n > 2 || len != (size_t)n * 4 || (len && !p))
        return false;
    uint64_t v = 0;
    for (unsigned i = 0; i < n; ++i) {
        uint32_t c = ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16)
                   | ((uint32_t)p[2] << 8) | (uint32_t)p[3];
        v = (v << 32) | c;
        p += 4;
    }
    *out = v;
    return true;
}

struct window {
    uint64_t child, parent, span;
};

/* Translate an entire nonempty byte resource in one simple-bus window.
 * Validate inclusive last bytes without overflowing addition. */
static bool translate(struct window w, uint64_t addr, uint64_t size,
                      uint64_t *out)
{
    if (!out || !size || !w.span ||
        w.span - 1 > UINT64_MAX - w.child ||
        w.span - 1 > UINT64_MAX - w.parent ||
        addr < w.child)
        return false;
    uint64_t delta = addr - w.child;
    if (delta >= w.span || size > w.span - delta)
        return false;
    *out = w.parent + delta;
    return true;
}

int main(void)
{
    const uint8_t addr64[] = {0, 0, 0, 1, 0x23, 0x45, 0x67, 0x89};
    const uint8_t reg[] = {0, 1, 0, 0, 0, 0, 0x10, 0};
    uint64_t addr = 0, size = 0, phys = 0;
    assert(cells(addr64, sizeof addr64, 2, &addr));
    assert(addr == UINT64_C(0x123456789));
    printf("two cells = 0x%" PRIx64 "\n", addr);
    assert(cells(reg, 4, 1, &addr));
    assert(cells(reg + 4, 4, 1, &size));
    assert(addr == 0x10000 && size == 0x1000);
    struct window bus = {0, 0x48000000, 0x100000};
    assert(translate(bus, addr, size, &phys));
    assert(phys == 0x48010000);
    printf("GPIO resource = 0x%" PRIx64 "..0x%" PRIx64 "\n",
           phys, phys + size - 1);
    assert(translate(bus, 0xfffff, 1, &phys) && phys == 0x480fffff);
    assert(!translate(bus, 0xfffff, 2, &phys));
    assert(phys == 0x480fffff); /* failure leaves output unchanged */
    assert(!translate(bus, 0x100000, 1, &phys));
    assert(!translate(bus, 0, 0, &phys));
    assert(!translate((struct window){10, 20, 4}, 9, 1, &phys));
    assert(!translate((struct window){0, UINT64_MAX, 2}, 0, 1, &phys));
    assert(!translate((struct window){UINT64_MAX, 0, 2}, UINT64_MAX, 1, &phys));
    assert(translate((struct window){UINT64_MAX, UINT64_MAX, 1},
                     UINT64_MAX, 1, &phys) && phys == UINT64_MAX);
    uint64_t sentinel = 42;
    assert(!cells(reg, 3, 1, &sentinel) && sentinel == 42);
    assert(!cells(reg, sizeof reg, 3, &sentinel) && sentinel == 42);
    assert(!cells(NULL, 4, 1, &sentinel) && sentinel == 42);
    assert(cells(NULL, 0, 0, &sentinel) && sentinel == 0);
    puts("PASS: big-endian cells, translation, boundary and overflow model");
    return 0;
}
