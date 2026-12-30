#ifndef QUEUE_H
#define QUEUE_H
#include <stddef.h>
#define CAP 4
struct queue { size_t head, tail, count; int a[CAP]; };
int push(struct queue *q, int x);
int pop(struct queue *q, int *out);
#endif
