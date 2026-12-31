/* Single test run per fresh module load, in a dedicated VM only. */
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <sys/ioctl.h>
#include <unistd.h>
#include "fifo_uapi.h"

enum { N = 100 };
static unsigned int seen[N], total;
static pthread_mutex_t tally = PTHREAD_MUTEX_INITIALIZER;
static void *consumer(void *unused)
{
    uint32_t v;
    (void)unused;
    int fd = open("/dev/labfifo", O_RDONLY);
    assert(fd >= 0);
    for (;;) {
        ssize_t n = read(fd, &v, sizeof(v));
        if (n < 0 && errno == EINTR) continue;
        if (!n) break;
        assert(n == FIFO_WIDTH && v < N);
        assert(pthread_mutex_lock(&tally) == 0);
        ++seen[v];
        ++total;
        assert(pthread_mutex_unlock(&tally) == 0);
    }
    assert(close(fd) == 0);
    return NULL;
}
int main(void)
{
    pthread_t a,b;
    uint32_t v;
    int fd = open("/dev/labfifo", O_RDWR|O_NONBLOCK);
    assert(fd >= 0 && sizeof(v) == FIFO_WIDTH);
    assert(read(fd,&v,1) == -1 && errno == EMSGSIZE);
    assert(read(fd,&v,sizeof(v)) == -1 && errno == EAGAIN);
    struct pollfd p = {.fd=fd,.events=POLLIN|POLLOUT};
    assert(poll(&p,1,0) == 1 && (p.revents & POLLOUT) &&
           !(p.revents & POLLIN));
    for (v=0; v<FIFO_CAP; ++v)
        assert(write(fd,&v,sizeof(v)) == FIFO_WIDTH);
    assert(write(fd,&v,sizeof(v)) == -1 && errno == EAGAIN);
    assert(poll(&p,1,0) == 1 && (p.revents & POLLIN) &&
           !(p.revents & POLLOUT));
    assert(pthread_create(&a,NULL,consumer,NULL) == 0);
    assert(pthread_create(&b,NULL,consumer,NULL) == 0);
    for (;v<N;++v) {
        for (;;) {
            ssize_t n = write(fd,&v,sizeof(v));
            if (n == FIFO_WIDTH) break;
            assert(n == -1 && (errno == EAGAIN || errno == EINTR));
            p.events = POLLOUT;
            assert(poll(&p,1,3000) == 1);
            assert(p.revents & POLLOUT);
        }
    }
    assert(ioctl(fd,FIFO_FINISH,0UL) == 0);
    assert(pthread_join(a,NULL) == 0);
    assert(pthread_join(b,NULL) == 0);
    assert(total == N);
    for (unsigned int i=0;i<N;++i) assert(seen[i] == 1);
    assert(read(fd,&v,sizeof(v)) == 0);
    assert(write(fd,&v,sizeof(v)) == -1 && errno == EPIPE);
    p.events = POLLIN|POLLOUT;
    assert(poll(&p,1,0) == 1 && (p.revents & POLLHUP));
    assert(close(fd) == 0);
    assert(pthread_mutex_destroy(&tally) == 0);
    puts("PASS: real FIFO, readiness and 100 unique records");
}
