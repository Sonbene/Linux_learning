## 1. Bài toán: tại sao một LED đơn giản lại cần device model?

Khi mới học embedded, một bài bật tắt LED thường bắt đầu bằng cách chọn pin, đặt pin làm output và ghi 0 hoặc 1. Trên Linux, thao tác cuối cùng vẫn có thể là thay một bit của GPIO controller, nhưng hệ thống còn phải giải quyết câu hỏi ai sở hữu pin, pin nằm trên controller nào, driver được bind lúc nào, ai được phép thay trạng thái, callback có thể ngủ hay không và phải làm gì khi thiết bị bị remove. Chỉ học cách ghi GPIO không giải quyết được các vấn đề đó.

Tưởng tượng một thiết bị thu dữ liệu có LED xanh biểu thị trạng thái hoạt động. Firmware của board A nối LED theo kiểu active-high. Board B thay đổi thiết kế sang active-low. Board C chuyển LED sang GPIO expander trên bus I²C để tiết kiệm chân SoC. Ứng dụng mong muốn gửi cùng một ý nghĩa: hiển thị trạng thái hoạt động. Nếu ứng dụng phải biết địa chỉ thanh ghi của từng board, biết cách đảo điện áp và tự tạo timer thì phần mềm rất khó tái sử dụng. Nếu hai ứng dụng và một kernel driver cùng ghi pin, kết quả không xác định được theo hợp đồng nào.

Bài này hướng dẫn chuyển từ tư duy điều khiển pin sang tư duy điều khiển một thiết bị có ý nghĩa. LED class cung cấp giao diện chung, GPIO descriptor biểu diễn tài nguyên phần cứng theo firmware, platform driver giữ quyền sở hữu và device model quản lý vòng đời. Cơ chế được đối chiếu với Linux 6.12; các chương trình tự viết dùng GPIO simulator trong guest hoặc mô hình C thuần trên host. Không điều khiển LED báo nguồn, lỗi an toàn, chân reset, boot strap hay thiết bị thật chưa được review. Không cần MMIO để làm tất cả lab.

## 2. Ba lớp hợp đồng và đường đi từ ứng dụng đến pad

### Mô hình trực quan

Hãy tách three contracts. Giao diện ứng dụng nói LED nào và mức brightness nào. Driver nói cách biến yêu cầu brightness thành lệnh đúng cho phần cứng. Firmware mô tả kết nối cụ thể: controller, offset, polarity, pinctrl và power topology. Device model nối các đối tượng runtime với driver và quản lý vòng đời của chúng. Không có lớp nào là bản sao của lớp khác.

```flow
Application | Yêu cầu LED báo trạng thái qua brightness hoặc trigger
LED class / core | Parse text ABI, quản lý brightness, blink, trigger và callback
LED driver | Chuyển brightness thành logical active hoặc inactive
GPIO descriptor / gpiolib | Xác định line thuộc provider, áp dụng polarity, gọi chip operation
GPIO controller | Đổi trạng thái output qua MMIO hoặc giao dịch bus
Board / LED | Pad, transistor, điện trở, nguồn và dòng ánh sáng
```

Ví dụ ứng dụng ghi 1 vào brightness. LED driver không cần biết điện áp 3,3 V hay 1,8 V; nó dùng logical active. Gpiolib áp dụng cờ polarity rồi gửi giá trị tới provider. Nếu provider là expander, I²C subsystem có thể xếp hàng giao dịch trước khi thiết bị ngoài SoC cập nhật output. Từng bước có lỗi và độ trễ riêng. Việc shell không in lỗi là bằng chứng về thao tác phần mềm, không phải phép đo điện áp hoặc xác nhận ánh sáng.

Ngược lại, đo LED sáng không tự chứng minh nó được điều khiển bởi đúng driver: bootloader có thể để pin ở trạng thái cũ hoặc một trigger khác gây sáng. Bài T25 dạy release identity; ở đây cần nối boot evidence, live DT, owner, class device, logical state và raw value.

## 3. Nhìn mạch LED: dòng, điện áp và polarity khác nhau

### Tại sao không suy ra từ số 0 hoặc 1?

Một sơ đồ active-high minh họa gồm ngõ ra GPIO, điện trở giới hạn dòng và LED nối về GND. Khi output đưa mức cao phù hợp, có thể có dòng qua LED. Mạch active-low minh họa nối LED và điện trở từ nguồn tới pin có khả năng sink dòng; output mức thấp có thể tạo dòng. Transistor hoặc bộ đệm đảo mức cũng thường gặp. Đây là mô hình trực quan, không phải chỉ dẫn đấu board thật. Kiểm tra sơ đồ đúng revision, điện áp IO bank, dòng source/sink định mức, giới hạn cả nhóm pin, hướng diode và trạng thái reset.

```flow
Active-high mẫu | Output → điện trở → LED → GND; mức cao thường làm dòng chạy
Active-low mẫu | VDD → điện trở → LED → output; mức thấp có thể sink dòng
Mạch có transistor | Polarity phụ thuộc tầng đảo và enable; phải đọc schematic
Yêu cầu phần mềm | Logical active = LED được yêu cầu bật; không đồng nhất với mức cao
```

Nếu mô hình chỉ có điện trở nối tiếp, nguồn lý tưởng 3,3 V, sụt áp LED giả định 2,1 V và điện trở 330 Ω, dòng minh họa khoảng 3,6 mA. Không dùng con số này để chọn mạch khi chưa đọc datasheet; sụt áp biến thiên theo dòng/nhiệt độ, mức output không lý tưởng, một số board dùng current sink hoặc PWM controller. Công thức chỉ làm rõ vì sao GPIO output không phải là một nguồn điện áp tùy ý.

```formula
Hiệu áp minh họa (V) :: 3.3 − 2.1 = 1.2 :: Giả định bỏ qua sụt áp output và transistor; không phải kết quả đo
Dòng qua điện trở (A) :: I = frac(1.2;330) ≈ 0.00364 :: Mô hình DC đơn giản cho điện trở nối tiếp
Quy đổi (mA) :: 0.00364 × 1000 ≈ 3.64 :: Dòng giả định, kiểm datasheet trước mọi kết nối thật
```

Với GPIO simulator, raw bit có thể xem được qua sysfs của simulator; không có dòng điện, diode hoặc nhiệt độ. Nếu test simulator thành công chỉ kết luận phần software control đúng trong fixture.

## 4. Logical value, raw level và lỗi đảo hai lần

GPIO descriptor API phân biệt logical value với physical/raw value. Đối với line nhị phân đơn giản, push-pull và trạng thái đã ổn định, ký hiệu L là logical active (0/1), A là active-low flag (0/1), R là raw bit mong muốn (0/1). Gpiolib thực hiện chuyển đổi. Công thức không mô tả điện trở kéo hay trạng thái high-impedance của open-drain.

```formula
Chuyển logic sang raw :: R = L xor A :: A = 1 nghĩa logical active được biểu diễn bằng mức thấp
Active-low tắt :: 0 xor 1 = 1 :: Yêu cầu inactive nhưng raw bit high
Active-low bật :: 1 xor 1 = 0 :: Yêu cầu active nhưng raw bit low
Đảo sai hai lần :: 1 xor 1 xor 1 = 1 :: Driver đã đảo trước khi descriptor đảo lại; LED mong bật thành inactive
```

| Polarity | Giá trị logical gửi descriptor | Raw push-pull dự kiến | Ý nghĩa |
|---|---:|---:|---|
| Active-high | 0 | 0 | Off |
| Active-high | 1 | 1 | On |
| Active-low | 0 | 1 | Off |
| Active-low | 1 | 0 | On |

```c
/* Correct for both wiring polarities, given a valid descriptor and sleepable context. */
gpiod_set_value_cansleep(desc, brightness != LED_OFF);

/* Wrong: manual inversion duplicates descriptor mapping on active-low lines. */
gpiod_set_value_cansleep(desc, !(brightness != LED_OFF));
```

