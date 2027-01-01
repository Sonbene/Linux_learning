/* P4 policy; simulator only. Time in ms, temperature in millidegree C. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

enum mode { STARTUP, NORMAL, HOT, STALE, FAULT };
struct state { bool have, hot, latched; uint64_t when; };
static enum mode update(struct state *s, uint64_t now, bool event,
                        bool valid, int temp, bool reset)
{
    if (event) {
        if (!valid || (s->have && now < s->when)) s->latched=true;
        else {
            s->have=true; s->when=now;
            if (temp >= 60000) s->hot=true;
            else if (temp <= 55000) s->hot=false;
            if (reset) s->latched=false;
        }
    }
    if (s->latched) return FAULT;
    if (!s->have) return STARTUP;
    if (now < s->when) { s->latched=true; return FAULT; }
    if (now-s->when >= 500) return STALE;
    return s->hot ? HOT : NORMAL;
}
static unsigned duty(enum mode m)
{
    static const unsigned vals[]={0,20,60,5,0};
    return vals[m];
}
int main(void)
{
    for (int i=0;i<3;++i) {
        struct state s={0};
        assert(update(&s,0,false,false,0,false)==STARTUP);
        assert(update(&s,1,true,true,59000,false)==NORMAL);
        assert(update(&s,2,true,true,60000,false)==HOT);
        assert(update(&s,3,true,true,57000,false)==HOT);
        assert(update(&s,4,true,true,55000,false)==NORMAL);
        assert(update(&s,504,false,false,0,false)==STALE);
        assert(update(&s,505,true,false,0,false)==FAULT);
        assert(update(&s,506,true,true,50000,false)==FAULT);
        assert(update(&s,507,true,true,50000,true)==NORMAL);
        assert(duty(HOT)==60 && duty(FAULT)==0 && duty(STALE)==5);
    }
    puts("PASS: hysteresis, freshness, latch, explicit recovery, three restarts");
}
