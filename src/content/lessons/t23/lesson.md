## 1. Vì sao một driver không đồng nghĩa một device?

Ở T11 bạn đã tạo Character Device Driver, chủ động đăng ký giao diện file operations để userspace tương tác. T21 và T22 cho thấy Device Tree mô tả hardware. Nhưng đoạn kết nối hai thế giới còn thiếu: ai tạo device, ai chọn driver, ai gọi probe, ai cung cấp resource và ai dọn chúng khi device bị gỡ? Trên một SoC có thể có ba UART controller cùng loại, mỗi controller có base address và interrupt khác nhau. Không thể giữ một global pointer rồi mong một driver điều khiển độc lập cả ba. Linux Driver Model giải quyết chính vấn đề đó.

Bài này sử dụng Linux 6.12 API và một driver platform không I/O thật, để tập trung vào matching, per-device state, lỗi probe và quản lý lifetime. Bạn sẽ giải thích được khác biệt giữa bus, device, driver, module; đọc live tree, sysfs, dmesg để truy dấu đường đi; viết và kiểm tra driver có hai instance; phân biệt dependency chưa sẵn sàng với missing property. Cuối cùng bạn có thể dự đoán lifecycle MMIO, IRQ, clock, regulator và workqueue trước khi thực sự điều khiển hardware ở các bài sau. T21–T22 là tiên quyết. Không load module vào host dùng làm dev; mọi thử nghiệm kernel ở guest disposable.

## 2. Driver model: bus, device, driver và class

Một struct device biểu diễn device dưới góc nhìn Linux core: identity, parent, bus, power management, reference và liên kết sysfs. Struct device_driver mô tả driver đăng ký trên bus tương ứng, cung cấp callback và thông tin matching. Struct bus_type tập trung hành vi chung của bus, trong đó có match và probe wrapper. Class tổ chức giao diện theo chức năng hướng userspace (ví dụ tty, input); class không phải bus và việc một thiết bị có class không chỉ ra nó được discovery thế nào.

```flow
Firmware / enumeration | Mô tả instance và tài nguyên
Device registration | Device vào driver core, liên hệ parent và bus
Driver registration | Driver khai báo match table + callback
Bus matching | Tìm ứng viên theo quy tắc bus
Probe | Driver kiểm identity/resource, thiết lập instance
Bound device | Giao diện chức năng, PM, lifetime do core quản lý
Unbind | Quiesce, remove, release managed resources
```

### Mental model

Hãy tưởng tượng bus có hai danh sách: device chờ người quản lý và driver cung cấp khả năng. Khi thêm driver, core có thể thử match những device hiện có; khi thêm device, core có thể thử driver hiện có. Đây là mental model, không phải mô tả chính xác lock hoặc thứ tự callback nội bộ: có asynchronous probe, deferred probe và nhiều điều kiện khác. Đừng mô tả kernel như vòng for đơn giản trong production.

## 3. Platform bus khác PCI, USB và I²C ra sao?

PCI có enumeration chuẩn và IDs đọc được từ configuration space. USB đọc descriptors; I²C có địa chỉ bus và client device thường được mô tả bởi DT/ACPI, nhưng I²C client driver thuộc i2c_bus_type và giao tiếp qua adapter. Platform bus dùng cho nhiều device gắn trực tiếp vào SoC hoặc được mô tả bởi firmware, không đòi hỏi cơ chế discovery phần cứng kiểu PCI. Một GPIO controller memory-mapped có thể là platform_device; sensor nối I²C của controller khác nên là i2c_client, không tự ép tất cả thành platform driver.

| Thiết bị | Model thường thấy | Resource/identity |
|---|---|---|
| SoC UART controller | platform_device | MMIO, IRQ, DT/ACPI |
| PCI NIC | pci_dev | PCI ID, BAR, IRQ |
| I²C sensor client | i2c_client | address, adapter, compatible |
| USB peripheral | usb_interface/device | descriptor, interface |
| Software char endpoint | tùy thiết kế | cdev/miscdevice, không nhất thiết platform |

Phân biệt hardware bus topology và Linux logical bus: một SoC có nhiều interconnect; platform không phải tên dây vật lý cụ thể. Việc DT chứa node không tự bảo đảm node đó trở thành platform_device; population phụ thuộc bus và code firmware. Node child của I²C controller có thể được I²C subsystem tạo sau khi controller probe. Kiểm loại bus trước khi chọn API driver.

## 4. OF populate: DT node trở thành đối tượng Linux

Trong hệ thống DT, kernel parse cây và các cơ chế OF population tạo struct device phù hợp. Với các bus được populate, node available có thể được tạo platform_device và translate reg thành resource memory, IRQ mapping thông qua irq domain. Không phải mọi node có compatible đều tạo platform_device: provider, container hay child đặc thù có thể được subsystem riêng xử lý. status disabled thường khiến node không được populate theo quy tắc availability; parent không được enumerate cũng có thể làm child chưa xuất hiện.

