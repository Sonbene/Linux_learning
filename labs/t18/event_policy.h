#ifndef ELM_EVENT_POLICY_H
#define ELM_EVENT_POLICY_H
#include <stdint.h>
struct trace_state { unsigned seen; uint64_t last_ns; int level; };
/* Single-line controlled capture starts stable logical inactive, seq=1. */
static inline int trace_add(struct trace_state *s, unsigned long seq,
                            uint64_t ns, int level)
{
    if (seq != (unsigned long)s->seen+1 || ns < s->last_ns ||
        (level!=0 && level!=1) || level==s->level)
        return -1;
    ++s->seen; s->last_ns=ns; s->level=level;
    return 0;
}
#endif