Nếu code dùng hàm raw thì nó làm việc với ý nghĩa mức vật lý, không tự xử lý active-low. Raw API hữu ích trong những tình huống provider/consumer thật sự cần mức điện độc lập với polarity, không phải bản sửa chung cho LED bị ngược. Để debug, ghi ba cột ý nghĩa: brightness mong muốn, logical mà driver truyền, raw quan sát. Nếu ngay ở cột logical đã ngược, sửa driver. Nếu logical đúng nhưng raw/polarity không đúng, xem firmware mapping. Nếu raw đúng nhưng LED không sáng, khảo sát pinctrl và mạch thật.

## 5. GPIO descriptor: con_id, device và ánh xạ Device Tree

Từ T17, số offset chỉ có nghĩa trong một GPIO chip. Offset 0 có thể tồn tại ở nhiều chip; nó không phải số pin vật lý trên đầu nối. `gpiod_get()` nhận một device và một con_id để tra bảng tài nguyên theo firmware (hoặc lookup table/ACPI theo trường hợp). Dùng `devm_gpiod_get(dev, "status", GPIOD_OUT_LOW)` trong driver mới: với DT consumer node thông thường con_id "status" tương ứng property `status-gpios`. Tên không chứa đuôi "-gpios" vì gpiolib tự thực hiện việc đó.

```dts
/* Teaching example with two-cell GPIO specifier for this provider only. */
elm-status {
    compatible = "edu,elm-led-t26";
    status-gpios = <&elm26_bank 0 1>;
};
```

Phandle `&elm26_bank` tham chiếu một provider đã khai báo `gpio-controller`. Hai cell tiếp theo, theo binding của simulator lab, là offset 0 và flags 1 (GPIO_ACTIVE_LOW). Một controller khác có thể có số cell khác; luôn kiểm binding thay vì dùng quy tắc này cho mọi bus. Lỗi offset, nhầm bank hoặc flag có thể xảy ra dù DTS compile thành công.

```c
struct gpio_desc *gpio;

gpio = devm_gpiod_get(dev, "status", GPIOD_OUT_LOW);
if (IS_ERR(gpio))
    return dev_err_probe(dev, PTR_ERR(gpio), "status GPIO unavailable\n");
```

Descriptor là pointer tới đối tượng kernel, không phải địa chỉ MMIO, không dereference cấu trúc nội bộ từ consumer. Hàm get yêu cầu line theo context có thể ngủ. `GPIOD_OUT_LOW` là yêu cầu đặt hướng output và initial logical 0 kể cả với active-low. Nếu line là tùy chọn dùng phiên bản get_optional và xử lý NULL; với bài này LED là tài nguyên bắt buộc, thiếu property phải báo lỗi. Không dùng pointer lỗi như pointer thật. Việc devm giúp thu hồi tài nguyên theo device lifetime, không tự xử lý mọi concurrency.

## 6. Device model: platform_device, LED class device và gpiochip

Khi kernel populate node có compatible phù hợp, có thể tạo platform_device. Platform bus chọn driver qua matching; driver probe xin resource và khai báo một LED class device. GPIO provider là một device/driver khác đăng ký gpio_chip. GPIO descriptor liên kết một consumer với một line của provider. Ba đối tượng này có thể cùng xuất hiện trong sysfs nhưng không cùng namespace.

| Đối tượng | Chức năng | Bằng chứng điển hình |
|---|---|---|
| Platform device | Consumer được tạo từ firmware | symlink device/driver và of_node |
| GPIO chip | Provider xuất các line | gpioinfo, chip label và line offset |
| LED class device | Interface LED dùng chung | /sys/class/leds/ |
| Descriptor | Quyền truy cập line trong driver | consumer label, line flags |

```flow
DT và platform bus | Node compatible dẫn tới platform_device và matching
GPIO provider | Đăng ký chip; supplies một line theo offset và flags
Consumer probe | Request descriptor; tạo state riêng từng instance
LED class registration | Tạo interface brightness/trigger cho ứng dụng
Lifetime | Unregister interface trước khi thu hồi descriptor và private state
```

Điểm quan trọng: chỉ khi probe thành công và class registration thành công mới có LED class device mong muốn. Một đường dẫn sysfs tồn tại không có nghĩa là nó thuộc consumer định tìm; LED có thể do mạng, USB hay driver khác đăng ký. Đọc symlink bằng `readlink -f`, so path của parent device với node thực tế, đọc owner GPIO. Không lấy thứ tự liệt kê làm identity, không hardcode gpiochip0 hoặc tên LED của máy khác. Per-instance state nằm trong đối tượng được cấp phát, không dùng global descriptor cho nhiều device.

## 7. LED class: brightness là ABI về chức năng chứ không phải volt

Kernel LED core mô tả mỗi LED qua `struct led_classdev`. Driver thiết lập tên, giới hạn độ sáng, callback, optional trigger và các flags trước khi register. Tên chuẩn thường có dạng `devicename:color:function`; phần device có thể rỗng tùy trường hợp. Cơ chế chống trùng tên có thể tạo hậu tố, nên cần tìm đúng sysfs identity thay vì đoán.

Các attribute như `brightness` và `max_brightness` là text ABI. Với GPIO binary LED, max_brightness = 1. Với PWM/current-controlled LED, max có thể lớn hơn. Một giá trị brightness 100 không có đơn vị mA hay lumens; có thể là mức chuẩn hóa phụ thuộc driver. Với LED không điều chỉnh cường độ, mọi mức bật hợp lệ được ánh xạ sang active. Đừng sửa max_brightness để tạo analog output trên chân GPIO.

```bash
# Read only: run on any lab guest; names vary.
for led in /sys/class/leds/*; do
    [ -e "$led/brightness" ] || continue
    printf '%s max=' "$(basename "$led")"
    cat "$led/max_brightness"
    readlink -f "$led"
    [ ! -r "$led/trigger" ] || cat "$led/trigger"
done
```

Sysfs cung cấp interface trên file ảo, không phải vùng đĩa giữ trạng thái bền vững. Xóa file không phải cách tắt LED. Trong kernel 6.12, `brightness_store()` lấy mutex led_access, parse số, bỏ trigger khi mức = 0, gọi LED core và flush work tương ứng. Lỗi parse như chữ không hợp lệ báo lỗi; core có logic giới hạn brightness theo max, vì thế app nên đọc max và gửi giá trị trong range hợp đồng. Không dùng việc ghi số vượt range làm phép thử đo capability.

## 8. Trigger: ai đang quyết định lúc bật và lúc tắt?

Một LED có thể phản ánh hoạt động disk, heartbeat, network hoặc timer mà ứng dụng không cần liên tục ghi sysfs. Trigger là nguồn event/phần policy ở LED subsystem, không phải một GPIO owner thứ hai. Driver vẫn giữ descriptor; trigger gửi yêu cầu qua LED core. `trigger` nếu được build với support sẽ liệt kê danh sách; tên được chọn thường nằm trong dấu ngoặc vuông.

Ở chế độ manual, chọn `none`, ghi 0 hoặc 1. Ở chế độ timer, chọn `timer` nếu thực sự xuất hiện trong danh sách; lúc đó có thể thấy `delay_on` và `delay_off`, đơn vị millisecond. Khi brightness thay đổi bằng 0 từ sysfs, trigger hiện hành bị bỏ theo LED ABI. Ghi khác 0 trong lúc trigger chạy không nhất thiết dừng timer; nó có thể điều chỉnh mức sáng mà trigger dùng ở pha on. Vì vậy bước test manual luôn tách trigger trước và xác nhận.

| Loại điều khiển | Nguồn quyết định | Owner GPIO |
|---|---|---|
| Manual | Lệnh từ ứng dụng | LED driver |
| Timer trigger | LED core timer và work | LED driver |
| Hardware blink | Controller hỗ trợ blink_set | LED driver |
| gpioset riêng | Một consumer GPIO khác | Không được chia sẻ line đang giữ |

