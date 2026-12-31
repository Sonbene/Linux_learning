## 1. Từ GPIO level đến event stream

Một nút nhấn không chỉ có trạng thái hiện tại mà còn có lịch sử thay đổi. Nếu app đọc mỗi 100ms thì một pulse 20ms có thể xảy ra hoàn toàn giữa hai lần đọc. Trong embedded, cần hiểu edge, timestamp, event queue, latency và loss. T18 xây client input-only dùng libgpiod C API 2.x, client tương đương dùng raw GPIO v2 ioctl, và model kiểm 20 synthetic events. Mục tiêu không phải học thuộc lệnh gpiomon mà hiểu request fd, IRQ/event delivery, version compatibility, ownership và trace integrity. T20 sẽ xử lý bounce trên chính CSV này.

### Kết quả đầu ra

Bạn có thể tạo line request đúng flags, giải thích lifetime, active-low event direction, queue khác với state, clock monotonic, sequence gap, chờ event với timeout, release mọi resource và xử lý contention. Bạn tạo 10 chu kỳ press/release chậm trong gpio-sim, capture 20 events (khi VM đủ điều kiện), đánh giá trace có hợp lệ trước khi dùng làm input cho thuật toán.

## 2. Kiến thức tiên quyết và môi trường

Đã hiểu T14 poll, T17 mapping, pinctrl, logical levels, gpio-sim. Cần Linux headers có GPIO v2 UAPI (kernel hỗ trợ v2 từ Linux 5.10), cc, make, pkg-config và SDK libgpiod >=2.0 cho client library. Linux kernel version và libgpiod package version độc lập. Bài không dựa vào timestamp video chưa kiểm chứng. Đọc docs chardev v2 (6.12) và libgpiod C API 2.x. Nếu distro vẫn có libgpiod 1.x, dùng raw client để tiếp tục lab hoặc chuẩn bị đúng SDK trong guest; không trộn code 1.x vào 2.x.

## 3. State, edge và thời điểm sample

State là giá trị hiện tại; edge là transition. Rising nghĩa logical inactive → active, falling ngược lại. Với active-low, electrical falling có thể là logical rising. Đọc get_value trước và sau một pulse có thể nhận cùng state nhưng giữa chúng đã có hai edges. Event stream bổ sung timestamp và thứ tự. Nó không phải waveform analog; pulse quá ngắn hoặc hardware filtering có thể không tạo event. Khi cần biết điện áp, slew, ringing hoặc mức pin, dùng đo kiểm phù hợp với schematic; không suy từ event log tới waveform đầy đủ.

```flow
Pad transition | Input buffer nhận electrical level; có thể có filter
GPIO controller | Detect edge; IRQ hoặc cơ chế event của chip
Kernel gpiolib | Áp polarity, timestamp và đưa event vào queue
Request fd | poll báo readable khi có pending event
Userspace | Đọc struct, validate sequence và time, ghi trace
Policy | Debounce / protocol state machine / action
```

## 4. Hardware interrupt và context

Trên controller thường có interrupt status/mask, parent IRQ, edge selection. Kernel driver có thể xử lý hard IRQ, threaded IRQ hoặc controller sleepable (I2C expander). Không mặc định timestamp được chụp tại cạnh điện chính xác; tùy controller, timestamp do software lấy ở interrupt handling hoặc hardware timestamp engine nếu hỗ trợ. Scheduling latency xảy ra giữa edge, handler, enqueue và userspace wake. CPU load, IRQ masking, expander bus latency và scheduler đều ảnh hưởng. Vì vậy dùng raw GPIO userspace cho yêu cầu hard realtime không phải mặc định đúng; subsystem driver, hardware peripherals hoặc RT design có thể cần thiết.

## 5. API 1.x và 2.x: đừng trộn hai tài liệu

libgpiod 1.x C API thường làm việc với struct gpiod_line và gpiod_line_request_*; 2.x dùng line settings, line config, request config và line request. CLI cũng thay đổi cú pháp. Ví dụ gpioinfo/detect ở cả hai thế hệ, nhưng gpiomon options chọn chip, line, edges và active-low khác nhau. Kiểm gpiomon --help và version cài đặt, không copy một command từ tutorial cũ rồi ép package. SDK linker version khác runtime library cũng có thể làm undefined symbol.