Khía cạnh lifetime: struct device gắn với một firmware node, nhưng node có thể tồn tại trước và lâu hơn trạng thái bound. of_node là cách quan sát liên kết DT trong nhiều sysfs device. Đừng dựa vào tên directory thiết bị giống node string tuyệt đối, vì Linux có naming theo address hoặc bus. Trong guest, tìm /sys/bus/platform/devices và symlink of_node rồi so path. Nếu folder node live tồn tại nhưng platform device vắng, xem parent, status, population và thiết bị có thuộc bus khác không. Nếu device có mà chưa bind, chuyển sang match/probe. Hai loại lỗi cần bằng chứng khác nhau.

## 5. Matching: compatible không phải tên module

Platform driver có .driver.name, có thể có of_match_table, acpi_match_table và platform_device_id list. Platform bus matching trong Linux 6.12 có các ưu tiên gồm driver_override nếu đặt, OF match, ACPI match, platform ID table rồi fallback tên trong trường hợp phù hợp. OF compatible thường là cách chủ yếu trong ví dụ DT. Chuỗi edu,elm-platform không cần giống tên module elm_platform hay tên driver elm-platform. MODULE_DEVICE_TABLE(of, ...) cung cấp thông tin alias cho các công cụ build module, giúp userspace có thể autoload qua modalias nếu cơ chế tương ứng được thiết lập. Alias và match thực tế là hai bước khác nhau.

```c
static const struct of_device_id elm_match[] = {
    { .compatible = "edu,elm-platform" },
    { }
};
MODULE_DEVICE_TABLE(of, elm_match);
```

Entry rỗng là sentinel. Không bỏ sentinel rồi để matcher đi quá array. Nếu hardware có hai variants khác nhau, field .data có thể trỏ tới cấu hình variant read-only, driver đọc match data đúng instance. Không dùng một biến global variant rồi ghi trong probe, vì driver instance A/B có thể khác nhau và hoạt động đồng thời. Đọc source drivers/base/platform.c khi cần biết thứ tự ưu tiên chính xác; tránh phát biểu rằng mismatch compatible không bao giờ có fallback tên. Trong fixture name của mismatch cũng không trùng driver.

## 6. Lộ trình probe: identity, resources, state, public interface

Probe là cơ hội driver kiểm tra device ứng viên, thiết lập resource, khởi tạo state và đăng ký chức năng. Match thành công chỉ có nghĩa framework quyết định thử driver, không phải hardware khỏe. Probe trả 0 để báo thành công; errno âm để báo lỗi, gồm -EPROBE_DEFER để yêu cầu thử lại sau theo cơ chế deferred probing. Đừng return 0 khi không thiết lập được điều kiện tối thiểu, chỉ vì muốn thấy symlink driver.

```flow
Match | Device ứng viên đúng loại
Validate property | Length/range/semantics cần thiết
Allocate state | Một state riêng cho instance
Acquire resources | MMIO, IRQ, clock, regulator theo binding
Initialize | Thiết lập hardware an toàn và dữ liệu
Publish | Đăng ký interface sau khi state sẵn sàng
Success / error | 0 hoặc errno đúng nguyên nhân
```

Một probe tốt coi mọi API có thể fail, giữ error code gốc khi có ý nghĩa, không giả định mỗi instance chỉ gọi một lần vĩnh viễn. Khi unbind rồi bind, state cần khởi tạo lại. Có thể hai probe khác chạy đồng thời với nhau hoặc work khác từ device khác. Khi publish interface, property và state phải được chuẩn bị để callback truy cập đúng. Trong fixture interface read-only sysfs qua driver dev_groups được core tạo sau probe thành công; thiết bị thiếu required property không có lab_id.

## 7. Per-device state: giải quyết nhiều UART cùng driver

Giả sử driver có global int id duy nhất. Device A probe và ghi 7, B probe và ghi 42; userspace đọc A sau B nhận 42. Không nhất thiết có data race để sai: ngay cả hai callback chạy tuần tự thì logical ownership sai. Mỗi instance cần một struct chứa state, resource handles và lock riêng. platform_set_drvdata(pdev, s) gắn pointer tới device; platform_get_drvdata lấy lại ở callback. struct device_attribute show nhận struct device, có thể dev_get_drvdata.

```formula
Global anti-pattern :: state(A) = state(B) = 42 :: B ghi biến chung, A mất identity
Per-instance :: state(A).id = 7; state(B).id = 42 :: Hai allocation sở hữu độc lập
Memory scale :: total ≈ count × sizeof(state) :: Chưa tính allocation overhead và shared immutable tables
```

Thành phần có thể dùng chung là immutable configuration, code, bảng variant; state mutable thường riêng, trừ tài nguyên shared thực sự thì cần thiết kế synchronization/ownership riêng. Pointer drvdata không là reference-count guarantee. Sau teardown nếu work còn chạy dùng s thì UAF; devm không tự quiesce worker. Nếu expose file descriptor có thể tồn tại sau unbind (T11–T15), cần lifetime riêng, reference và reject future operations. Driver bài này chỉ sysfs read-only, không mở cdev nên không giải quyết lifetime mở file đặc biệt.

