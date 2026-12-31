## 1. GPIO: một bit phần mềm nối với thế giới vật lý

Một LED sáng hay nút bấm được nhấn tưởng đơn giản, nhưng engineer cần truy được đường đi từ ứng dụng, Linux GPIO subsystem, GPIO controller, pin multiplexer, pad và mạch điện. Điều khó nhất thường không phải gọi API mà là xác định đúng GPIO, đúng polarity, đúng quyền sở hữu và đúng electrical constraints. Bài này xây mental model từ tầng hardware tới chardev UAPI; phân biệt số GPIO kiểu cũ, line offset và chân header; học cách dùng descriptor trong kernel và chip/line trong userspace. Ta dựng hai chip mô phỏng gpio-sim để thấy vì sao không hardcode gpiochip0.

### Mục tiêu đầu ra

Bạn có thể đọc mapping từ schematic tới line name và offset, giải thích input/output/pull, phân biệt raw level với logical active, hiểu line request và ownership, chạy inventory bằng ioctl v2, tạo và dọn gpio-sim an toàn. Kết quả mô hình không được ghi là kết quả đo điện thật.

## 2. Điều kiện và tài liệu

Cần T09 về kernel config/rootfs, T11–T13 về fd và ioctl, T16 về evidence. Phần CPU/GPIO tùy SoC nên không đoán chân của một board nếu chưa có model, revision và schematic. Tài liệu Linux 6.12 GPIO consumer API, legacy, userspace GPIO chardev v2, gpio-sim và libgpiod là chuẩn kỹ thuật. Nội dung này bổ sung độc lập, video chỉ dùng khi liên quan và timestamp đã có xác nhận. VM lab cần CONFIG_GPIO_CDEV, CONFIG_GPIO_SIM và CONFIGFS_FS, có /dev nodes. Nếu không có kernel hỗ trợ, chỉ chạy model.

## 3. Từ bit thanh ghi đến chân pad

GPIO controller thường có nhiều line. Hardware có latch output, input sampler, direction, pull configuration, mask/status interrupt, đôi khi debounce. Exact registers phụ thuộc SoC. Khi driver điều khiển, CPU có thể ghi MMIO setting thông qua driver; GPIO expander I2C/SPI lại cần transaction qua bus và có thể sleep. Software không nên giả định mọi GPIO là một lần store MMIO tức thì. Subsystem gpiolib thống nhất interface và liên kết chip driver với consumer.

```flow
Application | Mở gpiochip và request line qua ioctl, hoặc libgpiod
GPIO chardev | Kiểm config, quyền, ownership, tạo anonymous request fd
gpiolib | Ánh xạ chip/offset thành descriptor; polarity và flags
gpio_chip driver | Gọi ops của controller hoặc bus expander
Pin controller / pad | Pin mux, bias, drive strength, input threshold
Mạch ngoài | Tín hiệu điện, nguồn, tải, nút bấm, thiết bị khác
```

Pad có thể multiplex nhiều chức năng: UART TX, PWM, SPI MOSI, GPIO. Chọn line trong gpiolib không bảo đảm pin đang route đúng nếu board configuration sai. Pinctrl/pinmux và GPIO controller có thể cùng IP hoặc khác IP, kernel hỗ trợ liên kết tùy driver. Device Tree thường mô tả cả pinctrl state và consumer gpios property; cần đọc binding chứ không chỉ nhìn số chân.

## 4. Đọc schematic như engineer

Một schematic thường dùng net name: USER_BTN_N, STATUS_LED hoặc EXP_INT. Suffix _N hay nRESET gợi ý active-low nhưng phải xác nhận datasheet/schematic. Bắt đầu từ connector pin vật lý hoặc tên net, theo net tới SoC ball/pad hoặc expander, xác định alternate mux function và bank/offset từ TRM (Technical Reference Manual). Tiếp theo xem board Device Tree cho line name hoặc consumer phandle/flags. Cuối cùng inventory Linux xác nhận chip label và offset. Hai tên có thể giống nhau nhưng khác controller; hai board revision có thể đổi routing.

| Namespace | Ví dụ minh họa | Ai định nghĩa |
|---|---|---|
| Header position | Jx pin n | Schematic board |
| Pad / ball | SOC_GPIO_X | Datasheet / package |
| GPIO chip | gpiochipN | Kernel enumeration |
| Line offset | 0..ngpio-1 | Chip driver |
| Line name | user-btn | Firmware/DT/driver nếu có |
| Consumer label | app-btn | Request hiện tại |

