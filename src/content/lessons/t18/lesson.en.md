## 01 · From GPIO levels to an event stream

If an application samples every 100 ms, a 20 ms pulse may begin and end between reads. Event capture records transitions and their timestamps rather than only instantaneous state, but can still lose events when queues overflow. This lesson implements an input-only capture using libgpiod 2.x and raw GPIO character-device v2. Its validated CSV becomes the input for the T20 debounce algorithm, with separate capture integrity and filter correctness.

## 02 · Prerequisites and environment

Review T14 poll and T17 chip identity, circuit polarity and ownership. GPIO v2 requires supporting kernel and UAPI headers (introduced in Linux 5.10); libgpiod 2.x is a separate userspace package with its own headers and API. Build with cc/make and pkg-config for the library path. Raw UAPI compilation is an alternative when the library SDK is unavailable. Runtime capture uses the designated input-only gpio-sim guest, not physical hardware.

## 03 · State, edges and sampling times

State is the current logical value; an edge is a transition. Rising means inactive to active and falling means active to inactive. With active-low, an electrical falling transition can be a logical rising edge. Two samples before and after a pulse may have identical values despite two intervening edges. Events supply more information, but their observed history is trustworthy only within the capture's timestamp, sequence and queue limits.

```flow
Pad transition | Input sampler receives level.
Controller | Detect edge via controller mechanism.
gpiolib | Apply polarity, timestamp and enqueue.
Request fd | Poll indicates pending event.
Userspace | Read, validate and write trace.
Policy | Debounce or application state machine.
```

## 04 · Hardware interrupts and execution context

GPIO controllers may have interrupt selection, mask and status hardware; expanders can use threaded or sleepable paths. Software may timestamp near IRQ handling rather than at the exact electrical crossing, depending on controller and clock facilities. Hard IRQ context cannot use sleeping APIs. The kernel associates notifications with a line request and buffers them; userspace receives them later in process context. Avoid treating timestamp or scheduling latency as universally precise hardware measurement.

## 05 · API versions 1.x and 2.x: do not mix documentation

libgpiod 1.x uses objects and functions such as gpiod_line and gpiod_line_request_*; version 2.x uses line settings, line config, request config and a line request. CLI syntax also changed. Check installed headers, pkg-config version and command help. Kernel GPIO ABI v2 and library API version 2 are related but not identical releases. Never fabricate a symbol or struct layout to bypass a build error.

## 06 · Request lifecycle in libgpiod 2.x

Open the verified chip, inspect line identity, create settings for input, both logical edges, monotonic event clock and optional active-low. Attach settings to requested offsets and specify consumer label and queue hint. Request returns an object owning the lines; EBUSY or unsupported configuration are real failures. Wait/read events, extract values while valid and release request before freeing configuration and chip objects. On every failing path free only objects that were created.

```flow
Chip open | Verify controller.
Settings | Input, edges, polarity and clock.
Line config | Attach settings to offsets.
Request config | Consumer and buffer hint.
Request lines | Acquire or fail.
Wait/read | Retrieve batch and copy fields.
Release | Free request, config and chip.
```

## 07 · Raw v2 ioctl: understand what the library wraps

The raw client zero-initializes gpio_v2_line_request, sets one offset and INPUT/EDGE_RISING/EDGE_FALLING, with optional ACTIVE_LOW. GPIO_V2_GET_LINE_IOCTL on the chip fd produces request.fd. get_values mask bit zero selects index zero in this request. Poll observes the request fd and read returns binary event structs. Compare with library objects, but use only the supported UAPI and verified line identity. Both approaches retain ownership until final close or release.

## 08 · Edge polarity and initial state

The trace contract begins at logical inactive zero and expects first edge logical rising, then alternating levels. On the active-high fixture inactive bias is pull-down; active-low reverses the physical condition. Set the synthetic baseline before requesting capture and wait for READY before stimulus. Apply polarity once through request settings; do not invert reported logical edge types again. A baseline sample and event subscription are not generally an atomic proof for a real rapidly changing line.

## 09 · Timestamps: use a monotonic clock for durations

CLOCK_REALTIME can jump because of time adjustment; use a monotonic event clock and a read/end observation from the same clock domain. Monotonic nanoseconds allow integer comparisons and do not depend on wall-clock origin. An event timestamp e differs from user read time r and action time a; r-e and a-r describe different latency intervals. Confirm clock selection and units before subtracting. Do not infer electrical accuracy from the timestamp format.

```formula
Convert ms to ns :: 1 ms = pow(10;6) ns :: One millisecond is one million nanoseconds.
20 ms window :: 20 × 1000000 = 20000000 ns :: Use integer ns for boundaries.
```

```formula
Delivery to userspace read :: delivery = r − e :: Only subtract timestamps from the same clock domain.
Application processing :: processing = a − r :: a is action time and r is read time.
```

