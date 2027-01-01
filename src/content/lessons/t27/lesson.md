## 1. Từ LED class đến tín hiệu ở chân silicon

Trong T26, ứng dụng có thể yêu cầu LED bật mà không cần biết thanh ghi GPIO. Giả sử GPIO controller đã nhận yêu cầu bật, descriptor đúng polarity, thậm chí output register thay đổi, LED vẫn không sáng. Vì sao? Có thể chân vật lý đang được nối nội bộ tới một chức năng khác. Mỗi chân SoC thường chia sẻ nhiều tín hiệu. Pin multiplexing và pin configuration là điều kiện để một peripheral quan sát hoặc điều khiển tín hiệu ngoài chip. Hãy hình dung board đưa một chân ra connector, schematic gọi là TEST_LED, nhưng SoC gọi pad bằng tên khác. Một revision dùng GPIO, revision khác PWM. Linux GPIO offset không phải số connector, vị trí bit register hay số pinmux. Chúng thuộc namespace khác nhau.

Bài này không dùng một board thương mại giả định. Bạn học cách lập bản đồ từ net đến silicon và driver, đọc binding đúng phiên bản, phân rã field, bảo toàn bit không thuộc cấu hình, phân biệt route và điện. Mọi giá trị số của fixture đều tự tạo; không dùng làm địa chỉ thanh ghi thật. Thử chọn sai pin trên board có thể mất console, đụng boot strap, gây contention với output khác. Chọn đường học offline và chỉ đọc inventory nếu đã có môi trường được phép.

## 2. Pad, signal và multiplexor

### Ba đối tượng khác nhau

Pad là giao diện điện của một chân silicon, thường có output buffer, input buffer và các thuộc tính cấu hình điện. Signal là đường nội bộ từ/đến peripheral. Multiplexor chọn kết nối. Một pin vật lý có thể dùng UART TX, timer output, GPIO hoặc reserved functions, nhưng tập hợp phụ thuộc SoC. Không phải pad nào cũng có mọi function. Peripheral có thể cần đồng thời nhiều pad: UART TX/RX, SPI clock/data/chip select, I²C SCL/SDA. Một số SoC còn có input selection riêng, không chỉ output mux.

```flow
Peripheral | UART, PWM, GPIO controller phát hoặc đọc tín hiệu nội bộ
Signal routing | Bộ chọn alternate function ở IOMUX
Pad controller | Bias, drive, input enable và slew tùy silicon
Package ball | Chân package đúng revision
PCB net | Đường qua điện trở, buffer hoặc connector
Thiết bị ngoại vi | Nhận hoặc tạo tín hiệu trong miền điện áp được phép
```

Nếu UART đang truyền đúng baud nhưng mux chọn GPIO, waveform TX không ra pad mong muốn. Ngược lại, mux đúng UART vẫn cần clock, reset deassert, cấu hình baud và driver. Pinmux là điều kiện cần, không đủ. Phân chia evidence thành phần trong peripheral và ngoài pad. Đừng sửa driver gửi dữ liệu nếu chưa biết tín hiệu đang được route đến đâu.

## 3. Bản đồ schematic tới Linux

Tài liệu board dùng tên connector P1, schematic có nhãn net như UART_A_TX, datasheet SoC cung cấp ball mapping theo package, TRM cho alternate functions và control registers. Header kernel chứa symbol có thể được xây từ bảng này; provider binding mô tả truyền symbol dưới dạng cell. Không lấy hằng số từ blog chỉ vì giống tên pin. Tìm đúng package, chip revision, board revision và commit BSP. Nếu net đi qua jumper, level shifter hoặc CPLD, kiểm trạng thái jumper/enable. Bảng sau là dữ liệu giả định, không đại diện board thật.

| Net giả định | Pad | Offset | Functions | Quyết định |
|---|---|---|---|---|
| CONSOLE_TX | P0 | 0x20 | GPIO, UART | Reserved |
| TEST_LED | P1 | 0x24 | GPIO, PWM | Mô hình |
| AUX_IN | P2 | 0x28 | GPIO | Mô hình |

Lập thêm cột nguồn tài liệu, revision, IO bank, điện áp, owner, reset/default/sleep và expected direction. Khi không có schematic, không khẳng định connector tương ứng offset. Khi không có board, chỉ hoàn thành contract review. GPIO expander có thể không có SoC pad tương ứng trực tiếp: bus I²C nối chip ngoài rồi chip điều khiển chân riêng. Kiểm từ chip label và line name tới mạch, không suy từ gpiochip index.

## 4. Alternate function và mux register

