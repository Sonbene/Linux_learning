## 1. P3: chống dội nút nhấn dựa trên evidence

Một nút cơ học có thể tạo nhiều chuyển mức trong một lần nhấn. Nếu ứng dụng mỗi rising edge tăng counter, một lần người dùng bấm có thể tăng nhiều lần. Nhưng việc bỏ qua mọi event trong một khoảng cố định cũng có thể mất lần bấm hợp lệ. T20 hoàn thiện P3 bằng một debounce finite-state machine (FSM) dùng timestamps monotonic, phân tích trace đã validate từ T18, kiểm 100 cụm bounce bằng synthetic fixture và thử boundary 19/20ms. Mục tiêu là học thiết kế thuật toán có hợp đồng, giới hạn, oracle và test riêng khỏi hardware. Một pass trên fixture không phải board measurement.

### Kết quả cần đạt

Bạn có thể giải thích raw/logical level, bounce và noise, lựa chọn debounce window bằng dữ liệu, tự vẽ FSM stable/candidate, xử lý timeout kể cả không có next edge, phát hiện missing sequence, time rollback, malformed trace và classify false positives/negatives. Bạn viết client offline hoàn chỉnh, tạo regression 100 cụm với oracle độc lập, áp dụng lên trace gpio-sim thật nếu có guest và lập kế hoạch đo hardware an toàn.

## 2. Tiên quyết và phạm vi

Cần T17 về điện và mapping, T18 event timestamp/sequence/ownership, T19 validation và commit, T16 kiểm thử. Code lab là Linux userspace C, cần make, cc, Python 3; không cần root. Phase optional capture dùng gpio-sim trong guest. Không gán timestamp video không xác minh. Không kết nối pin board nếu chưa đọc schematic và voltage domains. Không sử dụng trace/fixture synthetic để tuyên bố độ chính xác hardware. Reference gồm Linux GPIO chardev v2, libgpiod 2.x, gpio-keys binding và GPIO consumer. Chọn debounce userspace ở đây là kỹ thuật học state machine; sản phẩm nên xem xét input subsystem, hardware filter, MCU hoặc GPIO debouncing kernel nếu phù hợp.

## 3. Bounce là gì ở mức cơ khí và điện?

Khi tiếp điểm cơ đóng/mở, có thể rung, tiếp xúc chập chờn và tạo nhiều transitions trước khi ổn định. Tín hiệu ngoài còn chịu electromagnetic noise, pull resistor, capacitance, cable, input threshold, contamination. Bounce thường liên quan transition nhấn/thả; noise có thể xảy ra bất cứ lúc nào. Không có một thời lượng debounce 20ms đúng cho mọi switch; waveform phụ thuộc switch, circuit, environment, aging, sampling. Ta chọn 20ms cho fixture học thuật, cần đo mới chọn cho hardware. Nếu raw pin floating, debounce không sửa nguyên nhân điện cơ bản. Nếu pin bị route sai, filter chỉ làm sai chậm hơn.

```flow
Cơ khí | Người dùng đặt lực, tiếp điểm có thể đóng/mở nhiều lần
Mạch | Pull và input buffer biến tín hiệu điện thành digital level
GPIO event | Cạnh logical, timestamp, sequence
Integrity | Xác nhận baseline và trace không mất data
Debounce FSM | Giữ state candidate đủ lâu mới commit
Ứng dụng | Một press/release logical đã lọc, không phải từng edge
```

## 4. Schematic mental model và an toàn

Một mạch button active-low thường được bias high khi thả, khi nhấn switch nối tới ground chung; logical active=1 tương ứng raw0. Đó là topology minh họa, không định nghĩa điện áp hay resistor cho board cụ thể. Cần đọc reference schematic và datasheet xác định input voltage levels, absolute maximum ratings, pull internal có sẵn không, nguồn và header. Không nối 5V vào GPIO không biết tolerance. Không cấu hình pin button thành output để "kiểm tra" nếu switch có thể nối ground. Nếu dùng scope, phương pháp probe và reference ground phải đúng board, tránh short qua ground thiết bị đo. Khi chưa đủ điều kiện dùng sim hoặc fixture trên host.

GPIO event timestamp không phải analog voltage measurement. Có thể hardware input Schmitt trigger hoặc filter, controller IRQ bỏ mất pulse ngắn. Nếu đo bounce cần kết hợp waveform và log timestamps theo methodology đã biết clock origin. Không giả định kernel thấy mọi mechanical movement.

## 5. Raw edges, stable state và logical actions

