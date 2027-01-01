/* Offline contract: bounded hwmon text, stable identity, monotonic freshness. */
#include <assert.h>
#include <errno.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct sample { int64_t milli; uint64_t when; bool valid; };
static bool decode(const char *id, const char *text, uint64_t now, struct sample *s)
{
    *s=(struct sample){.when=now};
    if (!id || strcmp(id,"tmp102@fixture0") || !text || !*text) return false;
    char *end;
    errno=0;
    long v=strtol(text,&end,10);
    if (end==text || errno || strcmp(end,"\n") || v < -40000 || v > 125000)
        return false; /* product fixture limit, not driver datasheet limits */
    s->milli=v; s->valid=true;
    return true;
}
static bool fresh(struct sample s,uint64_t now)
{
    return s.valid && now>=s.when && now-s.when<500;
}
/* TMP102 12-bit normal mode, two's-complement, upper 12 bits. */
static int raw_steps(uint16_t raw)
{
    unsigned u=raw>>4;
    return (u & 0x800u) ? (int)u-4096 : (int)u;
}
int main(void)
{
    struct sample s;
    assert(raw_steps(0x1900)==400); /* 25 C */
    assert(raw_steps(0xff00)==-16); /* -1 C */
    assert(decode("tmp102@fixture0","25000\n",100,&s) && s.milli==25000);
    assert(fresh(s,599) && !fresh(s,600) && !fresh(s,99));
    assert(decode("tmp102@fixture0","-1000\n",101,&s) && s.milli==-1000);
    assert(!decode("wrong","25000\n",102,&s) && !s.valid);
    assert(!decode("tmp102@fixture0",NULL,103,&s) && !s.valid);
    assert(!decode("tmp102@fixture0","25C\n",104,&s) && !s.valid);
    assert(!decode("tmp102@fixture0","9999999999999999999999\n",105,&s));
    assert(!decode("tmp102@fixture0","130000\n",106,&s));
    assert(!decode("tmp102@fixture0","\n",107,&s));
    puts("PASS: signed raw conversion, identity, strict text/range and freshness");
}
