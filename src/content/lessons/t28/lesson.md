## 1. DTS đúng chưa đủ để thiết bị hoạt động sau wakeup

Bài T27 dạy bản đồ tĩnh từ net đến pad, mux và peripheral. Nhưng Linux có vòng đời. Khi probe, runtime idle, suspend, resume hoặc driver unbind, cùng device có thể dùng nhiều cấu hình pin. Giả sử UART hoạt động lúc boot nhưng sau resume, TX gửi thành công còn RX mất. Live tree vẫn mô tả đúng default và sleep. Vấn đề có thể là state chưa được chọn hoặc thời điểm chuyển không đúng. DTS là mô tả yêu cầu, không phải nhật ký lệnh đã thực thi. Nếu driver không chọn sleep, chỉ thêm node không chứng minh current giảm. Nếu driver mở traffic trước khi chọn lại default, mất dữ liệu ngay cả khi state sau đó đẹp.

Tuần này học lifecycle và chuyển state có lỗi. Lab dùng model C hai pads, synthetic snapshots Python. Không yêu cầu board, không đổi pinmux console, boot flash, nguồn hoặc bus đang hoạt động. Mô hình là specification có test, không mô phỏng từng callback kernel. T26/T27 cung cấp owner mapping và state definitions; T28 hỏi ai chọn route, lúc nào, có bằng chứng gì, rollback ra sao. Phần kiến thức này là nền tảng cho PWM, bus I²C/SPI và bring-up sản phẩm.

## 2. Named state và setting list

### State không phải một register

Pinctrl consumer handle liên kết struct device với tập state parse từ mappings. State name là string do binding/driver quy định. Mỗi state có thể chứa nhiều settings: mux function/group và pin configs pin/group, có thể thuộc nhiều controller. Handle không phải địa chỉ MMIO, state pointer không có silicon number. Driver không tự tính register từ pointer. State sleep của device A khác device B. Một UART default có thể gồm TX/RX controller A và flow control controller B. Một lần select không đồng nghĩa tất cả pads đổi cùng clock edge.

```flow
DT live node | pinctrl-names và pinctrl-N mô tả yêu cầu
Device handle | Resolve và giữ các states
State | Một hoặc nhiều mux/conf settings
Core commit | Quản lý ownership và gọi provider
Hardware | Áp cấu hình, có thể lỗi giữa chừng
Observation | Log, debugfs, physical signal
```

Khi cần glitch-free across pins, kiểm hardware support, external gate và safe sequence. State selection có thể gọi provider cần sleep; không tùy tiện trong hard IRQ. Hãy tách wanted state, recorded state và effective hardware state. Ba khái niệm này có thể khớp trong happy path, nhưng diverge khi lỗi apply, suspend hoặc clock/power loss.

## 3. Device core tự chọn state lúc bind

Linux v6.12 drivers/base/pinctrl.c hàm pinctrl_bind_pins được device core gọi trước driver probe. Bỏ qua reused OF node, cấp dev_pin_info, devm_pinctrl_get, lookup default. Không default thì cleanup, nhiều thiết bị hợp lệ khi không có pinctrl. Có init thì chọn init, nếu không chọn default. CONFIG_PM lookup sleep/idle optional. Sau probe thành công, pinctrl_init_done trong core.c chỉ chuyển init sang default nếu handle vẫn ở init và default tồn tại. Nếu driver đã chọn state khác, không tự overwrite. Return code đáng đọc: bind_pins trả defer/EINVAL, nhiều lỗi khác như ENOENT được coi không có state sau cleanup. Không nói mọi lỗi pinctrl chặn probe; kiểm exact caller.

```flow
Device match | Bus/core chuẩn bị bind
pinctrl_bind_pins | Get handle, default và init
Select initial | init nếu có, default nếu không
Driver probe | Request resource, initialize peripheral
pinctrl_init_done | Nếu còn init, chọn default
Runtime | Driver hoặc PM chọn các state cần thiết
```

Một init giữ pin safe khi peripheral chưa power; default nối bus khi ready. Probe không nên giả định default luôn selected. Nếu cần active route trước giao dịch trong probe, thiết kế explicit selection theo requirement. Source pinned 6.12, BSP vendor có thể khác. Chú ý log failed default activation; device bound alone không là bằng chứng successful electrical routing.

## 4. API lookup và lifetime của handle