Giả định nút ban đầu thả logical inactive0. Trace: rising tại 100ms, falling103ms, rising107ms, sau đó giữ active. Nếu window=20ms, state ổn định active chỉ được commit tại 127ms (107+20), không phải 120ms (first rising+20). Sau đó falling160ms, rising164ms, falling168ms; commit release tại188ms. Output có duy nhất press127 và release188. Những thời điểm là timestamp lý thuyết của fixture, không phải thời điểm stdout thực sự xuất hiện.

```formula
Press — từ cạnh ổn định cuối :: 107 + 20 = 127 ms :: Cạnh ở 100ms bị hủy bởi bounce; bắt đầu lại tại 107ms.
Release — từ cạnh ổn định cuối :: 168 + 20 = 188 ms :: Cạnh ở 160ms bị hủy bởi bounce; bắt đầu lại tại 168ms.
```

| t (ms) | Raw logical edge | Candidate | Stable sau xử lý |
|---:|---|---|---|
| 100 | 1 | active từ100 | 0 |
| 103 | 0 | inactive | 0 |
| 107 | 1 | active từ107 | 0 |
| 127 | Không edge, timer đủ | active | 1 |
| 160 | 0 | inactive từ160 | 1 |
| 164 | 1 | active | 1 |
| 168 | 0 | inactive từ168 | 1 |
| 188 | Không edge, timer đủ | inactive | 0 |

Dùng term "raw logical edge" ở bảng nghĩa event chưa filter nhưng đã áp dụng polarity của GPIO request. Không đảo active-low lần nữa trong FSM.

## 6. So sánh các thuật toán debounce thường gặp

Một cách đơn giản lockout: accept first edge, bỏ tất cả edge trong window. Ưu điểm phản hồi nhanh, nhược điểm first edge có thể chỉ là false pulse, và nếu release xảy ra trong window bị bỏ thì state có thể mắc kẹt nếu không resample. Một cách periodic sampling: đọc mỗi T và yêu cầu N samples giống nhau, dễ dùng với MCU vòng lặp; duration resolution phụ thuộc sample period, có thể bỏ missed pulse giữa samples. Một cách integrator/hysteresis counter: tăng/giảm counter theo samples, chống noise với threshold; cần phân tích latency và assumptions. Một cách stability duration (bài này): mỗi candidate transition reset since, commit nếu không có edge ngược trong window. Nó trì hoãn action có chủ đích để xác nhận ổn định. Không có giải pháp tốt nhất mọi yêu cầu.

| Policy | Khi báo active | Trade-off |
|---|---|---|
| Lockout | Cạnh đầu | Latency nhỏ, dễ false positive |
| Sample N | N samples liên tục | Resolution và missed samples |
| Stability window | Candidate ổn đủ duration | Delay, cần timer và integrity |
| Hardware filter | Theo circuit/IP | Giảm load, phụ thuộc đặc tính |

Nếu app control motor/door/safety, debounce không phải safety interlock. Cần subsystem và risk design phù hợp, không dùng demo FSM như certified safety system.

## 7. State machine: stable, candidate, since

State stable là logical value đã publish; candidate là logical value mới nhất quan sát; since là timestamp bắt đầu candidate. Ban đầu stable=candidate=0. On event ở t: trước tiên settle previous candidate nếu t-since >=W; sau đó set candidate=event level, since=t. Nếu candidate==stable, không pending action. Nếu candidate != stable, deadline=since+W. On timer/end tại now: nếu now>=deadline commit stable=candidate, emit press hoặc release tại deadline. No edge không đồng nghĩa không cần xử lý; timer cần thiết để commit khi người dùng giữ nút lâu.

```formula
Thời lượng ổn định :: elapsed = now − since :: Chỉ trừ khi timestamp không giảm. Hai mốc phải cùng clock domain.
Điều kiện commit :: candidate ≠ stable; elapsed ≥ W :: Cần cả hai điều kiện; settle candidate cũ trước khi apply edge mới.
Deadline lý thuyết :: deadline = since + W :: Đường commit trong lab đã kiểm elapsed ≥ W; production timer tính trước cần guard overflow.
```

```flow
Stable inactive | stable=0, candidate=0
Rising edge | candidate=1, since=t; pending press
Falling trước W | candidate=0; cancel press
Candidate đủ W | Commit stable=1, emit press ở since+W
Falling khi active | candidate=0, since=t; pending release
Stable đủ W | Commit stable=0, emit release
```

