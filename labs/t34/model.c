/* RAM-only synthetic register bank; no physical addresses. */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>

enum { OE=0, DATA=4, SET=8, CLEAR=12, STATUS=16 };
struct bank { uint32_t oe, data, status; };
static const uint32_t valid = UINT32_C(0xff);
static int write_reg(struct bank *b, unsigned off, unsigned width, uint32_t v)
{
    if (width != 4 || (off & 3) || (v & ~valid)) return -1;
    switch(off) {
    case OE: b->oe = v; break;
    case SET: b->data |= v; break;
    case CLEAR: b->data &= ~v; break;
    case STATUS: b->status &= ~v; break; /* W1C */
    default: return -1; /* DATA is read-only */
    }
    return 0;
}
static int read_reg(const struct bank *b, unsigned off, uint32_t *v)
{
    switch(off) {
    case OE: *v=b->oe; return 0;
    case DATA: *v=b->data; return 0;
    case STATUS: *v=b->status; return 0;
    default: return -1; /* write-only aliases */
    }
}
int main(void)
{
    const struct bank baseline = {0xff, 0x42, 0x07};
    struct bank b=baseline;
    uint32_t v=0;
    assert(write_reg(&b,SET,4,0x01)==0 && b.data==0x43);
    assert(write_reg(&b,CLEAR,4,0x02)==0 && b.data==0x41);
    assert(write_reg(&b,STATUS,4,0x01)==0 && b.status==0x06);
    assert(write_reg(&b,DATA,4,0)==-1 && b.data==0x41);
    assert(write_reg(&b,SET,2,0)==-1);
    assert(write_reg(&b,3,4,1)==-1);
    assert(write_reg(&b,SET,4,0x100)==-1);
    assert(read_reg(&b,SET,&v)==-1);
    b=baseline; assert(b.data==0x42 && b.status==7);
    b=baseline; assert(read_reg(&b,DATA,&v)==0 && v==0x42);
    puts("PASS: SET/CLEAR, W1C, RO, width, offset, mask, alias, two restores");
}