Trong phần cứng mux thường là bit field, đôi khi nhiều register tham gia routing. Phân biệt input selection với output mux: chọn TX chưa chắc chọn đúng input RX. Không giả định mux 0 là GPIO hoặc pad nào cũng có UART. Provider có group/function table để mô tả những lựa chọn hợp lệ. Ví dụ bài này quy ước byte thấp của biến RAM gồm mux 3 bit, bias 2 bit, input 1 bit, drive 2 bit. Mux 0 GPIO, 1 UART, 2 PWM, các mã khác invalid. Bias 0 none, 1 up, 2 down, 3 reserved. Offset relative base, word aligned, model không truy cập địa chỉ thật.

```formula
Mask mux :: pow(2;3) − 1 = 7 :: Ba bit thấp
Mask bias :: 3 × pow(2;3) = 24 :: Hai bit vị trí 3 và 4
Mask cấu hình :: 7 + 24 + 32 + 192 = 255 :: Fixture cấp bit 0 tới 7
```

Read-modify-write giữ các bit khác khi register cho phép. Nếu bit W1C, write-only hoặc đọc có side effect, RMW chung có thể sai; đọc datasheet trước. Model không có side effects, caches, concurrency hoặc silicon errata. Dùng nó để học arithmetic và validation, không làm driver trực tiếp.

## 5. Offset, base và lỗi nhân đôi địa chỉ

Driver MMIO thường dùng resource đã map từ firmware, không tự lấy địa chỉ vật lý từ ứng dụng. Giả sử base 0x1000, offset 0x24, vị trí register minh họa 0x1024. Macro binding có thể nhận offset tương đối, pin ID hoặc packed format; nếu truyền 0x1024 vào API đang cộng base, kết quả 0x2024. Nếu truyền pin ID vào offset field còn có thể không aligned. Tất cả số ở đây chỉ dùng để tính.

```formula
Đúng :: 4096 + 36 = 4132 :: Base 0x1000, offset 0x24
Sai :: 4096 + 4132 = 8228 :: Cộng base hai lần
Word alignment :: 36 mod 4 = 0 :: Thanh ghi 32-bit giả định
```

Trong pinctrl-single, binding quyết định register width, function mask, offset, giá trị pins. Expand macro bằng toolchain tương ứng, đọc driver parsing từng cell ở đúng tag Linux v6.12. Nếu vendor kernel thêm macro, không dùng mainline khác tag để decode. File DTS có thể include .dtsi chung, board layer và header; preprocessing thay ký hiệu, nên kiểm preprocessed source và DTB cuối. Một lỗi có thể compile tốt nhưng register index sai. Đừng “sửa” bằng cách cộng/trừ cho đến khi sáng LED. Cần bảng giải mã và kiểm boundary trước khi áp dụng.

## 6. Pinconf: bias và floating input

Bias là pull-up/down hoặc disable nếu provider hỗ trợ. Input cần điện áp high/low rõ. Khi pin high impedance và không có đường DC xác định, điện dung, nhiễu, dòng rò hoặc môi trường làm mức thay đổi. Pull tạo mặc định yếu, không phải nguồn cấp mạnh và không chữa contention. Board có external resistor/open-drain phải chọn bias theo schematic. Hai pull trái nhau có thể tạo chia áp/dòng không mong muốn. Với nút active-low nối GND và pull-up, không nhấn thường high, nhấn low. Debounce T20 xử lý dội cạnh, không sửa floating. Pinconf input disable có thể làm readback không phản ánh pad. Thuộc tính generic tồn tại không nghĩa provider hỗ trợ.

| Trạng thái | Điều kiện | Ý nghĩa |
|---|---|---|
| Floating | Không có đường DC xác định | Đọc có thể không ổn định |
| Bias-up | Pull yếu về rail | Mặc định high nếu không drive khác |
| Bias-down | Pull yếu về GND | Mặc định low |
| Driven | Output buffer active | Kiểm đối thủ và mức điện |

Nếu thấy GPIO input đọc không ổn định, trước tiên hỏi external pull có thật không, pin input enable có đúng không, mux về đúng input chưa và scope reference thế nào. Ghi lại raw vs logical, đo cùng một node. Không giả định mọi lỗi là interrupt hoặc phần mềm.

## 7. Drive strength, slew rate và input enable

Drive strength biểu diễn khả năng kéo/sink của output buffer, không phải lệnh cấp dòng chính xác. Nếu provider dùng mA thì vẫn phụ thuộc datasheet, IO voltage, nhiệt độ, load. Drive cao nhất không chắc tốt: cạnh nhanh có thể tăng ringing, crosstalk, EMI hoặc dòng transient. Slew rate điều chỉnh tốc độ chuyển mức khi có hỗ trợ; mã số có thể là enum, không phải V/ns. Input enable bật đường input, có thể cần cho bidirectional hoặc loopback; direction của GPIO controller là một cơ chế khác.

