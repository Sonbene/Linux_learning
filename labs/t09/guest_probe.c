#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <string.h>
#include <sys/utsname.h>
#include <unistd.h>
int main(void)
{
    struct utsname u;
    if (uname(&u) < 0) { perror("uname"); return 1; }
    printf("kernel=%s machine=%s\n", u.release, u.machine);
    printf("pid=%ld pagesize=%ld pointer=%zu\n",
           (long)getpid(), sysconf(_SC_PAGESIZE), sizeof(void *));
    FILE *f = fopen("/proc/cmdline", "r");
    if (!f) { perror("/proc/cmdline"); return 2; }
    char line[256];
    fputs("cmdline=", stdout);
    while (fgets(line, sizeof line, f))
        if (fputs(line, stdout) == EOF) { fclose(f); return 3; }
    int err = ferror(f);
    if (fclose(f) == EOF || err || fflush(stdout) == EOF) return 3;
    return 0;
}