devm_pinctrl_get(dev) trả pointer hoặc ERR_PTR; pinctrl_lookup_state(handle, name) trả state pointer hoặc ERR_PTR; pinctrl_select_state trả errno. Dùng IS_ERR, PTR_ERR, không dùng NULL check thay thế. Managed get giải phóng handle qua devres, state pointer thuộc handle, không giữ sau put. Optional state cần policy: missing có được bỏ? defer phải truyền? invalid cần fail? Không coi devm tự quiesce DMA hoặc bảo đảm safe physical. Devm chỉ quản resource. Đọc include/linux/pinctrl/consumer.h và docs pin control.

```c
/* Fragment inside a real driver's sleepable probe path, not a module. */
struct pinctrl *pins = devm_pinctrl_get(dev);
struct pinctrl_state *active;
int ret;
if (IS_ERR(pins))
    return dev_err_probe(dev, PTR_ERR(pins), "pinctrl unavailable\n");
active = pinctrl_lookup_state(pins, "active");
if (IS_ERR(active))
    return dev_err_probe(dev, PTR_ERR(active), "no active state\n");
ret = pinctrl_select_state(pins, active);
if (ret)
    return dev_err_probe(dev, ret, "cannot select active\n");
```

Active là tên giả định theo binding, không auto standard. Nếu lỗi, dừng trước start traffic. Nếu core default đã đủ thì không thêm truy cập dư thừa. Không dùng pointer sau device teardown. Nếu nhiều thread chuyển state, serialize với I/O. Kiểm provider context; dùng sleepable paths. Nếu optional, missing state không có nghĩa có thể ignore mọi errno.

## 5. Default, init, idle, sleep và custom states

Naming conventions default normal, init before probe, idle runtime low-power, sleep system sleep. Ý nghĩa thật tùy consumer/provider/hardware. Có driver chỉ default, không cần manual get. Custom states recovery, alt-function theo binding và explicit select. Idle và sleep không luôn giống nhau. Runtime PM của một device không nghĩa cả system sleep, wake source và parent bus có requirements. Names có scope per device.

| State | Caller có thể chọn | Thiết kế |
|---|---|---|
| init | Device core trước probe | Safe route |
| default | Device core/driver | Hoạt động |
| idle | PM path nếu dùng | Latency phù hợp |
| sleep | PM path nếu dùng | Wake/safety |
| recovery | Driver policy | Quiesce trước |

Missing optional PM helper có thể no-op, return 0. Vì vậy log select sleep returned 0 không chứng minh state tồn tại hoặc pad đổi. Kiểm definition và pointer semantics; nếu sleep bắt buộc, fail config theo contract từ đầu. Không dùng tên thay electrical requirements. Init safe cho consumer A có thể unsafe nếu rail B off. Ví dụ UART RX wake cần input enable/pull; sleep disable all input là sai. Datasheet retention và board topology quyết định state đúng.

## 6. PM sequence: quiesce, switch, power, resume

Khi suspend, ngừng tạo I/O mới, drain/cancel work, IRQ, DMA theo driver, idle peripheral, chọn safe pins rồi power sequence theo dependency. Không có thứ tự universal: controller pinctrl có thể cần clock để apply, RX wake cần giữ path. Runtime PM và system suspend có call graph khác. Helpers pinctrl_pm_select_sleep_state, pinctrl_pm_select_default_state, pinctrl_pm_select_idle_state hoạt động qua dev->pins; missing optional no-op. Không tự được gọi cho mọi device chỉ vì DTS có sleep. Đọc driver pm ops, bus wrappers, actual caller.

```flow
Stop producers | Block new transfers
Drain | Kết thúc hoặc abort pending I/O
Safe state | Chọn idle/sleep đúng policy
Power | Clock/rail theo dependency
Resume | Restore resources và active state
Resume traffic | Chỉ sau verify và state ổn định
```

Ví dụ UART TX chuyển mux trước drain làm mất nửa frame; pinctrl provider clock off trước config có thể fail; RX input disable mất wake. Phân tích requirement trước khi thao tác. Ghi sequence deterministic và điều kiện quiesce. Một failure suspend phải kiểm system đã rollback chưa; không continue như success. Nếu callback sleepable, không giữ spinlock; tránh deadlock lock inversion với runtime PM callback. Với board mất power domain, provider cần restore register state, không chỉ giữ pointer.

## 7. Ownership: mux, GPIO và hog

Pinctrl hog là cấu hình provider/device tự áp khi register, thường dành pin cố định. GPIO hog là firmware request GPIO line sớm với direction/value, khác gpiolib. Pinctrl core giữ mux owner/usecount, strict policy khi cạnh tranh GPIO. Group có nhiều pins, overlap A P0/P1 và B P1/P2. Nếu không cho share và owner khác, request fail, unwind. Một hog có thể εμ hiện owner provider, không phải user process. Không unbind random để “giải phóng”.

