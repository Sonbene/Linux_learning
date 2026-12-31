/* libgpiod 2.x API, input only, controlled gpio-sim experiment. */
#define _POSIX_C_SOURCE 200809L
#include <gpiod.h>
#include <errno.h>
#include <inttypes.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "event_policy.h"
int main(int argc,char **argv)
{
    if (argc!=3 && argc!=4) {
        fprintf(stderr,"usage: %s /dev/gpiochipN offset [active-low]\n",argv[0]);
        return 2;
    }
    char *end; errno=0;
    unsigned long num=strtoul(argv[2],&end,10);
    if (errno || !argv[2][0] || *end || num>UINT_MAX ||
        (argc==4 && strcmp(argv[3],"active-low"))) return 2;
    unsigned offset=(unsigned)num;
    int rc=1;
    struct gpiod_chip *chip=gpiod_chip_open(argv[1]);
    struct gpiod_line_info *info=NULL;
    struct gpiod_line_settings *settings=NULL;
    struct gpiod_line_config *lc=NULL;
    struct gpiod_request_config *cfg=NULL;
    struct gpiod_line_request *req=NULL;
    struct gpiod_edge_event_buffer *buf=NULL;
    if (!chip) { perror("chip"); goto out; }
    info=gpiod_chip_get_line_info(chip,offset);
    if (!info) { perror("line info"); goto out; }
    const char *name=gpiod_line_info_get_name(info);
    if (!name || (strcmp(name,"elm-a-btn") && strcmp(name,"elm-b-btn"))) {
        fputs("not a named lab line\n",stderr); goto out;
    }
    settings=gpiod_line_settings_new();
    lc=gpiod_line_config_new();
    cfg=gpiod_request_config_new();
    buf=gpiod_edge_event_buffer_new(32);
    if (!settings || !lc || !cfg || !buf) goto out;
    if (gpiod_line_settings_set_direction(settings,GPIOD_LINE_DIRECTION_INPUT) ||
        gpiod_line_settings_set_edge_detection(settings,GPIOD_LINE_EDGE_BOTH) ||
        gpiod_line_settings_set_event_clock(settings,GPIOD_LINE_CLOCK_MONOTONIC))
        goto out;
    gpiod_line_settings_set_active_low(settings,argc==4);
    if (gpiod_line_config_add_line_settings(lc,&offset,1,settings)<0) goto out;
    gpiod_request_config_set_consumer(cfg,"elm-events");
    gpiod_request_config_set_event_buffer_size(cfg,64);
    req=gpiod_chip_request_lines(chip,cfg,lc);
    if (!req) { perror("request"); goto out; }
    if (gpiod_line_request_get_value(req,offset)!=GPIOD_LINE_VALUE_INACTIVE) {
        fputs("start inactive required\n",stderr); goto out;
    }
    fprintf(stderr,"READY: controlled simulator, inactive\n");
    struct trace_state state={0};
    while (state.seen<20) {
        int n=gpiod_line_request_wait_edge_events(req,INT64_C(3000000000));
        if (n!=1) { fputs("timeout/error waiting edge\n",stderr); goto out; }
        n=gpiod_line_request_read_edge_events(req,buf,20-state.seen);
        if (n<=0) { perror("read events"); goto out; }
        for(int i=0;i<n;++i) {
            struct gpiod_edge_event *e=gpiod_edge_event_buffer_get_event(buf,(unsigned long)i);
            enum gpiod_edge_event_type type=gpiod_edge_event_get_event_type(e);
            if (gpiod_edge_event_get_line_offset(e)!=offset ||
                (type!=GPIOD_EDGE_EVENT_RISING_EDGE && type!=GPIOD_EDGE_EVENT_FALLING_EDGE) ||
                trace_add(&state,gpiod_edge_event_get_line_seqno(e),
                          gpiod_edge_event_get_timestamp_ns(e),
                          type==GPIOD_EDGE_EVENT_RISING_EDGE)) {
                fputs("invalid event/gap\n",stderr); goto out;
            }
            printf("%u,%" PRIu64 ",%d\n",state.seen,state.last_ns,state.level);
        }
    }
    if (gpiod_line_request_wait_edge_events(req,INT64_C(50000000))!=0) {
        fputs("unexpected tail event\n",stderr); goto out;
    }
    struct timespec now;
    if (clock_gettime(CLOCK_MONOTONIC,&now)<0) goto out;
    printf("end,%" PRIu64 "\n",(uint64_t)now.tv_sec*UINT64_C(1000000000)+(uint64_t)now.tv_nsec);
    if (fflush(stdout)==EOF) goto out;
    rc=0;
out:
    if (req) gpiod_line_request_release(req);
    if (buf) gpiod_edge_event_buffer_free(buf);
    if (cfg) gpiod_request_config_free(cfg);
    if (lc) gpiod_line_config_free(lc);
    if (settings) gpiod_line_settings_free(settings);
    if (info) gpiod_line_info_free(info);
    if (chip) gpiod_chip_close(chip);
    return rc;
}