| Thành phần | Version 1.x | Version 2.x |
|---|---|---|
| API abstraction | Chip/line | Chip/settings/config/request |
| GPIO UAPI phổ biến | ABI v1 | ABI v2 |
| Edge data | Event timestamp/type | Line/global seqno, richer config |
| Tool syntax | Theo release 1.x | Theo release 2.x |

ABI và library version không đồng nhất: kernel v6.12 có thể có v1 compatibility phụ thuộc config; app mới chọn v2. Kiểm build qua pkg-config --modversion libgpiod; source sử dụng đúng SDK.

## 6. Request lifecycle ở libgpiod 2.x

Đầu tiên mở chip và lấy line info, xác nhận tên fixture. Tạo line settings chọn direction INPUT, edge BOTH, clock MONOTONIC, active_low theo circuit giả định. Line config gắn settings vào offset; request config đặt consumer label và event buffer hint. gpiod_chip_request_lines kernel acquire line và trả handle request. Request object tồn tại cho đến release; mọi get/read/wait dùng request, không chuyển sang chip object. Settings/config objects là cấu hình userspace, không phải ownership line; có thể free sau request theo API lifetime, code lab free ở cleanup để dễ đọc.

```flow
gpiod_chip_open | Kiểm node và thông tin controller
line settings | Direction, edges, active-low, clock
line config | Áp settings cho offset(s)
request config | Consumer label, kernel buffer hint
request_lines | Sở hữu line; có thể EBUSY hoặc invalid config
wait/read | Lấy event batch; copy dữ liệu cần giữ
release | Giải phóng request, rồi free mọi config/chip
```

Với output, line settings set_output_value là logical. Đừng dùng gpiod_req output trong lab input này. Request decision phải dựa trên schematic; name verification trong lab tránh nhầm fixture bình thường nhưng không phải chứng nhận hardware an toàn.

## 7. Raw ioctl v2: hiểu library đang bọc cơ chế nào

Raw client tạo struct gpio_v2_line_request zero-init, offsets[0], num_lines=1, consumer, flags INPUT + EDGE_RISING + EDGE_FALLING, tùy ACTIVE_LOW. ioctl trên chip fd trả request.fd, T17 đã phân biệt hai fd. Với get_values, mask=1 chọn index0 của request offsets. Poll readable nghĩa có event; read struct gpio_v2_line_event gồm timestamp_ns, id, offset, seqno và line_seqno. Kernel reserved padding phải giữ zero khi gửi. Raw code phụ thuộc UAPI headers, không phụ thuộc API libgpiod C. Đây là cách debug một lỗi library vs kernel: nếu raw và library cùng fail request với cùng config, nghi tầng permissions/kernel/line; nếu raw success còn library fail, so version/settings/parameters. Không kết luận ngay library lỗi.

## 8. Edge polarity và initial state

Vì trace sẽ dùng cho FSM T20, ta đưa vào hợp đồng: trước READY line stable logical inactive, event đầu logical rising, sau đó alternating. Với active-high fixture, pull-down là inactive, pull-up active. Với active-low fixture, pull-up inactive, pull-down active. Chỉ thay simulated pull trong guest, không đổi bias vật lý. Một capture tổng quát có thể bắt đầu active; cần lưu baseline state cùng epoch, không đoán edge đầu. Lab đòi inactive để giảm ambiguity. get_value và event acquisition không tạo một atomic history snapshot cho arbitrary observer; stimulus chỉ bắt đầu sau READY để loại race setup. Nếu có event trước READY, trace policy có thể fail; reset fixture khi không có request và thử lại.

| Setting | Pull trước READY | Rising logical | Falling logical |
|---|---|---|---|
| Active-high | pull-down | pull-up | pull-down |
| Active-low | pull-up | pull-down | pull-up |

## 9. Timestamp: đừng dùng wall clock để tính duration

