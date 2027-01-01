/* Smoke marker contract only; no image boot. */
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>

struct smoke { bool expected, ready, error; };
static void feed(struct smoke *s,const char *line)
{
    if (!strcmp(line,"ELM_BUILD=fixture-v1")) s->expected=true;
    else if (!strcmp(line,"ELM_BUILD=other")) { s->expected=false; s->error=true; }
    else if (!strcmp(line,"ELM_READY=1") && s->expected && !s->error) s->ready=true;
    else if (!strcmp(line,"ELM_CONFIG_MISSING")) s->error=true;
}
static bool pass(struct smoke s) { return s.expected && s.ready && !s.error; }
int main(void)
{
    struct smoke a={0},b={0},c={0},d={0};
    feed(&a,"ELM_BUILD=fixture-v1"); feed(&a,"ELM_READY=1");
    assert(pass(a));
    feed(&b,"ELM_READY=1"); assert(!pass(b));
    feed(&c,"ELM_BUILD=fixture-v1"); feed(&c,"ELM_CONFIG_MISSING");
    feed(&c,"ELM_READY=1"); assert(!pass(c));
    feed(&d,"ELM_BUILD=other"); feed(&d,"ELM_READY=1"); assert(!pass(d));
    puts("PASS: expected build+readiness; missing config, mismatch and false marker rejected");
}
