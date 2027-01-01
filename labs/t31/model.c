/* Synthetic evidence parser: deliberately NOT a ROM/U-Boot log parser. */
#include <assert.h>
#include <errno.h>
#include <limits.h>
#include <stdlib.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>

enum stage { ROM, SPL, DDR, UBOOT, HANDOFF, COUNT };
static const char *const names[] = {"ROM", "SPL", "DDR", "UBOOT", "HANDOFF"};
enum result { ACCEPT, MALFORMED, OTHER_RUN, REGRESSION };

struct evidence {
    unsigned run;
    unsigned seen;
    int last;
    unsigned rejected;
};

static struct evidence start(unsigned run)
{
    return (struct evidence){ .run = run, .last = -1 };
}

static enum result feed(struct evidence *e, const char *line)
{
    const char *prefix = "ELM run=";
    const char *tag = " stage=";
    char *tail;
    if (strncmp(line, prefix, strlen(prefix)) != 0 ||
        line[strlen(prefix)] < '0' || line[strlen(prefix)] > '9') {
        e->rejected++;
        return MALFORMED;
    }
    errno = 0;
    unsigned long run = strtoul(line + strlen(prefix), &tail, 10);
    if (errno == ERANGE || run > UINT_MAX ||
        strncmp(tail, tag, strlen(tag)) != 0) {
        e->rejected++;
        return MALFORMED;
    }
    const char *token = tail + strlen(tag);
    if (run != e->run) {
        e->rejected++;
        return OTHER_RUN;
    }
    int s = -1;
    for (int i = 0; i < COUNT; ++i)
        if (!strcmp(token, names[i])) s = i;
    if (s < 0) {
        e->rejected++;
        return MALFORMED;
    }
    if (s < e->last) {
        e->rejected++;
        return REGRESSION;
    }
    e->seen |= 1u << (unsigned)s;
    e->last = s;
    return ACCEPT;
}

static bool observed(const struct evidence *e, enum stage s)
{
    return (e->seen & (1u << (unsigned)s)) != 0;
}

static void report(const struct evidence *e)
{
    printf("run=%u last=%s rejected=%u\n", e->run,
           e->last < 0 ? "UNKNOWN" : names[e->last], e->rejected);
    for (int s = 0; s < COUNT; ++s)
        printf("  %s=%s\n", names[s],
               observed(e, (enum stage)s) ? "observed" : "unobserved");
}

int main(void)
{
    struct evidence a = start(7);
    assert(feed(&a, "ELM run=7 stage=ROM") == ACCEPT);
    assert(feed(&a, "ELM run=7 stage=SPL") == ACCEPT);
    assert(feed(&a, "DDR failed!") == MALFORMED);
    assert(a.last == SPL && !observed(&a, DDR));
    assert(feed(&a, "ELM run=8 stage=UBOOT") == OTHER_RUN);
    assert(feed(&a, "ELM run=7 stage=ROM") == REGRESSION);
    assert(feed(&a, "ELM run=7 stage=DDR junk") == MALFORMED);
    report(&a);

    struct evidence b = start(8);
    assert(feed(&b, "ELM run=8 stage=UBOOT") == ACCEPT);
    assert(feed(&b, "ELM run=8 stage=UBOOT") == ACCEPT);
    assert(feed(&b, "ELM run=8 stage=HANDOFF") == ACCEPT);
    assert(!observed(&b, ROM) && !observed(&b, SPL));
    assert(!observed(&b, DDR) && b.last == HANDOFF);
    report(&b);

    struct evidence c = start(9);
    assert(feed(&c, "ELM run=9 stage=KERNEL") == MALFORMED);
    assert(c.last == -1 && c.seen == 0);
    assert(feed(&c, "ELM run=-1 stage=ROM") == MALFORMED);
    assert(feed(&c, "ELM run=9999999999999999999999999999999 stage=ROM") == MALFORMED);
    report(&c);
    puts("PASS: capture gaps, run boundary and misleading marker rejection");
    return 0;
}