Monotonic time có điểm gốc không cần biết và không đi lùi do chỉnh system wall clock. CLOCK_REALTIME có thể nhảy khi người dùng/NTP chỉnh thời gian; tốt cho timestamp ngày giờ nhưng subtract để debounce có nguy cơ sai. GPIO v2 event clock mặc định monotonic trừ flag khác; lib client chọn MONOTONIC rõ ràng. Một số hardware timestamp mode có quy tắc riêng. Ta ghi ns uint64, không cast xuống int; 1ms = 1,000,000ns, 20ms = 20,000,000ns. Không chuyển dữ liệu float gây rounding gần boundary. 0 time không đặc biệt, sequence start1 mới là marker.

```formula
Đổi ms sang ns :: 1 ms = pow(10;6) ns :: Một millisecond bằng một triệu nanosecond.
Window 20 ms :: 20 × 1000000 = 20000000 ns :: Giữ integer ns khi so sánh exact boundary.
```

### Hai loại latency khác nhau

Timestamp edge e, userspace đọc r, action a: r-e ước tính delivery/processing delay theo cùng clock nếu timestamp hợp lệ; a-r là processing của app. Delta giữa hai edge timestamps biểu diễn interval theo nguồn clock đó, không phụ thuộc reader lấy cả batch cùng lúc. Đừng đo bounce bằng khoảng cách giữa hai lần printf. CLOCK_MONOTONIC không bao gồm time suspended như CLOCK_BOOTTIME; capture lab không suspend giữa chừng. Nếu target requirement cần ngủ/resume, phải định nghĩa clock domain và handling rõ.

```formula
Delivery / processing đến lúc đọc :: delivery = r − e :: Chỉ so sánh khi edge timestamp và timestamp đọc cùng clock domain.
Xử lý phía app :: processing = a − r :: a là thời điểm action; r là thời điểm đọc.
```

## 10. Kernel queue, userspace buffer và overflow

Khi producer nhanh hơn consumer, events tích lũy. Request event buffer size ở kernel là hint và có default; userspace libgpiod edge event buffer riêng để read batch. Tăng user buffer không làm kernel ring vô hạn. Trong v2 kernel có sequence numbers để phát hiện missing events khi queue overflow. line_seqno tăng theo line, seqno (global) theo tất cả lines trong request. Với một line, có thể dùng line_seqno để kiểm liên tục. Khi multi-line, interleaving giữa hai line không phải mất dữ liệu nếu dùng đúng line counter. Sequence number width hữu hạn; lab chỉ 20 edges, không có wrap; production long-running xử lý wrap và epochs theo UAPI.

```flow
Producer | Edge IRQ tạo event có sequence
Kernel finite queue | Có thể mất event nếu consumer quá chậm
poll | Chỉ thông báo readiness, không đếm events
read batch | Lấy nhiều struct; userspace buffer riêng
Validate | Gap hoặc clock rollback làm trace không đáng tin
Recovery | Ghi incident, resync state / mở epoch mới theo policy
```

Không cố ghép sequence bị thiếu bằng cách giả alternating. Nếu seq gap, có thể mất một cặp rise/fall và trạng thái cuối vẫn giống expected; count press không còn xác định. Trong lab fail closed và không dùng trace cho debounce. Production có thể chọn re-read level và start epoch mới, report missing interval; resync không dựng lại lịch sử đã mất.

## 11. Blocking, poll, EINTR và shutdown

gpiod_line_request_wait_edge_events dùng timeout ns, trả 1 nếu event pending, 0 timeout, -1 lỗi. Raw poll dùng timeout ms. Đây là hai đơn vị khác nhau; nhầm 3000 là 3s trong library sẽ thấy gần như timeout ngay. Raw poll kiểm revents; một fd có thể báo nhiều flags cùng lúc. Khi POLLIN có dữ liệu, read đúng số struct; với nonblocking hoặc multi-consumer phải xử lý EAGAIN và đọc partial theo ABI. Capture lab single consumer, không chia fd với thread khác, timeout 3s mỗi lần. Nó fail khi bị signal/EINTR thay vì retry tùy policy; cleanup normal path. External timeout 30s bảo vệ không bị treo nếu input liên tục chậm. SIGTERM của timeout làm process thoát, kernel close fd; nếu cần flush log graceful, production xử lý signal qua signalfd/self-pipe hoặc cờ thích hợp, không gọi API phức tạp trong signal handler.

## 12. Buffer lifetime và ownership của event objects

