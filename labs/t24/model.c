#include <assert.h>
#include <stdio.h>
enum tri { N, M, Y };
static enum tri min(enum tri a, enum tri b) { return a < b ? a : b; }
static enum tri max(enum tri a, enum tri b) { return a > b ? a : b; }
/* Simplified visible tristate, MODULES=y, no reverse deps/defaults. */
static enum tri effective(enum tri request, enum tri dep)
{
    return min(request, dep);
}
int main(void)
{
    assert(effective(Y, M) == M);
    assert(effective(Y, N) == N);
    assert(effective(M, Y) == M);
    assert(effective(Y, min(Y, M)) == M);
    assert(effective(Y, max(N, Y)) == Y);
    assert(max(N, Y) == Y); /* illustrative reverse-dep lower bound */
    for (enum tri d = N; d <= Y; ++d)
        for (enum tri r = N; r <= Y; ++r)
            printf("request=%d dep=%d effective=%d\n", r, d, effective(r,d));
    puts("PASS: tristate dependency model (not Kconfig parser)");
}
