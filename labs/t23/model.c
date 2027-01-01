#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
struct node { const char *compatible; bool has_id; unsigned id; };
struct state { unsigned id; };
enum result { UNMATCHED, BAD_PROPERTY, NO_MEMORY, BOUND };
static unsigned live;
static enum result probe(struct node n, bool fail_alloc, struct state **out)
{
    if (strcmp(n.compatible, "edu,elm-platform"))
        return UNMATCHED;
    if (!n.has_id || n.id > 99)
        return BAD_PROPERTY;
    if (fail_alloc)
        return NO_MEMORY;
    struct state *s = malloc(sizeof *s);
    if (!s)
        return NO_MEMORY;
    s->id = n.id;
    ++live;
    *out = s;
    return BOUND;
}
static void remove_state(struct state **s)
{
    assert(*s && live);
    free(*s);
    *s = NULL;
    --live;
}
int main(void)
{
    struct state *a = NULL, *b = NULL, *bad = NULL;
    struct node na = {"edu,elm-platform", true, 7};
    struct node nb = {"edu,elm-platform", true, 42};
    assert(probe(na, false, &a) == BOUND);
    assert(probe(nb, false, &b) == BOUND);
    assert(a != b && a->id == 7 && b->id == 42 && live == 2);
    assert(probe((struct node){"other", true, 8}, false, &bad) == UNMATCHED);
    assert(probe((struct node){"edu,elm-platform", false, 0}, false, &bad) == BAD_PROPERTY);
    assert(probe((struct node){"edu,elm-platform", true, 100}, false, &bad) == BAD_PROPERTY);
    assert(probe(na, true, &bad) == NO_MEMORY && !bad && live == 2);
    remove_state(&a);
    assert(b->id == 42 && live == 1);
    remove_state(&b);
    assert(live == 0);
    puts("PASS: two instances, mismatch, property, allocation and detach model");
}
