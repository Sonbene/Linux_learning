#define _POSIX_C_SOURCE 200809L
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

int main(void)
{
    char dir[] = "./names-XXXXXX";
    int root = -1, a = -1, b = -1, rc = 1;
    struct stat sa, sb, sl;
    char buf[3] = {0};

    if (!mkdtemp(dir)) { perror("mkdtemp"); return 1; }
    root = open(dir, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    if (root < 0) goto out;
    a = openat(root, "original", O_RDWR | O_CREAT | O_EXCL | O_CLOEXEC, 0600);
    if (a < 0 || write(a, "OK", 2) != 2) goto out;
    if (linkat(root, "original", root, "alias", 0) < 0 ||
        symlinkat("original", root, "shortcut") < 0) goto out;
    b = openat(root, "alias", O_RDONLY | O_CLOEXEC);
    if (b < 0 || fstat(a, &sa) < 0 || fstat(b, &sb) < 0 ||
        fstatat(root, "shortcut", &sl, AT_SYMLINK_NOFOLLOW) < 0) goto out;
    int same = sa.st_dev == sb.st_dev && sa.st_ino == sb.st_ino;
    printf("same inode=%d links=%lu symlink=%d\n", same,
           (unsigned long)sa.st_nlink, !!S_ISLNK(sl.st_mode));
    if (!same || sa.st_nlink != 2 || !S_ISLNK(sl.st_mode)) goto out;

    if (renameat(root, "original", root, "renamed") < 0 ||
        unlinkat(root, "renamed", 0) < 0 ||
        unlinkat(root, "alias", 0) < 0 ||
        fstat(a, &sa) < 0 || read(b, buf, 2) != 2) goto out;
    printf("links after unlink=%lu data=%s\n", (unsigned long)sa.st_nlink, buf);
    rc = !(sa.st_nlink == 0 && memcmp(buf, "OK", 2) == 0);
out:
    if (b >= 0 && close(b) < 0) rc = 1;
    if (a >= 0 && close(a) < 0) rc = 1;
    if (root >= 0) {
        /* Only names in our own private temporary directory. */
        (void)unlinkat(root, "shortcut", 0);
        (void)unlinkat(root, "original", 0);
        (void)unlinkat(root, "renamed", 0);
        (void)unlinkat(root, "alias", 0);
        if (close(root) < 0) rc = 1;
    }
    if (rmdir(dir) < 0) rc = 1;
    return rc;
}
