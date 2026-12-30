#include "queue.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
int main(void) {
    struct queue q={0};
    int ref[CAP]={0},out=0;
    size_t n=0, wraps=0;
    uint32_t seed=42;
    for (int i=0;i<1000;i++) {
        seed=1664525U*seed+1013904223U;
        if (seed >> 31) {
            int ok=push(&q,i);
            assert(ok == (n<CAP));
            if(ok){ref[n++]=i;if(!q.head)wraps++;}
        } else {
            int ok=pop(&q,&out);
            assert(ok == (n!=0));
            if(ok){assert(out==ref[0]);n--;memmove(ref,ref+1,n*sizeof *ref);}
        }
        assert(n==q.count && q.head<CAP && q.tail<CAP);
        assert(q.head==(q.tail+n)%CAP);
    }
    printf("1000 OK, wraps=%zu, capacity=%d\n",wraps,CAP);
    return 0;
}