libgpiod_edge_event_buffer_get_event trả pointer vào buffer; event object chỉ còn hợp lệ cho đến khi buffer thay đổi/free. Không lưu pointer đó vào vector dùng lâu dài mà không copy event hoặc fields. Lab đọc type/offset/ns/seq rồi ghi CSV ngay; không giữ pointer. Nếu xử lý worker chậm, tách capture nhanh và bounded queue, giữ metadata overflow ở cả hai nơi; tăng throughput bằng batching, giảm logging mỗi event, không drop im lặng. Không gọi gpiod_line_request_release từ thread khác đang blocking use nếu chưa có protocol shutdown; synchronize ownership.

## 13. Trace format: một hợp đồng cho T20

Mỗi row decimal: seq,t_ns,level. level logical 0/1. First seq=1, không gap, ns nondecreasing (hai events có thể cùng timestamp), alternating level. Kết thúc có row end,t_ns sau quiet tail. Dòng end xác nhận capture vẫn quan sát đến mốc đó, không là edge. stdout chỉ CSV, stderr readiness/errors; exit 0 mới validate. Nếu command fail hoặc thiếu end, bỏ trace. Trong app thực tế lưu header metadata bên ngoài CSV: chip identity, offset, polarity, clock, release, SDK version, stimulus log. Không ghi t_ns từ wall clock.

| Dòng minh họa | Nghĩa |
|---|---|
| 1,100000000,1 | Logical rising ở 100ms |
| 2,250000000,0 | Logical falling ở 250ms |
| end,300000000 | Kết thúc quan sát tại 300ms |

Numbers minh họa không phải log từ board. Với 20 events chậm và quiet tail 50ms, T20 dự kiến 10 press/release, nếu actual trace hợp lệ và interval >=20ms.

## 14. Policy model kiểm trace độc lập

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

Model tạo 20 synthetic edges mỗi 100ms và kiểm 3 lỗi: gap, rollback, duplicate level. trace_add validate trước mutate, failure giữ state. Nó không kiểm kernel event queue, physical signal, hay race get_value/edge; chỉ oracle cho CSV. Kiểm output model PASS, thêm 2 tests trong bản sao: first seq=2 và level=2. Nondecreasing timestamp khác strictly increasing; equality cho phép. Thử xem edge gap nhưng logical alternating vẫn fail vì sequence.

## 15. Client libgpiod 2.x đầy đủ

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

Các object được init NULL rồi cleanup reverse; goto out bảo toàn đường lỗi. Chip, line info, settings/config, buffer, request có owner rõ. Request buffer hint 64, userspace buffer 32; đọc tối đa số events còn thiếu. Loop dừng ở 20; chờ tail 50ms không thêm event rồi ghi monotonic end. Tên lab line là guard; cần dùng path khám phá từ gpio-sim, không truyền node board. Nếu cấp phát thất bại, rc vẫn 1, stderr có thể không chi tiết cho vài allocation; trong sản phẩm bổ sung message per stage. stdout khi fail có thể chứa prefix nhưng không end; caller phải kiểm exit status và T20 parser từ chối incomplete.

## 16. Client raw v2 đầy đủ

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

Raw poll timeout 3000ms = 3s, tail50ms. ioctl request zero-init; mặc định kernel buffer, logical edges. Client này compile trên host có UAPI headers nhưng không tự tìm hoặc tạo device. Không có quyền execute nếu không có fixture. Make check chỉ chạy model và compile raw_capture; make lib cần SDK 2.x. Source code cùng format CSV, có thể so hai lần capture riêng biệt (không expect timestamps giống nhau). Hai client không được request cùng line đồng thời trừ bài thử contention.

## 17. Lab 1: host, version và model

```bash
cd labs/t18
make check
pkg-config --modversion libgpiod
# Khi SDK 2.x hiện diện:
make lib
```
Nếu pkg-config không tìm libgpiod, ghi SDK missing; vẫn có raw path. Không báo library compile pass khi make lib chưa chạy. Nếu compiler fail vì API missing, xác nhận header/library version; không thay struct declarations theo phỏng đoán. Model test output expected 20 synthetic edges, gap/time/duplicate rejected. Thêm trace rollback test trong bản sao. Dự đoán 20 events alternating nghĩa 10 rising/10 falling nhưng không tự động bằng 10 physical presses nếu bounce.

