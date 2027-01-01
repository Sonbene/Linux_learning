/* Userspace, debug symbol inspection only. */
#include <stdio.h>
static int worker(int n) { return n + 1; }
int main(void) { printf("%d\n", worker(41)); return 0; }
