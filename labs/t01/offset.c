#define _POSIX_C_SOURCE 200809L
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

int main(void)
{
    char path[] = "./sample-XXXXXX";
    int fd = mkstemp(path);
    if (fd < 0) { perror("mkstemp"); return 1; }
    if (unlink(path) < 0) {
        perror("unlink"); close(fd); return 1;
    }
    const char msg[] = "ABCD";
    char buf[sizeof msg] = {0};
#ifdef OBSERVE
    fprintf(stderr, "offset=%lld\n", (long long)lseek(fd, 0, SEEK_CUR));
#endif
    ssize_t w = write(fd, msg, sizeof msg - 1);
    if (w < 0) { perror("write"); close(fd); return 1; }
#ifdef OBSERVE
    fprintf(stderr, "offset=%lld\n", (long long)lseek(fd, 0, SEEK_CUR));
#endif
    ssize_t n = read(fd, buf, sizeof buf - 1);
    if (n < 0) { perror("read"); close(fd); return 1; }
#ifdef OBSERVE
    fprintf(stderr, "offset=%lld\n", (long long)lseek(fd, 0, SEEK_CUR));
#endif
    printf("w=%zd n=%zd data=[%.*s]\n", w, n, (int)n, buf);
    if (close(fd) < 0) { perror("close"); return 1; }
    return 0;
}