## 8. Property API và contract với binding

Kernel có of_property_read_u32 để đọc OF trực tiếp và device_property_read_u32 thông qua firmware node abstraction. Với driver có thể chạy trên OF/ACPI, abstraction giúp giảm phụ thuộc cụ thể. T23 đọc edu,lab-id và yêu cầu range 0..99. Kiểu u32 phù hợp cell 32 bit; return value phải kiểm trước khi sử dụng biến output. Thiếu property là lỗi input, không nên tự set về 0 nếu contract không cho phép. Kiểm range là defense-in-depth vì DTB không luôn được chạy schema.

Một API có thể thành công khi đọc số đầu tiên của array dài hơn dự kiến, nên không suy diễn read_u32 thành công là schema length đúng. Nếu phải enforce đúng một cell, dùng API count/get property length phù hợp firmware model và binding. Lab cố ý kiểm đọc số và range, không thay validator. Khi gặp property missing, dev_err_probe(dev, ret, ...) giữ errno và log hợp lý; nó còn xử lý đặc biệt -EPROBE_DEFER. Không biến mọi errno thành -EPROBE_DEFER để chờ vô hạn. Các property học tập không phải binding production; nếu thực hiện driver thật cần schema đầy đủ, hardware docs và variant handling.

## 9. Deferred probe: dependency chưa sẵn sàng là trạng thái có thể phục hồi

Device A cần clock provider B. Trong thời điểm probe A, B chưa đăng ký provider do thứ tự init/module load. Clock consumer API có thể trả ERR_PTR(-EPROBE_DEFER); driver nên propagate để core thử lại khi điều kiện phù hợp. Đây không phải lệnh sleep vài giây trong probe, cũng không phải spin loop. Khi B sẵn sàng, core có cơ chế trigger deferred probing. Firmware device links có thể ảnh hưởng thứ tự. Timing chính xác phụ thuộc kernel config, core và dependency graph.

| Kết quả API | Diễn giải | Hành động |
|---|---|---|
| handle hợp lệ | đã lấy reference/resource | tiếp tục |
| -EPROBE_DEFER | provider chưa sẵn sàng | propagate |
| -EINVAL | input hoặc contract sai | log và fail phù hợp |
| -ENOMEM | cấp phát thất bại | unwind, trả errno |
| -EBUSY | resource đang conflict | xác định ownership |

Không gọi PTR_ERR trên pointer bình thường, không dùng IS_ERR cho scalar int. Các API resource có cách báo lỗi khác nhau: nhiều hàm trả ERR_PTR, allocator như devm_kzalloc trả NULL, platform_get_irq trả int âm khi fail. Đọc prototype và docs cho từng API, đừng dùng một pattern copy cho mọi resource. Với optional dependency, optional không có nghĩa bỏ qua error thật; chỉ absence theo contract API mới được phép.

## 10. MMIO resource: từ reg đến pointer __iomem

T21 đã tính reg và ranges. Platform resources có start/end inclusive trong không gian physical đã translate; resource_size là end - start + 1 khi resource hợp lệ. Driver không cast physical address trực tiếp sang pointer. devm_platform_ioremap_resource(pdev, 0) lấy IORESOURCE_MEM index 0, kiểm/request vùng và map theo API. Kết quả void __iomem * hoặc ERR_PTR. Đây là mapping kernel, không phải memory thường; đọc ghi bằng readl/writel hoặc API thích hợp theo bus và hardware docs. Không dùng fixture không có MMIO để chạy snippet sau.

```formula
Inclusive length :: size = end − start + 1 :: Resource [0x1000, 0x10FF] có 0x100 byte
Offset guard :: offset ≤ size − width :: Chỉ khi size ≥ width, tránh overflow ở offset + width
Example :: 0x100 − 4 = 0xFC :: Thanh ghi 32-bit tại offset cuối hợp lệ nếu alignment cho phép
```

```c
/* Illustrative fragment in a real driver's probe, with valid binding. */
void __iomem *base = devm_platform_ioremap_resource(pdev, 0);
if (IS_ERR(base))
    return dev_err_probe(&pdev->dev, PTR_ERR(base), "map resource\n");
/* Only read a documented safe status register, not an arbitrary offset. */
```

Không dùng readl cho memory thường, không dereference __iomem bằng pointer C tùy ý. Access width, endianness, posted write, ordering, barriers và side effects phụ thuộc API/hardware. Một register read-to-clear sẽ bị thay đổi khi đọc debug. Không chạy probe thử vào địa chỉ phỏng đoán; cần documented resource.

## 11. IRQ, clocks, regulators, reset, pinctrl

Một controller thật cần nhiều resource: power rail và regulator, clock rate/enable, reset line, pinmux, IRQ. Lấy handle khác với bật hoặc thực hiện tác động lên hardware. Ví dụ devm_clk_get có thể release reference lúc teardown, nhưng code dùng clk_prepare_enable cần đảm bảo clk_disable_unprepare tương ứng (hoặc helper managed phù hợp phiên bản). devm_regulator_get cũng không tự biến mọi lần regulator_enable thành paired disable. Driver nên dùng subsystem APIs, không ghi register clock controller trực tiếp khi có provider.