Trigger và brightness là state machine. Giả sử manual ON, bật timer, đọc brightness tức thời thấy 0 vì đang pha off; chưa chứng minh LED hỏng. Nếu test sản phẩm cần đo tỷ lệ bật theo thời gian, thu trace nhiều chu kỳ. Một trigger gắn mặc định từ DT có thể thay đổi trạng thái ngay sau probe, nên initial state và behavior sau registration là hai mốc cần tách riêng.

## 9. Blink, chu kỳ và giới hạn thời gian của Linux

Với timer có on 200 ms và off 800 ms, chu kỳ ý tưởng là tổng hai khoảng. Tần số là nghịch đảo chu kỳ. Duty ở đây chỉ là tỷ lệ thời gian trạng thái on; không biến GPIO thành hardware PWM có đảm bảo thời gian thực.

```formula
Chu kỳ danh định (ms) :: T = 200 + 800 = 1000 :: Một pha on và một pha off trong ví dụ
Tần số danh định (Hz) :: f = frac(1000;1000) = 1 :: 1000 ms bằng 1 s
Duty cycle (%) :: D = frac(200;1000) × 100 = 20 :: Tỷ lệ on trên cả chu kỳ
```

Giả sử thu ba cạnh lên tại t = 0, 1008, 2019 ms (số minh họa, không phải phép đo). Khoảng giữa cạnh lần lượt 1008 ms và 1011 ms. Sai lệch 8 và 11 ms so với nominal 1000 ms. Đừng lấy độ chính xác của lệnh sleep làm độ chính xác pin. Workqueue có thể bị trì hoãn bởi scheduler, CPU idle, bus contention, I²C transaction và interrupt khác. Có thể xảy ra coalescing ở đường work, không đảm bảo một ghi hữu hình cho mọi yêu cầu cực nhanh.

Đối với LED báo trạng thái người nhìn, jitter nhỏ có thể không quan trọng. Đối với việc tạo clock hoặc PWM điều khiển thiết bị cần timing deterministic, LED timer không phù hợp. T29 sẽ khảo sát PWM subsystem, hardware clock, period và duty; ở T26 mục tiêu là xác định state, ownership và khả năng đo, không làm timing benchmark hiệu năng. Trong simulator chỉ dùng giá trị logic/raw, không kết luận đặc tính điện của board.

## 10. Callback brightness_set và brightness_set_blocking

Hai kiểu callback có contract khác nhau. `brightness_set` không được ngủ; return type void. Driver dùng callback này khi đường ghi phần cứng chắc chắn an toàn trong non-sleeping context. `brightness_set_blocking` được phép sleep và trả int để biểu diễn lỗi. Hãy chọn callback theo thiết bị và đường truy cập thật, không theo tên nghe nhanh/chậm.

```flow
led_set_brightness() | API không ngủ; xử lý trạng thái blink hoặc cập nhật mức mong muốn
Fast backend | brightness_set thực hiện thao tác non-sleeping nếu khả dụng
Sleepable backend | LED core đặt công việc; workqueue gọi brightness_set_blocking
Device access | GPIO expander có thể cần chờ bus transaction
Completion / observation | Caller/ABI có thể đã chờ work, nhưng vẫn cần phân biệt requested và actual
```

`led_set_brightness_sync()` là một API kernel khác dành cho nhu cầu đồng bộ và có thể ngủ; xem contract của Linux 6.12, ví dụ software blinking có thể tạo -EBUSY. Không gọi API sync trong hard IRQ. Đọc source `drivers/leds/led-core.c` để biết khi có software blink, ghi nonzero có thể được giữ để ticks tiếp theo, ghi zero yêu cầu dừng blink. Sysfs write path có flush work để đợi đường hiện tại nhưng nó không trả mọi lỗi phần cứng từ backend. Cache brightness có thể khác actual; nếu driver hỗ trợ brightness_get, core có thể đọc lại qua callback theo trường hợp.

Driver lab chọn blocking callback luôn, dùng `gpiod_set_value_cansleep()` cho cả simulated controller và controller có thể ngủ. Đây là lựa chọn bảo thủ, dễ hiểu, không tự tạo workqueue riêng. Upstream gpio-leds tối ưu bằng kiểm `gpiod_cansleep()` lúc probe và chọn callback phù hợp. Một driver tùy biến muốn tối ưu nên có bằng chứng context và lợi ích, không thay chỉ để giảm một lần schedule.

## 11. GPIO expander I²C làm thay đổi contract ra sao?

GPIO tích hợp SoC có thể ghi một thanh ghi qua MMIO dưới lock của provider. GPIO expander trên I²C có thể phải khóa adapter, đợi transaction, gọi bus controller, ngủ khi chờ completion. Với SPI cũng có controller/transaction ngủ. Gọi hàm có thể ngủ ở hard IRQ hoặc khi giữ spinlock có thể báo BUG/WARN "sleeping function called from invalid context" hoặc gây deadlock.

### Tách cấp phát, IO và context

Ba context thường gặp: process context trong sysfs hoặc probe; worker trong workqueue; hard IRQ hoặc timer trong phần atomic. Threaded IRQ handler khác hard IRQ vì thread có thể ngủ theo contract. Không dựa vào việc driver chạy tốt trên GPIO SoC để kết luận an toàn cho expander. Gpiolib có `gpiod_cansleep(desc)` để phát hiện capability. Accessor không có hậu tố cansleep dùng khi chip không cần ngủ và đúng context; accessor có hậu tố cansleep yêu cầu context sleepable. Hậu tố không tự tạo thread thay caller.

```c
/* Sleepable callback in this lesson. */
static int example_set(struct led_classdev *cdev, enum led_brightness val)
{
    /* Private state and valid GPIO descriptor assumed. */
    struct my_state *s = container_of(cdev, struct my_state, cdev);
    gpiod_set_value_cansleep(s->gpio, val != LED_OFF);
    return 0;
}
```

Đo latency từ request đến callback enter, callback exit và raw value nếu môi trường cho phép. Tracepoint, ftrace hoặc instrumentation chọn lọc trong guest tốt hơn printf rải rác. Nếu log cho biết scheduler delay, đừng đổ lỗi cho I²C trước khi đo bus. Hàm setter descriptor là void trong tag 6.12; không suy diễn driver đã xác nhận điện áp chỉ vì callback trả 0. Một controller với hỗ trợ readback hoặc external measurement có thể cung cấp bằng chứng riêng.

## 12. Source walkthrough upstream gpio-leds (Linux 6.12)

Mở `drivers/leds/leds-gpio.c` ở tag v6.12. `gpio_led_probe()` có đường platform data cũ và đường firmware child nodes. Với DT mới, `gpio_leds_create()` đếm child, cấp private state theo số LED, rồi duyệt từng child. Mỗi child gọi `devm_fwnode_gpiod_get()` với fwnode của child, con_id NULL và GPIOD_ASIS trong code tag này. Vì property chuẩn của child là `gpios` thay vì `status-gpios`, không sử dụng cùng lời gọi như custom driver có một consumer function.

Sau khi có descriptor, nó đọc default state qua helper của LED core và các retain flags. `create_gpio_led()` dùng `gpiod_cansleep()` chọn brightness_set hoặc brightness_set_blocking. Nếu default-state keep, đọc logical value bằng accessor phù hợp và xử lý lỗi; on/off xác định state tương ứng. Max brightness = 1. Đặt output direction cùng initial logical value trước khi đăng ký class. Truyền fwnode vào `devm_led_classdev_register_ext()` khi tên do firmware cung cấp; core compose tên và trigger. Upstream còn lựa chọn pinctrl default của class device và cập nhật GPIO consumer name sau khi tên LED cuối cùng được xác định.

```flow
gpio_led_probe | Chọn platform data hay firmware path
gpio_leds_create | Mỗi child một state và descriptor; resolve gpios
create_gpio_led | Xác định can_sleep, initial state, retention và direction
LED class register | Tạo class device với fwnode/attributes/trigger
gpio_led_set | Mức 0 → inactive; mức khác 0 → active qua descriptor
Unregister / shutdown | Device-managed release; shutdown theo retention policy
```

