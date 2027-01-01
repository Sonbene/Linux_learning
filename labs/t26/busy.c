/* Only attempts an INPUT request on a dedicated, already owned gpio-sim line. */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/gpio.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

int main(int argc, char **argv)
{
    struct gpiochip_info chip = { 0 };
    struct gpio_v2_line_info info = { .offset = 0 };
    struct gpio_v2_line_request req = { 0 };
    int fd, rc = 1;

    if (argc != 2) {
        fprintf(stderr, "usage: %s /dev/gpiochipN (T26 guest only)\n", argv[0]);
        return 2;
    }
    fd = open(argv[1], O_RDONLY | O_CLOEXEC);
    if (fd < 0) {
        perror("open");
        return 1;
    }
    if (ioctl(fd, GPIO_GET_CHIPINFO_IOCTL, &chip) < 0 ||
        ioctl(fd, GPIO_V2_GET_LINEINFO_IOCTL, &info) < 0) {
        perror("chip/line info");
        goto out;
    }
    if (strncmp(chip.label, "elm-t26-bank", sizeof(chip.label)) ||
        strncmp(info.name, "elm-t26-status", sizeof(info.name)) ||
        !(info.flags & GPIO_V2_LINE_FLAG_USED)) {
        fputs("refuse: not the named occupied T26 simulated line\n", stderr);
        goto out;
    }
    printf("chip=%.*s line=%.*s owner=%.*s\n",
           (int)sizeof(chip.label), chip.label,
           (int)sizeof(info.name), info.name,
           (int)sizeof(info.consumer), info.consumer);
    req.offsets[0] = 0;
    req.num_lines = 1;
    req.config.flags = GPIO_V2_LINE_FLAG_INPUT;
    strcpy(req.consumer, "elm-t26-probe");
    if (ioctl(fd, GPIO_V2_GET_LINE_IOCTL, &req) == 0) {
        close(req.fd);
        fputs("FAIL: request unexpectedly succeeded\n", stderr);
    } else if (errno == EBUSY) {
        puts("PASS: occupied line rejects second exclusive request (EBUSY)");
        rc = 0;
    } else {
        perror("line request");
    }
out:
    close(fd);
    return rc;
}
