#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>

static int initialized = 42;
static int zeroed;
static const char label[] = "SENSOR";

static int locate(const char *name, const void *p)
{
    char line[1024], perms[5];
    uintptr_t lo, hi, addr = (uintptr_t)p;
    FILE *maps = fopen("/proc/self/maps", "r");
    if (!maps) {
        perror("maps");
        return 1;
    }
    while (fgets(line, sizeof line, maps)) {
        if (sscanf(line, "%" SCNxPTR "-%" SCNxPTR " %4s", &lo, &hi, perms) == 3 &&
            lo <= addr && addr < hi) {
            printf("%s %p %s in %s", name, p, perms, line);
            return fclose(maps) != 0;
        }
    }
    fclose(maps);
    return 1;
}

int main(void)
{
    int local = 7;
    void *buf = malloc(64);
    if (!buf) return 1;
    int fail = locate("init", &initialized);
    fail |= locate("zero", &zeroed);
    fail |= locate("ro", label);
    fail |= locate("local", &local);
    fail |= locate("alloc", buf);
    free(buf);
    return fail;
}