Đây là trình tự đã đối chiếu theo v6.12, không biến pseudo-flow thành API ổn định giữa mọi version. Các kernel vendor có thể patch callback, flag hay pinctrl. Để review một driver mới, so contract với source đúng target thay vì copy nguyên file upstream. Phần lab tự viết cố tình không hỗ trợ nhiều child, hardware blink, panic indicator hoặc retention; nếu dự án cần các chính sách đó, ưu tiên upstream.

## 13. Binding gpio-leds và tiêu chuẩn tên

DT binding `Documentation/devicetree/bindings/leds/leds-gpio.yaml` mô tả parent compatible gpio-leds và child nodes, mỗi child có gpios với một specifier. Child kế thừa common LED binding. `function` và `color` truyền ý nghĩa; `function-enumerator` phân biệt thêm LED cùng function. `label` cũ vẫn tồn tại nhưng deprecated, không nên chọn làm mặc định cho thiết kế mới. Lab A dùng tên từ color/function; tên chính xác do core composition và collision handling quyết định. Tên property không phải tên chip runtime.

```dts
leds {
    compatible = "gpio-leds";
    led-0 {
        gpios = <&elm26_bank 0 1>; /* GPIO_ACTIVE_LOW */
        color = <2>;                /* LED_COLOR_ID_GREEN */
        function = "status";
        default-state = "off";
    };
};
```

Trong DTS kernel thực tế dùng include chuẩn `dt-bindings/gpio/gpio.h` và `dt-bindings/leds/common.h`, sau preprocessing dùng macro GPIO_ACTIVE_LOW và LED_COLOR_ID_GREEN. File standalone cho dtc ở bài dùng literal 1 và 2 đã đối chiếu header; đây chỉ đúng với flags và enum đã nói. Khi hardware binding có pinctrl, phandle đi tới provider riêng, default/sleep groups phải khớp với board. DTC hiểu cấu trúc tree/phandle nhưng không kiểm được tất cả sematics của binding, càng không thể dùng thay schematic.

Nếu tree compile thành công mà probe fail, đừng sửa property ngẫu nhiên. Dùng `fdtget` đọc artifact, xác minh compatible, consumer path, property và phandle tới provider. Với tree đang boot, kiểm live DT và đúng board revision. Bản binding lab custom chỉ là hợp đồng giáo dục, không phải binding đã merge upstream; cần schema và review nếu muốn production.

## 14. Default state, boot handoff và glitch

Board có thể bật LED sớm từ bootloader để báo tiến trình. Khi kernel probe, muốn trạng thái off rõ ràng hoặc giữ trạng thái hiện tại. Với gpio-leds, default-state nhận on, off hoặc keep (mặc định off). Driver chọn logical state rồi yêu cầu direction output với giá trị đó; keep cố gắng lấy giá trị hiện có trước khi chuyển output. Đây là policy khởi tạo, không bảo đảm sóng trên chân không glitch khi pinmux đổi, nguồn/reset chưa ổn định, controller không readback đầy đủ hoặc bootloader đã cấu hình sai. Đặc biệt không dùng LED property để điều khiển nguồn quan trọng.

```formula
Off khi active-low :: L = 0; R = 0 xor 1 = 1 :: GPIOD_OUT_LOW là logical inactive, raw high
Keep khi raw low (active-low) :: L = 0 xor 1 = 1 :: Provider readback hợp lệ và line active-low; giữ logical on
Sau probe không trigger :: L = 0 :: Trong lab custom, state ban đầu off; trigger khác có thể thay đổi sau
```

Nếu yêu cầu LED không nhấp trong boot, thiết kế test từ power-on tới app ready, không chỉ sau login. Ghi mốc boot ROM, bootloader, pinmux default, driver acquire, LED register và trigger attach. Đối chiếu raw GPIO bằng instrument có đủ resolution (scope/logic analyzer thích hợp cho board được phép). Simulator không mô phỏng transient của direction switch hoặc rail ramp. Một giải pháp software bật/tắt vẫn có thể đúng contract nhưng không đạt yêu cầu điện; đó là lý do phải ghi rõ acceptance ở cấp nào.

## 15. Ownership: hai consumer không được điều khiển một line

GPIO request thông thường là exclusive. Một platform driver đã lấy descriptor của offset 0; khi userspace request cùng line qua GPIO character device, kernel thường trả EBUSY. Việc LED class và trigger tương tác không phải hai owner; chúng đi qua cùng consumer driver. Hai DT node trỏ cùng phandle + offset nhưng không theo thiết kế sharing có thể khiến một driver probe fail, thứ tự bind ảnh hưởng ai thắng. Không sửa bằng cách bỏ owner check, chuyển raw register hoặc dùng cờ nonexclusive tùy tiện.

```flow
FREE | Provider hiện hữu, chưa có consumer sở hữu line
ACQUIRE | Driver request và đặt direction/state
OWNED | Chỉ driver thực hiện GPIO I/O; class core gọi callback
OTHER REQUEST | Yêu cầu exclusive thứ hai bị từ chối; giữ owner trước
REMOVE | Ngừng class, drain callback và trả line; mới cho owner tiếp theo
```

Một người hay hỏi: "cat gpioinfo thấy line used; vì sao không gpioset để test?" Vì thao tác đó cố bypass hợp đồng của driver. Để bật LED, dùng chính interface LED class (sau khi review LED chức năng và trigger). Để kiểm provider độc lập, dùng fixture riêng không có owner. Lab T26 có client kiểm EBUSY cố tình request input trên **line mô phỏng đúng tên đang được sử dụng**, không đặt output. Dù EBUSY quan sát được, còn phải so consumer label và path; hai GPIO controller có thể có offset như nhau.

## 16. Probe, defer và những errno không nên gom chung

DT node có thể tồn tại nhưng provider chưa đăng ký gpiochip. Driver core hỗ trợ deferred probe, khi resource supplier xuất hiện kernel có thể thử probe lại. `dev_err_probe()` trả nguyên lỗi và hỗ trợ báo lý do defer. Không thay mọi lỗi bằng -EINVAL, không dùng vòng sleep tự đợi provider trong probe. Nếu thiếu property bắt buộc thường trả -ENOENT hoặc lỗi phù hợp lookup; offset/flags sai có thể -EINVAL; line bị giữ có thể -EBUSY. Lỗi cấp phát -ENOMEM. Exact errno phụ thuộc path/kernel; khi trace phải đọc errno thật.

| Quan sát | Giả thuyết khả dĩ | Bước kiểm đầu tiên |
|---|---|---|
| Node có, không có class device | Chưa bind hoặc probe fail | compatible, driver link, kernel log |
| -EPROBE_DEFER | Supplier chưa sẵn sàng | provider, module và devices_deferred (nếu có) |
| -EBUSY | Consumer khác đã request | gpioinfo, phandle/offset, owner |
| -ENOENT | Thiếu mapping theo con_id | Property đúng node và tên status-gpios |
| Class tồn tại, raw sai | Polarity/trigger/pinctrl | Trace brightness, raw và mapping |

Không chỉ nhìn errno một lần rồi tuyên bố root cause. Kiểm thứ tự load và device dependency. Nếu provider module chưa nạp, probe có thể defer, cũng có cơ chế autoload/fwnode links làm device chưa được probe ngay. Khi provider mãi không xuất hiện, thiết bị không hoạt động dù retry tồn tại. Trong kernel có CONFIG_DEBUG_FS và debugfs đã mount, `devices_deferred` có thể giúp xác định lý do; không yêu cầu có file trên mọi target.

## 17. Hai phương án: dùng stock driver hay viết mới?

Bài toán LED status nhị phân có thể giải quyết bằng gpio-leds và timer trigger chuẩn hoặc userspace service chọn brightness. Đó là phương án A. Phương án B là driver học tập giữ một GPIO descriptor từ status-gpios, đăng ký LED class và dùng callback blocking. Cả hai cần một provider, cùng logical contract. Không dùng custom /dev char driver để thay một subsystem đã cung cấp ABI phù hợp. So sánh A/B theo capability, chi phí review, update kernel và failure handling.