So mạch truyền dài có điện dung lớn với connector ngắn. Cùng clock 1 MHz, cạnh lên quá chậm tại thiết bị nhận làm high effective giảm; cạnh quá nhanh trên đường không kết cuối phù hợp có thể vượt threshold nhiều lần. Đồng hồ số chỉ mức trung bình không thấy overshoot. Dùng scope và probe trong giới hạn board đã review, không thử với pin nguồn, reset, strap. Fixture drive code 1 không phải 1 mA và không mô phỏng điện. Nếu cần thay drive strength để sửa tín hiệu, ghi load, waveform, sampling, supply, thay từng field, kiểm cả signal integrity và EMI theo quy trình nhóm.

## 8. Pinctrl subsystem: provider và consumer

Pinctrl core kết nối consumer với provider register pin states. Provider biết pins, groups, functions, cấu hình điện và hardware ops. Consumer biết state cần dùng mà không sở hữu register trực tiếp. Pin controller có thể tích hợp SoC hoặc chip khác, chịu clock và power riêng. Ops thường được phân pinctrl ops enumerate groups/pins và firmware mapping, pinmux ops set function theo group, pinconf ops get/set parameters. Danh sách pin có thể sparse, index iterate không nhất thiết là pin number hoặc GPIO offset.

```flow
Firmware | Nodes pin config, phandles trong pinctrl-N
Consumer | Named state default/sleep
Pinctrl core | Parse map, resolve provider và setting
Provider mux ops | Chọn function trên group
Provider conf ops | Áp config điện được hỗ trợ
Silicon | Register/routing thật; đo để kiểm
```

Trong Linux v6.12 đọc drivers/pinctrl/core.c, pinmux.c, pinconf.c. Tìm definitions và caller, xem provider nào cài ops. Core không biết layout register cụ thể, đó là trách nhiệm provider. Hai board dùng chung driver GPIO/PWM nhưng mapping khác DT. Khi driver consumer tự ghi register mux, nó phá boundary và có thể tranh pin với provider; sửa board description hoặc provider đúng nơi.

## 9. Pin group và function constraints

Group là tập pin provider mô tả, function là vai trò mà provider có thể áp trên one or more groups. Consumer chọn mapping theo binding. Không phải mọi pair hợp lệ. Một UART group chứa TX/RX; nếu chỉ chuyển TX, receive vẫn lỗi dù send đúng. SPI có nhiều lựa chọn chip select; chọn nhầm group làm CS ra pad khác. Group A dùng P1/P2, group B P2/P3, cả hai active với mux khác trên P2 thì conflict. Expand group thành pin list, không chỉ so tên string.

Fixture P1 GPIO/PWM, P2 chỉ GPIO. Yêu cầu UART trên P1 có thể encode thành công vì UART là enum hợp lệ, nhưng configure phải reject capability. Đây là ví dụ syntax valid nhưng semantic invalid. Một reviewer kiểm cả function-group support, board route, reserved pins, owner, power. Nếu pin controller hỗ trợ routes alternative, cần kiểm mỗi signal mapping cụ thể; function name giống không nghĩa net giống. Source provider có thể dùng bảng như data từ SoC, hoặc dynamically build groups từ firmware; đọc actual implementation trước khi kết luận.

## 10. GPIO và pinctrl phối hợp

GPIO controller quản lý direction, value, line ownership/IRQ tùy chip; pinctrl quản lý mux/electrical. GPIO request có thể gọi pinctrl qua range được đăng ký, nếu provider hỗ trợ. Tùy SoC có tự chuyển mux GPIO hay cần firmware mapping đúng. GPIO range mô tả quan hệ line offset và pin number, có thể sparse. Không cộng base tùy tiện. Pinmux ops có strict: nếu true, core reject cạnh tranh GPIO/mux theo ownership. Provider non-strict có phần cứng cho phép phối hợp nhưng không có nghĩa hai consumer tùy ý drive. Descriptor active-low T26 vẫn cần electrical mux. GPIO direction input không đảm bảo pad input buffer enabled.

So sánh gpioinfo owner (line tại gpiochip) và pinmux-pins owner (controller mapping). Hai lớp evidence khác nhau. Một line không được request bởi user space có thể vẫn do hog hoặc peripheral pinmux chiếm. Ngược lại, GPIO owner chưa chứng minh peripheral waveform đi đến pad. Debug phải theo nhiều lớp. Không dùng gpioset thử vào pin console hoặc pin đã sở hữu. Request thất bại là dấu hiệu kiểm ownership, không nên tăng quyền để ép.

## 11. Device Tree: state phandles và names

Pinctrl client binding dùng pinctrl-0, pinctrl-1 ... với state ID, pinctrl-names song song theo đúng thứ tự. State có thể reference nhiều nodes, nhiều providers, hoặc rỗng khi binding cho phép. Config node format do provider binding quyết định. Generic properties function/groups/pins, bias-pull-up, drive-strength được một số driver hỗ trợ, không phải universal. Xem schema compatible.

```dts
/* Conceptual snippet: not a binding for a specific SoC. */
consumer {
    pinctrl-names = "default", "sleep";
    pinctrl-0 = <&active_pins>;
    pinctrl-1 = <&sleep_pins>;
};
```

