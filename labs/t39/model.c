/* Deterministic lost-update model; no real undefined C data race. */
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>

static unsigned racy_schedule(unsigned x)
{
    unsigned a=x,b=x; /* both read before either writes */
    x=a+1; x=b+1;
    return x;
}
static unsigned serialized(unsigned x)
{
    x=x+1; x=x+1;
    return x;
}
/* Two resources ordered by immutable rank. */
static bool order_ok(unsigned first,unsigned second)
{
    return first<second;
}
int main(void)
{
    for (unsigned i=0;i<1000;++i) {
        assert(racy_schedule(i)==i+1); /* oracle demonstrates lost update */
        assert(serialized(i)==i+2);
        assert(order_ok(0,1) && !order_ok(1,0) && !order_ok(0,0));
    }
    puts("PASS: 1000 schedules, lost update explained, AB/BA rejected");
}