| Tiêu chí | gpio-leds | Lab elm-led-t26 |
|---|---|---|
| Binding | Chuẩn upstream | Compatible giáo dục riêng |
| Nhiều LED | Child nodes | Một LED mỗi instance |
| Callback | Chọn theo can_sleep | Blocking |
| Default state và retain | Hỗ trợ policy qua binding | Off, core suspend/resume |
| Mục đích | Sản phẩm nếu đáp ứng yêu cầu | Học resource lifetime |

Đừng đánh giá custom tốt hơn chỉ vì có ít dòng. Upstream driver xử lý nhiều case đã review, dùng core naming, error chain và lifecycle. Nếu sản phẩm có RGB, PWM hoặc controller chuyên dụng, tìm driver/LED class extensions phù hợp trước. Nếu nhu cầu là "đèn đỏ khi sensor mất mẫu quá 5 giây", policy thường thuộc daemon/ứng dụng; không viết kernel driver để mã hóa business rule đơn giản. Nếu hardware mới yêu cầu sequencing hoặc register riêng chưa được subsystem hỗ trợ, driver mới có thể cần thiết, nhưng dùng ABI LED class và schema binding theo quy trình upstream.

## 18. Driver C hoàn chỉnh: request, publish và callback

File `labs/t26/elm_led.c` dưới đây đường code mới cho guest. Driver chỉ bind compatible riêng của fixture B. Build với headers/build tree khớp kernel guest, không ép module vào host. Mã không đọc hoặc ghi thanh ghi MMIO, không tự tạo char device, không có global mutable state. Mỗi lần probe tạo một struct chứa led_classdev và descriptor. Cdev trong tên này là abbreviation cho classdev, **khác struct cdev của Character Device Driver T11**; không đăng ký major/minor.

```c
// SPDX-License-Identifier: GPL-2.0
/* Teaching driver for a disposable Linux guest with the T26 simulated GPIO. */
#include <linux/device.h>
#include <linux/gpio/consumer.h>
#include <linux/leds.h>
#include <linux/module.h>
#include <linux/of.h>
#include <linux/platform_device.h>
#include <linux/slab.h>

struct elm_led {
    struct led_classdev cdev;
    struct gpio_desc *gpio;
};

static int elm_set(struct led_classdev *cdev, enum led_brightness value)
{
    struct elm_led *led = container_of(cdev, struct elm_led, cdev);

    /* Logical value. The descriptor handles active-low exactly once. */
    gpiod_set_value_cansleep(led->gpio, value != LED_OFF);
    return 0; /* The setter is void: this does not prove electrical output. */
}

static void elm_off(void *data)
{
    struct elm_led *led = data;

    gpiod_set_value_cansleep(led->gpio, 0);
}

static int elm_probe(struct platform_device *pdev)
{
    struct device *dev = &pdev->dev;
    struct elm_led *led;
    int ret;

    led = devm_kzalloc(dev, sizeof(*led), GFP_KERNEL);
    if (!led)
        return -ENOMEM;

    led->gpio = devm_gpiod_get(dev, "status", GPIOD_OUT_LOW);
    if (IS_ERR(led->gpio))
        return dev_err_probe(dev, PTR_ERR(led->gpio),
                             "status GPIO unavailable\n");

    /* LIFO: unregister LED, request off, release GPIO, free state. */
    ret = devm_add_action_or_reset(dev, elm_off, led);
    if (ret)
        return ret;

    led->cdev.name = devm_kasprintf(dev, GFP_KERNEL, "%s:green:status",
                                  dev_name(dev));
    if (!led->cdev.name)
        return -ENOMEM;
    led->cdev.brightness = LED_OFF;
    led->cdev.max_brightness = 1;
    led->cdev.flags = LED_CORE_SUSPENDRESUME;
    led->cdev.brightness_set_blocking = elm_set;
    ret = devm_led_classdev_register(dev, &led->cdev);
    if (ret)
        return dev_err_probe(dev, ret, "cannot register LED\n");

    dev_info(dev, "T26 LED registered: %s\n", dev_name(led->cdev.dev));
    return 0;
}

static const struct of_device_id elm_match[] = {
    { .compatible = "edu,elm-led-t26" },
    { }
};
MODULE_DEVICE_TABLE(of, elm_match);

static struct platform_driver elm_driver = {
    .probe = elm_probe,
    .driver = {
        .name = "elm-led-t26",
        .of_match_table = elm_match,
    },
};
module_platform_driver(elm_driver);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("T26 LED class teaching driver (simulated GPIO lab)");
```

### Walkthrough theo từng khối

- Cấp phát state bởi devm_kzalloc, kiểm NULL. Bên trong state có cdev embedded, khả năng dùng container_of để tìm lại state từ callback.
- Xin descriptor từ device, con_id status. GPIOD_OUT_LOW thực hiện initial logical inactive. Nếu error pointer, trả PTR_ERR thông qua dev_err_probe; không lưu pointer lỗi rồi tiếp tục register.
- Thêm cleanup action trước khi publish LED, vì khi registration thất bại vẫn muốn yêu cầu off trước khi trả descriptor. Nếu add action thất bại, _or_reset thực hiện action ngay khi tài nguyên còn sống.
- Tạo tên bằng dev_name(dev), giữ chuỗi cấp phát sống đủ lâu. Thiết lập cdev fields đầy đủ trước register: brightness OFF, max 1, suspend/resume policy và callback.
- LED class register là mốc publish. Sau thành công, ứng dụng có thể dùng class; callback truy cập private state đã khởi tạo xong. Nếu driver đăng ký sau rồi mới gán gpio, đó là race.
- elm_set gửi value khác LED_OFF thành 1 logical; mọi inversion thuộc descriptor. Setter void, return 0 không nói rằng diode đã phát sáng. Dùng LED core cho scheduling và blink, không có private timer/work cần dọn.

## 19. Remove, devres và vòng đời bất đối xứng

Thiết kế lifetime quan trọng hơn vài lệnh I/O. Khi driver unbind hoặc module bị unload đúng cách, device-managed resources được trả theo thứ tự LIFO. Trong lab, quản lý được ghi nhận theo thứ tự state, descriptor, off action, name, LED registration. Khi release đi ngược: LED registration cleanup, free name, gọi off action, release descriptor rồi free state. Worker hoặc trigger của LED core phải ngừng sử dụng state trước khi descriptor được giải phóng. Đây là lý do đăng ký class sau khi chuẩn bị tài nguyên.

```flow
Acquire state + descriptor | Không có class visible; lỗi quay lui devres
Install off action + name | Chuẩn bị cleanup trước publish
Publish LED class | Sysfs và trigger có thể gọi callback
Unregister class | Core bỏ trigger, stop software blink, request off và flush work
Off action | GPIO vẫn được giữ; yêu cầu logical inactive
Release descriptor / state | Sau đó không callback nào được dùng pointer cũ
```

Source `drivers/leds/led-class.c` v6.12: unregister gỡ trigger, đánh dấu unregistering, dừng software blink, yêu cầu off nếu không retain shutdown, flush brightness work trước device_unregister. Với devm wrapper, không gọi lại unregister thủ công từ remove nếu vẫn để devres sở hữu, vì dễ double cleanup. Thêm timer/work riêng sẽ phải có bước cancel_sync phù hợp và ngừng producer trước release; lab tránh bằng reuse LED core.

Sau khi trả GPIO, driver không còn bảo đảm direction/pull/level của line; provider hoặc firmware có thể chuyển sang trạng thái khác. Off action là yêu cầu khi vẫn sở hữu line, không lời hứa LED tắt mãi. Với thiết bị cần fail-safe state vật lý, phải có thiết kế phần cứng phù hợp cùng policy reset/power/shutdown. Khi kiểm tháo module, verify class biến mất, line không còn owner của driver và không có callback sau teardown. Không đòi raw luôn high sau khi line free.

## 20. Suspend, resume, shutdown và safe state

