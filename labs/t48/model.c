#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
struct defense {
    unsigned architecture, implementation, tests, debug, handoff;
    bool traceable, no_silent_loss, honest, reproducible, no_secrets;
};
static bool pass(struct defense d)
{
    if (d.architecture > 20 || d.implementation > 25 || d.tests > 25 ||
        d.debug > 15 || d.handoff > 15) return false;
    unsigned score = d.architecture + d.implementation + d.tests + d.debug + d.handoff;
    return score >= 80 && d.traceable && d.no_silent_loss && d.honest &&
        d.reproducible && d.no_secrets;
}
int main(void)
{
    struct defense good = { 16, 20, 20, 12, 12, true,true,true,true,true };
    assert(pass(good)); good.handoff = 11; assert(!pass(good));
    struct defense high = { 20, 25, 25, 15, 15, true,true,true,true,true };
    assert(pass(high)); high.honest = false; assert(!pass(high));
    high.honest = true; high.no_silent_loss = false; assert(!pass(high));
    high.no_silent_loss = true; high.architecture = 21; assert(!pass(high));
    puts("PASS: 80/100 threshold; mandatory gates dominate score");
}