Điều quan trọng là settle trước apply current event. Nếu prior candidate đủ window ngay tại thời điểm edge tiếp theo, policy chọn accept boundary >=W. Nếu apply edge trước rồi settle, candidate cũ mất và press/release hợp lệ có thể bị bỏ lỡ. Đây là một ordering bug có thể kiểm bằng exact boundary fixture.

## 8. Vì sao dùng monotonic nanoseconds và integer?

Time interval phải dùng cùng clock domain. T18 trace dùng GPIO MONOTONIC và end lấy CLOCK_MONOTONIC. Window 20,000,000ns. Tính now-since >= W sau khi validate nondecreasing timestamps, tránh unsigned underflow. Deadline since+W chỉ được tính khi now-since>=W, do now<=UINT64_MAX, phép cộng không overflow trong đường này. Production timer deadline tính trước có thể cần checked addition hoặc saturate. Không dùng float milliseconds ở exact boundary; 19.999999ms cần quyết định chuẩn theo ns. Không dùng wall clock date string hay time(NULL) có độ phân giải giây.

Nếu input timestamp giảm từ 100ms xuống 90ms, subtract unsigned có thể wrap thành số rất lớn và commit nhầm. Parser reject time rollback trước settle. Nếu time bằng nhau, có thể có transitions ở cùng timestamp (clock resolution), no duration giữa chúng, state policy vẫn xử lý in sequence order. Không sort theo time hoặc deduplicate bằng time-only vì có thể mất event hợp lệ.

## 9. Window và latency: trade-off định lượng

Window W đặt giới hạn minimum stability duration mỗi transition. Một pulse active dài 19ms với W20 bị filter; pulse 20ms được accept theo rule >=20, có thể output press ở t+20 dù release edge ngay lúc đó rồi release ở t+40. Nếu requirement cho short tap hợp lệ tối thiểu 10ms, W20 sẽ false negative theo requirement; cần đổi W hoặc chọn policy khác. Nếu bounce còn reversal sau 30ms, W20 có thể tạo false press/release. Không chọn W dựa vào một trace đẹp.

Một engineer cần dataset nhiều presses/releases và environment đại diện, quantify bounce durations, noise, valid short taps và latency budget. Tính expected action latency từ last transition + W cộng IRQ/userland processing. Nếu UI yêu cầu cảm giác phản hồi nhanh, giảm window có thể tăng false triggers; có thể dùng hardware/software filter combination. Lab tests W20 chỉ chứng minh selected policy đối với inputs đã định nghĩa, không fit W cho switch thật.

## 10. Integrity: phải biết trace có đủ dữ kiện

Chương trình offline nhận CSV T18. First seq=1; mỗi next seq=previous+1; timestamp >=previous; level 0/1 alternating từ baseline0; một end,t_ns bắt buộc, end >=last edge; không data sau end. Nó không chấp nhận header hoặc comments để grammar đơn giản. Reject embedded NUL, negative numeric, malformed chars, missing end. Trace có gap dù final state vẫn đúng có thể chứa nhiều press/release bị mất. Ta không đoán lịch sử. Đây là distinction between input validation và debounce policy. Debounce không được dùng để che lost events.

```flow
CSV line | Parse strict unsigned decimal và delimiter
Seq/time/level | Kiểm continuity, monotonic và alternation
FSM | settle candidate trước event tiếp theo
Pending output | Lưu tạm press/release, chưa publish
End hợp lệ | Settle tail, xác nhận input đã đọc hết
Publish | Chỉ emit stdout đã validate; lỗi thì discard
```

Lab sử dụng tmpfile để giữ output trước khi toàn trace hợp lệ, tránh một prefix hợp lệ bị đọc như kết quả hoàn chỉnh sau error. Với large files cần quota/disk/memory limits; bài educational offline không phải untrusted network service. Khi I/O stdout fail, caller vẫn kiểm exit code. Không hứa rollback output khi destination đã nhận một phần và sau đó bị lỗi ghi; chỉ atomic validation trước phase publish.

## 11. Thiếu end marker: tại sao không settle vô điều kiện?

Giả sử cuối trace rising tại 200ms và file kết thúc ngay. Ta chưa biết line giữ active 1ms hay 1s sau đó. Nếu cứ giả im lặng vô hạn rồi commit, tạo evidence không có quan sát. end,230000000 nói capture được quan sát tới 230ms với no subsequent event; nếu integrity valid, đủ W để commit. end ở 210ms không đủ W. Trong live stream, timeout tương tự cung cấp mốc nếu đã kiểm queue và không event sớm hơn deadline. End là mốc observation, không phải artificial falling. Nếu capture bị kill, không có end và phải reject.