```flow
Power / regulator | Rail đúng, enable phù hợp trình tự datasheet
Clock / reset | Clock ổn định, deassert reset đúng điều kiện
Pinctrl | Pin function và electrical mode theo board
MMIO initialization | Chỉ access documented register khi hợp lệ
IRQ handling | Mask/ack và request đúng trigger semantics
Publish interface | Sau khi device sẵn sàng nhận I/O
```

Trình tự trên chỉ là mental model, không phải công thức cứng. Có hardware yêu cầu pinctrl trước power, clock trước reset, hoặc reset assert trong lúc power-up. Đọc TRM, binding, runtime PM và driver reference. platform_get_irq lấy Linux IRQ, không phải số interrupt raw trong DTS. Kiểm giá trị trả âm; dùng request_threaded_irq khi handler cần sleep trong threaded context, vẫn tuân điều kiện hard IRQ. Driver bài này không request IRQ để người học tập trung lifecycle.

## 12. Devres: managed lifetime và phần việc driver phải làm

Devres gắn các resource action với struct device. Khi probe fail hoặc driver detach, driver core release managed resources theo thứ tự phù hợp (thường reverse acquisition within lifetime). devm_kzalloc, devm_ioremap_resource và devm_request_irq đơn giản hóa unwind. Nhưng quản lý resource không đồng nghĩa quản lý semantic state của hardware. Nếu bạn enable DMA hoặc start kthread, cần dừng transfer và cancel worker trước khi memory hoặc IRQ resource bị thu hồi. Có thể đăng ký devm_add_action_or_reset để unwind tác động không có helper managed; nếu đăng ký action thất bại, action reset được chạy ngay. Đọc return code.

```formula
Ownership order :: acquire A → B → C; release C → B → A :: Chú ý thứ tự tương đối nếu C phụ thuộc B
Unwind invariant :: owned_after_failure = 0 :: Với tài nguyên riêng đã lấy thành công, không còn sở hữu khi fail
```

| Sự kiện | Devres giúp gì | Driver vẫn chịu trách nhiệm |
|---|---|---|
| Probe fail | giải phóng resource managed | rollback side effect chưa managed |
| Remove | thu hồi allocation/mapping | quiesce I/O, cancel work |
| Suspend | không tự teardown mọi thứ | save/restore trạng thái, sequencing |
| Open userspace fd | không bảo đảm lifetime fd | reference và synchronization |

Không kfree vùng devm bằng kfree tùy tiện rồi để devres double free. Dùng API phù hợp. Không xem devm là garbage collector cho toàn kernel.

## 13. Remove, unbind và thứ tự teardown

Trong Linux 6.12, platform_driver.remove có chữ ký void. Một số tài liệu kernel cũ dùng int remove hoặc remove_new trong giai đoạn chuyển đổi. Luôn kiểm headers target, không sửa compiler warning bằng cast callback. Remove chạy khi driver unbind khỏi instance đã probe thành công. Không nên kỳ vọng nó trả lỗi để chặn removal; thiết kế teardown phải thực hiện an toàn. Failed probe không phải instance bound nên cleanup không dựa vào remove callback.

Teardown driver thật thường chặn request mới, unregister giao diện, quiesce hardware/interrupt/DMA, cancel work đồng bộ, rồi release. Đừng giữ mutex trong lúc cancel_work_sync nếu worker cần cùng mutex; có thể deadlock. Synchronization cụ thể phụ thuộc thiết kế. Fixture sysfs dev_groups do core tạo sau probe và thu hồi khi unbind trước callback remove; state managed còn hiệu lực ở remove trong ví dụ. Không bổ sung workqueue mà không xử lý lifetime.

Power management khác unbind: runtime suspend có thể xảy ra trong lúc device vẫn bound và cần resume để truy cập. System suspend cũng có ordering và dependency. Không giải phóng state cứ mỗi suspend; dùng dev_pm_ops cùng runtime PM contract, kiểm pm_runtime_resume_and_get và paired put khi phù hợp.

## 14. Full driver: elm_platform.c

Module này tương thích API Linux 6.12; không có cdev, không map MMIO hay write register. Mỗi instance có lab_id riêng, show sysfs bằng sysfs_emit (đúng interface attribute). Không phụ thuộc order A/B probe. Example cung cấp sentinel match, module alias, per-instance managed allocation, range validation và callback removal.

