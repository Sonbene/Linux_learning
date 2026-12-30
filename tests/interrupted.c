/* Exercise the unmodified reader with a deterministic system-call stub. */
#define _POSIX_C_SOURCE 200809L
#include <assert.h>
#include <errno.h>
#include <string.h>
#include <unistd.h>

static int step;
static ssize_t scripted_read(int fd, void *dst, size_t count)
{
    assert(fd == 5);
    assert(count == (step == 0 ? 4 : 3));
    switch (step++) {
    case 0: memcpy(dst, "A", 1); return 1;
    case 1: errno = EINTR; return -1;
    case 2: errno = EAGAIN; return -1;
    case 3: memcpy(dst, "BCD", 3); return 3;
    default: errno = EIO; return -1;
    }
}

#define read scripted_read
#define main original_main
#include "../labs/t06/stream.c"
#undef main
#undef read

int main(void)
{
    size_t used = 0;
    char buf[4] = {0};
    assert(receive(5, buf, &used) == WAIT && used == 1 && step == 3);
    assert(receive(5, buf, &used) == COMPLETE && used == 4 && step == 4);
    assert(!memcmp(buf, "ABCD", 4));
    used = 1;
    assert(receive(5, buf, &used) == IO_ERROR && used == 1 && step == 5);
    puts("EINTR + EAGAIN: preserved prefix, resumed, propagated EIO");
    return 0;
}