## 12. False positive / false negative và oracle

Ground truth ở fixture do ta thiết kế: một cluster press bounce và release bounce thuộc một lần nhấn. Expected exactly 100 presses/releases tại predetermined deadlines. False positive là output action không thuộc một thao tác hợp lệ theo requirement/ground truth. False negative là thao tác hợp lệ không được nhận. Test synthetic fixture có ground truth explicit; với actual hardware ground truth cần phương pháp đo hoặc external label đáng tin (instrumented stimulus, observer, scope), không chỉ lấy filtered output làm truth. Một metric như accuracy = count đúng / total không đủ nếu timing hoặc extra press; phải kiểm order, counts, latency và matched actions. Test script của bài so exact output lines, không chỉ total.

## 13. Tính tay: một loạt boundary cases

| Input (ms, logical) | end | Output expected |
|---|---:|---|
| 0:1, 19:0 | 50 | Không action |
| 0:1, 20:0 | 40 | press20, release40 |
| 0:1 | 19 | Không action |
| 0:1 | 20 | press20 |
| 0:1, 3:0, 7:1 | 30 | press27 |
| 0:1, 20:0, 40:1, 60:0 | 80 | press20/release40/press60/release80 |

Trong case active19ms, settle at falling19 thấy duration<20 nên không commit, candidate inactive=stable. End50 không emit release vì stable chưa từng active. Case exact20 apply settle trước falling nên press20; falling set candidate0, end40 commits release. Đây là rule có chủ đích; nếu requirement muốn strict >W thì thay cả code, docs và test. Không thay boundary chỉ để một trace đẹp.

## 14. Từ offline algorithm đến realtime loop

Online client cần tích hợp GPIO request fd với timerfd hoặc poll timeout tính đến monotonic deadline, nhưng tránh race timeout với pending edge. Pseudocode: đọc queued events theo order, settle previous candidate trước mỗi event; nếu còn pending candidate, arm absolute monotonic deadline; wait trên GPIO fd và timer; khi timer ready, drain event có timestamp <=deadline trước khi commit để tránh miss reversal đã queued; khi event queue loss, invalidate epoch. Cần định nghĩa process scheduling latency và timestamp accuracy. Không giả timer firing exact deadline; action có thể trễ, log deadline và actual action separately. Signal shutdown giải phóng request, timer và buffers; không pin GPIO mãi.

```c
/* Pseudocode, không phải client live hoàn chỉnh. */
while (running) {
    /* wait on GPIO request and next candidate deadline */
    /* drain queued events in sequence; validate every event */
    /* settle previous candidate with event timestamp */
    /* update candidate and set absolute deadline */
    /* on timer, account for queued events before committing */
}
```

Lab cung cấp actual T18 capture client hữu hạn và offline FSM, không triển khai daemon realtime production. Cách này isolate capture integrity vs filter policy. Đối với GPIO button thật, Linux gpio-keys driver cung cấp input events và binding debounce-interval; controller có hardware debounce hay driver fallback tùy implementation/config. Dùng evdev/input subsystem khi chức năng là nút nhấn, không duplicate driver nếu không có lý do.

## 15. Mã FSM offline đầy đủ

