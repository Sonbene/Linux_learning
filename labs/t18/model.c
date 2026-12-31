#include <assert.h>
#include <stdio.h>
#include "event_policy.h"
int main(void)
{
    struct trace_state s={0};
    for(unsigned i=1;i<=20;++i)
        assert(trace_add(&s,i,100000000ULL*i,i%2)==0);
    assert(s.seen==20 && s.level==0);
    assert(trace_add(&s,22,2200000000ULL,1)==-1);
    assert(trace_add(&s,21,1900000000ULL,1)==-1);
    assert(trace_add(&s,21,2100000000ULL,0)==-1);
    assert(s.seen==20 && s.level==0);
    puts("PASS: 20 synthetic edges, gap/time/duplicate rejected");
}