```c
// SPDX-License-Identifier: GPL-2.0
/* Linux 6.12 example; no hardware I/O. */
#include <linux/device.h>
#include <linux/module.h>
#include <linux/of.h>
#include <linux/platform_device.h>
#include <linux/property.h>
#include <linux/slab.h>
struct elm_state {
    u32 id;
};
static ssize_t lab_id_show(struct device *dev, struct device_attribute *attr,
                           char *buf)
{
    struct elm_state *s = dev_get_drvdata(dev);
    return sysfs_emit(buf, "%u\n", s->id);
}
static DEVICE_ATTR_RO(lab_id);
static struct attribute *elm_attrs[] = {
    &dev_attr_lab_id.attr, NULL,
};
ATTRIBUTE_GROUPS(elm);
static int elm_probe(struct platform_device *pdev)
{
    struct device *dev = &pdev->dev;
    struct elm_state *s;
    u32 id;
    int ret = device_property_read_u32(dev, "edu,lab-id", &id);
    if (ret)
        return dev_err_probe(dev, ret, "missing or invalid edu,lab-id\n");
    if (id > 99)
        return dev_err_probe(dev, -EINVAL, "lab-id outside 0..99\n");
    s = devm_kzalloc(dev, sizeof(*s), GFP_KERNEL);
    if (!s)
        return -ENOMEM;
    s->id = id;
    platform_set_drvdata(pdev, s);
    dev_info(dev, "probe id=%u\n", id);
    return 0;
}
static void elm_remove(struct platform_device *pdev)
{
    struct elm_state *s = platform_get_drvdata(pdev);
    dev_info(&pdev->dev, "remove id=%u\n", s->id);
}
static const struct of_device_id elm_match[] = {
    { .compatible = "edu,elm-platform" },
    { }
};
MODULE_DEVICE_TABLE(of, elm_match);
static struct platform_driver elm_driver = {
    .probe = elm_probe,
    .remove = elm_remove,
    .driver = {
        .name = "elm-platform",
        .of_match_table = elm_match,
        .dev_groups = elm_groups,
    },
};
module_platform_driver(elm_driver);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM platform driver learning fixture");
```

### Đọc theo thứ tự

module_platform_driver sinh init/exit wrapper cho đăng ký và hủy platform driver. Khi đăng ký, core có thể gọi probe với các device đã có; không trực tiếp gọi elm_probe từ module_init. .driver.dev_groups là danh sách attribute groups cho device bound, không phải attribute global trên driver. Driver data được gắn trước return 0. sysfs show đọc dữ liệu immutable; không cần lock chỉ cho read-only id sau publish. Nếu thêm writable property hoặc counter thay đổi từ IRQ, phải xét synchronization. Module license GPL là khai báo module, không phải điều kiện duy nhất quyết định quyền dùng mọi exported symbol. Driver author ở production cần review error path, PM, binding và API version.

## 15. Overlay tạo hai instance và hai ca lỗi

Dùng DTB gốc của guest T09/T22 đã xác minh. Overlay tạo các node synthetic tại root, compatible và số id độc lập. Đây không phải phần cứng, không có reg, không claim IRQ, không đụng bus giao tiếp. Node sai compatible có tên không trùng driver, tránh tên fallback ở platform bus. Node thiếu property có compatible đúng nhưng probe fail.

```dts
/dts-v1/;
/plugin/;
&{/} {
    elm-a {
        compatible = "edu,elm-platform";
        edu,lab-id = <7>;
    };
    elm-b {
        compatible = "edu,elm-platform";
        edu,lab-id = <42>;
    };
    elm-missing {
        compatible = "edu,elm-platform";
    };
    elm-wrong {
        compatible = "edu,not-elm-platform";
        edu,lab-id = <8>;
    };
};
```

```bash
# Host: BASE là DTB đúng machine guest, không phải fixture standalone T22.
test -f "$BASE"
work=$(mktemp -d)
dtc -@ -I dts -O dtb -o "$work/nodes.dtbo" nodes.dtso
fdtoverlay -i "$BASE" -o "$work/guest.dtb" "$work/nodes.dtbo"
dtc -I dtb -O dts "$work/guest.dtb" > "$work/merged.dts"
grep -A5 elm- "$work/merged.dts"
```

Kiểm names/property bằng grep và fdtget, giữ hash base. Nếu node root không được populate theo machine thực tế, ghi rõ live node có nhưng device không có; điều tra OF population thay vì nói module hỏng. Boot với merged guest DTB chỉ khi QEMU machine hỗ trợ, kernel/rootfs đúng và disk disposable. Không overwrite DTB của board thật. Giữ lại bản guest trước để phục hồi.

## 16. Host model: kiểm semantics trước khi vào kernel

Model sau dùng malloc và state độc lập, simulates policy của firmware properties và probe. Nó kiểm mismatch, missing property, range, allocation failure và detach. Đây không phải mô phỏng đầy đủ driver core, matching fallback, reference count hoặc concurrency. Mục tiêu là kiểm logical independence và error path bằng C có thể chạy nhanh. Return codes và state assertions là bằng chứng trong userspace, không gọi kernel probe thật.

