#include <assert.h>
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include "record.h"

/* User-space policy model, NOT uaccess, VFS, or module execution. */
static int replace(struct record *r, const unsigned char *p,
                   unsigned int n, unsigned int residual)
{
    if (!n) return 0;
    if (n > REC_CAP) return -EMSGSIZE;
    if (residual) return -EFAULT;
    rec_replace(r, p, n);
    return (int)n;
}
static int read_at(const struct record *r, unsigned int *pos,
                   unsigned char *out, unsigned int count,
                   unsigned int residual)
{
    unsigned int n;
    if (*pos >= r->len || !count) return 0;
    n = r->len - *pos;
    if (n > count) n = count;
    assert(residual <= n);
    n -= residual;
    if (!n) return -EFAULT;
    memcpy(out, r->bytes + *pos, n);
    *pos += n;
    return (int)n;
}
int main(void)
{
    struct record latest = {0}, a, b;
    unsigned char p[65] = {0, 0xff, 0x41, 0x7f}, out[64];
    unsigned int pa = 0, pb = 0;
    assert(read_at(&latest, &pa, out, 1, 0) == 0);
    assert(replace(&latest, p, 4, 0) == 4);
    a = latest;
    assert(replace(&latest, p, 0, 0) == 0);
    assert(replace(&latest, p, 65, 0) == -EMSGSIZE);
    assert(replace(&latest, p, 3, 1) == -EFAULT);
    assert(!memcmp(&a, &latest, sizeof(a)));
    assert(replace(&latest, p + 2, 1, 0) == 1);
    b = latest;
    assert(read_at(&a, &pa, out, 0, 0) == 0 && pa == 0);
    for (unsigned int i = 0; i < 4; ++i)
        assert(read_at(&a, &pa, out+i, 1, 0) == 1);
    assert(read_at(&a, &pa, out, 1, 0) == 0);
    assert(!memcmp(out, p, 4));
    assert(read_at(&b, &pb, out, 1, 1) == -EFAULT && pb == 0);
    assert(read_at(&b, &pb, out, 1, 0) == 1 && out[0] == 0x41);
    assert(replace(&latest, p, 64, 0) == 64);
    assert(replace(&latest, p, 1, 0) == 1);
    for (unsigned int i = 1; i < REC_CAP; ++i)
        assert(latest.bytes[i] == 0);
    pa = 0;
    assert(read_at(&a, &pa, out, 4, 2) == 2 && pa == 2);
    puts("PASS: boundaries, snapshot, residual and EOF (model)");
}
