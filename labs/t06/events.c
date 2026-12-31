#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

static int observe(int fd, short required, short forbidden, const char *label)
{
    struct pollfd p = { .fd = fd, .events = POLLIN };
    int n;
    do { n = poll(&p, 1, 0); } while (n < 0 && errno == EINTR);
    if (n < 0 || (required ? n != 1 : n != 0) ||
        (p.revents & required) != required || (p.revents & forbidden))
        return -1;
    printf("%s: readable=%d hup=%d\n", label,
           !!(p.revents & POLLIN), !!(p.revents & POLLHUP));
    return 0;
}
int main(void)
{
    int p[2], extra = -1, rc = 1;
    char buf[4] = {0};
    if (pipe2(p, O_NONBLOCK | O_CLOEXEC) != 0) return 1;
    extra = fcntl(p[1], F_DUPFD_CLOEXEC, 0);
    if (extra < 0) goto out;
    if (observe(p[0], 0, POLLIN | POLLHUP, "empty/open") ||
        write(p[1], "A", 1) != 1 ||
        observe(p[0], POLLIN, POLLHUP, "one byte") ||
        read(p[0], buf, 1) != 1 || buf[0] != 'A') goto out;
    int result = close(p[1]);
    p[1] = -1;
    if (result != 0 ||
        observe(p[0], 0, POLLIN | POLLHUP, "duplicate writer still open") ||
        read(p[0], buf + 1, 3) != -1 || errno != EAGAIN) goto out;
    if (write(extra, "BCD", 3) != 3) goto out;
    result = close(extra);
    extra = -1;
    if (result != 0 ||
        observe(p[0], POLLIN | POLLHUP, POLLERR | POLLNVAL, "data plus hangup") ||
        read(p[0], buf + 1, 3) != 3 || memcmp(buf, "ABCD", 4) ||
        observe(p[0], POLLHUP, POLLIN, "drained") ||
        read(p[0], buf, sizeof buf) != 0) goto out;
    puts("received ABCD, then EOF");
    rc = 0;
out:
    if (extra >= 0 && close(extra) != 0) rc = 1;
    if (p[1] >= 0 && close(p[1]) != 0) rc = 1;
    if (close(p[0]) != 0) rc = 1;
    return rc;
}
