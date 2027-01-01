/* HOST model: mutex-protected record replacement, not a loaded kernel module. */
#include <assert.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "record.h"
enum { N = 1000 };
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t changed = PTHREAD_COND_INITIALIZER;
static struct record latest;
static unsigned published, observed[2];

static void fill(unsigned char b[REC_CAP], unsigned seq)
{
    for (unsigned j = 0; j < REC_CAP; j++)
        b[j] = (unsigned char)((seq * 37u + j * 13u) & 255u);
    b[0] = (unsigned char)seq;
    b[1] = (unsigned char)(seq >> 8);
}
static void *writer(void *unused)
{
    (void)unused;
    for (unsigned seq = 1; seq <= N; seq++) {
        unsigned char b[REC_CAP];
        fill(b, seq);
        assert(pthread_mutex_lock(&lock) == 0);
        /* Deterministic handshake: both readers copied last generation. */
        while (observed[0] != published || observed[1] != published)
            assert(pthread_cond_wait(&changed, &lock) == 0);
        rec_replace(&latest, b, REC_CAP);
        published = seq;
        assert(pthread_cond_broadcast(&changed) == 0);
        assert(pthread_mutex_unlock(&lock) == 0);
    }
    return NULL;
}
static void *reader(void *arg)
{
    unsigned id = *(unsigned *)arg;
    for (unsigned seq = 1; seq <= N; seq++) {
        struct record snapshot;
        unsigned char expected[REC_CAP];
        assert(pthread_mutex_lock(&lock) == 0);
        while (published < seq)
            assert(pthread_cond_wait(&changed, &lock) == 0);
        assert(published == seq);
        snapshot = latest;
        observed[id] = seq;
        assert(pthread_cond_broadcast(&changed) == 0);
        assert(pthread_mutex_unlock(&lock) == 0);
        /* A writer may replace latest now; snapshot is private. */
        fill(expected, seq);
        assert(snapshot.len == REC_CAP && memcmp(snapshot.bytes, expected, REC_CAP) == 0);
    }
    return NULL;
}
int main(void)
{
    pthread_t w, r[2];
    unsigned ids[] = {0, 1};
    assert(pthread_create(&r[0], NULL, reader, &ids[0]) == 0);
    assert(pthread_create(&r[1], NULL, reader, &ids[1]) == 0);
    assert(pthread_create(&w, NULL, writer, NULL) == 0);
    assert(pthread_join(w, NULL) == 0);
    assert(pthread_join(r[0], NULL) == 0);
    assert(pthread_join(r[1], NULL) == 0);
    assert(published == N && observed[0] == N && observed[1] == N);
    assert(pthread_mutex_destroy(&lock) == 0);
    assert(pthread_cond_destroy(&changed) == 0);
    puts("PASS: 1000 replacements, 2000 verified private snapshots (HOST model)");
}
