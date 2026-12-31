/* Run only against the teaching /dev/vchar in a disposable guest.
 * Start with a fresh module, no other processes accessing it.
 */
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/sysmacros.h>
#include <unistd.h>
#include "vchar_ram.h"

#define PATH "/dev/vchar"

static void die(const char *what)
{
    perror(what);
    exit(EXIT_FAILURE);
}
static void check(int condition, const char *what)
{
    if (!condition) {
        fprintf(stderr, "FAIL: %s\n", what);
        exit(EXIT_FAILURE);
    }
}
static dev_t verify_node(void)
{
    unsigned int maj, min;
    struct stat st;
    FILE *attr = fopen("/sys/class/vchar/vchar/dev", "r");

    if (!attr) die("open sysfs dev");
    check(fscanf(attr, "%u:%u", &maj, &min) == 2, "parse actual device number");
    if (fclose(attr) < 0) die("close sysfs dev");
    if (stat(PATH, &st) < 0) die("stat " PATH);
    check(S_ISCHR(st.st_mode) && major(st.st_rdev) == maj &&
          minor(st.st_rdev) == min, "node must match the teaching module");
    return st.st_rdev;
}
static int open_dev(int flags)
{
    dev_t expected = verify_node();
    int fd = open(PATH, flags);
    struct stat st;

    if (fd < 0) die("open " PATH);
    if (fstat(fd, &st) < 0) die("fstat");
    check(S_ISCHR(st.st_mode) && st.st_rdev == expected, "opened wrong node");
    return fd;
}
static void close_dev(int fd)
{
    if (close(fd) < 0) die("close");
}

int main(int argc, char **argv)
{
    unsigned char b[4], blob[VCHAR_CAP + 1], out[VCHAR_CAP];
    const unsigned char packet[] = {0x41, 0x00, 0x42, 0x43};
    int fd, a, same, other;
    size_t i;

    if (argc == 2 && strcmp(argv[1], "--hold") == 0) {
        fd = open_dev(O_RDONLY);
        puts("fd held; press Enter to close");
        (void)getchar();
        close_dev(fd);
        return 0;
    }
    if (argc != 1) {
        fprintf(stderr, "usage: %s [--hold]\n", argv[0]);
        return 2;
    }

    fd = open_dev(O_RDWR);
    check(read(fd, b, 1) == 0, "fresh buffer empty (reload first)");
    check(write(fd, packet, sizeof packet) == (ssize_t)sizeof packet,
          "binary packet write");
    check(read(fd, b, sizeof b) == 0, "same fd already at EOF");
    close_dev(fd);

    a = open_dev(O_RDONLY);
    same = dup(a);
    if (same < 0) die("dup");
    other = open_dev(O_RDONLY);
    check(read(a, b, 1) == 1 && b[0] == 0x41, "first fd reads A");
    check(read(same, b, 1) == 1 && b[0] == 0, "dup shares offset, reads NUL");
    check(read(other, b, 1) == 1 && b[0] == 0x41, "new open starts at zero");
    check(read(a, b, sizeof b) == 2 && b[0] == 0x42 && b[1] == 0x43,
          "short read B,C");
    check(read(same, b, 1) == 0, "dup at EOF");
    errno = 0;
    check(lseek(a, 0, SEEK_SET) == -1 && errno == ESPIPE, "no seek");
    close_dev(same);
    close_dev(a);
    close_dev(other);
    puts("PASS: binary data, EOF, short read, dup, independent open, no seek");

    for (i = 0; i < sizeof blob; ++i)
        blob[i] = (unsigned char)(i & 0xff);
    fd = open_dev(O_WRONLY);
    check(write(fd, blob, sizeof blob) == VCHAR_CAP, "257-byte write is short");
    check(write(fd, blob, 0) == 0, "zero write at capacity");
    errno = 0;
    check(write(fd, blob, 1) == -1 && errno == ENOSPC, "full buffer ENOSPC");
    close_dev(fd);
    fd = open_dev(O_RDONLY);
    check(read(fd, out, sizeof out) == VCHAR_CAP, "read full capacity");
    check(memcmp(out, blob, VCHAR_CAP) == 0, "exact bytes preserved");
    check(read(fd, b, 1) == 0, "EOF after full read");
    close_dev(fd);
    puts("PASS: capacity, short write, zero write, ENOSPC, content");

    (void)verify_node();
    errno = 0;
    fd = open(PATH, O_WRONLY | O_APPEND);
    if (fd >= 0) close_dev(fd);
    check(fd == -1 && errno == EINVAL, "O_APPEND rejected");
    fd = open_dev(O_WRONLY);
    check(fcntl(fd, F_SETFL, O_APPEND) == 0, "set O_APPEND via fcntl");
    errno = 0;
    check(write(fd, blob, 1) == -1 && errno == EINVAL,
          "write rejects O_APPEND added after open");
    close_dev(fd);
    for (i = 0; i < 10; ++i) {
        fd = open_dev(O_RDONLY);
        close_dev(fd);
    }
    puts("PASS: append rejection and 10 open/close cycles");
    return 0;
}
