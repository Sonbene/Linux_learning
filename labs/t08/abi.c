#include <stdint.h>
#include <stdio.h>
#include <stddef.h>
#include <string.h>

struct record { uint8_t kind; uint32_t seq; void *owner; };
int main(void)
{
    uint32_t word = UINT32_C(0x01020304);
    unsigned char bytes[sizeof word];
    memcpy(bytes, &word, sizeof bytes);
    printf("pointer=%zu long=%zu size_t=%zu\n",
           sizeof(void *), sizeof(long), sizeof(size_t));
    printf("record=%zu seq_offset=%zu owner_offset=%zu\n",
           sizeof(struct record), offsetof(struct record, seq),
           offsetof(struct record, owner));
    printf("object bytes=%02x %02x %02x %02x\n",
           (unsigned)bytes[0], (unsigned)bytes[1],
           (unsigned)bytes[2], (unsigned)bytes[3]);
    return 0;
}
