#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

struct view { const uint8_t *data; size_t len; };

/* On success borrow from src. One frame, no trailing bytes. */
static int decode(const uint8_t *src, size_t n, struct view *out) {
    if (!src || !out || n < 2) return -1;
    size_t len = (size_t)src[0] | ((size_t)src[1] << 8);
    if (len > 4 || len != n - 2) return -1;
    *out = (struct view){src + 2, len};
    return 0;
}
int main(void) {
    const struct { uint8_t bytes[7]; size_t size; int expected; } cases[] = {
        {{0,0},2,0}, {{2},1,-1}, {{4,0,1,2,3,4},6,4},
        {{5,0,1,2,3,4,5},7,-1}, {{3,0,65,0,66},5,3}, {{0,1},2,-1}
    };
    size_t ok = 0;
    for (size_t i=0; i<sizeof cases / sizeof cases[0]; ++i) {
        struct view v = {0};
        int rc = decode(cases[i].bytes, cases[i].size, &v);
        int actual = rc == 0 ? (int)v.len : -1;
        printf("case %zu: %d\n", i+1, actual);
        if (actual != cases[i].expected) continue;
        if (!rc && (v.data != cases[i].bytes+2 ||
                    memcmp(v.data,cases[i].bytes+2,v.len))) continue;
        ++ok;
    }
    printf("%zu/6\n",ok);
    return ok == 6 ? 0 : 1;
}