Suspend không phải remove. Device có thể vẫn bound; state phần mềm được giữ, nguồn GPIO/controller có thể đổi. LED class flag LED_CORE_SUSPENDRESUME yêu cầu core áp dụng chính sách PM: trong v6.12 suspend đánh dấu LED_SUSPENDED, yêu cầu off qua nopm path và flush work; resume gửi lại cache brightness rồi bỏ flag (backend có thể schedule). Driver lab chọn policy này. gpio-leds dùng flag khi không có retain-state-suspended; retain-state-shutdown là policy khác và upstream có shutdown callback.

| Event | Private state | Ý định phần mềm | Cần kiểm |
|---|---|---|---|
| Probe | Tạo mới | Default off/keep/on | class, owner, raw |
| Suspend | Có thể còn | Core off nếu chọn PM policy | PM state, provider availability |
| Resume | Có thể tái dùng | Khôi phục brightness cache | raw sau ổn định, trigger |
| Remove | Thu hồi | Unpublish rồi off/release | Không callback dùng state cũ |
| Shutdown | Tùy driver/firmware | Policy shutdown riêng | Board power/reset |

Không xem flag LED_CORE_SUSPENDRESUME như thiết kế hệ thống an toàn tuyệt đối. GPIO provider có thể chưa resume đúng lúc, retention/pinctrl sleep group có thể làm raw khác, board mất rail. Driver custom trong bài không có shutdown callback riêng và không tuyên bố retain. Trên thiết bị thật cần yêu cầu từ product và cả power sequencing. Nếu guest hỗ trợ suspend/resume và recovery qua snapshot console, quan sát trong phạm vi guest; nếu không, document "not tested" thay vì ghi PASS. Không tùy tiện sleep máy host đang làm việc.

## 21. Model C: kiểm polarity, busy và lifetime không cần root

Model thuần C là oracle nhỏ cho hợp đồng, không phải đang gọi kernel. File model.c có state một line, cờ provider, polarity và owner. Nó mô phỏng request thất bại, publish thất bại, set logical và remove. Tách phần logic khỏi hardware để tạo regression nhanh.

```c
/* Policy model only: no GPIO driver, device core, timing or electrical I/O. */
#include <assert.h>
#include <errno.h>
#include <stdbool.h>
#include <stdio.h>

enum owner { FREE, STOCK, CUSTOM };
struct line {
    enum owner owner;
    bool provider, low, published, logical, raw;
};
static void apply(struct line *l, bool logical)
{
    assert(l->owner != FREE);
    l->logical = logical;
    l->raw = logical != l->low;
}
static int acquire(struct line *l, enum owner owner, bool fail_publish)
{
    if (!l->provider)
        return -EAGAIN; /* Model token for probe deferral, not kernel errno. */
    if (l->owner != FREE)
        return -EBUSY;
    l->owner = owner;
    apply(l, false);
    if (fail_publish) {
        l->owner = FREE;
        return -ENOMEM;
    }
    l->published = true;
    return 0;
}
static int set(struct line *l, unsigned brightness)
{
    if (!l->published)
        return -ENODEV;
    if (brightness > 1)
        return -EINVAL; /* Model rejects; LED core can clamp values. */
    apply(l, brightness != 0);
    return 0;
}
static void remove_led(struct line *l)
{
    l->published = false;
    apply(l, false);
    l->owner = FREE;
}
int main(void)
{
    for (unsigned low = 0; low <= 1; ++low) {
        struct line l = { .low = low != 0 };
        assert(acquire(&l, STOCK, false) == -EAGAIN);
        l.provider = true;
        assert(acquire(&l, STOCK, true) == -ENOMEM);
        assert(l.owner == FREE && !l.published);
        assert(acquire(&l, STOCK, false) == 0);
        assert(l.raw == (low != 0));
        assert(acquire(&l, CUSTOM, false) == -EBUSY);
        assert(set(&l, 1) == 0 && l.raw == (low == 0));
        assert(set(&l, 2) == -EINVAL && l.logical);
        assert(set(&l, 0) == 0 && l.raw == (low != 0));
        assert(set(&l, 1) == 0);
        remove_led(&l);
        assert(set(&l, 1) == -ENODEV);
        assert(!l.logical && l.owner == FREE);
        assert(acquire(&l, CUSTOM, false) == 0);
        assert(set(&l, 1) == 0 && l.raw == (low == 0));
        remove_led(&l);
        printf("active_low=%u: off(raw=%u) on(raw=%u), ownership OK\n",
               low, low, !low);
    }
    puts("PASS: LED polarity and lifetime policy model");
    return 0;
}
```

Build trong thư mục lab copy hoặc thư mục tạm. Dự đoán hai hàng active_low trước khi chạy.

```bash
make check
```

Đầu ra mong đợi từ model (chuỗi PASS được assert bảo vệ):

```text
active_low=0: off(raw=0) on(raw=1), ownership OK
active_low=1: off(raw=1) on(raw=0), ownership OK
PASS: LED polarity and lifetime policy model
```

Điểm cần hiểu: -EAGAIN là token mô hình cho thiếu provider, không phải -EPROBE_DEFER của kernel. Model dùng -EINVAL cho brightness > 1 để bắt input ngoài hợp đồng; LED core có thể clamp, không suy diễn sysfs thật trả giống model. Trạng thái raw sau remove trong model mô tả yêu cầu cuối lúc owner còn sống, không đảm bảo hardware giữ nó. Hai ca fail publish và busy kiểm không rò ownership; không có thread hoặc actual devres trong model. Tự thêm test đảo nhầm polarity (đổi phép != thành == ở apply, chạy lại, test phải fail), sau đó phục hồi source. Sửa tối thiểu, lưu diff đỏ/xanh.

## 22. Cặp DT fixture A/B: giữ nguyên provider và thay consumer

Firmware A và B dùng cùng node gpio-simulator, một bank, một line có tên cố định. Dùng GPIO simulator DT support theo tài liệu 6.12. Đây là provider của guest, không có phần cứng; không thay pin thật. Cùng flag active-low giúp so hai backend theo logical/raw; không sử dụng cả hai overlay trong cùng một guest boot. Để so A/B chỉ thay consumer và module tương ứng, kernel/base DTB giữ các thành phần còn lại như nhau.

```dts
elm-t26-sim {
    compatible = "gpio-simulator";
    elm26_bank: bank0 {
        gpio-controller;
        #gpio-cells = <2>;
        ngpios = <1>;
        gpio-sim,label = "elm-t26-bank";
        gpio-line-names = "elm-t26-status";
    };
};
```

A dùng binding chuẩn; không ép tên LED bằng label deprecated. B dùng compatible giáo dục và status-gpios được driver tự viết đọc.

```dts
/dts-v1/;
/plugin/;
/ {
    fragment@0 {
        target-path = "/";
        __overlay__ {
            /include/ "provider.dtsi"
            elm-t26-stock {
                compatible = "gpio-leds";
                led-0 {
                    /* Numeric 1 is GPIO_ACTIVE_LOW. Green = 2. */
                    gpios = <&elm26_bank 0 1>;
                    color = <2>;
                    function = "status";
                    default-state = "off";
                };
            };
        };
    };
};
```

```dts
/dts-v1/;
/plugin/;
/ {
    fragment@0 {
        target-path = "/";
        __overlay__ {
            /include/ "provider.dtsi"
            elm-t26-custom {
                compatible = "edu,elm-led-t26";
                status-gpios = <&elm26_bank 0 1>;
            };
        };
    };
};
```

Fixture base.dts chỉ để kiểm offline, không có CPU, memory, interrupt, boot device. Nó không phải DTB bootable của QEMU.

```dts
/dts-v1/;
/ {
    compatible = "edu,elm-t26-test-only";
    model = "T26 offline fixture, not a bootable board";
    #address-cells = <1>;
    #size-cells = <1>;
};
```

