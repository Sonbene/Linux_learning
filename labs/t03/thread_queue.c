#define _POSIX_C_SOURCE 200809L
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "queue.h"

enum { RECORDS = 10000 };
static struct queue q;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t not_empty = PTHREAD_COND_INITIALIZER;
static pthread_cond_t not_full = PTHREAD_COND_INITIALIZER;
static int closed;

static void must(int error, const char *what)
{
    if (error) { fprintf(stderr, "%s: %s\n", what, strerror(error)); exit(1); }
}
static void *producer(void *arg)
{
    (void)arg;
    for (int i = 0; i < RECORDS; ++i) {
        must(pthread_mutex_lock(&lock), "lock");
        while (q.count == CAP)
            must(pthread_cond_wait(&not_full, &lock), "wait full");
        if (!push(&q, i)) exit(1);
        must(pthread_cond_signal(&not_empty), "signal empty");
        must(pthread_mutex_unlock(&lock), "unlock");
    }
    must(pthread_mutex_lock(&lock), "lock");
    closed = 1;
    must(pthread_cond_broadcast(&not_empty), "close");
    must(pthread_mutex_unlock(&lock), "unlock");
    return NULL;
}
static void *consumer(void *arg)
{
    (void)arg;
    int received = 0;
    for (;;) {
        int value;
        must(pthread_mutex_lock(&lock), "lock");
        while (q.count == 0 && !closed)
            must(pthread_cond_wait(&not_empty, &lock), "wait empty");
        if (q.count == 0 && closed) {
            must(pthread_mutex_unlock(&lock), "unlock");
            break;
        }
        if (!pop(&q, &value)) exit(1);
        must(pthread_cond_signal(&not_full), "signal full");
        must(pthread_mutex_unlock(&lock), "unlock");
        if (value != received++) exit(1);
    }
    if (received != RECORDS) exit(1);
    printf("FIFO: %d records, closed and drained\n", received);
    return NULL;
}
int main(void)
{
    pthread_t p, c;
    must(pthread_create(&c, NULL, consumer, NULL), "consumer");
    must(pthread_create(&p, NULL, producer, NULL), "producer");
    must(pthread_join(p, NULL), "join producer");
    must(pthread_join(c, NULL), "join consumer");
    int rc = !(q.count == 0 && closed && q.head == q.tail);
    must(pthread_cond_destroy(&not_empty), "destroy empty");
    must(pthread_cond_destroy(&not_full), "destroy full");
    must(pthread_mutex_destroy(&lock), "destroy mutex");
    return rc;
}