| Evidence | Kết luận được | Không đủ |
|---|---|---|
| gpioinfo USED | GPIO line có owner | Mux thực |
| pinmux-pins | Owner record | Điện áp |
| DT hog | Intent mô tả | Runtime success |
| Driver symlink | Bound | Tín hiệu hoạt động |

Nếu label text giống không suy cùng resource; map device path/provider. Debugfs absent/unused không đủ để claim free. Provider non-strict có thể GPIO observe/peripheral routing phối hợp nhưng không tự do hai output drive. Lab model owner HOG/BUS reject; không phải exact kernel. Nếu firmware hog conflict một driver, review board policy trước. Tháo hog khỏi DTS có thể ảnh hưởng boot strap, power enable; không thử board đang chạy.

## 8. Chuyển state trong source v6.12

pinctrl_select_state trả 0 nếu p->state == target, nếu khác gọi pinctrl_commit_state. Đọc code: old_state, for old mux settings pinmux_disable_setting để xóa software ownership records, p->state=NULL. Áp toàn mux mới rồi pinconf. Khi lỗi, unapply các mux settings áp mới và cố khôi phục old state qua commit. Một số conf đã áp có thể không restore nếu old state không mô tả. Provider disable-setting không nhất thiết route pad về neutral. Không đảm bảo atomic hardware rollback, không guarantee glitch-free.

```flow
Old state | Giữ pointer settings
Drop old mux claims | Cập nhật owner software
Apply new mux | Request group, set_mux
Apply pinconf | Cấu hình điện
Success | Publish selected state
Failure | Unwind, thử restore old; verify
```

Nhiều providers, thứ tự mux trước conf tạo intermediate state. Nếu safety require, gate/quiesce output phù hợp. Ghi errno, actual state và outcome recovery; pointer khác electrical. Source internal không stable ABI; đọc đúng version. Nếu select same pointer success sau power loss, state cache không proof retention. Provider PM restore phải đúng thiết kế. Không gọi twice như cách chữa chung.

## 9. Conflict và partial failure ở setting thứ hai

UART default cần TX/RX. TX apply thành công, RX gặp hog. Code naive return lỗi nhưng TX đã đổi. Real kernel pinmux_enable_setting unwind pin requests trong từng group, commit_state cố restore between settings. Nhưng pinconf bit đã đổi, provider fail restore hoặc old state missing, không khẳng định tất cả field cũ. Design robust biểu diễn UNKNOWN nếu chưa chứng minh recovery, không resume traffic chỉ vì attempted restore. Model preflight all owners mạnh hơn core thực, minh họa policy.

```formula
Pad cần claim :: N = 2 :: TX và RX
Một pad hog :: valid_count = 1 :: Không đủ toàn group
Điều kiện apply :: valid_count = N :: Preflight model
```

Test chỉ success default→sleep không đủ. Inject fail at second, assert first restored hoặc UNKNOWN. Test preflight conflict no mutation, then reacquire after repair. Mô hình local copy rollback dễ, hardware restore khó. Real provider may restore bits in order, transient externally visible. Khi review kernel patch, hỏi cleanup own resources, whether old mux owner reused, errors propagated and safe degraded path.

## 10. State machine cho bus giả định

INIT: mux GPIO, pull-up both; DEFAULT: UART TX none, RX up; SLEEP: GPIO up both. Không mô phỏng direction register, nên input state là yêu cầu conceptual, không physical claim. Model valid target INIT..SLEEP, UNKNOWN chỉ marker. Must be quiesced. Preflight ownership FREE/BUS. Apply one pad at a time, inject failure. Restore success returns old snapshot; fail restore mark UNKNOWN, pad mixed. State UNKNOWN block traffic đến explicit recovery. In production quiesced là predicate từ synchronization, không random bool.

| Transition | Precondition | Kết quả |
|---|---|---|
| INIT → DEFAULT | Quiesced | UART pair |
| DEFAULT → SLEEP | Drain | GPIO profile |
| SLEEP → DEFAULT | Resources ready | Restore |
| HOG conflict | Other owner | EBUSY unchanged |
| Partial + restore fail | Fault | UNKNOWN |

Provider/board actual safe config khác. Không dùng “GPIO pull-up” cho tất cả devices, kiểm rail and wake. T14 lock và T15 lifetime cần áp dụng. State machine design phải tránh race producer sau quiesce check. Có thể block enqueue, drain queue, serialize PM, verify outcome and unblock. Test with injected failure at first and last, not only nominal.

