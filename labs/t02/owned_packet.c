#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum result { OK, BAD_FRAME, NO_MEMORY };
struct packet { uint8_t *data; size_t len; };
typedef void *(*allocator)(size_t);

/* p initialized and exclusively owned; src has n readable bytes.
 * On error p is unchanged; success owns a copy (or an empty packet).
 * allocate returns new malloc-compatible storage or NULL, does not
 * modify p or src. Callers cannot keep old aliases across success.
 */
static enum result replace(struct packet *p, const uint8_t *src,
                           size_t n, allocator allocate)
{
    if (!p || !src || !allocate || n < 2) return BAD_FRAME;
    size_t len = (size_t)src[0] | ((size_t)src[1] << 8);
    if (len > 4 || len != n - 2) return BAD_FRAME;
    uint8_t *next = NULL;
    if (len) {
        next = allocate(len);
        if (!next) return NO_MEMORY;
        memcpy(next, src + 2, len);
    }
    free(p->data);
    *p = (struct packet){next, len};
    return OK;
}

static void destroy(struct packet *p)
{
    free(p->data);
    *p = (struct packet){0};
}
static void *reject(size_t n) { (void)n; return NULL; }

int main(void)
{
    struct packet p = {0};
    uint8_t frame[] = {3, 0, 'A', 0, 'B'};
    const uint8_t invalid[] = {3, 0, 'X'}, empty[] = {0, 0};
    int rc = 1;

    if (replace(&p, frame, sizeof frame, malloc) != OK ||
        p.len != 3 || memcmp(p.data, frame + 2, 3)) goto out;
    frame[2] = 'X';
    if (p.data[0] != 'A') goto out;
    uint8_t *old = p.data;
    if (replace(&p, invalid, sizeof invalid, malloc) != BAD_FRAME ||
        p.data != old || p.len != 3) goto out;
    if (replace(&p, frame, sizeof frame, reject) != NO_MEMORY ||
        p.data != old || p.len != 3 || p.data[0] != 'A') goto out;
    printf("owned=%02x %02x %02x; errors kept old value\n",
           (unsigned)p.data[0], (unsigned)p.data[1], (unsigned)p.data[2]);
    if (replace(&p, empty, sizeof empty, malloc) != OK ||
        p.len != 0 || p.data != NULL) goto out;
    puts("empty packet: OK");
    rc = 0;
out:
    destroy(&p);
    destroy(&p);
    return rc;
}