```bash
#!/bin/sh
# Offline DT artifact checks. Never deploys or applies a live overlay.
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
dtc -@ -I dts -O dtb -o "$out/base.dtb" base.dts
for variant in stock custom; do
    dtc -@ -I dts -O dtb -o "$out/$variant.dtbo" "$variant.dtso"
    fdtoverlay -i "$out/base.dtb" -o "$out/$variant.dtb" "$out/$variant.dtbo"
    dt="$out/$variant.dtb"
    bank=/elm-t26-sim/bank0
    test "$(fdtget -t s "$dt" "$bank" gpio-sim,label)" = elm-t26-bank
    test "$(fdtget -t u "$dt" "$bank" ngpios)" = 1
    phandle=$(fdtget -t u "$dt" "$bank" phandle)
    if [ "$variant" = stock ]; then
        node=/elm-t26-stock/led-0
        prop=gpios
        absent=elm-t26-custom
        test "$(fdtget -t s "$dt" /elm-t26-stock compatible)" = gpio-leds
        test "$(fdtget -t s "$dt" "$node" default-state)" = off
    else
        node=/elm-t26-custom
        prop=status-gpios
        absent=elm-t26-stock
        test "$(fdtget -t s "$dt" "$node" compatible)" = edu,elm-led-t26
    fi
    test "$(fdtget -t u "$dt" "$node" "$prop")" = "$phandle 0 1"
    if fdtget -l "$dt" / | grep -Fx "$absent"; then
        echo "FAIL: competing consumer in tree" >&2
        exit 1
    fi
    echo "PASS: $variant phandle, offset, polarity and exclusive description"
done
```

```makefile
ifneq ($(KERNELRELEASE),)
obj-m := elm_led.o
else
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
KDIR ?= /lib/modules/$(shell uname -r)/build
.PHONY: check module dt-check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
busy: busy.c
	$(CC) $(CFLAGS) $< -o $@
check: model busy
	./model
dt-check:
	sh dt-check.sh
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
clean:
	rm -f model busy
endif
```

`make dt-check` cần dtc, fdtget, fdtoverlay. Nó compile base/overlay và merge riêng từng bản; đọc chính phandle do dtc gán thay vì giả định bằng 1. Từ phandle bank + offset + flags xác nhận mapping. Kiểm node đối thủ không tồn tại. Phép thử tĩnh phân biệt artifact sai nhưng chưa xác nhận kernel support hoặc bind. Nếu tool thiếu, ghi SKIP; không biến output dự kiến thành log đã chạy. Dùng kernel binding đúng version và dt-schema cho board sản xuất, nó bổ sung cho review.

## 23. Lab guest: chuẩn bị, biên dịch và thu bằng chứng A/B

### Điều kiện an toàn

Dùng VM/guest DT-booted có console truy cập và snapshot theo T09/T25; không boot base.dts. Kernel guest Linux 6.12 đã build với OF, GPIOLIB, GPIO_SIM, NEW_LEDS, LEDS_CLASS, LEDS_GPIO; LEDS_TRIGGERS và LEDS_TRIGGER_TIMER nếu muốn blink. GPIO_SIM có thể có dependency Kconfig (kiểm actual config), GPIO character device v2 cần GPIOLIB/character device support. Không cố nạp module khi kernel release/arch sai. Nếu không có DT guest, hoàn thành host model và static DT, đánh dấu runtime chưa kiểm.

```bash
# Build host, using the existing guest BSP output and cross toolchain.
# KDIR, ARCH and CROSS_COMPILE must identify the already-built guest tree.
make module KDIR="$KDIR" ARCH="$ARCH" CROSS_COMPILE="$CROSS_COMPILE"
make -B busy CC="${CROSS_COMPILE}gcc"
file busy
modinfo ./elm_led.ko
# Compile ONE variant against a copy of the original guest DTB (not base.dts).
# Repeat in separate staging directory for the other variant.
dtc -@ -I dts -O dtb -o stock.dtbo stock.dtso
fdtoverlay -i "$ORIGINAL_GUEST_DTB" -o guest-stock.dtb stock.dtbo
dtc -@ -I dts -O dtb -o custom.dtbo custom.dtso
fdtoverlay -i "$ORIGINAL_GUEST_DTB" -o guest-custom.dtb custom.dtbo
sha256sum guest-stock.dtb guest-custom.dtb
```

Giữ nguyên file gốc, dùng từng bản copy qua tùy chọn DTB trong QEMU setup của T09; guest cụ thể có boot arguments khác, không tự thay block device hoặc bootloader thật. Không ghép hai overlay cùng lúc. Nếu original tree đã có node trùng tên elm-t26-sim/stock/custom, dừng và dùng pristine snapshot. Chỉ chuyển module/busy binary đúng architecture tới guest. Việc build module cần full matching build tree đã tạo Module.symvers nếu config yêu cầu; nếu x86 host build mà guest arm32, truyền cross settings và không chạy binary ARM trực tiếp.

Trong guest với A, load gpio-sim, leds-gpio nếu là module; B load gpio-sim và elm_led.ko nếu là module. Nếu built-in thì không cần modprobe. Thứ tự có thể defer/chờ supplier, không giả định log giống nhau. Chọn LED bằng symlink trỏ tới đúng consumer (stock hoặc custom), chip bằng label elm-t26-bank, raw sysfs path thuộc node elm-t26-sim. Ghi lại actual paths, owner, max_brightness, trigger, runtime marker từ live DT và uname -r. Nếu class chưa xuất hiện, chưa thực hiện write.

```bash
# In disposable guest only. These are read-only discovery commands.
uname -r
ls /sys/firmware/devicetree/base/elm-t26-sim
ls /sys/firmware/devicetree/base/elm-t26-stock 2>/dev/null || true
ls /sys/firmware/devicetree/base/elm-t26-custom 2>/dev/null || true
gpioinfo
for led in /sys/class/leds/*; do
    [ -e "$led/brightness" ] || continue
    printf '%s ' "$led"
    readlink -f "$led"
done
find /sys/devices -path '*/elm-t26-sim*/gpiochip*/sim_gpio0/value' -print
```

Tên trong output có thể khác do kernel device naming; nếu find không thấy, tìm theo topology và label từ gpio-sim docs rồi xác nhận. `gpioinfo` libgpiod 2.x listing khác 1.x, dùng argv phù hợp installed version. Chỉ sau khi xác định LED và RAW thuộc **cặp fixture mô phỏng** mới dùng hai biến tuyệt đối đã xác minh, trong shell có quyền guest thích hợp:

```bash
# Inside the disposable guest, set LED and RAW to the verified paths.
# Run in a separate guest shell; any failing check exits before writes.
set -eu
case "$(readlink -f "$LED")" in
    */elm-t26-stock/*|*/elm-t26-custom/*) ;;
    *) echo "Not a T26 LED" >&2; exit 1 ;;
esac
case "$(readlink -f "$RAW")" in
    */elm-t26-sim/*/sim_gpio0/value) ;;
    *) echo "Not a T26 simulator line" >&2; exit 1 ;;
esac
test "$(cat "$LED/max_brightness")" = 1
if [ -e "$LED/trigger" ]; then
    printf '%s\n' none > "$LED/trigger"
fi
printf '0\n' > "$LED/brightness"
cat "$LED/brightness" "$RAW"
printf '1\n' > "$LED/brightness"
cat "$LED/brightness" "$RAW"
printf '0\n' > "$LED/brightness"
cat "$LED/brightness" "$RAW"
```

Dự kiến với active-low: cặp brightness/raw lần lượt 0/1, 1/0, 0/1 trong trạng thái stable. Nếu chưa đạt, không retry đến khi tình cờ đúng; đọc source, trace callback và mapping. Thử timer chỉ khi trigger timer có trong danh sách và chỉ trên fixture: chọn timer, ghi delay_on=200, delay_off=800, quan sát nhiều sample và tắt bằng brightness 0; nếu timing đo bằng polling shell, không dùng để xác nhận jitter chính xác. Ghi ba lần boot theo marker (A, B, A); cùng hợp đồng on/off là mục tiêu, không yêu cầu cùng tên LED. Runtime chưa chạy trên thiết bị thật không ghi kết luận điện.

## 24. Thực nghiệm EBUSY và điều kiện an toàn của client