## 18. Lab 2: capture 20 edges trong gpio-sim

Tạo fixture a theo T17 trong VM, xác nhận mapping. Terminal A:
```bash
cd labs/t18
CHIP=$(sudo sh ../t17/sim.sh info a | sed -n 's/^chip=//p')
sudo sh ../t17/sim.sh pull a pull-down
sudo timeout 30s ./raw_capture "$CHIP" 0 >trace.csv
# Nếu đã build libgpiod 2.x, dùng ./events thay ./raw_capture
```
Terminal B sau khi A in READY trên stderr:
```bash
cd labs/t18
for i in $(seq 1 10); do
    sudo sh ../t17/sim.sh pull a pull-up
    sleep .15
    sudo sh ../t17/sim.sh pull a pull-down
    sleep .15
done
```
Cần sudo authorization trong guest đã sẵn trước khi start để không timeout. Sau A kết thúc, kiểm exit code, wc -l trace.csv (expected21), head/tail, đủ sequence, 10 rising, 10 falling. Delta thực không đúng chính xác 150ms vì scheduler/script overhead. Nếu a chưa create, tạo bằng sudo sh ../t17/sim.sh create a, không dùng bất kỳ chip vật lý. Giữ trace hợp lệ cho T20, lưu polarity metadata. Khi fail không dùng file prefix để kết luận. Hủy fixture sau khi không còn requests.

## 19. Lab 3: contention và active-low

Tạo a lại nếu đã hủy. Set inactive pull-up, start capture active-low: sudo timeout 30s ./raw_capture "$CHIP" 0 active-low >trace-low.csv. Sau READY trước stimulus, từ terminal B chạy lần hai với same offset/active-low; expected request fail EBUSY (khởi động nhanh để A chưa timeout). Nếu B báo start inactive error hay permissions, test không chứng minh contention, xem stage. Sau đó B thực hiện 10 chu kỳ pull-down rồi pull-up, sleep 150ms mỗi bước. A dự kiến nhận logical rising từ electrical falling. Nếu cần, thực hiện contention ở session riêng, A timeout là expected vì chưa stimulus, không dùng file đó cho T20. Close cả process rồi destroy.

```bash
sudo sh ../t17/sim.sh destroy a
```

## 20. Debugging scenario: mất event khi printf chậm

Giả định seq 1,2,7,8; ứng dụng vẫn thấy hai rising và hai falling nên báo 2 presses. Sequence gap là evidence 4 event records không quan sát trong request epoch, không biết bao nhiêu press thực. Kiểm producer rate, kernel queue, reader delay và log blocking. Dùng synthetic model để test gap detection; trong VM controlled capture tạo stimulus nhanh nếu simulator cho phép, ghi actual sequence, không cam kết tạo overflow ở mọi kernel. Tăng event buffer hint, batch read, giảm per-event logging, tách worker với bounded queue. So sánh before/after bằng cùng stimulus; nếu gap biến mất ở một run không chứng minh capacity vô hạn. Đối với safety-critical input, chọn error policy phù hợp, không reconstruct histories từ final level.

## 21. Debugging scenario: timestamp sai vài giây hoặc đảo chiều

Một app ghi timestamp từ system time khi đọc batch e1/e2 và subtract event monotonic ns. Hai clock origin khác nhau nên latency vô nghĩa. Kiểm settings event clock, format uint64, conversion nanoseconds, compare CLOCK_MONOTONIC end only. Nếu time rollback, có thể do mixed clock domains, format parse, overflow hoặc trace reorder. Không sort CSV theo timestamp để che sequence; reorder thay đổi causal evidence. Tạo test artificial với decreasing ns, xác nhận validator fail. Với resume, define epoch và note clock behavior. Đo actual delivery delay trong controlled environment nếu cần; simulated trace không đo IRQ latency hardware.

## 22. Independent challenge: capture integrity audit

Viết validator cho multi-line trace trong host: mỗi line có baseline riêng, line_seqno per-line và global sequence request; input hai offsets 3 và 1 cùng request. Dự đoán thứ tự global 1:A, 2:B, 3:A không gap mặc dù A global seq nhảy. Tạo case B missing local sequence và global gap, test expected failure. Thiết kế resync epoch mới sau overflow: đọc state hiện tại, label unknown history interval, không hồi phục count đã mất. Không cần hardware. Sau khi tự làm, review API docs để xác nhận index vs offset và timestamp clock setting.

