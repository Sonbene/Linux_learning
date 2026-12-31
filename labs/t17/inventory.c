/* Read-only v2 chip/line inventory; no line requests or writes. */
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <linux/gpio.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>
int main(int argc,char **argv)
{
    if (argc!=2 && argc!=3) {
        fprintf(stderr,"usage: %s /dev/gpiochipN [exact-line-name]\n",argv[0]);
        return 2;
    }
    int fd=open(argv[1],O_RDONLY|O_CLOEXEC);
    if (fd<0) { perror("open chip"); return 1; }
    struct gpiochip_info chip={0};
    if (ioctl(fd,GPIO_GET_CHIPINFO_IOCTL,&chip)<0) {
        perror("chip info"); close(fd); return 1;
    }
    printf("chip=%.*s label=%.*s lines=%u\n",GPIO_MAX_NAME_SIZE,chip.name,
           GPIO_MAX_NAME_SIZE,chip.label,chip.lines);
    unsigned matches=0,last=0;
    for (unsigned i=0;i<chip.lines;++i) {
        struct gpio_v2_line_info li={.offset=i};
        if (ioctl(fd,GPIO_V2_GET_LINEINFO_IOCTL,&li)<0) {
            perror("line info v2"); close(fd); return 1;
        }
        printf("offset=%u name=%.*s consumer=%.*s used=%u active_low=%u\n",
               i,GPIO_MAX_NAME_SIZE,li.name,GPIO_MAX_NAME_SIZE,li.consumer,
               !!(li.flags&GPIO_V2_LINE_FLAG_USED),
               !!(li.flags&GPIO_V2_LINE_FLAG_ACTIVE_LOW));
        if (argc==3 && strlen(argv[2])<GPIO_MAX_NAME_SIZE &&
            !strncmp(li.name,argv[2],GPIO_MAX_NAME_SIZE)) {
            ++matches; last=i;
        }
    }
    if (close(fd)<0) { perror("close"); return 1; }
    if (argc==3) {
        if (matches!=1) {
            fprintf(stderr,"expected exactly one match, found %u\n",matches);
            return 2;
        }
        printf("match offset=%u\n",last);
    }
    return 0;
}
