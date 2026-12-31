#include <assert.h>
#include <stdbool.h>
#include <stdio.h>

struct state { bool a, b, live; unsigned releases; };
static void drop_a(struct state *s)
{
    assert(s->a && !s->b);
    s->a = false;
    s->releases = s->releases * 10 + 1;
}
static void drop_b(struct state *s)
{
    assert(s->b && s->a);
    s->b = false;
    s->releases = s->releases * 10 + 2;
}
static bool start(struct state *s, unsigned fail)
{
    assert(!s->a && !s->b && !s->live);
    if (fail == 3) return false; /* A allocation fails */
    s->a = true;
    if (fail == 1 || fail == 4) goto err_a; /* B not acquired */
    s->b = true;
    if (fail == 2) goto err_b;
    s->live = true;
    return true;
err_b:
    drop_b(s);
err_a:
    drop_a(s);
    return false;
}
static void stop(struct state *s)
{
    assert(s->live);
    s->live = false;
    drop_b(s);
    drop_a(s);
}
int main(void)
{
    const unsigned expected[] = {21, 1, 21, 0, 1};
    for (unsigned i = 0; i < 5; ++i) {
        struct state s = {0};
        if (start(&s, i)) stop(&s);
        assert(!s.a && !s.b && !s.live && s.releases == expected[i]);
        printf("case=%u release-order=%u\n", i, s.releases);
    }
    for (unsigned i = 0; i < 10; ++i) {
        struct state s = {0};
        assert(start(&s, 0));
        stop(&s);
        assert(!s.a && !s.b && !s.live && s.releases == 21);
    }
    puts("PASS: lifecycle model (not kernel runtime)");
    return 0;
}
