/* Synthetic symbol fixture; no kernel crash or live address lookup. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

struct symbol { const char *build,*name; uint64_t size; };
static bool match(const struct symbol *s,const char *build,const char *name,
                  uint64_t off,uint64_t reported_size)
{
    return !strcmp(s->build,build) && !strcmp(s->name,name) &&
           s->size==reported_size && off<s->size;
}
int main(void)
{
    const struct symbol a={"fixture-A","reader",0x80};
    const struct symbol b={"fixture-A","worker",0x120};
    assert(match(&a,"fixture-A","reader",0x20,0x80));
    assert(match(&b,"fixture-A","worker",0x40,0x120));
    assert(!match(&a,"fixture-B","reader",0x20,0x80));
    assert(!match(&a,"fixture-A","reader",0x80,0x80));
    assert(!match(&a,"fixture-A","reader",0x20,0x90));
    puts("PASS: 2 frames mapped to synthetic identities; wrong build rejected");
}
