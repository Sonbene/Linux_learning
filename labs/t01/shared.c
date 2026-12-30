#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <fcntl.h>
int main(void) {
    char path[] = "./same-XXXXXX";
    int a = mkstemp(path);
    if (a < 0) { perror("mkstemp"); return 1; }
    int b = dup(a), c = open(path, O_RDONLY);
    int rc = 1;
    if (unlink(path) < 0 || b < 0 || c < 0 || write(a, "ABCD",4)!=4 ||
        lseek(a,0,SEEK_SET)<0) goto end;
    char x,y,z;
    if(read(a,&x,1)!=1 || read(b,&y,1)!=1 || read(c,&z,1)!=1) goto end;
    printf("%c %c %c\n",x,y,z);
    rc = 0;
end:
    if (close(a)<0) rc=1;
    if (b>=0 && close(b)<0) rc=1;
    if (c>=0 && close(c)<0) rc=1;
    return rc;
}