```c
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define WINDOW UINT64_C(20000000)
struct state {
    uint64_t last_seq, last_time, since;
    unsigned stable, candidate;
    unsigned presses, releases;
    bool ended;
};
static bool number(char **p, uint64_t *out, char delimiter)
{
    if (**p < '0' || **p > '9') return false;
    errno=0;
    char *end;
    uintmax_t v=strtoumax(*p,&end,10);
    if (errno || v>UINT64_MAX || *end!=delimiter) return false;
    *out=(uint64_t)v;
    *p=delimiter ? end+1 : end;
    return true;
}
static void settle(struct state *s, uint64_t now, FILE *out)
{
    if (s->candidate!=s->stable && now-s->since>=WINDOW) {
        s->stable=s->candidate;
        fprintf(out,"%s,%" PRIu64 "\n",s->stable?"press":"release",s->since+WINDOW);
        if (s->stable) ++s->presses; else ++s->releases;
    }
}
static bool feed(struct state *s,char *line,FILE *out)
{
    uint64_t seq,t,level;
    if (s->ended) return false;
    if (!strncmp(line,"end,",4)) {
        line+=4;
        if (!number(&line,&t,0) || t<s->last_time) return false;
        settle(s,t,out);
        s->ended=true;
        return true;
    }
    if (!number(&line,&seq,',') || !number(&line,&t,',') ||
        !number(&line,&level,0) || level>1 ||
        s->last_seq==UINT64_MAX || seq!=s->last_seq+1 ||
        t<s->last_time || level==s->candidate) return false;
    settle(s,t,out);
    s->last_seq=seq; s->last_time=t; s->since=t;
    s->candidate=(unsigned)level;
    return true;
}
int main(void)
{
    struct state s={0};
    char *line=NULL;
    size_t cap=0;
    ssize_t n;
    FILE *pending=tmpfile();
    if (!pending) { perror("tmpfile"); return 2; }
    unsigned long row=0;
    while ((n=getline(&line,&cap,stdin))>=0) {
        ++row;
        if (n && line[n-1]=='\n') line[--n]=0;
        if (memchr(line,0,(size_t)n) || !feed(&s,line,pending)) {
            fprintf(stderr,"invalid trace at row %lu\n",row);
            free(line); fclose(pending); return 1;
        }
    }
    free(line);
    if (ferror(stdin) || !s.ended || ferror(pending) || fflush(pending) ||
        fseek(pending,0,SEEK_SET)) {
        fputs("incomplete trace or I/O error\n",stderr);
        fclose(pending); return 1;
    }
    int c;
    while ((c=fgetc(pending))!=EOF)
        if (putchar(c)==EOF) { fclose(pending); return 2; }
    if (ferror(pending) || fclose(pending) || fflush(stdout)) return 2;
    fprintf(stderr,"press=%u release=%u\n",s.presses,s.releases);
}
```

Giải thích chi tiết: number yêu cầu first char digit, strtoumax base10, errno và exact delimiter; không parse sign. getline tạo line có length; remove newline optional cuối, memchr trong n bytes bắt embedded NUL không nhầm terminator. feed kiểm ended trước; end row validate time, settle rồi flag; event row validate seq/level/time/alternation trước settle. State structure zero-init chính là baseline inactive; last_seq=0. settle chỉ emit nếu candidate!=stable và duration đạt W; không emit lặp khi no event. Pending output uses tmpfile; after complete trace, fseek về đầu, copy stdout. stderr summary press/release. Return1 invalid trace, return2 output/setup error, return0 success. Counter unsigned đủ cho lab nhưng production cần sizing/overflow policy; không dùng file vô hạn.

## 16. Test fixtures: 100 cụm bounce và failure cases

```python
import subprocess
MS = 1_000_000
def trace(events, end):
    return ''.join(f'{i},{t*MS},{v}\n' for i,(t,v) in enumerate(events,1)) + f'end,{end*MS}\n'
def run(data):
    return subprocess.run(['./debounce'], input=data, text=True, capture_output=True, timeout=5)
edges=[]; expected=[]
for i in range(100):
    t=100+i*150
    edges.extend([(t,1),(t+3,0),(t+7,1),(t+60,0),(t+64,1),(t+68,0)])
    expected += [f'press,{(t+27)*MS}', f'release,{(t+88)*MS}']
r=run(trace(edges,15100))
assert r.returncode==0 and r.stdout.splitlines()==expected and r.stderr.strip()=='press=100 release=100'
r=run(trace([(0,1),(19,0)],50))
assert r.returncode==0 and not r.stdout
r=run(trace([(0,1),(20,0),(40,1),(60,0)],80))
assert r.returncode==0 and r.stdout.splitlines()==[f'{s},{t*MS}' for s,t in [('press',20),('release',40),('press',60),('release',80)]]
for bad in ['1,0,1\n3,30000000,0\nend,60000000\n','1,10,1\n2,9,0\nend,20\n',
            '1,0,1\n', 'end,0\n1,1,1\n', '1,0,0\nend,0\n','1,0,1\x00x\nend,0\n']:
    r=run(bad)
    assert r.returncode==1 and not r.stdout
print('PASS: 100 bounce clusters, exact boundary, short pulse, six invalid traces')
```

Mỗi cluster i có start 100 + i*150ms, bounce nhấn offsets0,3,7; bounce thả offsets60,64,68. Oracle press at start+27, release start+88. 600 raw edges, nhưng 200 filtered actions. End15100ms sau last release đủ W. Test short pulse19, exact boundary hai taps (20ms mỗi active và inactive). Six invalid traces có gap, rollback, missing end, data after end, wrong initial level, embedded NUL. Assertion exit1 and empty stdout với invalid trace. Một gap xảy ra sau valid press prefix vẫn không được publish nhờ pending file. Tách code tạo fixture và oracle để không copy chính FSM logic vào expected.

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
debounce: debounce.c
	$(CC) $(CFLAGS) $< -o $@
