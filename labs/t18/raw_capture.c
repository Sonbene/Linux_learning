/* Input-only GPIO v2 teaching client for explicitly identified gpio-sim. */
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <limits.h>
#include <linux/gpio.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <time.h>
#include <unistd.h>
#include "event_policy.h"
int main(int argc,char **argv)
{
    if (argc!=3 && argc!=4) {
        fprintf(stderr,"usage: %s /dev/gpiochipN offset [active-low]\n",argv[0]);
        return 2;
    }
    char *end;
    errno=0;
    unsigned long off=strtoul(argv[2],&end,10);
    if (errno || !argv[2][0] || *end || off>UINT_MAX ||
        (argc==4 && strcmp(argv[3],"active-low"))) return 2;
    int chip=open(argv[1],O_RDONLY|O_CLOEXEC), fd=-1, rc=1;
    if (chip<0) { perror("open chip"); return 1; }
    struct gpio_v2_line_info li={.offset=(unsigned)off};
    if (ioctl(chip,GPIO_V2_GET_LINEINFO_IOCTL,&li)<0) { perror("line info"); goto out; }
    if (strncmp(li.name,"elm-a-btn",GPIO_MAX_NAME_SIZE) &&
        strncmp(li.name,"elm-b-btn",GPIO_MAX_NAME_SIZE)) {
        fputs("not a named lab line\n",stderr); goto out;
    }
    struct gpio_v2_line_request req={0};
    req.offsets[0]=(unsigned)off; req.num_lines=1;
    strcpy(req.consumer,"elm-raw");
    req.config.flags=GPIO_V2_LINE_FLAG_INPUT|GPIO_V2_LINE_FLAG_EDGE_RISING|
                     GPIO_V2_LINE_FLAG_EDGE_FALLING;
    if (argc==4) req.config.flags|=GPIO_V2_LINE_FLAG_ACTIVE_LOW;
    if (ioctl(chip,GPIO_V2_GET_LINE_IOCTL,&req)<0) { perror("request"); goto out; }
    fd=req.fd;
    struct gpio_v2_line_values v={.mask=1};
    if (ioctl(fd,GPIO_V2_LINE_GET_VALUES_IOCTL,&v)<0 || (v.bits&1)) {
        fputs("start inactive required\n",stderr); goto out;
    }
    fprintf(stderr,"READY: controlled simulator, inactive\n");
    struct trace_state s={0};
    struct pollfd p={.fd=fd,.events=POLLIN};
    while (s.seen<20) {
        if (poll(&p,1,3000)!=1 || !(p.revents&POLLIN)) {
            fputs("timeout/error waiting edge\n",stderr); goto out;
        }
        struct gpio_v2_line_event e;
        ssize_t n=read(fd,&e,sizeof e);
        if (n!=(ssize_t)sizeof e || e.offset!=off ||
            (e.id!=GPIO_V2_LINE_EVENT_RISING_EDGE && e.id!=GPIO_V2_LINE_EVENT_FALLING_EDGE) ||
            trace_add(&s,e.line_seqno,e.timestamp_ns,e.id==GPIO_V2_LINE_EVENT_RISING_EDGE)) {
            fputs("invalid event/gap\n",stderr); goto out;
        }
        printf("%u,%" PRIu64 ",%d\n",s.seen,s.last_ns,s.level);
    }
    if (poll(&p,1,50)!=0) { fputs("unexpected tail event\n",stderr); goto out; }
    struct timespec now;
    if (clock_gettime(CLOCK_MONOTONIC,&now)<0) goto out;
    printf("end,%" PRIu64 "\n",(uint64_t)now.tv_sec*UINT64_C(1000000000)+(uint64_t)now.tv_nsec);
    if (fflush(stdout)==EOF) goto out;
    rc=0;
out:
    if (fd>=0) close(fd);
    close(chip);
    return rc;
}