Nếu đổi names thành sleep/default, giữ phandle, lookup default trỏ nhầm node sleep. DT compiler bắt unresolved phandle, nhưng trỏ nhầm node hợp lệ có thể compile. Schema có thể bắt property/cell width; electrical truth phải review. DTB lưu ở build host không chứng minh kernel dùng tree đó. Xem T22 identity, live tree và marker. Bài này phân tích artifact; T28 sẽ kiểm runtime. Một consumer có state khác theo binding như idle, recovery, hoặc state đặt tên riêng. Không đặt tên ngẫu nhiên rồi mong core tự chọn.

## 12. Default, init và sleep

Reset là trạng thái hardware/firmware trước kernel; init là cấu hình trước probe khi có; default vận hành; sleep dùng PM. Bootloader có thể setup trước kernel, kernel thay đổi sau. Tên state không bảo đảm an toàn. Phải mô tả mỗi pin, direction, pull, external load, rail. UART TX reset Hi-Z, init safe input, default UART khi controller sẵn sàng, sleep có thể giữ UART wake hoặc chuyển GPIO. Nếu RX là wake source, không tùy tiện disable input/bias. Ai gọi chuyển state? Thứ tự so clock và reset? Nếu regulator tắt, pad state có thể mất; restore trước I/O.

| Giai đoạn | Mục tiêu | Evidence |
|---|---|---|
| Reset | Không contention | TRM, schematic, đo |
| Init | Safe trước probe | Device core/trace |
| Default | Route đúng | live DT, owner, waveform |
| Sleep | Giảm điện/giữ wake | PM path và đo |
| Resume | Restore trước I/O | trace, dữ liệu |

Sleep/idle cần PM path chọn state, không kết luận thêm node sleep thì current giảm. Nếu provider hỗ trợ state giữ qua suspend khác với power-off. Thảo luận ở T28.

## 13. Bitfield RMW, ví dụ tính từng bước

Fixture reg=0xa5a500ff, byte thấp là field cũ, bit 8–31 không thuộc config. PWM mux=2, bias none=0, input disable=0, drive code 1 shift 6 thành 64; config=66=0x42. Xóa byte thấp với mask đảo, OR 0x42, nhận 0xa5a50042. Sleep chọn GPIO=0, bias down 2 shift 3 là 16, input 1 shift 5 là 32, drive0; config=48=0x30, kết quả 0xa5a50030.

```formula
Default config :: 2 + pow(2;6) = 66 :: 0x42
Sleep config :: 2 × pow(2;3) + pow(2;5) = 48 :: 0x30
Bất biến :: old_high = new_high :: Chỉ đổi 8 bit thấp
```

Expression C (*reg & ~CONFIG_MASK) | bits phải validate bits trước. Nếu OR giá trị ngoài mask có thể bật bit không sở hữu; dùng unsigned, kiểm bound trước shift. Model RAM single-thread không phải MMIO. Real driver cần register access appropriate, locking nếu shared và power/clock. Hai RMW song song có thể lose update; atomic CPU word store không làm read-modify-write cả sequence atomic. T14 đã giải thích lock; áp dụng review provider, không bypass.

## 14. Đọc source pinmux.c

Bước đầu mapping function-group, provider ops và owner. Setting gồm device name, provider, group selector/function selector. pinmux_enable_setting ở v6.12 tìm group pins, request từng pin, gọi provider set_mux. Nếu request lỗi ở pin thứ hai, unwind pins đã acquire, tránh owner record sai. Provider có callbacks gpio_request_enable, gpio_disable_free, set_direction nếu hỗ trợ. Các locks trong core/provider có phạm vi khác nhau, không suy toàn bộ register programming atomic. State selection nhiều settings sẽ nói kỹ T28.

```flow
Mapping | Resolve function/group từ state
Group pins | Enumerate pins thực
Request | Kiểm owner, strict policy, counter
Provider set_mux | Thực hiện hardware configuration
Failure | Unwind ownership trong phạm vi core
Observation | Đọc state/owner; điện phải kiểm riêng
```

Đọc caller và error path, không chỉ happy path. Nếu allocation hoặc provider fail, return code có thể được xử lý ở device core. Symbol internals không phải ABI ổn định. Đối chiếu source đúng v6.12 và BSP thực tế; phiên bản khác có thể thay internals, đừng chép implementation từ vendor khác. Nếu đang sửa pinctrl driver, verify group output list, function selector bounds, register masks, handling overlaps. Một test chỉ set đúng register không kiểm lỗi trên group thứ hai.

## 15. Pinconf ops và generic binding

