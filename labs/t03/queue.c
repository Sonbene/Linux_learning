#include "queue.h"
int push(struct queue *q, int x) {
    if (q->count == CAP) return 0;
    q->a[q->head] = x;
    q->head = (q->head + 1) % CAP;
    q->count++;
    return 1;
}
int pop(struct queue *q, int *out) {
    if (!q->count) return 0;
    *out = q->a[q->tail];
    q->tail = (q->tail + 1) % CAP;
    q->count--;
    return 1;
}