## 10 · Kernel event queue, userspace buffer and overflow

Producer edges accumulate in a finite kernel queue if consumption is slow. The configured kernel queue hint and a library's userspace batch buffer are separate; increasing the latter does not make the former unlimited. Sequence numbers expose missing events under their documented scope. A gap invalidates a capture used as a complete history, even if the final level looks correct. Record the incident, resynchronize by documented policy and start a new epoch rather than inventing missing transitions.

```flow
Producer | Edge notification with sequence.
Finite kernel queue | Loss possible if consumption too slow.
poll | Readiness, not count.
Batch read | Separate userspace buffer.
Validate | Gap or rollback invalidates trace.
Recover | Record incident and start new epoch.
```

## 11 · Blocking, poll, EINTR and shutdown

gpiod_line_request_wait_edge_events uses nanosecond timeout and returns 1 for pending events, 0 for timeout or -1 for error. Raw poll uses milliseconds and may report multiple revents. Distinguish signals, timeout, read errors and terminal cleanup. Read bounded batches and ensure whole event structs. A close in a different thread is not a universal cancellation method; design an explicit shutdown path and release the request after capture.

## 12 · Event object lifetime and ownership

gpiod_edge_event_buffer_get_event returns an event owned by its buffer. A later refill or free can invalidate that reference; do not save bare pointers in a long-lived collection. Copy the event or required type/offset/sequence/time values before reuse. The supplied capture extracts fields and writes CSV while the object is valid. For multi-thread processing, hand off owned copies and define the synchronization and capacity of any additional queue.

## 13 · Trace format: a contract for T20

Every event row is seq,t_ns,level with unsigned decimal sequence and timestamp, logical level 0 or 1. Start seq at 1, require consecutive sequence, nondecreasing nanoseconds and alternation from inactive baseline. Equal timestamps are possible. End with one end,t_ns marker after an observed quiet tail; it is not a synthetic edge. stdout contains the trace only and stderr status. Reject incomplete or corrupted captures rather than using valid-looking prefixes as complete evidence.

## 14 · Independent trace policy model

The host model feeds twenty synthetic edges and tests gaps, timestamp rollback and duplicate level. Validation finishes before state mutation; failure preserves previous state. Use a separate expected table for counts and timestamps. It does not model actual queue capacity, GPIO subscription races or hardware pulse detection. Add a missing end-marker or equal-timestamp test in a local copy and compare with the stated format.

```c
#ifndef ELM_EVENT_POLICY_H
#define ELM_EVENT_POLICY_H
#include <stdint.h>
struct trace_state { unsigned seen; uint64_t last_ns; int level; };
/* Single-line controlled capture starts stable logical inactive, seq=1. */
static inline int trace_add(struct trace_state *s, unsigned long seq,
                            uint64_t ns, int level)
{
    if (seq != (unsigned long)s->seen+1 || ns < s->last_ns ||
        (level!=0 && level!=1) || level==s->level)
        return -1;
    ++s->seen; s->last_ns=ns; s->level=level;
    return 0;
}
#endif
```

```c
#include <assert.h>
#include <stdio.h>
#include "event_policy.h"
int main(void)
{
    struct trace_state s={0};
    for(unsigned i=1;i<=20;++i)
        assert(trace_add(&s,i,100000000ULL*i,i%2)==0);
    assert(s.seen==20 && s.level==0);
    assert(trace_add(&s,22,2200000000ULL,1)==-1);
    assert(trace_add(&s,21,1900000000ULL,1)==-1);
    assert(trace_add(&s,21,2100000000ULL,0)==-1);
    assert(s.seen==20 && s.level==0);
    puts("PASS: 20 synthetic edges, gap/time/duplicate rejected");
}
```

## 15 · Complete libgpiod 2.x client

The library implementation initializes object pointers to NULL, creates settings/configuration/request/event buffer in sequence and unwinds in reverse order on every failure. It requests one input line, verifies logical baseline, prints READY and consumes no more than the required twenty events. The quiet-tail wait detects unexpected extra activity before writing an end marker. Check actual libgpiod header signatures and preserve stdout/stderr separation. Run only with the intended simulation fixture.

```c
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
```

## 16 · Complete raw v2 client

Raw poll uses 3000 ms for event timeout and a shorter quiet tail. Zero-initialized structs, verified offset and exact read lengths define the interface, independent of libgpiod. Build with UAPI headers; absence of the library does not imply raw UAPI runtime availability. The client cannot create or guess GPIO devices. Compare request creation, event retrieval, clock, flags and cleanup with the library implementation.

```c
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
```

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check lib clean
model: model.c event_policy.h
	$(CC) $(CFLAGS) $< -o $@
raw_capture: raw_capture.c event_policy.h
	$(CC) $(CFLAGS) $< -o $@
