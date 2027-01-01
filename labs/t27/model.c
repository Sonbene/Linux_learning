// SPDX-License-Identifier: MIT
/* Synthetic register layout, not a real chip or MMIO API. */
#include <assert.h>
#include <errno.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

enum function { GPIO = 0, UART = 1, PWM = 2 };
enum bias { NONE = 0, UP = 1, DOWN = 2 };
#define MUX_MASK UINT32_C(0x7)
#define BIAS_MASK UINT32_C(0x18)
#define INPUT_MASK UINT32_C(0x20)
#define DRIVE_MASK UINT32_C(0xc0)
#define CONFIG_MASK (MUX_MASK | BIAS_MASK | INPUT_MASK | DRIVE_MASK)
#define BIT(n) (UINT32_C(1) << (n))

struct pad { uint32_t offset, functions; bool safe; };
static const struct pad pads[] = {
    { 0x20, BIT(GPIO) | BIT(UART), false }, /* reserved console */
    { 0x24, BIT(GPIO) | BIT(PWM), true },   /* synthetic test net */
    { 0x28, BIT(GPIO), true }
};

static int encode(unsigned mux, unsigned pull, unsigned input,
                  unsigned drive, uint32_t *bits)
{
    if (mux > PWM || pull > DOWN || input > 1 || drive > 3)
        return -EINVAL;
    *bits = mux | (pull << 3) | (input << 5) | (drive << 6);
    return 0;
}

static int configure(uint32_t *reg, uint32_t offset, uint32_t bits)
{
    if ((offset & 3u) || (bits & ~CONFIG_MASK))
        return -EINVAL;

    for (size_t i = 0; i < sizeof(pads) / sizeof(pads[0]); ++i) {
        const struct pad *p = &pads[i];
        unsigned fn = bits & MUX_MASK;
        unsigned bias = (bits & BIAS_MASK) >> 3;
        if (offset != p->offset)
            continue;
        if (!p->safe)
            return -EPERM;
        if (fn > PWM || !(p->functions & BIT(fn)) || bias > DOWN)
            return -EINVAL;
        *reg = (*reg & ~CONFIG_MASK) | bits;
        return 0;
    }
    return -ENOENT;
}

static void test(void)
{
    uint32_t reg = UINT32_C(0xa5a500ff), bits, old;

    assert(encode(PWM, NONE, 0, 1, &bits) == 0);
    assert(bits == UINT32_C(0x42));
    assert(configure(&reg, 0x24, bits) == 0);
    assert(reg == UINT32_C(0xa5a50042));
    printf("default offset=0x24 value=0x%08" PRIx32 "\n", reg);

    assert(encode(GPIO, DOWN, 1, 0, &bits) == 0);
    assert(bits == UINT32_C(0x30));
    assert(configure(&reg, 0x24, bits) == 0);
    assert(reg == UINT32_C(0xa5a50030));
    printf("sleep   offset=0x24 value=0x%08" PRIx32 "\n", reg);

    old = reg;
    assert(encode(UART, NONE, 1, 1, &bits) == 0);
    assert(configure(&reg, 0x24, bits) == -EINVAL);
    assert(configure(&reg, 0x20, bits) == -EPERM);
    assert(configure(&reg, 0x25, bits) == -EINVAL);
    assert(configure(&reg, 0x34, bits) == -ENOENT);
    assert(configure(&reg, 0x24, UINT32_C(0x100)) == -EINVAL);
    assert(configure(&reg, 0x24, UINT32_C(0x18)) == -EINVAL);
    assert(encode(GPIO, 3, 0, 0, &bits) == -EINVAL);
    assert(reg == old);
    puts("PASS: routing, field encoding, RMW, reserved pads and invalid requests");
}

int main(void)
{
    test();
    return 0;
}
