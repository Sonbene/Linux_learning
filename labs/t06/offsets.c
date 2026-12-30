#define _POSIX_C_SOURCE 200809L
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

int main(void)
{
    int rc = 1, b = -1, c = -1;
    char name[] = "./vfs-XXXXXX";
    int a = mkstemp(name);
    if (a == -1) { perror("mkstemp"); return 1; }
    b = dup(a);
    c = open(name, O_RDONLY);
    if (unlink(name) < 0 || b < 0 || c < 0) goto done;
    if (write(a, "ABCD", 4) != 4 || lseek(a, 0, SEEK_SET) != 0) goto done;
    char w, x, y, z;
    if (read(a, &w, 1) != 1 || pread(b, &x, 1, 3) != 1 ||
        read(b, &y, 1) != 1 || read(c, &z, 1) != 1) goto done;
    off_t pa = lseek(a, 0, SEEK_CUR), pb = lseek(b, 0, SEEK_CUR);
    off_t pc = lseek(c, 0, SEEK_CUR);
    printf("bytes=%c%c%c%c offsets=%lld,%lld,%lld\n", w,x,y,z,
           (long long)pa,(long long)pb,(long long)pc);
    rc = !(w=='A' && x=='D' && y=='B' && z=='A' && pa==2 && pb==2 && pc==1);
done:
    if (close(a)<0) rc=1;
    if (b>=0 && close(b)<0) rc=1;
    if (c>=0 && close(c)<0) rc=1;
    return rc;
}
