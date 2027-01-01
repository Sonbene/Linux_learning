#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
/* Digital capture fixture: one address byte, then ACK/NACK. */
struct address { unsigned addr; bool read, ack; };
static bool decode(const unsigned bits[9], struct address *out)
{
    unsigned byte = 0;
    for (unsigned i = 0; i < 9; i++) if (bits[i] > 1) return false;
    for (unsigned i = 0; i < 8; i++) byte = (byte << 1) | bits[i];
    *out = (struct address){ byte >> 1, (byte & 1) != 0, bits[8] == 0 };
    return true;
}
int main(void)
{
    unsigned write_ok[9] = {1,0,0,1,0,0,0,0,0};
    unsigned read_ok[9]  = {1,0,0,1,0,0,0,1,0};
    unsigned wrong[9]    = {1,0,0,1,0,0,1,0,1};
    struct address a;
    assert(decode(write_ok, &a) && a.addr == 0x48 && !a.read && a.ack);
    assert(decode(read_ok, &a) && a.addr == 0x48 && a.read && a.ack);
    assert(decode(wrong, &a) && a.addr == 0x49 && !a.read && !a.ack);
    wrong[8] = 2; assert(!decode(wrong, &a));
    puts("PASS: 0x90 write, 0x91 read, 0x92 NACK fixture; invalid level rejected");
}
