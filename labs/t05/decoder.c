#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

/* This lab format has one length byte, then 0..4 bytes of payload.
 * A zero-length payload is a valid heartbeat.
 */
static int decode(const uint8_t *src, size_t n)
{
    if (!src || n == 0) return -1;
    uint8_t *scratch = malloc(4);
    if (!scratch) return -2;
    if (src[0] > 4 || src[0] != n - 1) {
#ifndef LEAK_LAB
        free(scratch);
#endif
        return -1;
    }
    for (size_t i = 0; i < src[0]; ++i) scratch[i] = src[i+1];
    int len = src[0];
    free(scratch);
#ifdef BUG_LAB
    if (len == 0) return -1;
#endif
    return len;
}

int main(void)
{
    const uint8_t heartbeat[] = {0}, good[] = {2, 65, 66}, short_frame[] = {3, 65};
    int a = decode(heartbeat, sizeof heartbeat);
    int b = decode(good, sizeof good);
    int c = decode(short_frame, sizeof short_frame);
    printf("heartbeat=%d normal=%d short=%d\n", a, b, c);
    return (a != 0 || b != 2 || c != -1);
}