Bảng chỉ là minh họa namespace, không phải pinout board nào. Không nối dây dựa trên ví dụ tên. Nếu một app chỉ lưu number 17 mà không biết namespace, không thể biết đó là chân header, SoC bank offset hay legacy global GPIO number.

## 5. Điện cơ bản: tại sao input floating nguy hiểm?

Input pin có high impedance, không tự định nghĩa logic 0 hay 1 nếu để hở. Noise, capacitance và leakage có thể làm pin đổi state ngẫu nhiên. Pull-up hoặc pull-down đưa điện áp về mức ổn định khi không có tín hiệu drive. Mạch nút nhấn có thể pull-up về supply phù hợp rồi switch nối ground: mặc định electrical high, nhấn low. Nhưng mức supply, giá trị resistor, current và input thresholds phải lấy từ tài liệu board. Không mặc định tất cả GPIO chịu 5 V; một số chỉ hỗ trợ mức thấp hơn, và một số pin không tolerant. Không drive output trực tiếp vào output thiết bị khác.

### Ba state cần phân biệt

Input đọc mức, output push-pull có thể chủ động drive high hoặc low, high impedance là không drive một mức mạnh. Open-drain chỉ drive một mức (thường low) và release để pull-up đưa high; wired-AND hay shared interrupt là ví dụ. Khi output cấu hình sai và hai bên drive ngược, dòng có thể vượt giới hạn. Software có thể báo success dù circuit đã bị contention. Cần schematic, datasheet, common reference ground và trạng thái power sequencing. Không thực hiện wiring nếu chưa biết điều kiện điện an toàn.

## 6. Direction không phải logical polarity

Direction input/output nói ai drive signal. Active-low nói logical assertion tương ứng electrical low. Raw 1 thường là electrical high được hardware sampler báo; logical 1 nghĩa active theo consumer. Công thức cơ bản trong mô hình: logical_active = raw_level XOR active_low. Với active_low=1, raw 0 là active 1. Với active_low=0, raw và logical giống nhau. Không XOR lần nữa nếu API đã áp dụng inversion.

```formula
Polarity trong mô hình :: logical_active = raw_level xor active_low :: XOR một lần nếu chưa áp dụng polarity; trong C là ^ với input 0/1.
Nút active-low khi nhấn :: 0 xor 1 = 1 :: Electrical low tương ứng logical active.
Nút active-low khi thả :: 1 xor 1 = 0 :: Electrical high tương ứng logical inactive.
```

| Raw | active-low | Logical |
|---:|---:|---:|
| 0 | 0 | 0 |
| 1 | 0 | 1 |
| 0 | 1 | 1 |
| 1 | 1 | 0 |

Giả sử button pull-up active-low: thả = raw1/logical0; nhấn = raw0/logical1. Edge physical falling là logical rising. Khi trace event dùng GPIO v2 với ACTIVE_LOW, event IDs tương ứng logical transitions; ghi polarity vào metadata. Đây là điểm nối T18 và T20.

## 7. GPIO legacy integer: tại sao không dùng làm design mới

Hệ thống Linux cũ có global GPIO number (base + offset), kernel API gpio_request, gpio_direction_input, gpio_get_value, và sysfs /sys/class/gpio/export. Legacy global number phụ thuộc base allocation và controller order; mapping có thể thay đổi qua kernel config, DT, probe order và hotplug. Không lấy số từ bài tutorial board khác. GPIO sysfs ABI cũ được deprecate cho GPIO userspace; vẫn có thể xuất hiện vì compatibility, nhưng ứng dụng mới nên dùng character device ABI. T19 sẽ giải thích sysfs nói chung vẫn hữu ích cho attribute nhỏ, không phải mọi sysfs đều deprecated.

Một tutorial cũ viết echo 17 > export rồi đọc gpio17/value; không có đủ evidence rằng 17 là net bạn muốn, có thể pin đang thuộc consumer khác. Không thực thi vào export trên board đang chạy. Chỉ đọc tài liệu để hiểu lịch sử và khi maintain legacy system.

## 8. Kernel descriptor-based API

