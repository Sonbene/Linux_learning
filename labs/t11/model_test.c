/* Same pure buffer policy header as the driver. No kernel is mocked. */
#include <assert.h>
#include <stdio.h>
#include "vchar_ram.h"

int main(void)
{
    struct vchar_ram ram = {0};
    unsigned char src[VCHAR_CAP + 1];
    size_t i;

    for (i = 0; i < sizeof src; ++i)
        src[i] = (unsigned char)i;
    assert(vchar_space(0, 257) == 256);
    assert(vchar_space(255, 4) == 1);
    assert(vchar_space(256, 1) == 0);
    assert(vchar_store(&ram, 0, src, 4) == 4 && ram.len == 4);
    /* Simulate commit of just one copied byte. Old remainder stays. */
    assert(vchar_store(&ram, 1, (const unsigned char *)"X", 1) == 1);
    assert(ram.bytes[0] == 0 && ram.bytes[1] == 'X' &&
           ram.bytes[2] == 2 && ram.bytes[3] == 3 && ram.len == 4);
    assert(vchar_store(&ram, 6, src, 2) == 2 && ram.len == 8);
    assert(ram.bytes[4] == 0 && ram.bytes[5] == 0);
    assert(vchar_store(&ram, 0, src, sizeof src) == 256);
    assert(ram.len == 256 && memcmp(ram.bytes, src, VCHAR_CAP) == 0);
    assert(vchar_store(&ram, 256, src, 1) == 0 && ram.len == 256);
    puts("PASS: shared buffer policy, cap, prefix, gaps, zero and overwrite");
    return 0;
}