```c
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
struct node { const char *compatible; bool has_id; unsigned id; };
struct state { unsigned id; };
enum result { UNMATCHED, BAD_PROPERTY, NO_MEMORY, BOUND };
static unsigned live;
static enum result probe(struct node n, bool fail_alloc, struct state **out)
{
    if (strcmp(n.compatible, "edu,elm-platform"))
        return UNMATCHED;
    if (!n.has_id || n.id > 99)
        return BAD_PROPERTY;
    if (fail_alloc)
        return NO_MEMORY;
    struct state *s = malloc(sizeof *s);
    if (!s)
        return NO_MEMORY;
    s->id = n.id;
    ++live;
    *out = s;
    return BOUND;
}
static void remove_state(struct state **s)
{
    assert(*s && live);
    free(*s);
    *s = NULL;
    --live;
}
int main(void)
{
    struct state *a = NULL, *b = NULL, *bad = NULL;
    struct node na = {"edu,elm-platform", true, 7};
    struct node nb = {"edu,elm-platform", true, 42};
    assert(probe(na, false, &a) == BOUND);
    assert(probe(nb, false, &b) == BOUND);
    assert(a != b && a->id == 7 && b->id == 42 && live == 2);
    assert(probe((struct node){"other", true, 8}, false, &bad) == UNMATCHED);
    assert(probe((struct node){"edu,elm-platform", false, 0}, false, &bad) == BAD_PROPERTY);
    assert(probe((struct node){"edu,elm-platform", true, 100}, false, &bad) == BAD_PROPERTY);
    assert(probe(na, true, &bad) == NO_MEMORY && !bad && live == 2);
    remove_state(&a);
    assert(b->id == 42 && live == 1);
    remove_state(&b);
    assert(live == 0);
    puts("PASS: two instances, mismatch, property, allocation and detach model");
}
```

```makefile
ifneq ($(KERNELRELEASE),)
obj-m := elm_platform.o
else
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
KDIR ?= /lib/modules/$(shell uname -r)/build
.PHONY: check module clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
clean:
	rm -f model
endif
```

```bash
make check
make clean
```

Dự đoán: A thành công id 7, B id 42, A vẫn 7 khi đọc sau B. Ca thiếu property fail, out-of-range fail, mismatch không match, injected allocation error fail. Không tạo state cho ca fail; detach A không ảnh hưởng B. Review assert: khi lỗi test phải trả nonzero, không in PASS trước khi chạy assertions. Thử đổi model thành một static global state để thấy test independence đỏ, rồi restore code. Đây là cách dùng test làm evidence chứ không chỉ xác nhận happy path.

## 17. Build module đúng kernel target

Dùng Linux 6.12 kernel tree hoặc prepared output có headers/generated config và Module.symvers cần thiết; không build cho kernel host nếu sẽ load vào guest khác. Với cross build, dùng ARCH và CROSS_COMPILE giống build kernel. Module .ko là ELF relocatable, không chạy như executable C. Kernel kiểm nhiều điều kiện khi load: architecture, symbol versions, module signing policy, vermagic, dependencies. Cùng version string không bảo đảm ABI giống nhau. T09 đã giải thích cách chuẩn bị kernel build; T24 sẽ phân tích in-tree.

```bash
# Host, trong labs/t23:
make module KDIR="$KDIR" ARCH=arm CROSS_COMPILE=arm-linux-gnueabihf-
file elm_platform.ko
modinfo elm_platform.ko
# Nếu target là native architecture, bỏ ARCH/CROSS_COMPILE theo config.
```

KDIR là absolute path tới build tree đúng kernel, tham số ví dụ ARM 32-bit; đừng copy nếu guest ARM64/x86. Nếu build fail ở chữ ký remove, kiểm version trước; không thêm cast. Nếu báo missing Module.symvers, kernel cần full build tương ứng trong trường hợp modversions, không tự tạo file rỗng. Build thành công chỉ chứng minh compiler/modpost cho target đã chọn, chưa load và bind. Module bài này phải được copy vào filesystem guest có quyền test, không insmod vào host.

## 18. Guest lab: quan sát match, probe và sysfs

Ở guest disposable đã boot DTB overlay, đọc uname -r, live nodes và /sys/bus/platform/devices trước khi đăng ký module. Ghi baseline. Sau khi copy .ko phù hợp, root guest chạy lệnh sau; không áp dụng trên host phát triển. Nếu dmesg bị giới hạn bởi policy, dùng serial log hoặc quyền thích hợp trong guest.

```bash
uname -r
ls /sys/firmware/devicetree/base
ls /sys/bus/platform/devices
insmod ./elm_platform.ko
dmesg | tail -n 50
ls -l /sys/bus/platform/drivers/elm-platform
for p in /sys/bus/platform/devices/*; do
    if [ -f "$p/lab_id" ]; then
        printf '%s: ' "$p"
        cat "$p/lab_id"
        readlink "$p/of_node" || true
    fi
done
```

Expected hai id 7 và 42 ở hai device riêng nếu population/matching đúng. Missing property có log dev_err_probe và không có lab_id; mismatch không match driver này. Driver directory vẫn có thể tồn tại khi không có device bound. Tên instance và order log có thể khác. Nếu một unrelated driver cũng có lab_id, đối chiếu symlink driver và of_node; không chỉ grep value. insmod không tự resolve dependencies như modprobe. Không dùng force load để vượt mismatch.

