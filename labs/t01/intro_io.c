#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <string.h>

int main(void) {
    char path[] = "./intro-XXXXXX";
    int fd = mkstemp(path);
    if (fd == -1) {
        perror("mkstemp");
        return 1;
    }
    int rc = 1;
    if (unlink(path) == -1) {
        perror("unlink");
        goto done;
    }
    if (write(fd, "ABCD", 4) != 4) {
        fputs("write failed or short\n", stderr);
        goto done;
    }

    char buf[4];
    ssize_t n = read(fd, buf, sizeof buf);
    if (n != 0) goto done;
    printf("at end: %zd\n", n);

    if (lseek(fd, 0, SEEK_SET) != 0) goto done;
    n = read(fd, buf, sizeof buf);
    if (n != 4 || memcmp(buf, "ABCD", 4) != 0)
        goto done;
    printf("from start: %zd, %.*s\n", n, (int)n, buf);
    rc = 0;
done:
    if (close(fd) == -1) rc = 1;
    return rc;
}