Pinconf generic định nghĩa parameter names/types; provider map từng tham số vào hardware khác nhau. Pull-up có thể argument strength, có hardware chỉ enable/disable. Drive mA discrete, không yêu cầu tùy ý 7 mA khi không có level. Pinconf set trên pin hoặc group; nhiều setting có thể partial change nếu lỗi giữa chừng. Không suy rollback tuyệt đối. Readback có thể logical state, không đo dòng. Tìm pin_config_set, pin_config_group_set, pin_config_get, generic parse và driver mapping; đối chiếu schema, source. Property compile thành công không đảm bảo provider support. Nếu error, ghi actual return thay vì giả định kernel bỏ qua.

Đối với open-drain, output drive high chủ động có thể xung đột bus; cần biết electrical protocol. Input/drive/bias tương tác qua circuit. Khi thiết bị ngoài bị power off còn tín hiệu high từ SoC, có thể backpower qua diode protection; kiểm board power sequencing theo datasheet, không cố tình thử. Model 0x30 chỉ có input true và bias down; không suy bias đó chính xác cho một bus. Mỗi bảng giá trị có nguồn và phạm vi.

## 16. Chọn state theo requirement và schematic

Design bắt đầu từ tín hiệu. Nếu LED PWM, owner là PWM LED consumer, không dùng gpio-leds trên cùng pad. Nếu UART console dành cho recovery, giữ nguyên. Nếu button input, bias và IRQ path phù hợp. Review BOM, schematic revision, source/sink, IO bank, external pull, power-up and boot strap; expected state mọi giai đoạn. Chọn config ít tác động resource đang dùng. Một review matrix gồm pad, net, target peripheral, mux code, pinconf params, current owner, reset/sleep, power domain, source page, evidence. Hai consumer cùng pad conflict trừ policy time-multiplex được thiết kế: quiesce, transfer owner, restore, verify.

Một case có hai board: A nối TEST_LED active-high, B active-low qua transistor. Mux PWM giống, LED binding và electrical polarity khác. Không update global driver code để đảo tất cả boards. Dùng board mapping/binding phù hợp; test same logical request on both. Nếu board schematic chưa xác định, không thao tác. Chỉ hoàn thành static review và ghi blocker; đây là một engineering outcome đúng.

## 17. Debugfs: chỉ đọc, không phải ABI

Debugfs có thể không bật, không mount hoặc bị hạn chế quyền. Trên guest/board được phép đọc /sys/kernel/debug/pinctrl nếu có. Provider directory có thể có pins, pingroups, pinmux-functions, pinmux-pins, pinconf-pins, gpio-ranges; global pinctrl-handles/maps tùy config. Không hardcode tên SoC. Log liên quan target giữ local, không gửi thông tin công ty ra ngoài. Nếu thiếu debugfs, đọc live DT/source và đánh dấu missing evidence, không đổi quyền trên thiết bị vận hành.

```bash
uname -r
test -d /sys/firmware/devicetree/base && ls /sys/firmware/devicetree/base
if test -d /sys/kernel/debug/pinctrl; then
    ls /sys/kernel/debug/pinctrl
    find /sys/kernel/debug/pinctrl -name pinmux-pins -print
else
    printf '%s\n' 'No accessible pinctrl debugfs'
fi
```

Các lệnh inventory, không MMIO, không mount. Sau khi xác định provider, đọc file thích hợp. Debugfs owner/config là observation phần mềm, không phải điện áp. DT đúng không chứng minh state hiện tại; scope cần board review. Tạo bảng so expected vs actual với phiên bản và thời điểm, vì state có thể đổi khi runtime PM.

## 18. Lab C hoàn chỉnh: decode và validate pad table

Đọc bit masks, enum, struct pad table, encode và configure. Dự đoán case UART trên P1: mã enum valid, capability reject. Offset P0 reserved reject EPERM kể cả chức năng hỗ trợ. Offset 0x25 misaligned, 0x34 aligned nhưng không tìm thấy. Bit8 ngoài mask bị reject. Bias3 invalid. Negative không thay reg. Đây là policy code tự viết, không phải contract errno của provider thật.

