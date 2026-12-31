#define _DEFAULT_SOURCE
#include <assert.h>
#include <pty.h>
#include <stdio.h>
#include <string.h>
#include <termios.h>
#include <unistd.h>
int main(void)
{
    int master, slave;
    struct termios original, raw;
    unsigned char sent[] = {0x00, 0x0d, 0x11, 0x7f, 0xa5};
    unsigned char got[sizeof sent];
    if (openpty(&master, &slave, NULL, NULL, NULL) < 0) return 1;
    if (tcgetattr(slave, &original) < 0) goto fail;
    raw = original;
    cfmakeraw(&raw);
    raw.c_cc[VMIN] = 1;
    raw.c_cc[VTIME] = 0;
    if (tcsetattr(slave, TCSANOW, &raw) < 0) goto fail;
    if (write(master, sent, sizeof sent) != (ssize_t)sizeof sent) goto fail;
    size_t used = 0;
    while (used < sizeof got) {
        ssize_t n = read(slave, got + used, sizeof got - used);
        if (n <= 0) goto fail;
        used += (size_t)n;
    }
    if (memcmp(sent, got, sizeof got) || tcsetattr(slave, TCSANOW, &original) < 0)
        goto fail;
    close(slave);
    close(master);
    puts("PASS: PTY raw preserves 5 bytes");
    return 0;
fail:
    close(slave);
    close(master);
    return 1;
}
