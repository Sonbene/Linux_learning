#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "threshold.h"
int main(void)
{
    const struct { const char *s; size_t n; int rc; unsigned value; } cases[] = {
        {"0",1,0,0}, {"100\n",4,0,100}, {"07",2,0,7}, {"99",2,0,99},
        {"101",3,-ERANGE,0}, {"-1",2,-EINVAL,0}, {"+2",2,-EINVAL,0},
        {"1\0x",3,-EINVAL,0}, {"",0,-EINVAL,0}, {"1\n2",3,-EINVAL,0},
        {"1000",4,-EINVAL,0}, {" 5",2,-EINVAL,0}, {"\n",1,-EINVAL,0}
    };
    for (size_t i=0;i<sizeof cases/sizeof cases[0];++i) {
        unsigned v=42;
        assert(parse_threshold(cases[i].s,cases[i].n,&v)==cases[i].rc);
        assert(v==(cases[i].rc ? 42 : cases[i].value));
    }
    puts("PASS: 13 parser cases; invalid input preserves output");
}
