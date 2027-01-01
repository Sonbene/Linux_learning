/* Read only: validate a teaching node in a supplied tree directory. */
#include <errno.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int exact(const char *root, const char *prop, unsigned char *b, size_t n)
{
    char path[4096];
    int len = snprintf(path, sizeof path, "%s/elm-marker/%s", root, prop);
    if (len < 0 || (size_t)len >= sizeof path)
        return -1;
    FILE *f = fopen(path, "rb");
    if (!f)
        return -1;
    size_t got = fread(b, 1, n, f);
    int extra = fgetc(f);
    int ok = got == n && extra == EOF && !ferror(f);
    if (fclose(f))
        ok = 0;
    return ok ? 0 : -1;
}

int main(int argc, char **argv)
{
    static const char compatible[] = "edu,elm-marker";
    unsigned char type[sizeof compatible], bytes[4];
    if (argc != 3 || !argv[2][0] || argv[2][0] == '-') {
        fprintf(stderr, "usage: marker TREE EXPECTED_DECIMAL_ID\n");
        return 2;
    }
    for (const char *p = argv[2]; *p; ++p)
        if (*p < '0' || *p > '9')
            return 2;
    char *end;
    errno = 0;
    unsigned long expected = strtoul(argv[2], &end, 10);
    if (errno || *end || expected < 1 || expected > 999)
        return 2;
    if (exact(argv[1], "compatible", type, sizeof type) ||
        memcmp(type, compatible, sizeof type) ||
        exact(argv[1], "edu,build-id", bytes, sizeof bytes)) {
        fprintf(stderr, "FAIL: marker missing or malformed\n");
        return 1;
    }
    uint32_t id = ((uint32_t)bytes[0] << 24) | ((uint32_t)bytes[1] << 16)
                | ((uint32_t)bytes[2] << 8) | bytes[3];
    if (id < 1 || id > 999 || id != expected) {
        fprintf(stderr, "FAIL: observed=%" PRIu32 " expected=%lu\n", id, expected);
        return 1;
    }
    printf("PASS: marker=%" PRIu32 "\n", id);
    return 0;
}
