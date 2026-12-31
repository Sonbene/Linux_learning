/* Compile natively, and separately with a real 32-bit SDK if available. */
#include <stddef.h>
#include <stdio.h>
#include "rec_uapi.h"

_Static_assert(sizeof(struct rec_stats) == 24, "stats ABI");
_Static_assert(sizeof(struct rec_clear) == 16, "clear ABI");
_Static_assert(offsetof(struct rec_stats, generation) == 0, "generation");
_Static_assert(offsetof(struct rec_stats, version) == 8, "version");
_Static_assert(offsetof(struct rec_stats, len) == 12, "len");
_Static_assert(offsetof(struct rec_stats, capacity) == 16, "capacity");
_Static_assert(offsetof(struct rec_stats, reserved) == 20, "reserved");
_Static_assert(offsetof(struct rec_clear, version) == 8, "clear version");
_Static_assert(offsetof(struct rec_clear, reserved) == 12, "clear reserved");
_Static_assert(_IOC_SIZE(REC_GET_STATS) == 24, "encoding");
_Static_assert(_IOC_SIZE(REC_CLEAR) == 16, "encoding");
_Static_assert(_IOC_DIR(REC_GET_STATS) == _IOC_READ, "output");
_Static_assert(_IOC_DIR(REC_CLEAR) == _IOC_WRITE, "input");

int main(void)
{
    printf("stats=%zu clear=%zu pointer=%zu long=%zu\n",
           sizeof(struct rec_stats), sizeof(struct rec_clear),
           sizeof(void *), sizeof(long));
    printf("GET type=%u nr=%u size=%u dir=%u cmd=0x%lx\n",
           (unsigned)_IOC_TYPE(REC_GET_STATS),
           (unsigned)_IOC_NR(REC_GET_STATS),
           (unsigned)_IOC_SIZE(REC_GET_STATS),
           (unsigned)_IOC_DIR(REC_GET_STATS),
           (unsigned long)REC_GET_STATS);
    puts("PASS: native UAPI layout");
}
