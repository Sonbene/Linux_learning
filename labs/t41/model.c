/* Requirements executable example: bounded FIFO, drop newest, health. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

enum { CAP=4 };
struct sample { uint64_t seq,ms; int milli; bool valid; };
struct gateway { struct sample q[CAP]; unsigned head,used,drops; bool storage_ok; };
static bool push(struct gateway *g,struct sample s)
{
    if (!s.valid || s.milli < -40000 || s.milli > 125000) return false;
    if (g->used==CAP) { g->drops++; return false; }
    g->q[(g->head+g->used)%CAP]=s; g->used++;
    return true;
}
static bool pop(struct gateway *g,struct sample *s)
{
    if (!g->storage_ok || !g->used) return false;
    *s=g->q[g->head]; g->head=(g->head+1)%CAP; g->used--;
    return true;
}
int main(void)
{
    struct gateway g={.storage_ok=true};
    struct sample s;
    for(unsigned i=0;i<CAP;++i)
        assert(push(&g,(struct sample){i,i*100,25000,true}));
    assert(!push(&g,(struct sample){4,400,25000,true}) && g.drops==1);
    g.storage_ok=false; assert(!pop(&g,&s) && g.used==CAP);
    g.storage_ok=true;
    for(unsigned i=0;i<CAP;++i) assert(pop(&g,&s) && s.seq==i);
    assert(!pop(&g,&s));
    assert(!push(&g,(struct sample){5,500,999999,true}));
    puts("PASS: bounded queue, ordered drain, storage failure retains data, drop observable");
}
