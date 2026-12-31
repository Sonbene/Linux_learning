/* pthread analog: demonstrates predicates, not Linux wait-queue internals. */
#include <assert.h>
#include <errno.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdio.h>
#include "fifo_uapi.h"

enum { N = 100 };
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t readable = PTHREAD_COND_INITIALIZER;
static pthread_cond_t writable = PTHREAD_COND_INITIALIZER;
static unsigned int q[FIFO_CAP], head, used, seen[N];
static bool finished;
static unsigned int total;

static int push(unsigned int v, bool nonblock)
{
    assert(pthread_mutex_lock(&lock) == 0);
    while (used == FIFO_CAP && !finished) {
        if (nonblock) {
            assert(pthread_mutex_unlock(&lock) == 0);
            return -EAGAIN;
        }
        assert(pthread_cond_wait(&writable, &lock) == 0);
    }
    if (finished) {
        assert(pthread_mutex_unlock(&lock) == 0);
        return -EPIPE;
    }
    q[(head+used) % FIFO_CAP] = v;
    ++used;
    assert(pthread_cond_signal(&readable) == 0);
    assert(pthread_mutex_unlock(&lock) == 0);
    return 1;
}
static int pop(unsigned int *v, bool nonblock)
{
    assert(pthread_mutex_lock(&lock) == 0);
    while (!used && !finished) {
        if (nonblock) {
            assert(pthread_mutex_unlock(&lock) == 0);
            return -EAGAIN;
        }
        assert(pthread_cond_wait(&readable, &lock) == 0);
    }
    if (!used) {
        assert(pthread_mutex_unlock(&lock) == 0);
        return 0;
    }
    *v = q[head];
    head = (head+1) % FIFO_CAP;
    --used;
    assert(pthread_cond_signal(&writable) == 0);
    assert(pthread_mutex_unlock(&lock) == 0);
    return 1;
}
static void finish(void)
{
    assert(pthread_mutex_lock(&lock) == 0);
    finished = true;
    assert(pthread_cond_broadcast(&readable) == 0);
    assert(pthread_cond_broadcast(&writable) == 0);
    assert(pthread_mutex_unlock(&lock) == 0);
}
static void *consume(void *unused)
{
    unsigned int v;
    (void)unused;
    while (pop(&v, false) == 1) {
        assert(v < N);
        assert(pthread_mutex_lock(&lock) == 0);
        ++seen[v];
        ++total;
        assert(pthread_mutex_unlock(&lock) == 0);
    }
    return NULL;
}
int main(void)
{
    pthread_t a,b;
    unsigned int v;
    /* Terminal state before any waiter: no additional notification needed. */
    finish();
    assert(pop(&v,false) == 0);
    assert(push(999,false) == -EPIPE);
    /* New isolated scenario: no threads or pending waiters exist yet. */
    finished = false;
    assert(pop(&v,true) == -EAGAIN);
    /* Fill before readers start: predicate survives earlier wakeup. */
    for (unsigned int i=0; i<FIFO_CAP; ++i)
        assert(push(i,true) == 1);
    assert(push(999,true) == -EAGAIN);
    assert(pthread_create(&a,NULL,consume,NULL) == 0);
    assert(pthread_create(&b,NULL,consume,NULL) == 0);
    for (unsigned int i=FIFO_CAP; i<N; ++i)
        assert(push(i,false) == 1);
    finish();
    assert(pthread_join(a,NULL) == 0);
    assert(pthread_join(b,NULL) == 0);
    assert(total == N && !used);
    for (unsigned int i=0; i<N; ++i) assert(seen[i] == 1);
    assert(pop(&v,true) == 0);
    assert(push(100,true) == -EPIPE);
    assert(pthread_cond_destroy(&readable) == 0);
    assert(pthread_cond_destroy(&writable) == 0);
    assert(pthread_mutex_destroy(&lock) == 0);
    puts("PASS: 100 unique records, two readers, full/empty/finish (model)");
}
