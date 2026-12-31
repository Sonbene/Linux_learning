#ifndef ELM_THRESHOLD_H
#define ELM_THRESHOLD_H
#ifdef __KERNEL__
#include <linux/errno.h>
#include <linux/types.h>
#else
#include <errno.h>
#include <stddef.h>
#endif
/* Input is bytes, not necessarily a NUL-terminated string. */
static inline int parse_threshold(const char *s, size_t n, unsigned *out)
{
    unsigned v = 0;
    size_t i;
    if (n && s[n - 1] == '\n')
        --n;
    if (!n || n > 3)
        return -EINVAL;
    for (i = 0; i < n; ++i) {
        if (s[i] < '0' || s[i] > '9')
            return -EINVAL;
        v = v * 10 + (unsigned)(s[i] - '0');
    }
    if (v > 100)
        return -ERANGE;
    *out = v;
    return 0;
}
#endif
