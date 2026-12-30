#include <stdint.h>
#include <stdio.h>
#include <string.h>
int main(void) {
    uint8_t rx[] = {0x41, 0, 0x42};
    const uint8_t *view = rx;
    uint8_t copy[sizeof rx];
    memcpy(copy, rx, sizeof rx);
    rx[0] = 0x58; /* simulate the next receive operation */
    printf("view=%02X copy=%02X bytes=%zu\n", (unsigned)view[0],
           (unsigned)copy[0], sizeof copy);
    return 0;
}