## 11. Snapshot time và consistency

Đọc debugfs, gpioinfo, live DT, PM log ở thời điểm khác nhau không phải atomic transaction. Lúc đọc mux DEFAULT, lúc đọc bias SLEEP vì runtime autosuspend. Kết luận conflict từ hai thời điểm khác ممکن sai. Tạo capture marker release/device path, timestamp, stage, expected state, observed mux/owner/conf. Thu same-run evidence, record missing field. Nếu permission missing, không chmod production. Timebase realtime có thể nhảy do NTP; monotonic vs boottime khác khi suspend; chọn clock phù hợp, lưu trace clock.

```formula
Trước transition :: t0 < t1 :: Capture state trước mốc
Sau transition :: t2 > t1 :: Capture state sau mốc
Khoảng quan sát :: t2 − t0 :: Không chứng minh mọi instant bên trong
```

Không dùng order print từ threads làm event order nếu logs buffered. T14 dạy sequence counter tại điểm lock. Nếu raw measurements timestamped different clocks, align via marker and uncertainty. Khi không thể snapshot cùng thời điểm, repeat controlled run và label. Trace PM state events có thể cung cấp sequence nhưng provider may not expose tracepoints; đọc config/source. Không invent trace thiếu.

## 12. Live DT và symlink driver

/sys/firmware/devicetree/base phản ánh live OF tree khi export hỗ trợ, properties binary big-endian/NUL strings. pinctrl-names là stringlist. Driver link dưới platform device thể hiện binding; of_node trỏ live node nếu có. Device name có thể chứa address, không hardcode. Đọc compatible,status,pinctrl-names, phandles, provider path đã xác minh. So exact DT artifact release marker T22/25; local build DTB alone không proof.

```bash
uname -r
ls /sys/bus/platform/devices
# Set DEV only after identifying an approved device on a disposable guest.
if test -n "${DEV:-}" && test -d "$DEV"; then
    readlink -f "$DEV/driver" || true
    readlink -f "$DEV/of_node" || true
    if test -r "$DEV/of_node/pinctrl-names"; then
        tr '\000' '\n' < "$DEV/of_node/pinctrl-names"
    fi
fi
```

Read-only, không unbind/mount. Nếu no OF, có thể ACPI/software-node/platform data. Không suy lỗi từ missing path. Đối chiếu property phandle actual, names order; provider state nodes có binding riêng. Nếu actual release mismatch, chưa kiểm runtime mapping; quay stage/release trước. Ghi evidence trong notebook local, không upload confidential device tree.

## 13. Pinctrl debugfs và giới hạn

Linux pin control docs mô tả debug files tùy config. Root có controllers, handles/maps; per controller pins, pingroups, pinmux-functions, pinmux-pins, pinconf-pins/groups, gpio-ranges tùy support. pinmux-pins có mux/GPIO owner và hog info tùy provider; pinconf-pins hiển thị config nếu support. Không public stable ABI. Không viết pinmux-select, force state trong lab. Nếu access unavailable ghi SKIP.

```bash
root=/sys/kernel/debug/pinctrl
if test -d "$root"; then
    ls "$root"
    find "$root" -name pinmux-pins -print
    find "$root" -name pinconf-pins -print
else
    echo 'pinctrl debugfs unavailable; record limitation'
fi
```

Identify provider by DT/device symlink, chỉ đọc verified file. Mux owner record không chứng minh voltage. Pinconf read absent có thể provider không implement read. Giữ before/after cùng stage. Software instrumentation không thay scope. Một driver may be correct logically and physical external buffer fails; separate layers. Không giả định missing info = zero, unknown = free.

## 14. Source walkthrough pinctrl-single

Trong v6.12 pinctrl-single.c, tìm probe, register-width/function-mask, allocate groups/functions từ DT, map setting, set_mux thao tác masked register. Provider specific cells, offsets và semantics. Some variants support pinconf, không tất cả. Core operations khác provider ops. T27 model dùng uint32 RAM field, không phải pcs code. Bounds/cell width/alignment quan trọng; lỗi mapping có thể compile valid mà target wrong.

Lập walkthrough path, symbol, input, output, lifetime, error: DTS parser resolves data → core create settings → state select → mux request group → set_mux → pinconf callbacks → debugfs. Đọc actual compatible and provider match. Nếu đổi vendor BSP, match headers/source commit và config. Khi pinctrl-names đúng mà mux sai, inspect property contents and provider parser. Nếu driver source data table assigns wrong pin, test compiler/schema không catch physical mismatch. Lấy independent schematic/datasheet oracle.

