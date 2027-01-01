#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
/* A/B policy model: metadata changes only after verification. */
enum slot { A, B };
struct state { enum slot active, pending; unsigned attempts; bool trial; };
static bool stage(struct state *s, enum slot candidate, bool verified)
{
    if (!verified || candidate == s->active || s->trial)
        return false;
    s->pending = candidate;
    s->attempts = 2;
    s->trial = true;
    return true;
}
static enum slot choose(struct state *s)
{
    if (s->trial && s->attempts) {
        --s->attempts;
        return s->pending;
    }
    s->trial = false;
    return s->active;
}
static bool health(struct state *s, enum slot booted, bool ok)
{
    if (!s->trial || booted != s->pending || !ok)
        return false;
    s->active = booted;
    s->trial = false;
    return true;
}
int main(void)
{
    struct state s = { A, A, 0, false };
    assert(!stage(&s, B, false));
    assert(stage(&s, B, true));
    assert(choose(&s) == B && s.attempts == 1);
    assert(!health(&s, B, false));
    assert(choose(&s) == B && s.attempts == 0);
    assert(choose(&s) == A && s.active == A);
    assert(stage(&s, B, true) && choose(&s) == B);
    assert(health(&s, B, true) && choose(&s) == B);
    puts("PASS: bounded trial, rollback and health commit model");
}