Một kernel consumer mới thường lấy descriptor theo device + connection ID, ví dụ devm_gpiod_get(dev, "reset", GPIOD_OUT_LOW) dựa trên mapping firmware. Tên "reset" nối với property reset-gpios theo convention/binding. Trả ERR_PTR khi lỗi, dùng IS_ERR/PTR_ERR, không so với NULL nếu API không phải optional. GPIOD_OUT_LOW ở descriptor API là logical 0 (inactive nếu active-low), không phải mặc định physical low. Đọc docs của hàm đúng context.

```c
/* Sketch trong probe của driver thật, không phải module lab này. */
desc = devm_gpiod_get(dev, "reset", GPIOD_OUT_LOW);
if (IS_ERR(desc))
    return PTR_ERR(desc);
/* Trong process context nếu controller có thể ngủ: */
gpiod_set_value_cansleep(desc, 1); /* logical active */
```

Một GPIO expander qua I2C có thể sleep; dùng gpiod_cansleep và các _cansleep accessors phù hợp. Không gọi API sleepable trong hard IRQ. Raw API có khi cần đọc mức vật lý nhưng phần lớn consumer nên dùng logical semantics; tránh trộn raw với logical. devm release theo device lifecycle, không kéo dài qua fd cũ (T15).

## 9. GPIO character device ABI v2

Userspace mở /dev/gpiochipN. fd chip dùng query GPIO_GET_CHIPINFO_IOCTL, GPIO_V2_GET_LINEINFO_IOCTL, GPIO_V2_GET_LINE_IOCTL (request). Query metadata trả offset/name/consumer/flags; không cấp quyền đổi direction hoặc value. Request struct cung cấp offsets, number of lines, consumer label, config flags/attributes; ioctl trả request.fd riêng. Request fd đại diện quyền sở hữu line(s) và dùng get/set value hay edge events. fd chip có thể đóng sau request thành công; request vẫn sống tới last close. Với multi-line request, bit positions trong mask tương ứng index trong offsets array, không phải global offset.

```flow
Chip fd | GET_CHIPINFO và GET_LINEINFO cho inventory, chưa sở hữu
Request ioctl | offsets + config flags + consumer; kernel kiểm từng line
Request fd | Quyền truy cập line(s) đã request, giá trị và events
dup/fork | Reference fd có thể được dùng chung; đừng giả release khi parent close
Last close | Kernel release request; pin state sau đó không được app cam kết
```

Chardev v1 API cũ có struct gpiohandle/gpioevent; v2 có struct gpio_v2_line_request/config, added richer flags và sequence. Không trộn struct hoặc ioctl numbers. Linux kernel hỗ trợ UAPI tùy version/config; libgpiod library API version là chuyện riêng.

## 10. Ownership và EBUSY

Một line có thể được kernel consumer, GPIO hog, hoặc userspace request khác chiếm. Line info có USED flag và consumer label nếu cung cấp, nhưng query và request không atomic cùng nhau: giữa query và request, process khác có thể acquire. Request syscall là authority. EBUSY không phải lỗi nên sửa bằng chmod 777 hay unload driver đang sử dụng; trước hết xác định consumer và mục đích của line. Nếu reset line thuộc hardware driver, việc cưỡng chiếm có thể làm thiết bị reset. Sử dụng GPIO subsystem đúng phân vùng trách nhiệm.

Permissions của node cũng quan trọng. EPERM/EACCES có thể xảy ra ở open; không kết luận line đang bận từ lỗi quyền. Thiết lập user group/device policy theo distro, least privilege. Các lệnh sudo trong bài chỉ dành cho VM lab synthetic. Không mở rộng quyền GPIO cho mọi user.

## 11. Output initial value và glitch

Khi request output, chọn initial logical value trong cùng config nếu UAPI/hardware hỗ trợ, tránh trình tự request rồi set khiến pin có trạng thái trung gian. Tuy nhiên atomic request ở API không bảo đảm không có glitch điện trên mọi controller/pinmux/board; bootloader, pinctrl switching, supply và external circuit cũng ảnh hưởng. Nếu pin là reset hoặc enable nguồn, timing cần được thiết kế và đo. Không dùng GPIO userspace cho waveform yêu cầu timing chính xác: scheduler latency và controller bus overhead biến đổi. Kernel subsystem PWM, I2C, SPI, input, LED thường phù hợp hơn.

## 12. Map theo identity thay vì enumeration