## 15. Protocol runtime an toàn

Define transition API cùng lock với I/O lifecycle. Quiesce, apply, verify, mark current then reopen traffic. No spinlock across sleepable calls. Kiểm lock ordering: pm_runtime_get_sync có thể gọi resume lấy mutex đang held, gây deadlock. Không có universal sequence; dependency graph. On failure keep device stopped, attempt rollback/reinit, propagate errno and telemetry. If restore unknown, need explicit recovery not blindly issue traffic. Driver remove also quiesce before devres.

```flow
Serialize | Lock transition và queue gate
Stop/drain | Không tạo I/O mới
Select | Kiểm errno
Verify | owner/config, evidence phù hợp
Success | Resume traffic
Failure | UNKNOWN/recovery; không mở mù
```

Nếu nhiều client cần state khác, arbitration design. Same pointer short-circuit does not prove current hardware after power loss. Provider retention or restore explicit. Đừng thêm repeated call hoặc delay để mask issue. Test race changes and PM error paths using model and controlled guest. Kết quả model không proof concurrency Linux, nên ghi giới hạn.

## 16. A/B: kiểm default và sleep mismatch

Build A known-good, B sửa một field pinctrl sleep. Same board/release other artifacts, boot marker and before probe/after probe/pre-suspend/post-resume. Nếu A và B đều fail, hypothesis yếu. Nếu B fail after resume, compare mux/bias/owner plus PM trace. Nếu marker sai, điều tra boot first. Lab uses synthetic JSON same release expected t28-fixture-a; simulate one wrong owner/mux and repair. Không chạy fake tree hoặc unsafe writes.

| Run | Biến | Evidence |
|---|---|---|
| A | Contract chuẩn | Default/resume stable |
| B | Một wrong mapping | Snapshot mismatch |
| B repaired | Restore source | Audit pass |

Real test chỉ khi board approved, safe pin, alternative console and recovery. Suspend có thể ảnh hưởng workloads/storage, không chạy trên máy làm việc. Plan ghi board revision, power sequence, timing, scope settings, expected result and abort criteria. Nếu no hardware, chỉ audit artifact and model. Không ghi fake log. Test independent scenario where state correct but wrong release, to prevent accidental pass.

## 17. Lab C hoàn chỉnh: lifecycle và rollback

Code hai pads, owner FREE/HOG/BUS, states INIT/DEFAULT/SLEEP/UNKNOWN. configs per target. select_state validate enum, quiesced, all owners; snapshot old, apply sequential, inject fail. Restore copy succeeds or marks unknown. Test initial→default, busy quiesce gate, fail second restore, sleep→default, HOG, fail rollback, explicit repair. Dự đoán outcome trước chạy.

```c
// SPDX-License-Identifier: MIT
/* Model of ownership, state transitions and fallible rollback only. */
#include <assert.h>
#include <errno.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>

enum owner { FREE, HOG, BUS };
enum state { INIT, DEFAULT, SLEEP, UNKNOWN };
enum fn { GPIO, UART };

struct pad { enum owner owner; enum fn fn; bool pull_up; };
struct device { struct pad pad[2]; enum state state; bool quiesced; };
struct want { enum fn fn; bool pull_up; };

static const struct want configs[][2] = {
    [INIT] = { {GPIO, true}, {GPIO, true} },
    [DEFAULT] = { {UART, false}, {UART, true} },
    [SLEEP] = { {GPIO, true}, {GPIO, true} }
};

/* Policy model: preflight all owners. Real kernel has different commit internals. */
static int select_state(struct device *d, enum state target,
                        int fail_at, bool fail_restore)
{
    struct pad old[2];
    enum state old_state = d->state;
    if (target < INIT || target > SLEEP || !d->quiesced)
        return -EINVAL;
    for (size_t i = 0; i < 2; ++i)
        if (d->pad[i].owner != FREE && d->pad[i].owner != BUS)
            return -EBUSY;

    memcpy(old, d->pad, sizeof old);
    for (size_t i = 0; i < 2; ++i) {
        if ((int)i == fail_at) {
            if (fail_restore) {
                d->state = UNKNOWN;
                return -EIO;
            }
            memcpy(d->pad, old, sizeof old);
            d->state = old_state;
            return -EIO;
        }
        d->pad[i].owner = BUS;
        d->pad[i].fn = configs[target][i].fn;
        d->pad[i].pull_up = configs[target][i].pull_up;
    }
    d->state = target;
    return 0;
}

static void test(void)
{
    struct device d = { .state = UNKNOWN, .quiesced = true };
    assert(select_state(&d, INIT, -1, false) == 0);
    assert(d.state == INIT && d.pad[0].fn == GPIO);
    assert(select_state(&d, DEFAULT, -1, false) == 0);
    assert(d.pad[0].fn == UART && d.pad[1].fn == UART);
    puts("init -> default: two UART pads");

    d.quiesced = false;
    assert(select_state(&d, SLEEP, -1, false) == -EINVAL);
    d.quiesced = true;
    assert(select_state(&d, SLEEP, 1, false) == -EIO);
    assert(d.state == DEFAULT && d.pad[0].fn == UART);
    puts("partial apply failure: model restored old state");

    assert(select_state(&d, SLEEP, -1, false) == 0);
    assert(d.pad[0].fn == GPIO && d.pad[0].pull_up);
    assert(select_state(&d, DEFAULT, -1, false) == 0);
    puts("sleep -> default: restored UART");

    d.pad[1].owner = HOG;
    assert(select_state(&d, SLEEP, -1, false) == -EBUSY);
    assert(d.pad[0].fn == UART && d.state == DEFAULT);
    d.pad[1].owner = BUS;
    assert(select_state(&d, SLEEP, 1, true) == -EIO);
    assert(d.state == UNKNOWN && d.pad[0].fn == GPIO &&
           d.pad[1].fn == UART);
    puts("failed rollback: UNKNOWN, do not resume I/O");

    assert(select_state(&d, DEFAULT, -1, false) == 0);
    assert(d.pad[0].fn == UART && d.pad[1].fn == UART);
    puts("PASS: lifecycle, quiesce, conflict, partial failure and recovery model");
}

int main(void)
{
    test();
    return 0;
}
```