## 23. Engineering Mindset – Tư duy kỹ sư

Independent: giải thích vì sao state poll có thể bỏ lỡ pulse, event queue cũng có thể loss. Guided: xem seq và reference clock trước khi debug debounce. AI-Assisted: yêu cầu AI viết libgpiod 2.x input code và review; kiểm symbol names bằng installed headers, check time unit và cleanup; nếu câu trả lời dùng gpiod_line_event_wait của 1.x thì identify mismatch. Nếu AI nói mỗi rising là một physical press, dựng bounce trace phản ví dụ. Nếu đề nghị bỏ gap check, giải thích data provenance. Senior engineer cân nhắc line subsystem phù hợp, latency budget, queue size, recovery, failure observability và portability.

## 24. Interview, quiz, flashcards

Tập trả lời: event timestamp và userspace read-time khác nhau thế nào? Vì sao request fd sống sau close chip fd? Dùng buffer object chưa đủ ngăn kernel overflow? EBUSY là gì? Khi sequence gap nên làm gì? Giải thích active-low falling physical chuyển thành rising logical. Làm quiz, review flashcards, ghi note về clock domains. Checklist chỉ tick runtime nếu đã chạy actual guest; model PASS khác capture PASS.

## 25. Tổng kết và giới hạn

Chardev v2 cung cấp event stream được tổ chức trên request fd, với ownership, flags, timestamp và sequence. libgpiod 2.x bọc UAPI thành settings/config/request; raw path giúp hiểu và debug. Trong lab chỉ capture input synthetic, không chạy trên board. Để sử dụng GPIO application ngoài lab, verify điện, mapping và subsystem kernel phù hợp. Không lấy trace model làm hardware measurement.

## 26. Tài liệu và bước tiếp theo

Đọc userspace GPIO chardev v2 docs, libgpiod line settings/request/event API, gpio-sim. T19 chuyển sang sysfs custom attributes: không dùng GPIO export cũ, học show/store text, validation và config semantics. T20 dùng trace format T18 làm đầu vào cho debounce FSM, tách capture integrity khỏi policy.

### Phụ lục: đọc thứ tự ở mức UAPI và tính throughput

Giả sử trong một request gồm offset 3 và offset 1 có các events: offset3 rising global seq 1, line seq 1; offset1 rising global seq 2, line seq 1; offset3 falling global seq 3, line seq 2; offset1 falling global seq 4, line seq 2. Nếu lưu riêng per-line, offset3 nhìn global từ 1 tới 3 không phải gap vì event B xen giữa đã được nhận. Nhưng nếu toàn bộ stream là global 1, 2, 4 thì gap global là evidence event3 không được quan sát. Ta vẫn chưa biết chắc behavior vật lý nếu timestamp nguồn software. Lỗi không nên tự động sửa bằng cách giả global3 là falling. Trong single-line controlled fixture, line và global counters gần nhau vì cùng một source; code validator sử dụng line counter và explicit offset để tránh sự nhập nhằng.

Một request có max number of lines được UAPI định nghĩa; bit mask của values gắn với index trong offsets. Ví dụ offsets[0]=3, offsets[1]=1. Muốn query cả hai, mask bits 0 và 1; nếu bits trả về 2, logical value offset3=0, offset1=1. Không dùng bits 3 và 1 để query theo số offset. Với edge event, struct trả offset actual để identify line; đây là hai cách biểu diễn khác nhau của cùng request. Xem header linux/gpio.h và UAPI docs trước khi viết serialization qua network. Không gửi C struct nguyên xi thành file format dài hạn vì padding và endian; CSV lab dùng decimal explicit.

### Queue capacity: estimate không phải guarantee