```c
// SPDX-License-Identifier: MIT
/* Synthetic register layout, not a real chip or MMIO API. */
#include <assert.h>
#include <errno.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

enum function { GPIO = 0, UART = 1, PWM = 2 };
enum bias { NONE = 0, UP = 1, DOWN = 2 };
#define MUX_MASK UINT32_C(0x7)
#define BIAS_MASK UINT32_C(0x18)
#define INPUT_MASK UINT32_C(0x20)
#define DRIVE_MASK UINT32_C(0xc0)
#define CONFIG_MASK (MUX_MASK | BIAS_MASK | INPUT_MASK | DRIVE_MASK)
#define BIT(n) (UINT32_C(1) << (n))

struct pad { uint32_t offset, functions; bool safe; };
static const struct pad pads[] = {
    { 0x20, BIT(GPIO) | BIT(UART), false }, /* reserved console */
    { 0x24, BIT(GPIO) | BIT(PWM), true },   /* synthetic test net */
    { 0x28, BIT(GPIO), true }
};

static int encode(unsigned mux, unsigned pull, unsigned input,
                  unsigned drive, uint32_t *bits)
{
    if (mux > PWM || pull > DOWN || input > 1 || drive > 3)
        return -EINVAL;
    *bits = mux | (pull << 3) | (input << 5) | (drive << 6);
    return 0;
}

static int configure(uint32_t *reg, uint32_t offset, uint32_t bits)
{
    if ((offset & 3u) || (bits & ~CONFIG_MASK))
        return -EINVAL;

    for (size_t i = 0; i < sizeof(pads) / sizeof(pads[0]); ++i) {
        const struct pad *p = &pads[i];
        unsigned fn = bits & MUX_MASK;
        unsigned bias = (bits & BIAS_MASK) >> 3;
        if (offset != p->offset)
            continue;
        if (!p->safe)
            return -EPERM;
        if (fn > PWM || !(p->functions & BIT(fn)) || bias > DOWN)
            return -EINVAL;
        *reg = (*reg & ~CONFIG_MASK) | bits;
        return 0;
    }
    return -ENOENT;
}

static void test(void)
{
    uint32_t reg = UINT32_C(0xa5a500ff), bits, old;

    assert(encode(PWM, NONE, 0, 1, &bits) == 0);
    assert(bits == UINT32_C(0x42));
    assert(configure(&reg, 0x24, bits) == 0);
    assert(reg == UINT32_C(0xa5a50042));
    printf("default offset=0x24 value=0x%08" PRIx32 "\n", reg);

    assert(encode(GPIO, DOWN, 1, 0, &bits) == 0);
    assert(bits == UINT32_C(0x30));
    assert(configure(&reg, 0x24, bits) == 0);
    assert(reg == UINT32_C(0xa5a50030));
    printf("sleep   offset=0x24 value=0x%08" PRIx32 "\n", reg);

    old = reg;
    assert(encode(UART, NONE, 1, 1, &bits) == 0);
    assert(configure(&reg, 0x24, bits) == -EINVAL);
    assert(configure(&reg, 0x20, bits) == -EPERM);
    assert(configure(&reg, 0x25, bits) == -EINVAL);
    assert(configure(&reg, 0x34, bits) == -ENOENT);
    assert(configure(&reg, 0x24, UINT32_C(0x100)) == -EINVAL);
    assert(configure(&reg, 0x24, UINT32_C(0x18)) == -EINVAL);
    assert(encode(GPIO, 3, 0, 0, &bits) == -EINVAL);
    assert(reg == old);
    puts("PASS: routing, field encoding, RMW, reserved pads and invalid requests");
}

int main(void)
{
    test();
    return 0;
}
```

Build bằng Makefile. Đặt breakpoint GDB trong configure trên binary model, xem biến local, không watch địa chỉ vật lý. Mỗi assert là oracle. Nếu sửa reg=bits, high bits mất; nếu xóa safe check, console case fail. Model không mô phỏng delay, buffer, electrical thresholds hoặc hardware concurrency; chỉ kiểm arithmetic, field validity, pad capability. Khi muốn thêm parallel update, tạo shared register RAM và mutex; không biến code thành userspace MMIO. Có thể chạy sanitizer trong bản copy để tìm UB, giữ flags mặc định để reproducible.

## 19. Walkthrough code và expected output

UINT32_C bảo đảm mask width; table pads ba record có offset, bitset function, safe flag. Encode shift unsigned và kiểm max. Configure alignment/mask rồi loop exact table. Safe check trước capability: policy không sờ console, không nên trả success chỉ vì UART hợp lệ. Fn extract rồi range-check trước shift; bias code 3 reserved. Chỉ cập nhật reg khi tất cả điều kiện pass. Không tìm thấy trả ENOENT. Không dùng offset làm array index không kiểm.

```bash
cd labs/t27
make check
```

Kỳ vọng default offset 0x24 value 0xa5a50042, sleep 0xa5a50030 và PASS. Không chép expected làm actual. Chạy lấy stdout/exit code. Đổi một dòng trong bản copy, dự đoán assert nào fail. Nếu xóa capability, P1 UART được chấp nhận sai. Nếu đổi CONFIG_MASK, test preservation fail tùy vector. Thêm drive=3 kiểm bit7; negative assert old reg giữ nguyên. Ưu tiên compiler warning strict. Không define NDEBUG cho test vì assert bị bỏ. Trong production không dùng assert cho dữ liệu ngoài boundary mà return error.

## 20. Fixture DT offline: phandle chain và cell encoding

Provider compatible edu,t27-pin-model không có driver thật, không boot. State default/sleep nodes chứa offset/config giống model. Client pinctrl-names nối state IDs. dtc resolve label, fdtget đọc exact phandle actual và value. Không hardcode phandle vì thay tree có thể đổi số. Nếu đổi default/sleep order hoặc phandle, verifier fail. Tool không chạy schema, không kiểm driver/probe/điện.

