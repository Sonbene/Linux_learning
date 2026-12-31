/* Run only against the dedicated labrec node in a disposable VM. */
#define _DEFAULT_SOURCE
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>
int main(void)
{
    unsigned char p[65] = {0, 0xff, 0x41, 0x7f}, b[4];
    int w = open("/dev/labrec", O_WRONLY);
    assert(w >= 0);
    assert(write(w, p, 0) == 0);
    assert(write(w, p, 64) == 64);
    assert(write(w, p, 65) == -1 && errno == EMSGSIZE);
    assert(write(w, p, 4) == 4);
    int a = open("/dev/labrec", O_RDONLY), same = dup(a);
    assert(a >= 0 && same >= 0);
    long pg = sysconf(_SC_PAGESIZE);
    assert(pg > 0);
    unsigned char *m = mmap(NULL, (size_t)pg * 2, PROT_READ|PROT_WRITE,
                            MAP_PRIVATE|MAP_ANONYMOUS, -1, 0);
    assert(m != MAP_FAILED);
    m[pg-1] = 0x99;
    assert(mprotect(m+pg, (size_t)pg, PROT_NONE) == 0);
    assert(write(w, m+pg-1, 2) == -1 && errno == EFAULT);
    int faultcheck = open("/dev/labrec", O_RDONLY);
    assert(faultcheck >= 0);
    assert(read(faultcheck, b, 4) == 4 && !memcmp(p,b,4));
    assert(close(faultcheck) == 0);
    assert(munmap(m, (size_t)pg * 2) == 0);
    assert(write(w, "Z", 1) == 1);
    int fresh = open("/dev/labrec", O_RDONLY);
    assert(fresh >= 0);
    assert(read(a, b, 0) == 0);
    for (int i = 0; i < 4; ++i)
        assert(read(i % 2 ? same : a, b+i, 1) == 1);
    assert(!memcmp(b,p,4));
    assert(read(a,b,1) == 0);
    assert(read(fresh,b,1) == 1 && b[0] == 'Z');
    assert(read(fresh,b,1) == 0);
    assert(lseek(a, 0, SEEK_SET) == -1 && errno == ESPIPE);
    assert(close(fresh) == 0 && close(same) == 0 &&
           close(a) == 0 && close(w) == 0);
    puts("PASS: real labrec contract");
}