Nếu app hardcode /dev/gpiochip0 offset0, sau khi thêm controller khác, gpiochip0 có thể là chip khác. Trong lab hai chip synthetic a và b đều có offset0. Mỗi line name unique theo fixture: elm-a-btn và elm-b-btn. Inventory nhận chip path do script khám phá và tìm unique line name trên chip. Production phải có identity đủ ổn định như firmware path/label, topology và expected line count; name có thể empty hoặc duplicate. Không coi string label là globally unique. Fail closed khi không tìm thấy hoặc có nhiều match. Hãy phát triển table mapping gồm board identity, endpoint identity và expected polarity; verify trước request.

## 13. Mô hình mapping: kiểm lỗi mà không cần root

```c
#include <assert.h>
#include <stdio.h>
#include <string.h>
/* Synthetic inventory: not gpiolib or real voltage. */
struct line { const char *chip, *label, *name; unsigned offset; };
static int locate(const struct line *ls, unsigned n, const char *label,
                  const char *name, const struct line **out)
{
    *out=NULL;
    for (unsigned i=0;i<n;++i) {
        if (strcmp(ls[i].label,label) || strcmp(ls[i].name,name)) continue;
        if (*out) { *out=NULL; return -2; }
        *out=&ls[i];
    }
    return *out ? 0 : -1;
}
static unsigned logical(unsigned raw, unsigned active_low)
{
    assert(raw<=1 && active_low<=1);
    return raw ^ active_low;
}
int main(void)
{
    const struct line a[]={{"gpiochip0","panel","button",2},
                           {"gpiochip1","aux","button",0}};
    const struct line b[]={{"gpiochip0","aux","button",0},
                           {"gpiochip1","panel","button",2}};
    const struct line duplicate[]={{"gpiochip3","panel","button",2},
                                   {"gpiochip4","panel","button",1}};
    const struct line *m;
    assert(locate(a,2,"panel","button",&m)==0 &&
           m->offset==2 && !strcmp(m->chip,"gpiochip0"));
    assert(locate(b,2,"panel","button",&m)==0 &&
           m->offset==2 && !strcmp(m->chip,"gpiochip1"));
    assert(locate(b,2,"missing","button",&m)==-1 && !m);
    assert(locate(duplicate,2,"panel","button",&m)==-2 && !m);
    for(unsigned r=0;r<2;++r)
        for(unsigned p=0;p<2;++p)
            printf("raw=%u active_low=%u logical=%u\n",r,p,logical(r,p));
    assert(logical(0,1)==1 && logical(1,1)==0);
    puts("PASS: mapping reorder, absent/ambiguous and polarity model");
}
```

Model mô phỏng thứ tự chip thay đổi, hai chip có index khác. Đọc assertion: lookup theo tên đúng phải giữ target khi reorder; duplicate phải bị từ chối; XOR polarity phải đúng. Nó không mô phỏng kernel ioctl hay điện. Thử thay fixture b thành cùng name a trong bản sao và dự đoán lookup result. Model test đếm một mapping đúng không có nghĩa xác định chip thật; chỉ kiểm thuật toán và rule ambiguity.

## 14. Inventory raw UAPI: xem thực tế kernel trả gì

```c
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
```

Client mở chip path read-only, hỏi chip info, lặp line offsets, dùng GPIO_V2_GET_LINEINFO_IOCTL. Nó chỉ in metadata và chọn unique name; không request line, không đổi state. Struct zero-init quan trọng vì có reserved fields. Nếu chip có hàng trăm offsets, loop có thể tốn thời gian nhưng phù hợp khi setup; production có thể cache mapping theo lifecycle event và validate trước request. Nếu line info ioctl trả ENOTTY, kiểm ABI v2 availability và đúng node. Name từ kernel có kích thước fixed; dùng kỹ thuật in bounded strings trong parser thực tế, không suy từ user-supplied names. Inventory chỉ là một momentary snapshot.

## 15. gpio-sim: kernel fixture thật, không phải hardware

gpio-sim cung cấp simulated GPIO chip thông qua configfs. Khi kernel có feature và mount configfs, ta khai báo bank, number of lines, tên, rồi live=1 để kernel instantiate. Chip xuất hiện như GPIO device trong Linux; userspace có thể request qua chardev và thay pull synthetic bằng sysfs file của simulator. Điều này kiểm actual GPIO subsystem paths nhưng không có điện áp, bounce, pad mux hay noise thật. Chỉ dùng script trong guest có snapshot. Tên sim_gpio0/pull thuộc gpio-sim ABI, không phải generic GPIO sysfs export. Không thay trên physical controller.

