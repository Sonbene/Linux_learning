#include <assert.h>
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include "../t15/record.h"
/* Deliberate policy regression only in userspace; BUG must fail. */
static int write_model(struct record *r, const unsigned char *p,
                       unsigned n, unsigned residual)
{
    if (!n) return 0;
    if (n > REC_CAP) return -EMSGSIZE;
    if (residual) return -EFAULT;
#ifdef BUG
    /* Wrong: treating valid NUL byte as string terminator. */
    unsigned k=0; while (k<n && p[k]) ++k; n=k;
    if (!n) return 0;
#endif
    rec_replace(r,p,n);
    return (int)n;
}
int main(void)
{
    struct record r={0}, old;
    unsigned char p[65]={0,0xff,0x41,0x7f};
    assert(write_model(&r,p,64,0)==64);
    assert(write_model(&r,p,4,0)==4 && r.len==4);
    old=r;
    assert(write_model(&r,p,0,0)==0);
    assert(write_model(&r,p,65,0)==-EMSGSIZE);
    assert(write_model(&r,p,3,1)==-EFAULT);
    assert(r.len==old.len && !memcmp(r.bytes,old.bytes,REC_CAP));
    assert(write_model(&r,p+2,1,0)==1 && r.bytes[0]==0x41);
    for (unsigned i=1;i<REC_CAP;++i) assert(r.bytes[i]==0);
    puts("PASS: binary boundary and failure oracle");
}