Memcpy đơn giản vì struct value fields, no pointers. Không dùng memcpy kernel state để restore hardware: local representation không ghi registers. Function single-thread, production needs lock. Sleep giữ BUS ownership trong model, real design may transfer; provider policy. No pinctrl calls, no actual bus. Expected pull RX true TX false default; unknown mixed first GPIO second UART. Invariant no traffic while unknown. Tạo copy delete preflight or unknown mark; asserts bắt lỗi. Kiểm tests không bị NDEBUG.

## 18. Walkthrough commands và từng fail case

```bash
cd labs/t28
make check
```

Dự kiến init -> default: two UART pads; partial apply failure restored; sleep -> default; failed rollback UNKNOWN; PASS. Output model deterministic, lưu actual. Before conflict capture old pads, request sleep refuse EBUSY; pad0 and state unchanged. Fail at second index 1, first changed then restore to UART; return EIO despite restored state. Fail_restore true: first GPIO new, second UART old, state UNKNOWN, keep stopped. Recovery select default under known owners restores both. Không return success chỉ vì fallback successful; keep original error record.

Thêm test invalid enum UNKNOWN target và not quiesced. Đổi code bỏ state update sau successful apply, assert expected state fail. Negative test tells why; đừng sửa expected. Hãy giải thích if group count increased to 3, preflight loop and backup sizing; use ARRAY_SIZE or constants to avoid drift. Single-thread fixture không validate races. Nếu thực hành GDB, breakpoint select_state and inspect value memory only. Compiler -Werror + asserts enforce basic contract.

## 19. Snapshot audit Python: expected ≠ observed

Auditor uses independent release identity constant, expected state mapping, pad names TX/RX, mux/bias definition and single owner. fixture() tạo synthetic observations, not hardware record. check compares requested_state recognized, actual live_state, release, exact count/set to catch duplicates, expected mux/bias per pad, owner list. Wrong RX owner extra hog and TX mux wrong gives two errors; repair then wrong live state and release. Không parse native debugfs unstable format. User-provided manual snapshots only structured synthetic schema. Missing fields fail; malformed JSON exception also fail, not success. Avoid company logs.