Client C dùng GPIO v2 UAPI Linux, request một line input trên simulator đã được giữ. Nó không dùng gpioset và không ghi output. Trước khi request nó kiểm label chip, line name, offset 0 và used flag để từ chối thiết bị không đúng fixture. Đây là guard hỗ trợ, không chứng minh tuyệt đối hardware identity nếu có ai cố tạo label trùng; **chỉ chạy guest tạm đã xác minh**. Đối với lab này owner đã giữ line, request thứ hai phải fail EBUSY. Nếu thành công bất ngờ (có thể do owner vừa remove), đóng fd và fail test, không tiếp tục thử.

```c
/* Only attempts an INPUT request on a dedicated, already owned gpio-sim line. */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/gpio.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

int main(int argc, char **argv)
{
    struct gpiochip_info chip = { 0 };
    struct gpio_v2_line_info info = { .offset = 0 };
    struct gpio_v2_line_request req = { 0 };
    int fd, rc = 1;

    if (argc != 2) {
        fprintf(stderr, "usage: %s /dev/gpiochipN (T26 guest only)\n", argv[0]);
        return 2;
    }
    fd = open(argv[1], O_RDONLY | O_CLOEXEC);
    if (fd < 0) {
        perror("open");
        return 1;
    }
    if (ioctl(fd, GPIO_GET_CHIPINFO_IOCTL, &chip) < 0 ||
        ioctl(fd, GPIO_V2_GET_LINEINFO_IOCTL, &info) < 0) {
        perror("chip/line info");
        goto out;
    }
    if (strncmp(chip.label, "elm-t26-bank", sizeof(chip.label)) ||
        strncmp(info.name, "elm-t26-status", sizeof(info.name)) ||
        !(info.flags & GPIO_V2_LINE_FLAG_USED)) {
        fputs("refuse: not the named occupied T26 simulated line\n", stderr);
        goto out;
    }
    printf("chip=%.*s line=%.*s owner=%.*s\n",
           (int)sizeof(chip.label), chip.label,
           (int)sizeof(info.name), info.name,
           (int)sizeof(info.consumer), info.consumer);
    req.offsets[0] = 0;
    req.num_lines = 1;
    req.config.flags = GPIO_V2_LINE_FLAG_INPUT;
    strcpy(req.consumer, "elm-t26-probe");
    if (ioctl(fd, GPIO_V2_GET_LINE_IOCTL, &req) == 0) {
        close(req.fd);
        fputs("FAIL: request unexpectedly succeeded\n", stderr);
    } else if (errno == EBUSY) {
        puts("PASS: occupied line rejects second exclusive request (EBUSY)");
        rc = 0;
    } else {
        perror("line request");
    }
out:
    close(fd);
    return rc;
}
```

Chạy `./busy /dev/gpiochipN` với N actual theo inventory, sau bước xác nhận core class và simulator. Client in chip, line, consumer thực tế và PASS nếu ioctl trả EBUSY. Kernel errno khác (permission, ENOTTY trên kernel thiếu UAPI) không tính PASS. Build host chỉ chứng minh compile với headers, không thử ioctl trên host. Trong guest B có module custom, nếu muốn kiểm remove, trước hết chọn none/0, đóng client, chỉ unload elm_led module trong guest khi không còn tác vụ sử dụng; ghi class biến mất và gpioinfo không còn owner của custom, nhưng raw sau release không bảo đảm. Sau đó bind lại bằng module nếu có, kiểm initial off. Với A, reboot snapshot thay vì unload driver dùng chung các LED khác. Cả hai thử nghiệm gắn log trước/sau.

## 25. Điều tra tình huống thực tế: LED ngược và sporadic probe fail

Tình huống giả định: migration board revision B, app ghi brightness 1 nhưng raw simulator cho 1 (với active-low đúng kỳ vọng raw 0), thi thoảng sau boot không có LED class. Nhóm A nói cần đảo giá trị trong code; nhóm B nói module phải chờ. Không trộn hai lỗi. Tạo bảng bằng chứng một hàng cho mỗi boot: kernelrelease, DTB digest, node variant, phandle/offset/flags, owner, driver, class path, trigger, logical, raw, errno/log. Đo từ firmware đến class, không đoán từ mắt.

### Hai nhóm giả thuyết và phép kiểm phân biệt

1. Nếu class tồn tại, trigger none, brightness đọc là 1, kiểm callback gửi logical 1 hay 0. Mô hình active-low đảo hai lần cho raw 1 dù DT đúng; sửa bỏ inversion. Nếu callback logical 1 mà raw 1, xác minh active-low flag của actual firmware và đúng line/provider trước khi nghi gpiolib. Nếu trên hardware raw thấp mà LED tắt, đo rail,pinmux và schematic theo T27; không sửa driver logic để bù wiring khi mapping mới phải là nguồn thông tin chính.
2. Nếu không có class, đọc live node và driver binding. -EBUSY cùng hai DT consumer hoặc một request userspace long-lived gợi ý owner conflict. Dừng fixture đối thủ bằng cấu hình hợp lệ, boot lại chỉ một consumer. Với -EPROBE_DEFER, kiểm supplier có thực sự được probe, config GPIO_SIM và alias/module đúng. Hai lỗi errno khác nhau nên cách sửa khác nhau. Giữ errno qua dev_err_probe.
3. Nếu class có, raw đổi chậm, đối chiếu trigger, workqueue latency và bus. Không dùng busy loop để thay timing. Một lời giải AI "dùng gpiod_set_value trong mọi callback vì GPIO chỉ ghi bit" có thể đúng trên SoC nhưng sai với expander có thể ngủ. Review code path và context, tìm phản ví dụ trước khi áp dụng.

Kết quả mong muốn không phải log "đã fix" mà là test đỏ trước fix và xanh sau fix, giữ nguyên biến còn lại. Sau đó test negative path request line đang owned, trigger 0, initial off, unload/rebind và compile/boot A/B. Nếu chỉ có host model, ghi rõ phạm vi kiểm chứng là polarity và ownership model, chưa chứng minh actual kernel hoặc điện. Đây là phương pháp root cause analysis giống T05 nhưng áp dụng đồng thời device model và hardware boundary.

## 26. Đầu ra tuần: quyết định engineering và bước tiếp

Sáu phiên học có thể phân bổ: đọc LED class và source, tự làm bảng polarity/mental model, kiểm dt-check/model, chuẩn bị guest A/B, kiểm owner và lifecycle/trigger, cuối cùng ghi quyết định reuse và debug report. Không cần học thuộc toàn bộ file upstream; biết tìm nơi quan trọng, contract nào bị vi phạm và cách chứng minh đúng. Trước khi chạy một lệnh hãy giải thích nó đọc hay ghi, thay state của đối tượng gì, cần quyền nào, điều kiện nào khiến nó không an toàn.

Để thiết kế LED lỗi cho P4, chọn tiêu chuẩn name và trạng thái off/on/blink có ý nghĩa. Ứng dụng policy quản lý health, LED class/driver cung cấp actuator. Chỉ một consumer giữ GPIO. Dùng scope measurement trên board được cho phép nếu yêu cầu timing/điện; nếu không có, dừng ở mô hình. Đối với boot ba lần, lưu marker riêng A/B/A và tình trạng probe, không ghi đạt hardware khi chưa đo. Hãy chuẩn bị nhật ký gồm prior prediction, command, raw evidence, result, alternative hypothesis và decision.

Tóm lại: brightness là hợp đồng chức năng; descriptor là hợp đồng tài nguyên, active-low thực hiện một lần ở mapping; callback type liên quan khả năng sleep; firmware chỉ mô tả connection; devres và LED core quản lý vòng đời nhưng không thay thế verification của kỹ sư. T27 sẽ đi sâu pinmux và pinconf: vì sao ngay cả khi GPIO raw đúng, pad có thể đang được route sang peripheral khác hoặc không có bias/drive phù hợp. Tiếp tục đọc pin controller và schematic theo đúng tag/revision, không dùng MMIO bừa để ép pad đổi trạng thái. 
