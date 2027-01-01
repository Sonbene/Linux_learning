#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
enum slot { A, B };
struct boot { enum slot stable, candidate; unsigned attempts; bool trial; };
static enum slot choose(struct boot *b)
{
    if (!b->trial) return b->stable;
    if (!b->attempts) { b->trial = false; return b->stable; }
    --b->attempts; /* simulated durable debit, before entering trial */
    return b->candidate;
}
static void confirm(struct boot *b, bool identity, bool healthy, bool persisted)
{
    if (b->trial && identity && healthy && persisted) {
        b->stable = b->candidate; b->trial = false;
    }
}
int main(void)
{
    struct boot base = { A, B, 3, true };
    const char *faults[] = {"sensor", "disk", "process", "reboot", "config"};
    for (unsigned i = 0; i < sizeof faults / sizeof faults[0]; ++i) {
        struct boot b = base;
        for (unsigned t = 0; t < 3; ++t) {
            assert(choose(&b) == B);
            if (i == 0) confirm(&b, true, false, true);
            if (i == 1) confirm(&b, true, true, false);
            /* process and reboot do not send confirmation. */
            if (i == 4) confirm(&b, false, true, true);
        }
        assert(choose(&b) == A && !b.trial);
        printf("PASS fixture: %s -> stable A\n", faults[i]);
    }
    struct boot b = base; assert(choose(&b) == B);
    confirm(&b, true, true, true);
    assert(choose(&b) == B && b.stable == B && !b.trial);
    puts("PASS: confirmation commits B; five fault fixtures remain A");
}