Giả sử consumer dừng đọc trong 100ms vì đồng bộ dữ liệu xuống disk, producer tạo 1000 edges/s đều. Ước lượng sẽ có khoảng 100 records đến trong khoảng stall. Nếu queue chỉ chứa 64, có thể overflow. Nhưng event rate trung bình không nói được burst maximum: button bounce hoặc IRQ storm có thể tạo nhiều event trong một khoảng rất ngắn. Kernel và library có buffer capacity khác nhau; buffer size 64 ở request config là hint, hãy đọc docs đúng kernel nếu cần cận cụ thể. Batching giảm overhead syscall nhưng không giải quyết consumer tốc độ lâu dài thấp hơn producer. Với bounded downstream queue, report dropped records cả ở userland; seqno kernel có thể liên tục nhưng app vẫn làm mất data sau khi read.

Một giải pháp thường đánh đổi lớn: tăng buffer giảm overflow khi stall ngắn, đổi lại memory và delay xử lý backlogged events. Thay vì trigger action theo time when printed, xử lý timestamp gốc. Nếu action phải xảy ra trong 30ms, backlog có thể làm action quá muộn dù không mất event. Cần latency budget và policy khi quá deadline (drop old action, resync, error hoặc fail-safe tùy application), không chỉ throughput. Lab 20 edges deliberately slow để kiểm correctness trước khi thử stress; không phải benchmark.

### Timeline xử lý lỗi thực dụng

| Stage | Symptom | Phép kiểm đầu tiên |
|---|---|---|
| pkg-config | Package not found | SDK version và .pc file |
| link | Undefined reference | Header và library cùng phiên bản không? |
| chip open | EACCES / ENOENT | Node tồn tại, mode, identity |
| line info | ENOTTY / invalid offset | ABI v2 và ngpio |
| request | EBUSY / EINVAL | Consumer, flags, direction/edge support |
| wait/read | Timeout / failure | READY, stimulus, ownership, revents |
| validate | bad seq / time | Loss, wrong clock, duplicate event |
| finish | no end row | Exit code, output I/O, interrupted cleanup |

Khi test contention, second process phải fail ở request stage. Nếu chương trình fail ở argument parsing thì không có bằng chứng về kernel exclusivity. Chọn cùng chip identity và offset, cùng settings, first request còn active. Test script không tự nới chmod device. Khi failure do EINVAL, đọc kernel docs về flags nào mutually exclusive và hardware capability; một số controller không hỗ trợ edge interrupt hoặc bias. Unsupported config không có nghĩa sysfs legacy là fallback an toàn.

### Thiết kế trace capture production khác lab thế nào?

Lab bắt đầu stable inactive và stimulus chỉ đến sau READY. Trong production một line có thể đổi ngay trong lúc request/get_value. Cần định nghĩa startup policy: coi initial sampled level là baseline chưa xác nhận, bỏ action trong warm-up, đọc event pending, nối time/sequence tới một epoch rõ và chấp nhận rằng interval trước đó không quan sát. Nếu điều kiện cần tuyệt đối biết mọi edge từ lúc power-on, userspace process startup không đủ; cần hardware counter, kernel driver hoặc MCU giữ history. Đừng tạo record seq0 giả mạo physical event để thỏa parser. Baseline là metadata chứ không phải edge.

Khi nhận gap, stop publish action từ interval không tin cậy; ghi chip, offset, counter trước/sau, timestamp, lỗi deadline, có thể re-read logical level rồi mở epoch mới. Trong T20 parser sẽ reject toàn file nếu thiếu integrity bởi mục tiêu offline verification. Hệ thống streaming có thể đã thực hiện một action trước khi phát hiện gap sau đó; không thể undo mọi physical action. Phân biệt offline transaction, online reactive policy và safety interlock. Đây là một trade-off thiết kế quan trọng, không chỉ khác nhau ở vài dòng C.

### Luyện đọc tài liệu trước khi hỏi AI

Mở GPIO v2 chardev docs, tìm line request, line config, line values, line event và event clock. Sau đó mở installed gpiod.h, tìm signature wait Edge events, get event buffer pointer, release. Viết bảng name, parameter unit, return convention, owner cho sáu hàm. So sánh với source lab. Nếu dùng tài liệu "latest" mà SDK 2.0 không có một symbol mới, hãy đối chiếu release docs; không tự viết prototype để ép compile. Kỹ năng tự điều tra ở tầng header và man page giúp chuyển từ một tutorial sang dự án thực tế mà không phải chờ AI đoán.
