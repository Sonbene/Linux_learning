#define _GNU_SOURCE
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <unistd.h>

static int wait_child(pid_t child, int *status)
{
    pid_t n;
    do { n = waitpid(child, status, 0); } while (n < 0 && errno == EINTR);
    return n == child ? 0 : -1;
}

int main(void)
{
    long page = sysconf(_SC_PAGESIZE);
    if (page <= 0) return 1;
    size_t len = (size_t)page;
    void *map = mmap(NULL, len, PROT_READ | PROT_WRITE,
                     MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (map == MAP_FAILED) { perror("mmap"); return 1; }
    volatile unsigned char *p = map; /* force the lab's actual load/store */
    p[0] = 42;
    int status, rc = 1;

    pid_t child = fork();
    if (child < 0) goto out;
    if (child == 0) {
        p[0] = 99;
        _exit(p[0] == 99 ? 0 : 5);
    }
    if (wait_child(child, &status) || !WIFEXITED(status) ||
        WEXITSTATUS(status) != 0 || p[0] != 42) goto out;
    printf("private mapping: parent=%u child changed its own byte\n", (unsigned)p[0]);

    child = fork();
    if (child < 0) goto out;
    if (child == 0) {
        struct rlimit no_core = {0, 0};
        if (setrlimit(RLIMIT_CORE, &no_core) != 0 ||
            mprotect(map, len, PROT_READ) != 0) _exit(6);
        /* This disposable child intentionally triggers a protection fault. */
        p[0] = 7;
        _exit(7);
    }
    if (wait_child(child, &status) || !WIFSIGNALED(status) ||
        WTERMSIG(status) != SIGSEGV || p[0] != 42) goto out;
    puts("read-only mapping: child SIGSEGV, parent unchanged");
    rc = 0;
out:
    if (munmap(map, len) != 0) rc = 1;
    return rc;
}