## 19. Guest lab: unbind và remove có kiểm chứng

Mục tiêu là so before/after từng instance. Khi cả hai đã bound, ghi id và liên kết driver. Nếu module unload được và không có reference giữ, chạy rmmod trong guest, kiểm dmesg có remove tương ứng từng id và attribute biến mất. Device có thể vẫn ở platform bus vì DT node không bị xóa; lifetime device khác driver. Không giả định rmmod luôn được hỗ trợ: CONFIG_MODULE_UNLOAD, refcounts và dependency ảnh hưởng. Không dùng force rmmod.

```bash
# Guest only; module học tập, không có hardware state.
rmmod elm_platform
dmesg | tail -n 30
ls /sys/bus/platform/drivers
ls /sys/bus/platform/devices
```

Nếu muốn unbind một instance riêng, core thường export bind/unbind file trừ khi suppress_bind_attrs. Chỉ thực hiện trên fixture guest, lấy tên chính xác từ symlink trước; không unbind controller rootfs/UART console ở máy thật. So B vẫn hoạt động sau A unbind, A không còn lab_id; bind lại và kiểm A reset state, id vẫn 7 từ DT. Test này cho thấy remove theo instance, không phải chỉ module unload. Không giữ pointer sysfs hay device name như security token cho production: hotplug có thể đổi topology và name.

## 20. Debug scenario: module đã load nhưng không có device

Một kỹ sư nói lsmod có elm_platform, vậy probe chắc chạy; nếu không thấy sysfs chắc sysfs bị lỗi. Hãy phản biện bằng evidence. Module load nghĩa module init không fail; driver registration không đồng nghĩa device matched. Kiểm platform bus, modalias, of_node, driver symlink. Nếu missing compatible, không có probe log; nếu matched nhưng missing property, có error log nhưng không bound; nếu deferred, có thể chờ dependency. Log có thể bị lọc loglevel nên cần kiểm thêm sysfs, dev_dbg dynamic debug nếu được config cho phép.

| Dấu hiệu | Giả thuyết và kiểm tiếp |
|---|---|
| Live node vắng | DTB/overlay sai, quay T22 |
| Node có, device vắng | population/bus/status/parent |
| Device có, driver vắng | module/register/version |
| Driver có, device không bind | match/errno/defer |
| Bind có, interface thiếu | publish path / driver implementation |
| Interface đúng, I/O sai | resource, sequencing, hardware |

Nếu debug provider deferred, đọc kernel log dependency và nếu có /sys/kernel/debug/devices_deferred (debugfs đã mount trong guest) xem reason. Không xem sự vắng debugfs là không có deferred probe. Kiểm supplier thực sự bound trước khi chỉnh timeout. Đừng retry mỗi 100 ms trong code probe.

## 21. Kỹ thuật review driver thật: resource, race, PM

Review theo thứ tự identity, firmware contract, acquire, init, publish, quiesce, release. Đối với mỗi resource vẽ owner và lifetime. Nếu clock enable thành công rồi IRQ request fail, ai disable clock? Nếu work được schedule trước interface publish, error path có cancel không? Nếu remove đồng thời sysfs callback, core nào serialize và callback có chạy work ngoài lifetime không? Nếu runtime suspended, sysfs đọc register có cần resume và PM ref? Không trả lời bằng devm quản lý hết.

Ví dụ nếu dùng devm_request_threaded_irq, handler có thể chạy trước khi probe return, nên state thành viên cần valid trước khi enable IRQ/hardware source. Mask device interrupt đến khi chuẩn bị xong, theo datasheet. Nếu hardware share IRQ, handler phải kiểm source, không claim mọi interrupt. Nếu user frontend char device giữ fd qua remove, đừng dùng memory devm làm backing lâu hơn device. Xem T14 lifetime và synchronization. Dùng lockdep/KASAN trong guest thích hợp khi kiểm race, không suy ra sạch race từ một lần run. Unit test model tốt để xác nhận invariants, nhưng integration test trên kernel và hardware là tầng khác.

## 22. Independent challenge: nhiều instance mà không global state

Thay overlay thêm instance C id 0 (boundary hợp lệ), D id 100 (invalid), E thiếu property. Dự đoán số bound và expected logs. Đổi id B thành 7, hỏi liệu hai instance có được phép cùng id trong contract hiện tại không: driver chỉ kiểm range, không enforce uniqueness toàn hệ thống. Nếu business yêu cầu uniqueness, cần thiết kế global registry/locking và removal riêng, không tự suy diễn. Tăng độ sâu test host bằng fail injection sau khi allocate, đảm bảo không leak và A vẫn khỏe.

Nếu có guest, giữ cùng kernel module, chỉ thay merged DTB riêng rồi reboot. Lập bảng node, compatible, id bytes, platform device name, driver link, lab_id và errno. Unbind một instance hợp lệ và kiểm instance khác. Nếu không có guest, dùng fixture/model, ghi rõ hạn chế. Đánh giá độc lập: có ít nhất một ca match mà probe fail và một ca mismatch, không dùng combined bug che nguyên nhân. Không viết global int để làm demo rồi gọi nó là solution. Hãy trình bày một cách refactor có state riêng và test hồi quy.

