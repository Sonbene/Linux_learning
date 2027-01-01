/* Host model, not the U-Boot command ABI. */
#include <assert.h>
#include <stdio.h>
#include <string.h>

enum result { OK, USAGE, FAIL };
struct bank { const char *name; unsigned id; };
static const struct bank banks[] = { {"a", 101}, {"b", 202} };

static enum result lookup(int argc, const char *const argv[], unsigned *out)
{
    if (argc != 2 || !argv || !argv[0] || !argv[1] || !out)
        return USAGE;
    for (size_t i = 0; i < sizeof(banks)/sizeof(banks[0]); ++i) {
        if (!strcmp(argv[1], banks[i].name)) {
            *out = banks[i].id;
            return OK;
        }
    }
    return FAIL;
}

int main(void)
{
    const char *const a[] = {"labinfo", "a"};
    const char *const b[] = {"labinfo", "b"};
    const char *const invalid[] = {"labinfo", "a0"};
    const char *const too_many[] = {"labinfo", "a", "b"};
    const char *const missing[] = {"labinfo"};
    unsigned val = 999;
    assert(lookup(2,a,&val)==OK && val==101);
    assert(lookup(2,b,&val)==OK && val==202);
    assert(lookup(2,invalid,&val)==FAIL && val==202);
    assert(lookup(3,too_many,&val)==USAGE && val==202);
    assert(lookup(1,missing,&val)==USAGE && val==202);
    puts("PASS: a=101, b=202; invalid, excess and missing rejected");
}
