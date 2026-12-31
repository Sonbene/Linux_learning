/* Ownership model, not kernel kref or workqueue runtime. */
#include <assert.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
struct object { unsigned refs, serial; bool offline; };
static pthread_mutex_t gate = PTHREAD_MUTEX_INITIALIZER;
static struct object *active;
static unsigned serial, destroyed;
static void start(void)
{
    assert(pthread_mutex_lock(&gate) == 0);
    assert(!active);
    active = calloc(1, sizeof(*active));
    assert(active);
    active->refs = 1;
    active->serial = ++serial;
    assert(pthread_mutex_unlock(&gate) == 0);
}
static struct object *get(void)
{
    assert(pthread_mutex_lock(&gate) == 0);
    struct object *o = active;
    if (o) { assert(o->refs); ++o->refs; }
    assert(pthread_mutex_unlock(&gate) == 0);
    return o;
}
static void put_locked(struct object *o)
{
    assert(o->refs);
    if (!--o->refs) {
        assert(o->offline);
        ++destroyed;
        free(o);
    }
}
static void put(struct object *o)
{
    assert(pthread_mutex_lock(&gate) == 0);
    put_locked(o);
    assert(pthread_mutex_unlock(&gate) == 0);
}
static void stop(void)
{
    assert(pthread_mutex_lock(&gate) == 0);
    struct object *o = active;
    assert(o);
    o->offline = true;
    active = NULL;
    put_locked(o);
    assert(pthread_mutex_unlock(&gate) == 0);
}
static void *opener(void *unused)
{
    (void)unused;
    for (unsigned i=0; i<50; ++i) {
        struct object *o = get();
        assert(o && o->serial == 2);
        put(o);
    }
    return NULL;
}
int main(void)
{
    pthread_t a,b;
    start();
    struct object *held = get();
    assert(held && held->refs == 2);
    stop();
    assert(!get() && held->offline && destroyed == 0);
    start();
    assert(pthread_create(&a,NULL,opener,NULL) == 0);
    assert(pthread_create(&b,NULL,opener,NULL) == 0);
    assert(pthread_join(a,NULL) == 0 && pthread_join(b,NULL) == 0);
    assert(held->serial == 1 && held->offline && destroyed == 0);
    put(held);
    assert(destroyed == 1);
    stop();
    assert(destroyed == 2);
    assert(pthread_mutex_destroy(&gate) == 0);
    puts("PASS: held lifetime, restart, 100 opens and exactly two frees (model)");
}