events: events.c event_policy.h
	pkg-config --atleast-version=2.0 libgpiod
	$(CC) $(CFLAGS) $< -o $@ $$(pkg-config --cflags --libs libgpiod)
lib: events
check: model raw_capture
	./model
clean:
	rm -f model raw_capture events
```

## 17 · Lab 1: host, API version and model

Run the policy model and raw-client build. Inspect pkg-config and installed header version before optionally compiling the library client. A missing SDK is a build gap, not a failed physical capture or a successful library build. Predict the synthetic counts and each rejected trace. Review timeout units, object ownership and sequence validation in both client paths; record the actual compile status.

```bash
cd labs/t18
make check
pkg-config --modversion libgpiod
# Khi SDK 2.x hiện diện:
make lib
```

## 18 · Lab 2: capture twenty edges with gpio-sim

In a disposable VM create the designated T17 fixture and discover its chip path. Set baseline and launch capture, then start the fixture's controlled slow changes only after READY. Arrange guest authorization before the time-bounded experiment. After exit 0 verify 21 CSV rows including end, continuous sequence and ten rising/ten falling events. Preserve actual trace and kernel/library versions. Cleanup requests then fixture, even on a failure.

```bash
cd labs/t18
CHIP=$(sudo sh ../t17/sim.sh info a | sed -n 's/^chip=//p')
sudo sh ../t17/sim.sh pull a pull-down
sudo timeout 30s ./raw_capture "$CHIP" 0 >trace.csv
# Nếu đã build libgpiod 2.x, dùng ./events thay ./raw_capture
```

```bash
cd labs/t18
for i in $(seq 1 10); do
    sudo sh ../t17/sim.sh pull a pull-up
    sleep .15
    sudo sh ../t17/sim.sh pull a pull-down
    sleep .15
done
```

## 19 · Lab 3: contention and active-low

Recreate the input fixture with an active-low logical request and appropriate inactive physical bias. Before sending transitions, attempt a second request on the same line while the first is live; expect EBUSY rather than stealing ownership. Finish the capture with correct logical alternation, and verify no double inversion. Record actual status and distinguish timeouts from contention. Compare the active-high and active-low traces as logical inputs to T20.

```bash
sudo sh ../t17/sim.sh destroy a
```

## 20 · Debugging lost events when printf is slow

A sequence 1,2,7,8 shows four missing event records, even if observed levels alternate and end where expected. A slow logger can block consumption and make the kernel queue fill. Measure producer rate, batching, queue hints and reader delay in a controlled fixture; move expensive reporting away from the capture hot path if justified. A missing history cannot be reconstructed from final state. Reject the epoch and report the gap.

## 21 · Debugging timestamp jumps or reversed intervals

Subtracting a monotonic event timestamp from wall-clock read time produces an invalid latency because the origins differ. Confirm configured event clock, uint64 formatting and unit conversion. Nondecreasing timestamps are checked before unsigned subtraction; a rollback is invalid for the sample trace. Use CLOCK_MONOTONIC for the matching end observation. Do not arbitrarily sort events by displayed time or replace their timestamps with arrival time to hide loss.

## 22 · Independent challenge: multi-line capture integrity audit

Extend a host validator for two requested offsets. A global request sequence covers all events; line sequence counters cover individual lines. A global pattern 1:A,2:B,3:A does not imply A lost an event merely because global numbers differ. Maintain separate baseline/line counters and verify global continuity too. Test a local gap, global gap, unknown offset and equal timestamps. Document recovery without fabricating events.

## 23 · Engineering mindset

Predict how periodic sampling misses a pulse and how buffering still permits loss. Review AI-generated libgpiod code against installed API, nanosecond timeout, event-buffer lifetime, appropriate active-low use and error cleanup. Draw a missing-two-edges counterexample where final level matches. Validate sequence and same-clock timestamps before interpreting debounce results. Separate synthetic fixtures from board performance claims.

## 24 · Interview, quiz and flashcards

Explain delivery time versus event time, chip fd versus request ownership, distinct library and kernel versions, physical/logical polarity and global versus line sequence. Why can poll or a large user buffer not guarantee no loss? What happens after EBUSY or a gap? Use the quiz and flashcards and document which model, compile and guest checks actually ran.

## 25 · Summary and limitations

GPIO v2 captures requested logical edges with sequence and timestamp; libgpiod 2.x wraps configuration, request and event buffering, while the raw path exposes UAPI directly. This fixture teaches capture integrity and lifecycle, not physical signal fidelity or real-time guarantees. Consume a trace only when capture succeeded and the complete format validates. For actual GPIO applications verify circuit, ownership and subsystem choice separately.

## 26 · References and next steps

Review GPIO chardev v2 userspace docs, libgpiod settings/request/event documentation and gpio-sim. T19 explores a different control interface, small sysfs attributes with strict text parsing. T20 consumes the validated logical trace and implements a time-based state machine; a capture gap is a failure before debounce, not a bounce cluster.
