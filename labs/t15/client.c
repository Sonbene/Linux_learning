/* Dedicated disposable-VM lab only; assumes fresh idle module. */
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>
#include "p2_uapi.h"
static const char *node = "/dev/labrec-p2";
static void *openers(void *arg)
{
    (void)arg;
    for (unsigned i=0;i<50;++i) {
        int fd=open(node,O_RDONLY);
        assert(fd>=0);
        char b[4];
        assert(read(fd,b,sizeof b)==0); /* New generation is empty. */
        assert(close(fd)==0);
    }
    return NULL;
}
int main(void)
{
    int ctl=open("/dev/p2ctl",O_RDWR);
    assert(ctl>=0 && ioctl(ctl,P2_START,0UL)==0);
    assert(ioctl(ctl,P2_START,0UL)==-1 && errno==EBUSY);
    int w=open(node,O_RDWR);
    unsigned char p[65]={0,0xff,0x41,0x7f}, out[4];
    assert(w>=0 && write(w,p,0)==0);
    assert(write(w,p,64)==64);
    assert(write(w,p,65)==-1 && errno==EMSGSIZE);
    assert(write(w,p,4)==4);
    int r=open(node,O_RDONLY);
    assert(r>=0);
    struct rec_stats s;
    assert(ioctl(w,REC_GET_STATS,&s)==0 && s.len==4 && s.reserved==0);
    assert(write(w,"Z",1)==1);
    struct rec_clear c={s.generation,REC_ABI_VERSION,0};
    assert(ioctl(w,REC_CLEAR,&c)==-1 && errno==EAGAIN);
    for (unsigned i=0;i<4;++i) assert(read(r,out+i,1)==1);
    assert(!memcmp(out,p,4) && read(r,out,1)==0);
    assert(ioctl(ctl,P2_STOP,0UL)==0);
    assert(read(r,out,1)==-1 && errno==ENODEV);
    assert(write(w,p,1)==-1 && errno==ENODEV);
    assert(ioctl(w,REC_GET_STATS,&s)==-1 && errno==ENODEV);
    int miss=open(node,O_RDONLY);
    assert(miss<0 && (errno==ENOENT || errno==ENXIO || errno==ENODEV));
    assert(ioctl(ctl,P2_START,0UL)==0);
    pthread_t a,b;
    assert(pthread_create(&a,NULL,openers,NULL)==0);
    assert(pthread_create(&b,NULL,openers,NULL)==0);
    assert(pthread_join(a,NULL)==0 && pthread_join(b,NULL)==0);
    assert(read(r,out,1)==-1 && errno==ENODEV);
    assert(close(r)==0 && close(w)==0);
    assert(ioctl(ctl,P2_STOP,0UL)==0);
    assert(close(ctl)==0);
    puts("PASS: P2 finite ABI, held fd, restart, 100 opens");
}
