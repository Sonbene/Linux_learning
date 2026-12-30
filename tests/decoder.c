/* Observe ownership transitions without relying on a process tracer. */
#include <assert.h>
#include <stdlib.h>
static int deny, allocs, releases;
static void *probe(size_t bytes)
{
    if (deny) return NULL;
    void *ptr = malloc(bytes);
    if (ptr) ++allocs;
    return ptr;
}
static void release(void *ptr)
{
    if (ptr) ++releases;
    free(ptr);
}
#define malloc probe
#define free release
#define main original_main
#include "../labs/t05/decoder.c"
#undef malloc
#undef free
#undef main
int main(void)
{
    const uint8_t over[] = {5, 0, 0, 0, 0, 0}, max[] = {4, 1, 2, 3, 4};
    deny = 1;
    assert(decode(max, sizeof max) == -2);
    deny = 0;
    assert(decode(NULL, 0) == -1);
    assert(decode(max, 0) == -1);
    assert(decode(max, sizeof max) == 4);
    assert(decode(over, sizeof over) == -1);
    assert(allocs == 2);
#ifdef LEAK_LAB
    assert(allocs - releases == 1);
#else
    assert(allocs == releases);
#endif
    printf("allocated=%d released=%d\n", allocs, releases);
    return 0;
}
