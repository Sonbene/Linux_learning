/* Sequential event/worker ownership model, not Linux IRQ execution. */
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>

struct device { bool active,pending; unsigned accepted,merged,handled,rejected; };
static void irq(struct device *d)
{
    if (!d->active) { d->rejected++; return; }
    d->accepted++;
    if (d->pending) d->merged++;
    else d->pending=true;
}
static void worker(struct device *d)
{
    if (!d->pending) return;
    d->pending=false; d->handled++;
}
static void stop(struct device *d)
{
    d->active=false; /* producer stopped first */
    worker(d); /* drain final accepted batch in this policy */
}
int main(void)
{
    for (int run=0;run<10;++run) {
        struct device d={.active=true};
        for (int i=0;i<100;++i) {
            irq(&d);
            if (i%5==4 && i!=99) worker(&d);
        }
        stop(&d); irq(&d);
        assert(d.accepted==100 && d.merged==80 && d.handled==20);
        assert(d.accepted==d.handled+d.merged && d.rejected==1 && !d.pending);
    }
    puts("PASS: 100 accepted = 20 batches + 80 merged; ten clean stops");
}