```python
#!/usr/bin/env python3
"""Audit synthetic snapshots. Not a parser for kernel debugfs text."""
import argparse
import json
from pathlib import Path

EXPECTED = {
    "init": ("gpio", "up"),
    "default": ("uart", "none"),
    "sleep": ("gpio", "up"),
}
PADS = {"TX", "RX"}


def check(snapshot):
    errors = []
    state = snapshot.get("requested_state")
    if state not in EXPECTED:
        return ["unknown state"]
    if snapshot.get("release") != "t28-fixture-a":
        errors.append("wrong release identity")
    if snapshot.get("live_state") != state:
        errors.append("live state differs")
    rows = snapshot.get("pads", [])
    if len(rows) != len(PADS) or {r.get("pad") for r in rows} != PADS:
        errors.append("missing or duplicated pad")
    mux, bias = EXPECTED[state]
    for row in rows:
        expected_bias = "up" if state == "default" and row.get("pad") == "RX" else bias
        if row.get("owners") != ["bus"]:
            errors.append(f"{row.get('pad')}: owner conflict")
        if (row.get("mux"), row.get("bias")) != (mux, expected_bias):
            errors.append(f"{row.get('pad')}: mux/bias mismatch")
    return errors


def fixture(state):
    return {"release": "t28-fixture-a",
            "requested_state": state, "live_state": state,
            "pads": [{"pad": p, "owners": ["bus"],
                      "mux": EXPECTED[state][0],
                      "bias": "up" if state == "default" and p == "RX"
                      else EXPECTED[state][1]}
                     for p in sorted(PADS)]}


def test():
    for state in EXPECTED:
        assert check(fixture(state)) == []
    bad = fixture("default")
    bad["pads"][0]["owners"].append("hog")
    bad["pads"][1]["mux"] = "gpio"
    assert len(check(bad)) == 2
    print("negative:", "; ".join(check(bad)))
    bad["pads"][0]["owners"] = ["bus"]
    bad["pads"][1]["mux"] = "uart"
    assert check(bad) == []
    bad["live_state"] = "sleep"
    assert check(bad) == ["live state differs"]
    bad["release"] = "t28-fixture-b"
    assert len(check(bad)) == 2
    print("PASS: synthetic snapshot identities, owner/mux mismatch and repair")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--test", action="store_true")
    parser.add_argument("--sample", choices=EXPECTED)
    parser.add_argument("--audit", type=Path)
    args = parser.parse_args()
    if args.test:
        test()
    elif args.sample:
        print(json.dumps(fixture(args.sample), indent=2))
    elif args.audit:
        errors = check(json.loads(args.audit.read_text()))
        print("; ".join(errors) if errors else "PASS: synthetic contract")
        raise SystemExit(bool(errors))
    else:
        parser.error("choose --test, --sample or --audit")
```

Đọc --sample default, note RX pull-up and TX none per model. --audit expects own schema. Không gọi system commands. Audit independent reference from requirement, never derive expected from observed. Nếu generation shares same bug as audit expected, add hand-authored negative vector. Một real observation lacking bias should mark unknown, modify contract only explicitly, not fake observation. Đây là educational oracle.

## 20. Test snapshots từ CLI

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 audit.py --test
clean:
	rm -f model
