#define _POSIX_C_SOURCE 200809L
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <time.h>
#include <unistd.h>
enum { N = 4096, WIRE = 24, MAX_BATCH = 16 };
static uint64_t ns(void)
{
    struct timespec t;
    assert(clock_gettime(CLOCK_MONOTONIC, &t) == 0);
    return (uint64_t)t.tv_sec * UINT64_C(1000000000) + (uint64_t)t.tv_nsec;
}
static int cmp(const void *a, const void *b)
{
    uint64_t x = *(const uint64_t *)a, y = *(const uint64_t *)b;
    return (x > y) - (x < y);
}
static void write_all(int fd, const unsigned char *p, size_t n, unsigned *calls)
{
    while (n) {
        ++*calls;
        ssize_t rc = write(fd, p, n);
        if (rc < 0 && errno == EINTR) continue;
        assert(rc > 0 && (size_t)rc <= n);
        n -= (size_t)rc; p += rc;
    }
}
int main(int argc, char **argv)
{
    if (argc != 2 || (strcmp(argv[1], "A") && strcmp(argv[1], "B"))) return 2;
    unsigned batch = strcmp(argv[1], "A") == 0 ? 1 : MAX_BATCH;
    int fd = open("/dev/null", O_WRONLY | O_CLOEXEC);
    assert(fd >= 0);
    uint64_t lat[N], ready[MAX_BATCH];
    unsigned char buf[WIRE * MAX_BATCH];
    uint32_t hash = UINT32_C(2166136261);
    unsigned calls = 0;
    uint64_t begin = ns();
    for (unsigned i = 0; i < N; i += batch) {
        for (unsigned j = 0; j < batch; ++j) {
            ready[j] = ns();
            for (unsigned k = 0; k < WIRE; ++k) {
                unsigned char b = (unsigned char)((i+j)*31u + k);
                buf[j*WIRE+k] = b;
                hash = (hash ^ b) * UINT32_C(16777619);
            }
        }
        write_all(fd, buf, batch * WIRE, &calls);
        uint64_t done = ns();
        for (unsigned j = 0; j < batch; ++j) lat[i+j] = done - ready[j];
    }
    uint64_t wall = ns() - begin;
    assert(close(fd) == 0);
    struct rusage usage;
    assert(getrusage(RUSAGE_SELF, &usage) == 0);
    qsort(lat, N, sizeof(lat[0]), cmp);
    unsigned rank = (99 * N + 99) / 100;
    printf("{\"mode\":\"%s\",\"records\":%d,\"bytes\":%d,\"dropped\":0,"
           "\"hash\":%" PRIu32 ",\"write_calls\":%u,\"queue_peak\":%u,"
           "\"p99_ns\":%" PRIu64 ",\"max_ns\":%" PRIu64 ",\"wall_ns\":%" PRIu64 ","
           "\"maxrss_kib\":%ld,\"user_us\":%lld,\"sys_us\":%lld}\n",
           argv[1], N, N*WIRE, hash, calls, batch, lat[rank-1], lat[N-1], wall,
           usage.ru_maxrss,
           (long long)usage.ru_utime.tv_sec*1000000 + usage.ru_utime.tv_usec,
           (long long)usage.ru_stime.tv_sec*1000000 + usage.ru_stime.tv_usec);
}
