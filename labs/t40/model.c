/* Deterministic latency fixture in microseconds; no benchmark claim. */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

static int cmp(const void *a,const void *b)
{
    uint64_t x=*(const uint64_t *)a,y=*(const uint64_t *)b;
    return (x>y)-(x<y);
}
static uint64_t quantile(uint64_t *sorted,size_t n,unsigned percent)
{
    assert(n>0 && n<=1000 && percent>=1 && percent<=100);
    size_t rank=(n*percent+99)/100;
    return sorted[rank-1];
}
int main(void)
{
    uint64_t base[1000], loaded[1000];
    for(size_t i=0;i<1000;++i) {
        base[i]=i<990 ? 10 : 100;
        loaded[i]=i<980 ? 20 : 250;
    }
    qsort(base,1000,sizeof(*base),cmp);
    qsort(loaded,1000,sizeof(*loaded),cmp);
    assert(quantile(base,1000,50)==10 && quantile(base,1000,99)==10);
    assert(quantile(loaded,1000,50)==20 && quantile(loaded,1000,99)==250);
    assert(base[999]==100 && loaded[999]==250);
    uint64_t example[]={1,2,5,9};
    assert(quantile(example,4,50)==2 && quantile(example,4,99)==9);
    puts("baseline p50=10 p99=10 max=100 us; loaded p50=20 p99=250 max=250 us");
    puts("PASS: nearest-rank on synthetic samples (n=1000 each, loss=0)");
}