```

```bash
cd labs/t28
make check
work=$(mktemp -d)
python3 audit.py --sample default > "$work/before.json"
python3 audit.py --audit "$work/before.json"
cp "$work/before.json" "$work/wrong.json"
python3 - "$work/wrong.json" <<'PYTEST'
import json,sys
from pathlib import Path
f=Path(sys.argv[1])
d=json.loads(f.read_text())
d["pads"][0]["owners"].append("hog")
f.write_text(json.dumps(d))
PYTEST
python3 audit.py --audit "$work/wrong.json"
```

Lệnh cuối predicted nonzero and owner conflict. Before unchanged. Repair copy from before, audit pass. Chỉ xóa thư mục temp your own. Nếu test pass with wrong owner, missing assertion. Add duplicate pad negative, same count but set mismatch. Wrong live_state != requested results mismatch. Wrong release must fail even when pins correct. Ghi actual return code and output, compare expected. Keep cases separate to know detection. Không dùng script to read or write actual provider. Nếu CLI missing python, install environment appropriately or record blocker.

## 21. Debug scenario: RX disappears after resume

Giả định UART data after boot okay, after wake TX works RX absent. Hypothesis A PM không chọn default; B provider lost config over power nhưng pointer default; C external level shifter chưa power; D input/bias mismatch. Capture state before sleep, at resume, after first transfer; verify exact board/kernel. If recorded sleep after resume, inspect PM call graph. If recorded default but pinconf/waveform wrong, inspect provider retention. If waveform RX correct at pad but driver no data, controller clock/IRQ. If before buffer okay and after absent, board route. Scope setup verified.

Không start by add 100ms delay; symptom vanish not RCA. One variable/run. Model reproduction wrong snapshot owner vs live state; audit distinguishes. Model inject restore fail UNKNOWN; design I/O gate. Actual board safe review and known-good restore. If no wake HW, mark missing actual evidence. Nếu log timestamps different clock not compare directly. Need distinguish init/restore boundary. Report root cause, fix, test failed before fixed after, constraints.

## 22. Ngộ nhận runtime và phản ví dụ

| Nhận định sai | Vì sao | Kiểm |
|---|---|---|
| Có sleep tự chọn | PM path needs call | Source callbacks |
| Return 0 điện OK | Missing optional/cache | Measure |
| devm safe output | Resource lifetime only | Quiesce |
| Commit atomic | Multiple ops | Failure tests |
| Hog process | Provider/firmware | Inventory |
| Local DTB live | Boot khác | Marker |

Desired/recorded/effective can diverge. Provider no readback missing actual, not zero. AI may say call select twice restores; ask exact short-circuit, PM retention, provider source. AI may say change names; check mappings. Review error, owner, context, lifetime and impact. Do not practice unbinding console. Engineer when uncertain says no sufficient evidence, not pass. A stronger test requires before/after, negative and control. One happy-path result doesn't show failure handling.

## 23. Engineering Mindset – Tư duy kỹ sư

Independent Mode: state machine, two plausible hypotheses RX failure, predict model outputs before running, read actual source caller. Guided: progressive hints preflight→apply→restore→unknown, read source v6.12, observe exact errno. AI-Assisted: use public synthetic snapshots, ask “có race giữa producer và quiesce không? Partial pinconf failure? Thiết kế test và trích Linux v6.12; không khẳng định điện khi chưa đo.” Review generated patch with counterexample, source, failure path. Keep company logs private. Senior considers recovery if state cannot be verified, notification, fallback and impact. Do not return success to keep app running.

Kỹ năng trọng tâm biết nói chưa đủ evidence. Quiz high does not replace capture. If no board, plan constraints and mark software only. If authorized board, inventory read first. Causal investigation transfer to PWM, I²C, SPI, clocks.

## 24. Independent challenge: two owners and bad recovery

Copy C model add third pad or new state. State table explicit, inject conflict at last pin, verify no mutation; fail after first with restore true/false; assert unknown gate. Write normalized JSON wrong release, wrong owner, duplicate pad; audit fails and repair. Compare naive implementation applying fields and ignores return vs robust blocking traffic and retains failure. Run same inputs after fix, record actual log. Guest/HW optional approved. Propose A/B test with same boot marker, source, safe recovery. Do not change real kernel driver in lab. Explain complexity tradeoff extra validation vs lifecycle reliability.

A tricky case names default correct but property phandle points sleep. T27 static verifies mapping. T28 requested default and mux GPIO catches state mismatch, not root cause uniquely. Need live phandle/caller evidence. Show how two observed symptoms can share same error, and how to distinguish before changing. Include what not to measure if access unsafe.

## 25. Technical interview

Explain core default/init: bind before probe; init if exists, init_done after success only if still init. Sleep node automatic? not guaranteed, PM path. Handle lifetime? managed resource, ERR_PTR, no state after put. Mux group owner strict? provider-specific policy and GPIO coordination. Partial apply and rollback? best effort, not atomic physical. Why default after resume not proof? cached pointer, provider/power state. Debug unknown? release, live DT, owner, trace, actual pin. Debugfs stable ABI? optional, version/provider format.

Try answer each in Vietnamese with English symbols, then draw call flow from probe and suspend. If can't explain error propagation, reread sections 3/8/9. If can explain timing but not ownership, do conflict negative. If cannot distinguish requested vs measured, write evidence table. A good answer should include safety boundary and example, not just API name. Practicing with AI can generate follow-up questions, but self-assess whether you can debug without AI.

## 26. Tổng kết và chuyển sang PWM

T28 covers handle, named states, init/default, PM idle/sleep, hog and ownership, state commit errors, quiesce, debugfs/snapshot evidence. T27 mapping static, T28 lifecycle runtime. Model C and Python verify synthetic policy, not actual Linux pin selection. Use Linux 6.12 drivers/base/pinctrl.c, core.c, pinmux.c, pinctrl-single.c and docs in references. Six sessions: state graph, PM order, exact source, model negatives, snapshot A/B debug, independent challenge/interview/quiz/flashcards. Goal explain evidence and failure. T29 PWM uses route verified to create waveform period/duty/polarity/resolution. If signal absent, return T27/T28 before changing arithmetic.

A professional design works not just demo at boot, but startup/suspend/resume/remove. Every failure deserves regression and independent measurement. If physical test missing, don't claim success. Retain known-good artifact, owners and sequence. This mindset helps after joining embedded team: read source and ask which subsystem owns decision, not paste patch from AI blindly. Prepare for the next lesson by explaining why PWM channel is not GPIO pin and a correct requested state doesn't guarantee physical waveform.