```flow
configfs | Tạo elm-a và bank0, num_lines, line names
live=1 | gpio-sim tạo platform device và chip
dev_name / chip_name | Khám phá identity thực tại runtime
sim_gpio0/pull | Kích thích mức pull synthetic
live=0 | Hủy chip sau khi mọi request đã close
rmdir | Xóa line groups, bank rồi device
```

## 16. Script setup/cleanup hoàn chỉnh

```bash
#!/bin/sh
# Guest VM only. Change ONLY named synthetic chips, never physical GPIO.
set -eu
[ "$#" -ge 2 ] || { echo "usage: $0 create|info|pull|destroy a|b [pull-up|pull-down]" >&2; exit 2; }
op=$1
case "$2" in a|b) tag=$2;; *) exit 2;; esac
root=/sys/kernel/config/gpio-sim
dev=$root/elm-$tag
bank=$dev/bank0
[ -d "$root" ] || { echo 'gpio-sim configfs absent' >&2; exit 2; }
# Refuse paths that aren't our fixture before modifying them.
verify() {
    [ -d "$bank/line0" ] && [ "$(cat "$bank/line0/name")" = "elm-$tag-btn" ]
}
path() {
    verify
    chip=$(cat "$bank/chip_name")
    platform=$(cat "$dev/dev_name")
    case "$chip" in gpiochip[0-9]*) ;; *) return 1;; esac
    case "$platform" in gpio-sim.[0-9]*) ;; *) return 1;; esac
    printf '%s\n' "/sys/devices/platform/$platform/$chip"
}
case "$op" in
create)
    [ ! -e "$dev" ] || { echo 'fixture exists, refuse overwrite' >&2; exit 2; }
    mkdir "$dev"
    cleanup() {
        set +e
        [ ! -f "$dev/live" ] || printf '0\n' > "$dev/live"
        for i in 3 2 1 0; do [ ! -d "$bank/line$i" ] || rmdir "$bank/line$i"; done
        [ ! -d "$bank" ] || rmdir "$bank"
        rmdir "$dev"
    }
    trap cleanup EXIT
    mkdir "$bank"
    printf '4\n' > "$bank/num_lines"
    for i in 0 1 2 3; do mkdir "$bank/line$i"; done
    printf 'elm-%s-btn\n' "$tag" > "$bank/line0/name"
    printf 'elm-%s-led\n' "$tag" > "$bank/line1/name"
    printf 'elm-%s-aux2\n' "$tag" > "$bank/line2/name"
    printf 'elm-%s-aux3\n' "$tag" > "$bank/line3/name"
    printf '1\n' > "$dev/live"
    trap - EXIT
    ;;
info)
    p=$(path)
    printf 'chip=/dev/%s\npull=%s/sim_gpio0/pull\n' "$(basename "$p")" "$p"
    ;;
pull)
    [ "$#" -eq 3 ] || exit 2
    case "$3" in pull-up|pull-down) ;; *) exit 2;; esac
    p=$(path)
    printf '%s\n' "$3" > "$p/sim_gpio0/pull"
    ;;
destroy)
    verify
    printf '0\n' > "$dev/live" # release ALL line requests first
    for i in 3 2 1 0; do rmdir "$bank/line$i"; done
    rmdir "$bank" "$dev"
    ;;
*) exit 2;;
esac
```

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
map_model: map_model.c
	$(CC) $(CFLAGS) $< -o $@
inventory: inventory.c
	$(CC) $(CFLAGS) $< -o $@
check: map_model inventory
	./map_model
	sh -n sim.sh
clean:
	rm -f map_model inventory
