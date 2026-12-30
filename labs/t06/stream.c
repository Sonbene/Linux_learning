#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

enum status { COMPLETE, WAIT, END, TRUNCATED, IO_ERROR };
static const char *const names[] = {"complete","wait","end","truncated","error"};

static enum status receive(int fd, char frame[4], size_t *used)
{
    while (*used < 4) {
        ssize_t n = read(fd, frame + *used, 4 - *used);
        if (n > 0) { *used += (size_t)n; continue; }
        if (n == 0) return *used ? TRUNCATED : END;
        if (errno == EINTR) continue;
        if (errno == EAGAIN || errno == EWOULDBLOCK) return WAIT;
        return IO_ERROR;
    }
    return COMPLETE;
}

/* The producer writes in two phases, with a read between them.
 * No assumption that a pipe preserves write boundaries.
 */
static int check(size_t first, size_t total)
{
    int p[2], rc = 1;
    size_t used = 0;
    char buf[4] = {0};
    if (pipe(p) != 0) return 1;
    int flags = fcntl(p[0], F_GETFL);
    if (flags < 0 || fcntl(p[0], F_SETFL, flags | O_NONBLOCK) < 0) goto done;
    if (lseek(p[0], 0, SEEK_CUR) != -1 || errno != ESPIPE) goto done;
    if (first && write(p[1], "ABCD", first) != (ssize_t)first) goto done;
    enum status s = receive(p[0], buf, &used);
    if (s != WAIT || used != first) goto done;
    if (total > first && write(p[1], "ABCD"+first, total-first) != (ssize_t)(total-first))
        goto done;
    int result = close(p[1]);
    p[1] = -1;
    if (result != 0) goto done;
    s = receive(p[0], buf, &used);
    printf("ESPIPE wait=%zu final=%s bytes=%zu\n", first, names[s], used);
    enum status expected = total == 4 ? COMPLETE : total ? TRUNCATED : END;
    rc = s != expected || used != total || memcmp(buf, "ABCD", total) != 0;
done:
    if (close(p[0]) != 0) rc=1;
    if (p[1]>=0 && close(p[1]) != 0) rc=1;
    return rc;
}

int main(void)
{
    return check(1,4) || check(2,4) || check(3,3) || check(0,0);
}