## 23. Engineering Mindset – Tư duy kỹ sư

AI có thể tạo driver compile được nhưng lifetime sai. Ví dụ nó dùng static struct device pointer, không check IS_ERR khi map, gọi clk_prepare_enable rồi assume devm cleanup, hoặc return 0 dù missing mandatory property. Tự review bằng câu hỏi: instance thứ hai ra sao; nếu fail dòng N thì resource nào đang owned; driver có publish trước khi sẵn sàng không; remove có thể chạy trong lúc work còn pending; hardware state khi runtime PM là gì? Kiểm exact target version, không tin code từ API kernel cũ.

- Independent Mode: vẽ state machine, dự đoán bốn node, chạy host model và đọc drivers/base/platform.c trước khi xem hint.
- Guided Mode: dùng hint phân tầng node → platform device → match → probe → interface, không reveal code fix ngay.
- AI-Assisted Mode: đưa synthetic source và kernel version, yêu cầu review error paths, resource ownership và race; yêu cầu dẫn function trong kernel source. Kiểm link và compile, không load vào host.

Kỹ sư giỏi không chỉ làm callback chạy lần đầu; đảm bảo instance không ảnh hưởng nhau, lỗi recoverable được xử lý, thiết bị tháo/gắn lại được. Một test thành công trên model không chứng minh electrical behavior.

## 24. Phỏng vấn, quiz và ôn tập

Trước khi quiz hãy trả lời tám câu: platform bus phù hợp loại thiết bị nào; device và driver đăng ký thứ tự khác nhau có match không; vì sao DT node có mà device vắng; of_match_table khác MODULE_DEVICE_TABLE ra sao; -EPROBE_DEFER khác -EINVAL; per-device state giải quyết vấn đề gì; devm không thay thế quiesce thế nào; remove signature Linux 6.12 ra sao. Thêm câu hỏi thực tiễn: module lsmod có nhưng probe không chạy, evidence nào chỉ ra nguyên nhân? Đọc model và dự đoán kết quả trước khi mở terminal.

Quiz có câu multiple-answer, code reading và debugging để tránh chỉ học thuật ngữ. Nếu yếu về MMIO, tự tính resource size và offset guard; giải thích vì sao offset 0xFC cuối vùng 256 byte cho access 4 byte. Nếu nhầm errno, phân loại missing property vs provider chưa sẵn sàng. Flashcards luyện theo spaced repetition, nhưng sau vài ngày phải chạy lại model hoặc vẽ probe flow không nhìn ghi chú. Tự luận ghi câu trả lời và bằng chứng, không xem điểm tự chấm là bằng chứng kỹ năng hoàn chỉnh.

## 25. Checklist kỹ thuật và tổng kết

Bàn giao một driver platform nhỏ cần matching table và module metadata; per-device state; validation; error handling; output host model; phiên bản build kernel; exact module file/hash; log guest nếu chạy; bảng positive/negative; evidence remove. Với driver thật, bổ sung resource list, sequencing, PM và concurrency review. Đừng giấu thiếu môi trường; nói chưa boot guest, mới model/build có giá trị hơn tested mơ hồ. Ghi rõ expected output khác actual. Dùng debug journal web cho scenario missing property/mismatch.

Tư duy cốt lõi: Linux quản lý quan hệ giữa driver và từng instance, còn driver thực thi hợp đồng của instance đó. Match là bước chọn ứng viên, probe thiết lập, bind là kết quả, remove quiesce; device/node và module có lifetime khác. Devres hỗ trợ quản lý resource nhưng cần thiết kế side effect và concurrency. Khi thêm phần cứng, không đặt mọi thứ vào module_init, không chia sẻ state mutable mà không lý do. Vòng đời là nền tảng để về sau thêm SPI/I²C, interrupt hoặc DMA.

## 26. Tài liệu chính thức và bước tiếp

Tham khảo Linux 6.12 Platform Devices and Drivers, Devres – Managed Device Resource, Bus-Independent Device Accesses và driver model binding documentation. Trong source, đọc include/linux/platform_device.h cho callback signature, drivers/base/platform.c cho matching và wrapper, drivers/base/dd.c cho lifecycle/deferred probe. Đọc một driver đơn giản cùng subsystem, xem cách match data và resource error handled. Không sao chép cả driver nếu không hiểu hardware.

T24 sẽ tích hợp chính elm_platform.c vào kernel source. Bạn sẽ build hai cấu hình y và m bằng Kconfig/Kbuild, hiểu tại sao built-in driver không xuất hiện lsmod nhưng vẫn probe được, tại sao module đúng phải được đóng gói cho đúng release. Giữ merged DTB thử nghiệm và version kernel của guest để dùng đối chứng. Câu hỏi dẫn đường: nếu không insmod mà muốn driver sẵn sàng trước khi rootfs mount, điều gì phải đổi ngoài code? Đó là mối liên hệ giữa build-time và runtime.