check: debounce
	python3 test_debounce.py
clean:
	rm -f debounce
```

## 17. Lab 1: chạy model 100 clusters

```bash
cd labs/t20
make check
```
Expected test message PASS 100 bounce clusters, exact boundary, short pulse, six invalid traces. Chỉ host userspace. Tự viết timeline cluster đầu rồi đối chiếu expected. Trong bản sao đổi W thành 10ms, fixture deadlines đổi; tests phải fail vì contract cũ. Không cập nhật expected nếu chưa định nghĩa requirement mới. Thử thêm test input rising at0, end19 vs end20, dự đoán empty/press. Review một invalid trace gap sau candidate đủ W, đảm bảo stdout empty do reject toàn input, không được dùng prefix.

## 18. Lab 2: chạy trace riêng và debug timestamp

```bash
printf '1,100000000,1\n2,103000000,0\n3,107000000,1\n4,160000000,0\n5,164000000,1\n6,168000000,0\nend,200000000\n' >one.csv
./debounce <one.csv
printf '1,100000000,1\n3,160000000,0\nend,200000000\n' >gap.csv
./debounce <gap.csv
```
Expected first stdout press,127000000 và release,188000000; stderr press=1 release=1. Second invalid row2 rc1, stdout empty. Đây là synthetic input từ bài, không phải oscilloscope. Nếu human time và ns nhầm, tính 1ms=1e6ns; compare t difference. Test thêm t rollback, negative numeric, repeated level. Lưu expected vs actual trong journal.

## 19. Lab 3: pipeline gpio-sim T18 → debounce

Trong VM tạo a và capture 20 slow edges theo T18 (không cần module threshold T19). Dùng script pull changes sau READY, giữ quiet tail. Sau capture exit0, copy trace sang t20 trong guest hoặc host phù hợp, lưu metadata. Không chạy parser trên incomplete file.
```bash
cd labs/t20
make check
./debounce <../t18/trace.csv >filtered.csv
wc -l filtered.csv
head filtered.csv
```
Expected 10 presses,10 releases (20 actions) nếu actual trace đủ 20 alternating edges và intervals >=20ms, end quiet tail. Không báo pass nếu actual interval ngắn hoặc gap; dùng model để hiểu. Trace active-low T18 cũng có cùng logical policy (không đổi sign). Dọn gpio-sim sau request close. Nếu chỉ có host, dùng one.csv/test fixtures làm evidence và đánh guest pending. Nếu đo hardware, lập separate report với board model/revision, schematic, tool, timestamp domain, stimulus ground truth và safety review.

## 20. Debugging scenario: counter tăng nhiều lần mỗi lần nhấn

Quan sát giả định 2 rising trong cluster 100,103,107 transitions và một release. Hypothesis bounce hoặc noise; kiểm raw trace đủ integrity rồi vẽ timeline, không tăng sleep tùy ý. Nếu sequence liên tục, level alternating và ngắn, apply stability window; so raw count với filtered count và ground-truth presses. Nếu gap, timeline không đáng tin, fix capture pipeline trước filter. Nếu input stable 0/1 nhưng action tăng nhiều lần, bug có thể ở app duplicate dispatch, không ở GPIO. Test action idempotency hoặc log action stage. Nếu counter thiếu tap ngắn, test exact boundary và requirement W; không coi mọi thiếu press là bug driver.

## 21. Debugging scenario: nhấn giữ lâu không có action cho tới lúc thả

Một FSM lỗi chỉ gọi settle khi có event tiếp theo. Nếu active giữ 5s, press chỉ được emit khi release tới, timestamp có thể đúng deadline nhưng action actual trễ. Offline parser dùng end/event để tính logical deadline vì xử lý retrospective; live design phải timeout/timer. Vẽ timeline last rising t, deadline t+W, no more edges; timer wake at/after deadline; validate no queued reversal; emit action. Nếu process suspended, policy cần epoch/wakeup handling. Test live loop với controlled no-edge input, đo actual latency, không chỉ check timestamp output. Tránh busy spin hoặc sleep blocking reader khiến queue overflow. T18 wait per edge là capture lab, không trực tiếp live debounce daemon.

## 22. Independent challenge: thiết kế policy cho hai loại nút

Giả định UI button cần detect valid taps >=15ms, bounce clusters tới 8ms; safety config button cần ổn định 50ms. Chọn W khác cho từng requirement, phân tích false positive/negative, tạo 10 fixtures gồm boundary, two quick taps, long hold, incomplete/gap. Không thay hardware; viết model accepts W parameter và validation bounded (nonzero, units). Nêu khi thay W trong khi candidate pending sẽ làm gì: giữ W cũ đến commit, reset candidate hoặc reject config lúc active; define behavior rõ. Đề xuất online architecture poll + timerfd, event integrity and shutdown, nhưng chưa cần nạp kernel. Ghi test results thật.

## 23. So sánh P3 với driver production

Nếu button tạo input KEY events, Linux gpio-keys có thể xử lý debounce và reporting qua input subsystem; userspace đọc /dev/input/event* bằng appropriate API và permissions. Nó có policy wakeup, IRQ, device lifecycle, binding. Không dùng raw GPIO request lên line đang được gpio-keys sở hữu. Nếu requirement waveform logic phức tạp hoặc counters hard realtime, cần hardware timer/capture peripheral hay kernel/MCU. Software debounce không thay external filtering khi noise vượt analog requirements. P3 minh họa cách thiết kế thuật toán, test offline, giữ evidence, không cạnh tranh upstream subsystem.

## 24. Engineering Mindset – Tư duy kỹ sư

Independent: trước chạy fixture, tính deadline và output counts bằng giấy. Guided: xem stable khác candidate khi nào, settle trước edge, end marker. AI-Assisted: yêu cầu AI review code debounce, đặc biệt lỗi unsigned rollback, bỏ seq gap, use time(NULL), sleep fixed window, double invert active-low, no timer for hold. Đòi counterexample với timestamps và proof invariant. Review output code bằng exact boundary test và lost event test. Nếu AI tuyên bố W20ms universal, yêu cầu evidence từ datasheet/measurement và latency requirement. Senior engineer cân nhắc electrical design, subsystem lựa chọn, timeout, event loss, tests and observability.

## 25. Interview, checklist và tự đánh giá

Tập giải thích bounce/noise, physical vs logical edge, stable/candidate FSM, exact >=W, monotonic time, gap, end marker, false positive/negative, live timer. Làm quiz, flashcard, journal. Nộp report gồm fixture generation, expected/actual, pass/fail, environment, pending verification. Không tick board validation nếu chưa có board. P3 được đánh giá ở host và guest độc lập; hardware verification là bước riêng.

## 26. Tổng kết và bước tiếp theo

Bạn đã đi từ character driver P2 sang GPIO mapping, event capture, sysfs attribute và debounce. Các interface kernel có lifetime và contract, nhưng algorithm correctness còn phụ thuộc integrity input, timestamps và thiết kế phần cứng. Đọc official GPIO UAPI, libgpiod và gpio-keys docs/bindings. T21 tiếp tục pinctrl: mapping pad/mux/bias theo board, mở rộng mối liên hệ GPIO với phần cứng. Đừng quên dùng test reproducible và review assumption trước khi cắm board.

### Phụ lục: chứng minh invariant của FSM bằng induction

Giả sử đã xử lý k events hợp lệ, stable là output cuối cùng (hoặc 0 nếu chưa emit), candidate là level của event cuối, since là time của event đó. Mọi press/release đã emit xen kẽ vì stable chỉ đổi khi candidate khác stable; commit press đổi stable từ 0 thành1, commit release đổi ngược. Tại k+1, timestamp được validate không giảm; level phải khác candidate. Nếu trước event mới candidate khác stable và duration đủ W, settle commit đúng một transition tại since+W. Không có cạnh giữa since và event mới theo assumption trace integrity, nên candidate đã giữ đủ W. Nếu duration chưa đủ, không có bằng chứng stable đổi và settle không emit. Sau đó candidate được gán level mới, since=t. Invariant tiếp tục đúng. End xử lý tương tự nhưng không đổi candidate, do không còn edge tới end theo contract. Nếu input loss hoặc wrong baseline, bước "không có cạnh giữa hai events" không còn hợp lệ; reject là cần thiết cho proof. Đây là cách reasoning từ dữ kiện chứ không phải chỉ test một waveform đẹp.

Một điểm quan trọng: rule stable>=W không đảm bảo candidate thật được duy trì vật lý nếu controller bỏ lỡ pulse cực ngắn trước khi tạo event. Proof chỉ trong abstract model "trace đầy đủ theo event domain", không trong analog domain. Thêm KASAN, ASan hoặc chạy 10000 fixture không làm assumption đó tự đúng. Nếu ứng dụng cần guaranteed physical detection, cần đặc tả hardware input filter/sampling, pulse width, measurement và safety constraints. Senior engineer luôn phân biệt layer áp dụng của proof.

### Bài tập xác định độ trễ và nguồn lỗi

Cho raw rise t=100ms, bounce fall103ms, rise107ms. Deadline logical127. Kernel event source có timestamp uncertainty chưa đo, application poll wake tại135ms, callback thực tế phát action136ms. Trong model action timestamp=127; observed schedule delay so với deadline9ms. Nếu user yêu cầu action trong 25ms tính từ first rise, actual latency36ms và requirement fail mặc dù filter logic pass. Nếu tính từ last stable rise, latency29ms. Cần xác định reference point trong product spec. Không sửa timestamp từ127 thành136 để làm đẹp metrics, lưu cả two fields: logical deadline và observed action time. Không dùng wall clock cho delta. Đối với pipeline offline, output timestamp là retrospective, hoàn toàn không thể đo live latency.

### Khi window thay đổi lúc đang có candidate

Nếu user đổi W từ20ms sang10ms tại t=15ms sau candidate rise0, có nhiều semantics: apply mới ngay, nghĩa candidate đã ổn đủ 10ms nhưng action chỉ phát lúc config update (deadline quá khứ); giữ W của candidate hiện tại rồi apply lần transition kế tiếp; reset since tại thời điểm update, mất historical dwell; hoặc reject change khi pending. Không chọn đại. Trong bài W compile-time constant, tránh ambiguity. Nếu expose config qua T19 sysfs, phải document units/range/synchronization. Mutex bảo vệ W và state nhưng không tự giải quyết semantics. Trong stream có async configuration events, ghi config version/time trong trace để replay đúng. Nếu config có cả press_window và release_window, consider atomic pair update, test separate boundarys. Vì mechanical bounce press và release có thể khác, asymmetric windows đôi khi hữu ích nhưng cần evidence.

### Case table: thiết kế test thêm

| Fixture | Mục tiêu | Expected theo W20 |
|---|---|---|
| end,0 | Baseline đã biết, không edge | Empty output |
| 1:rise0, end19 | Pending chưa đủ dwell | Empty output |
| rise0, fall0, end100 | Hai cạnh cùng timestamp | Empty output |
| rise0, fall20, end39 | Exact press, release pending | Chỉ press20 |
| rise0, fall20, end40 | Exact cả hai | press20, release40 |
| rise0, fall20, seq gap | Invalid dù prefix có press | rc1, empty stdout |
| Rise đúng, end trước edge | Rollback tail | Reject |

Viết fixture với seq liên tục và integer ns. Với "rise0, fall0" timestamp equality hợp lệ theo policy, no duration. Với end39, không assume release committed dù đã có falling edge; đầu ra stable vẫn1, vì chỉ quan sát 19ms sau falling. Chọn thêm trace có 4 edges cùng timestamp để thấy state toggles nhưng no action. Khi end không phải press/release, parser chỉ settle nếu đủ time, không auto reset stable inactive. Output cuối có thể là press mà chưa release nếu capture kết thúc khi nút đang held. Không buộc press count==release count cho mọi trace; invariant đúng là chênh nhau 0 hoặc 1 khi baseline inactive. Fixture 100 complete clusters cố ý có count bằng nhau.

### Review hệ thống thực tế: không đánh đồng raw event và thao tác

Một thiết bị industrial gửi command qua network sau press. Bounce filter chỉ là một tầng. Network retry có thể duplicate command dù FSM emit một lần; app cần idempotency hoặc sequence/ack contract riêng. Nếu hardware event bị drop, app có thể không được phép gửi lệnh based on unknown state; choice fail-safe do requirement. Nếu process crash rồi restart lúc nút active, baseline inactive giả sẽ tạo wrong event; phải document startup resync và decide liệu held button lúc boot có được tính là press. Nếu suspend/resume, monotonic clock domain, hardware wake events và queued edges có thể có gap; cần epoch và recovery. Đây là các yêu cầu không có trong offline fixture và cần test riêng.

Khi giao P3, hãy trình bày ba artifact: source và host tests, trace raw có provenance nếu guest chạy, report phân tích hardware nếu có board. Đối chiếu từng claim với artifact. Nếu chỉ host tests, bạn vẫn đã học algorithm, test design, parser và state machine; không cần bịa evidence để checklist trông hoàn chỉnh. Tiến tới board sau khi thiết kế pin và circuit được kiểm chứng.
