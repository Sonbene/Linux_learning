#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum outcome { SUCCESS, INJECTED, REAL_ERROR };
struct evidence { int alloc, freed, opened, closed; };

static enum outcome transaction(unsigned fail_after, struct evidence *e)
{
    unsigned char *header = NULL, *payload = NULL;
    FILE *fp = NULL;
    int fd = -1;
    enum outcome result = REAL_ERROR;
    header = malloc(2);
    if (!header) goto out;
    ++e->alloc;
    if (fail_after == 1) { result = INJECTED; goto out; }
    fp = tmpfile();
    if (!fp) goto out;
    ++e->opened;
    fd = fileno(fp);
    if (fd < 0) goto out;
    if (fail_after == 2) { result = INJECTED; goto out; }
    payload = malloc(4);
    if (!payload) goto out;
    ++e->alloc;
    if (fail_after == 3) { result = INJECTED; goto out; }
    memcpy(header, "H1", 2);
    memcpy(payload, "DATA", 4);
    if (fwrite(header, 1, 2, fp) != 2 ||
        fwrite(payload, 1, 4, fp) != 4 || fflush(fp) == EOF)
        goto out;
    result = SUCCESS;
out:
    if (payload) { free(payload); ++e->freed; }
    if (fp) {
        if (fclose(fp) == EOF) result = REAL_ERROR;
        else ++e->closed;
        /* Single-threaded fixture: no other open could reuse fd here. */
        if (fd >= 0 && (fcntl(fd, F_GETFD) != -1 || errno != EBADF))
            result = REAL_ERROR;
    }
    if (header) { free(header); ++e->freed; }
    return result;
}
int main(void)
{
    for (unsigned step = 0; step <= 3; ++step) {
        struct evidence e = {0};
        enum outcome r = transaction(step, &e);
        if (r != (step ? INJECTED : SUCCESS) ||
            e.alloc != e.freed || e.opened != e.closed)
            return 1;
        printf("step=%u state=%s allocations=%d/%d streams=%d/%d\n",
               step, step ? "injected" : "success",
               e.alloc, e.freed, e.opened, e.closed);
    }
    return 0;
}