```

Script giới hạn tag a/b, từ chối overwrite fixture, kiểm name trước modify. Nếu create fail, trap cleanup best-effort; xem log và xác định state còn tồn tại trước khi retry. Không tự động mount configfs hay load module. info đọc dev_name và chip_name do kernel sinh, in path. Nếu kernel không có ABI path như 6.12, tra docs đúng version và dừng thay vì sửa path để tác động controller thật. destroy cần đảm bảo tất cả fd/request đã được close; nếu báo busy, xử lý ownership trước, không ép remove.

## 17. Lab 1: mapping host, compile inventory

```bash
cd labs/t17
make check
```
Kỳ vọng model PASS và inventory compile với Linux userspace UAPI headers. Không cần sudo. Ghi lại bảng raw/logical rồi đổi active-low trong bản sao model, xem failure. Nếu compiler không biết struct gpio_v2_line_info, kiểm headers version; đừng tự khai struct khác size. Đọc inventory từng syscall, phân biệt query metadata và request. Khi chưa có sim hoặc board, không chạy inventory trên path đoán đại.

## 18. Lab 2: tạo hai gpio-sim chip và tìm line

Trong VM bỏ được; kiểm configfs mount và module hỗ trợ.
```bash
sudo modprobe gpio-sim
mountpoint /sys/kernel/config
# Nếu chưa mount trong VM, mount tại mountpoint chuẩn:
# sudo mount -t configfs none /sys/kernel/config
sudo sh sim.sh create a
sudo sh sim.sh create b
sudo sh sim.sh info a
sudo sh sim.sh info b
```
Không lấy giá trị chip từ ví dụ. Gán CHIP_A/CHIP_B bằng đường dẫn /dev/gpiochipN được script in trong session thật:
```bash
CHIP_A=$(sudo sh sim.sh info a | sed -n 's/^chip=//p')
CHIP_B=$(sudo sh sim.sh info b | sed -n 's/^chip=//p')
sudo ./inventory "$CHIP_A" elm-a-btn
sudo ./inventory "$CHIP_B" elm-b-btn
```
Dự đoán offset của tên btn là 0 trên cả hai fixture. Kiểm output thực, không cần biết N. Chạy query elm-b-btn trên CHIP_A, expected fail not unique/not found. Không request output. Hủy b và a sau thí nghiệm:
```bash
sudo sh sim.sh destroy b
sudo sh sim.sh destroy a
```
Nếu mountpoint thiếu hoặc modprobe fail, kiểm config và không tạo file path giả. Dọn chỉ fixture đã tạo; không unmount configfs nếu guest có subsystems khác đang dùng.

## 19. Lab 3: lập mapping board không cần cấp điện

Lấy schematic và pinout chính thức của board bạn định sử dụng, không cần cắm dây. Chọn một net button và LED. Ghi board revision, header/pad, mux, controller, offset theo TRM, active-low, pull, voltage domain, consumer hiện tại, DT phandle, expected line name. Nếu chưa đủ document ghi UNKNOWN, không đoán. So sánh với inventory trong guest synthetic; phần nào là namespace và phần nào chỉ là assumption? Trình bày kế hoạch xác nhận với multimeter/oscilloscope sau khi có sơ đồ, nhưng không thay state pin khi chưa được review an toàn. Driver thật có thể dùng led/gpio-keys subsystem thay vì raw userspace.

## 20. Debugging scenario: LED khác sáng sau kernel update

Một app kiểm gpiochip0, offset1 từ image cũ. Sau update thêm GPIO expander probe sớm hơn; app có thể điều khiển line khác. Điều này là giả thuyết, không khẳng định nguyên nhân khi chưa so inventory. Stop app để tránh tác động không mong muốn, kiểm board revision và DT, diff chip info label/name/line count giữa versions, xác định consumer. Reproduce bằng reorder fixture trong model, verify lookup bảo toàn unique identity. Fix mapping có validation và fail closed. Nếu active low cũng thay, thiết kế polarity test riêng (raw vs logical), không gộp hai nguyên nhân.

## 21. Debugging scenario: input đổi ngẫu nhiên khi thả nút

Các giả thuyết gồm floating, pull không được hỗ trợ, pinmux sai, electrical noise, bounce, hoặc app đọc raw thay vì logical. Không kết luận ngay là debounce cần tăng lên 500ms. Kiểm schematic và board config, xác định bias thực và mức hợp lệ, xem consumer ownership. Trong sim chỉ có synthetic pull changes, không chứng minh noise. Với board có thiết kế đo an toàn, capture signal/time và đối chiếu event log, xác định transient thật hay event loss. Nếu thả nút luôn raw low dù expected high, kiểm routing/polarity trước khi điều chỉnh filter.

## 22. Independent challenge: resolver chống ambiguity

Viết bảng mapping app cho hai board revision giả lập, fixture a/b. Chọn endpoint muốn đọc là button. Hàm resolve phải nhận explicit chip identity và line name, trả lỗi nếu name empty hoặc duplicate, không fallback sang offset0. Tái lập reorder, duplicate, missing line và unexpected ngpio. Trước khi code dự đoán kết quả. Dùng model C hoặc script test host, không cần quyền root. Ghi review: nếu label không unique trên toàn hệ, làm sao bổ sung identity từ firmware path? Nếu kernel update đổi name, lựa chọn fail hay compatibility mapping explicit? Senior engineer cần ưu tiên tránh điều khiển nhầm hardware.

## 23. Engineering Mindset – Tư duy kỹ sư

Independent: vẽ đầy đủ đường từ node đến circuit. Giải thích direction, bias và active-low không thay thế nhau. Guided: đọc line info rồi chỉ ra tại sao inventory không acquire. AI-Assisted: yêu cầu AI giải thích GPIO 17 của board không xác định; kiểm xem câu trả lời có đoán pinout. Dừng nếu không có schematic/revision. Review code AI sinh xem có dùng sysfs export deprecated cho app mới, có hardcode chip index, có XOR active-low hai lần, có kiểm EBUSY và close fd không. Chỉ dùng sim để xác nhận logic, ghi riêng hardware validation. Trade-off gồm kernel vs userspace, porting, latency, pin ownership, electrical safety.

## 24. Interview và đánh giá kiến thức

Nêu khác biệt line offset với global number. Giải thích tại sao fd chip không bằng fd request. Active-low có nghĩa đảo drive direction không? Khi nào _cansleep cần thiết? Sysfs GPIO legacy bị deprecated nhưng sysfs attribute của driver còn hợp lệ vì sao? Tại sao line info USED không đủ làm mutex? Thực hiện quiz và flashcards, tự vẽ state machine request/release. Ghi checklist và model evidence.

## 25. Bước tiếp theo: sự kiện thay vì đọc liên tục

Polling một line bằng loop có thể bỏ lỡ pulse và tốn CPU. GPIO v2 cho edge events kèm timestamp/sequence qua request fd. T18 sẽ request input, chọn logical rising/falling, xử lý queue, event loss và contention. Hãy giữ script gpio-sim trong gói lab, nhưng sau mỗi bài hủy fixture; bài tiếp theo tạo lại. Đọc docs GPIO consumer/chardev v2 và gpio-sim trước khi thao tác. Không dùng sysfs export/legacy integer cho ứng dụng mới.

## 26. Tổng kết: bản đồ là một hợp đồng

Kỹ sư embedded cần chịu trách nhiệm đúng tuyến tín hiệu, không chỉ API return 0. Mapping identity, polarity, pinctrl, owner và electrical conditions là những giả định cần kiểm. Model host chứng minh rule, gpio-sim kiểm kernel subsystem, board đo điện xác minh circuit. Không gộp ba tầng evidence. Ghi rõ phần chưa biết và kế hoạch xác nhận, nhất là khi chuyển production board.

### Phụ lục cơ chế pinctrl và GPIO consumer: hai bản đồ khác nhau

Hãy hình dung một SoC có bank GPIO gồm nhiều bit và một register mux cho mỗi pad. Register direction điều khiển output enable, register data in chứa logic sampler, register output latch chứa giá trị sẽ drive khi output enable. Pinmux lại chọn block nào nối đến pad, chẳng hạn GPIO hay UART. Vì vậy đọc data in một bit hợp lệ không nhất thiết chứng minh một connector đang nối tới GPIO bạn nghĩ. Nếu mux đang chọn UART, dữ liệu đọc có thể không mang nghĩa mong muốn; cụ thể behavior tùy TRM. Trong Linux, pinctrl driver mô tả pin groups, functions và pin configurations, trong khi gpiochip cung cấp descriptor offsets. Một liên hệ giữa pin range của GPIO và pin controller có thể được firmware/driver khai báo. Không suy rằng GPIO offset luôn bằng pinctrl pin number.

Khi một driver probe, device core có thể chọn state default của pinctrl, rồi consumer API request descriptor. Một state sleep có thể đổi pin configuration khi suspend. Nếu app đọc pin trước và sau resume thấy khác, kiểm state sleep, power domain và consumer lifecycle, không mặc định lỗi ở read syscall. Với external expander, GPIO controller còn có nguồn, reset và interrupt của riêng nó; nếu I2C không giao tiếp được, line get/set có thể fail. Đây là ví dụ dependency chain: software-visible pin không đơn độc mà phụ thuộc bus, regulator, pin state và driver bind.

### Ví dụ Device Tree chỉ để học cách đọc

```dts
/* Phác thảo cho board giả định; không nạp lên board thật. */
example-consumer {
    compatible = "example,consumer";
    reset-gpios = <&example_gpio 3 GPIO_ACTIVE_LOW>;
    pinctrl-names = "default";
    pinctrl-0 = <&example_pins>;
};
```

Phandle example_gpio chỉ tới controller, cells sau phandle được giải thích theo binding controller. Trong một binding phổ biến có offset và flags, nhưng không mặc định mọi controller đều dùng đúng hai cells. GPIO_ACTIVE_LOW là flag logical polarity, không thay thế pin settings. example_pins mô tả một pinctrl group với binding khác. Driver gọi devm_gpiod_get với connection ID reset thì firmware lookup tìm reset-gpios theo convention. Cần compatible và binding đúng để driver bind. Đây không phải Device Tree có thể compile đầy đủ vì thiếu include, controller nodes, phandles và board data. Ta sẽ học sâu về DT và GPIO consumer driver trong các tuần sau. Mục tiêu hiện tại là biết lần theo từng tầng, không copy fragment rồi đoán số.

### Reliability: đường đi của lựa chọn mặc định

Giả sử status LED là active-low và được nối qua transistor. Bạn muốn nó mặc định tắt lúc boot, khi app chưa chạy, khi close và khi app crash. Request output initial inactive chỉ giải quyết giai đoạn request. Các giai đoạn reset SoC, bootloader, kernel pinctrl, trước request, sau release và mất nguồn là các trạng thái khác. Tại mỗi giai đoạn, ai sở hữu pin? Bias nào đang hiệu lực? Có external resistor để xác định safe default không? Sau request close, GPIO framework không cam kết giữ output cho người dùng cũ. Vì vậy an toàn điện và fail-safe phải thiết kế ở circuit hoặc subsystem/kernel phù hợp, không trông vào một lệnh gpioset chạy xong.

### Practical reasoning: sáu trường hợp quan sát

| Quan sát | Không vội kết luận | Việc cần đối chiếu |
|---|---|---|
| Chip N thay giữa hai boots | Offset đổi trên cùng controller | chip label, firmware identity, line names |
| Raw 0, logical 1 | API đọc sai | ACTIVE_LOW flag và polarity schematic |
| Request EBUSY | Permission denied | consumer info, kernel driver hoặc app giữ request |
| Query ENOTTY | Line điện hỏng | Node type, kernel/UAPI version |
| Input thay khi không nhấn | Debounce là đủ | bias, mux, electrical noise |
| Output success nhưng không thấy tín hiệu | Driver luôn đúng | pad mapping, circuit, power, đo theo datasheet |

Mỗi dòng nhắc ta quan sát một layer không cho phép kết luận toàn chain. Ví dụ kiểm bằng raw ioctl inventory có thể chứng minh chip node trả đúng name, nhưng không cho biết net ngoài có continuity. Muốn kiểm continuity cần phương pháp đo điện an toàn và schematic; không thử drive hai pin để tìm pin nào nối nhau. Trả EBUSY là evidence ownership ở request time, không nhất thiết biết owner chính xác nếu label rỗng; cần thêm thông tin từ subsystem, không giết process vô tội.

### Bài tập lập sơ đồ nguồn dữ liệu

Trên giấy, vẽ hai controller A và B mỗi controller bốn lines. Gán A offset0 elm-a-btn, B offset0 elm-b-btn. Boot thứ nhất A là chip0, B chip1; boot thứ hai đảo. Viết resolver nhận identity B, expected label và button name. Với duplicate name trong B, trả lỗi; với B missing, không fallback A. Với name đúng nhưng polarity chưa được xác nhận, phân biệt mapping success và configuration pending. Nếu app muốn request hai lines offset 3 và 1 theo thứ tự đó, mask bit0 chọn offset3, bit1 chọn offset1. Hãy tính mask khi chỉ muốn bit của offset1. Đáp án cần giải thích index trong request array; không dùng 1 dịch offset nếu offsets không liên tục. Đây là chuẩn bị cho UAPI v2 ở T18.

Khi review thiết kế, ghi explicit precondition cho mỗi thao tác: controller phù hợp, line không do subsystem khác quản lý, direction an toàn, polarity đúng, permission đủ. Sau đó define postcondition đọc được logical state và release đúng. Đừng để API low-level quyết định policy ở lớp app. Mỗi lỗi cần chỉ rõ stage: open chip, query line, resolve identity, request, operate, close. Log thiết kế như vậy giúp debug board mới nhanh hơn nhiều so với thông báo chung "GPIO failed".
