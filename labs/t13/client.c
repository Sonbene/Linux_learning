/* Runtime test only in a dedicated guest with the labctrl module. */
#define _DEFAULT_SOURCE
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <unistd.h>
#include "rec_uapi.h"

int main(void)
{
    int fd = open("/dev/labctrl", O_RDWR);
    assert(fd >= 0);
    struct rec_stats a, b;
    assert(ioctl(fd, REC_GET_STATS, &a) == 0);
    assert(a.version == REC_ABI_VERSION && a.capacity == 64 &&
           a.reserved == 0 && a.len <= a.capacity);
    assert(write(fd, "ABCD", 4) == 4);
    assert(ioctl(fd, REC_GET_STATS, &b) == 0);
    assert(b.generation == a.generation + 1 && b.len == 4);
    struct rec_clear req = {a.generation, REC_ABI_VERSION, 0};
    assert(ioctl(fd, REC_CLEAR, &req) == -1 && errno == EAGAIN);
    req.expected_generation = b.generation;
    req.version = 2;
    assert(ioctl(fd, REC_CLEAR, &req) == -1 && errno == EINVAL);
    req.version = REC_ABI_VERSION;
    req.reserved = 1;
    assert(ioctl(fd, REC_CLEAR, &req) == -1 && errno == EINVAL);
    req.reserved = 0;
    int ro = open("/dev/labctrl", O_RDONLY);
    assert(ro >= 0);
    assert(ioctl(ro, REC_CLEAR, &req) == -1 && errno == EBADF);
    assert(ioctl(fd, _IO(REC_IOC_MAGIC, 99), 0UL) == -1 &&
           errno == ENOTTY);
    assert(ioctl(fd, _IOR(REC_IOC_MAGIC, 0, __u32), &a) == -1 &&
           errno == ENOTTY);
    long pg = sysconf(_SC_PAGESIZE);
    assert(pg > 0);
    void *bad = mmap(NULL, (size_t)pg, PROT_NONE,
                     MAP_PRIVATE|MAP_ANONYMOUS, -1, 0);
    assert(bad != MAP_FAILED);
    assert(ioctl(fd, REC_CLEAR, bad) == -1 && errno == EFAULT);
    assert(ioctl(fd, REC_GET_STATS, bad) == -1 && errno == EFAULT);
    assert(munmap(bad, (size_t)pg) == 0);
    assert(ioctl(fd, REC_GET_STATS, &a) == 0);
    assert(a.generation == b.generation && a.len == 4);
    assert(ioctl(fd, REC_CLEAR, &req) == 0);
    assert(ioctl(fd, REC_GET_STATS, &a) == 0);
    assert(a.generation == b.generation + 1 && a.len == 0);
    char snapshot[4];
    assert(read(ro, snapshot, 4) == 4 && snapshot[0] == 'A');
    assert(close(ro) == 0 && close(fd) == 0);
    puts("PASS: ioctl layout, stale/version/permission/fault and clear");
}