```dts
/dts-v1/;
/ {
    compatible = "edu,t27-offline-only";
    pin-controller {
        /* Synthetic binding: not a supported real Linux provider. */
        compatible = "edu,t27-pin-model";
        t27_default: default-pins {
            edu,pad-offset = <0x24>;
            edu,pad-config = <0x42>;
        };
        t27_sleep: sleep-pins {
            edu,pad-offset = <0x24>;
            edu,pad-config = <0x30>;
        };
    };
    consumer {
        compatible = "edu,t27-consumer";
        pinctrl-names = "default", "sleep";
        pinctrl-0 = <&t27_default>;
        pinctrl-1 = <&t27_sleep>;
    };
};
```

```bash
#!/bin/sh
# Static artifact test only; never boot or apply this synthetic tree.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
dtc -I dts -O dtb -o "$tmp/fixture.dtb" fixture.dts
dt="$tmp/fixture.dtb"
test "$(fdtget -t s "$dt" /consumer pinctrl-names)" = "default sleep"
for n in 0 1; do
    if [ "$n" = 0 ]; then node=default-pins; value=42
    else node=sleep-pins; value=30; fi
    path="/pin-controller/$node"
    test "$(fdtget -t x "$dt" "$path" edu,pad-offset)" = 24
    test "$(fdtget -t x "$dt" "$path" edu,pad-config)" = "$value"
    test "$(fdtget -t u "$dt" /consumer "pinctrl-$n")" =          "$(fdtget -t u "$dt" "$path" phandle)"
done
echo "PASS: default/sleep phandles and exact synthetic cells"
```

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
clean:
	rm -f model
.PHONY: dt-check
dt-check:
	sh dt-check.sh
