#include <inttypes.h>
#include <stdio.h>

enum { SET = 0x10, CLEAR = 0x14 };

/* A software model in RAM. Offsets are bytes; no device is mapped. */
static int apply(uint32_t *state, unsigned off, unsigned bit)
{
    if (!state || bit >= 32 || (off != SET && off != CLEAR))
        return -1;
    uint32_t mask = UINT32_C(1) << bit;
    if (off == SET) *state |= mask;
    else *state &= ~mask;
    return 0;
}

int main(void)
{
    uint32_t data = 0;
    const unsigned bits[] = {0, 15, 31};
    const uint32_t want[] = {1, 0x8001, UINT32_C(0x80008001)};
    for (size_t i = 0; i < 3; i++) {
        if (apply(&data, SET, bits[i]) || data != want[i]) return 1;
        printf("bit=%u state=%08" PRIx32 "\n", bits[i], data);
    }
    if (apply(&data, CLEAR, 15) || data != UINT32_C(0x80000001)) return 1;
    if (apply(&data, SET, 31) || data != UINT32_C(0x80000001)) return 1;
    if (apply(&data, SET, 32) != -1 || apply(&data, 0x11, 0) != -1 ||
        apply(&data, 0x18, 0) != -1 || data != UINT32_C(0x80000001)) return 1;
    printf("final=%08" PRIx32 " invalid=3\n", data);
    return 0;
}