```

Dùng dtc/fdtget nếu có; script mktemp và xóa thư mục riêng. Nếu thiếu tools, ghi SKIP, không claim compile. Trong source thực, provider schema có thể khác format fixture; không port edu properties sang real SoC. T22 đã dạy kiểm DTB artifact. Có thể mở dtc decompile DTB temp và so references; tránh coi phandle số là identity bền vững qua builds. Bản copy đổi config 0x42 thành 0x02 để mất drive, verifier phải reject. Lỗi compile không phải tất cả lỗi; negative hợp syntax nhưng sai contract quan trọng hơn.

## 21. Debug case: UART clock đúng nhưng TX đứng

Tình huống giả định: UART device bound, write thành công, FIFO status empty, scope trên connector không tín hiệu. Giả thuyết 1 đo sai net/revision; 2 default state trỏ GPIO; 3 flow control/power/level shifter disable; 4 scope setup sai. Trước khi đổi code, thu uname/release marker, live DT, driver symlink, pinctrl mapping, external route. Nếu pinctrl cho function GPIO trên expected pad, đối chiếu datasheet và phandle. Nếu pinctrl đúng, kiểm power và signal path. Nếu scope sai bandwidth hoặc threshold, đo reference known good. Đừng thay mọi config cùng lúc.

Mô hình lỗi đổi default phandle sang sleep node trong bản copy; verifier fail. Chứng minh phát hiện artifact mismatch, không chứng minh UART thật. Board approved rollback DTB known-good, boot marker, cùng measurement setup; không thử đổi console. Báo cáo RCA cần log trước/sau, revision, hypothesis, decisive test, root cause và prevention (review net table, binding, measurement). Nếu chưa có scope, ghi mapping checked, physical chưa xác minh. Nếu DTB đúng nhưng live tree sai, ưu tiên release path T25 trước khi sửa pin config.

## 22. Ngộ nhận và counterexamples

| Nhận định sai | Phản ví dụ | Kiểm chứng |
|---|---|---|
| GPIO offset là pinctrl pin | range sparse | inventory |
| GPIO output bảo đảm mux GPIO | mux UART | provider owner |
| Mux 0 luôn GPIO | SoC khác mã | datasheet |
| Drive code 3 là 3mA | enum khác | binding/TRM |
| DTB compile chứng minh pin chạy | provider chưa bind | live kernel |
| Sleep node tự safe | PM chưa gọi | trace, đo |

Học viên giải thích vì sao nhầm: số chân thường được in như một integer trong mọi công cụ, nhưng namespace không giống. Khi AI đề xuất GPIO number lấy từ internet, yêu cầu board revision, pad, provider, binding và owner. Nếu AI cộng base lần nữa, expand trên giấy rồi so source parser. Nếu AI dùng devmem, bác bỏ trong lab vì không cần và rủi ro. Viết negative test bằng model. Hỏi AI “có case nào syntax đúng nhưng routing sai?”, chứ không copy answer. Giữ independent test oracle không lấy từ code under test. Nếu generate cả code và assertions từ một lỗi mapping, cả hai có thể sai giống nhau.

## 23. Engineering Mindset – Tư duy kỹ sư

Contract-first xác định tín hiệu đi từ đâu đến đâu, state prerequisite, owner nào authority, điều gì nếu sai. Trước command viết dự đoán và lý do. Hai giả thuyết có thể phân biệt direction sai và mux sai. Nếu gpioinfo output đúng, pinmux UART, evidence nghiêng về mapping; vẫn kiểm trạng thái. Nếu cả hai đúng mà waveform sai, tập trung external route. Nếu thiếu evidence, không đổi bit ngẫu nhiên. Independent Mode: tự dựng bảng net/symbol, decode 0x42/0x30, viết assertion. Guided Mode: mở hints từ nghĩa bit đến mask rồi code. AI-Assisted Mode: gửi fixture public, hỏi “đưa hai cách model sai vẫn pass, đề xuất invalid vectors và kiểm owner.” Không chia sẻ schematic nội bộ. Review patch bit outside mask, unsafe pad, out-of-range shift, identity. Sau đó tự giải thích không AI. Để kỹ sư senior tin, cung cấp expected, actual, independent source, reproducible command và giới hạn.

## 24. Bài độc lập: test mapping trước khi đo

Tạo copy model, đổi mask 0x7f để drive bit cao không được cập nhật. Dự đoán fail với vector drive code fixture, thêm code 3 để kiểm rõ bit7, high 24 bits giữ nguyên. Đổi DT phandle trong copy, verifier fail. Giữ log, giải thích nguyên nhân, không sửa expected để pass. Vẽ table net→pad→function→electrical state cho board giả định PWM P1, rollback known-good DT. Nếu board approved, lập plan chỉ đọc: schematic/TRM, spare pin, điện áp, probe, scope bandwidth, known reference; không làm test pin console/reset/storage/power. Có recovery access. Không có điều kiện thì chỉ viết plan, grading không yêu cầu HW.

Mở source kernel pinctrl-single và chọn một field trong actual binding, mô tả nó khác fixture ra sao. Chụp tác giả và version từ repo hoặc tài liệu chính thức, không dùng số đo từ bài mẫu. So các cặp pin có cùng group với external net. Nêu rủi ro nếu một consumer có default đúng, sleep conflict; bài T28 sẽ giải quyết.

## 25. Phỏng vấn: giải thích thay vì nhớ macro

Hỏi: GPIO set high success nhưng pin low, nhóm nguyên nhân? Trả lời logic polarity/direction, routing/pinconf, owner, power/clock, board net/load. Hỏi default/sleep và reset khác nhau? Reset hardware/firmware, default device core/driver, sleep PM, phụ thuộc sequence. Hỏi kiểm macro address? Base/offset, header đúng tag, format, alignment bounds. Hỏi strict? Provider policy, gpiolib ownership, không khẳng định mọi SoC. Hỏi input floating? External bias, input path, threshold, noise; debounce không thay physical bias. Hỏi RMW? Giữ bit khác, validate mask, race và side effects.

Tự giải thích model từ input đến output không nhìn code. Nếu chưa nêu được capability vs syntax, quay phần 9. Nếu không giải thích RMW preservation, quay phần 13/19. Quiz phát hiện nhầm namespace, flashcard ôn vocabulary, lab mới là evidence. Không đánh giá dựa số API thuộc lòng. Phỏng vấn hỏi mở thêm: bạn chọn pin thử mới ra sao? Câu tốt nêu schematic, recovery, safety, owner, state reset/sleep, đo đúng. Khi không biết thì mô tả cách tra tài liệu thay vì đoán.

## 26. Tổng kết và bước tiếp

Mục tiêu không nhớ offset 0x24/mask 0xff, dữ liệu giả. Bạn cần mental model pad/signal/mux và điện, hiểu provider/consumer, đọc function-group, phân biệt direction và pinctrl, state phandle. Với schematic thật biết nguồn nào cần, net nào an toàn, state nào kiểm ở reset/probe/sleep. Hiểu pull, drive và slew ảnh hưởng waveform. Đọc source Linux 6.12 và debugfs là software evidence, không electrical proof. Sáu buổi: 1 net/mux diagram, 2 bitfields/pinconf, 3 binding/source, 4 C model và negative, 5 DT offline/debug, 6 interview/quiz/flashcards/review. Tham khảo Linux 6.12 Pin control subsystem, binding, pinmux.c/pinconf.c và pinctrl-single.c trong tài liệu chính thức. Tuần T28 chuyển sang runtime: ai select state, thứ tự probe, PM, ownership, rollback khi hardware partial change. Giữ bảng mapping prerequisite.

Một tiêu chí tự kiểm cuối: bạn có thể nhận một datasheet mới, xác định được điều chưa biết, tạo bảng test, không chạy command nguy hiểm và báo cáo state dự kiến/actual tách biệt. Nếu vẫn nhầm GPIO offset và pad, hãy tự vẽ một noncontiguous range và giải thích tất cả records. Nếu hiểu rồi, bạn đã sẵn sàng suy luận về state lifecycle.
