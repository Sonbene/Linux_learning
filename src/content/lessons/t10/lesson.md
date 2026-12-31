## 01 · Vòng đời kernel module: code chạy trong kernel

T09 đã có kế hoạch dựng guest kernel, build tree và compiler đúng. Bây giờ bổ sung code vào kernel đang chạy mà không boot lại toàn bộ. Loadable kernel module gồm code/data, entry init, có thể có exit, dùng kernel APIs và được loader relocate trong kernel address space. Nó không phải executable có main và libc. Sai pointer trong userspace thường làm process lỗi; sai trong module có thể hỏng toàn guest. Chỉ thử module tự biên dịch trong VM riêng có snapshot, không trên laptop làm việc, Android hoặc board đang vận hành.

lifecycle.c trong bài chỉ cấp hai buffer RAM nhỏ, log, inject lỗi hai bước, release đúng thứ tự. Không MMIO, IRQ, DMA, /dev node hoặc hardware. Mục tiêu là hiểu load, init, publish, unload, error unwind và allocation context trước Character Device Driver T11. Host C model riêng cho kiểm invariant khi chưa có guest, không thay test .ko runtime.

```flow
Source + Kbuild | Compile theo exact config/headers, MODPOST và link .ko.
Loader | Kiểm ELF, policy, symbol/relocation/version; chuẩn bị module memory.
Init | Acquire resources theo dependency; fail tự rollback, success chuyển live.
Live | Callback có thể dùng code/data; quản ownership, context và references.
Exit | Unpublish, đồng bộ hoạt động còn lại, release ngược thứ tự.
Removed | Loader thu module memory khi không còn dùng.
```

## 02 · Built-in và loadable module

Kconfig tristate y compile built-in, m module, n disabled. Built-in link vào vmlinux, initcall lúc boot; không rmmod code linked-in. Module .ko load sau boot, relocation và init lúc load. module_init/module_exit macros có xử lý khác built-in và module. Built-in cần cho driver mount root trực tiếp (T09); loadable thuận tiện thử driver, optional feature và tách build, đổi lại cần loader, exact ABI, signing/dependency/lifecycle. Module không phải cách duy nhất enable subsystem. Một driver critical có thể không hỗ trợ safe unload.

CONFIG_MODULES=y hỗ trợ loadable; CONFIG_MODULE_UNLOAD=y để gỡ bình thường. Config không unload thì init có thể thành công nhưng rmmod fail. Lab guest cần cả hai, không đổi policy host. Khi kernel source API đổi, out-of-tree module phải cập nhật; stable userspace ABI khác internal kernel ABI. Nếu driver được build-in, metadata và sysfs representation cũng có thể khác; không dùng lsmod để kết luận chức năng không có. Xem .config, modules.builtin, sysfs và actual behavior.

## 03 · Kernel address space và privilege

### Context không phải thuộc tính của toàn module

CPU có privilege modes (x86 ring, ARM exception levels khác arch). Userspace virtual address mapping riêng, syscall trap vào kernel. Module code thuộc kernel mappings, có quyền truy cập kernel memory; không có process sandbox riêng. Loader cấp module memory và relocate references, thiết lập permission cho code/data theo config. KASLR, KPTI và arch layout làm địa chỉ phụ thuộc build/runtime, không hardcode. Kernel virtual pointer không dùng làm bus/DMA address, không tự dereference user pointer. T04 đã học VA/PA/MMIO.

Init thường chạy trong process context của task load; có thể sleep nếu không giữ lock cấm sleep. Hard IRQ không sleep. Workqueue thường process context; timer/softirq có restrictions. Một function gọi từ nhiều context phải tuân điều kiện nghiêm nhất hoặc tách path. T11 read/write syscall callbacks thường process context, nhưng driver còn IRQ và async work. Không suy cả module luôn GFP_KERNEL chỉ vì init được dùng.

Một bug kernel có thể làm hỏng system-wide state, không chỉ process gọi load. VM snapshot giúp rollback filesystem, nhưng không chứng minh isolation tuyệt đối; không pass-through real device cho lab. Dùng module tối giản, không intentionally trigger kernel panic. Lỗi validation và allocation failure injection có thể kiểm mà không làm cạn RAM.

## 04 · Không dùng libc và main trong kernel

User app printf/malloc/open/read qua libc; kernel có primitives pr_info, kmalloc/kfree, mutex, list, refcount và memcpy riêng. Không link user libc/loader. Không include stdio.h, pthread hoặc unistd.h. Không có main/argv; module parameter framework xử lý input. __init và __exit là section annotations. Code init có thể được free sau successful init; không lưu callback pointer đến __init function để dùng live. Exit section built-in có thể discard. Không gọi init lại từ runtime path.

```c
#include <linux/init.h>
#include <linux/module.h>
static int __init hello_init(void)
{
    pr_info("hello: init\n");
    return 0;
}
static void __exit hello_exit(void)
{
    pr_info("hello: exit\n");
}
module_init(hello_init);
module_exit(hello_exit);
MODULE_LICENSE("GPL");
```

Đây là minimal module minh họa, khác lifecycle.c hoàn chỉnh. Init return 0 success, negative errno lỗi, không theo exit status positive của main. module_init khai báo entry để loader/initcalls gọi đúng context; module_exit khai báo normal teardown. Static variables reset theo module instance mới khi unload/reload, không persistent. printf không thay pr_info. Muốn test logic portable thì tách policy thành C model host, không cố compile toàn kernel module như executable.

## 05 · Kbuild external và tạo ELF .ko

`obj-m := lifecycle.o` chỉ Kbuild compile lifecycle.c thành object, MODPOST kiểm references/export/version, tạo metadata .mod.c, link relocatable .ko. Generated config/arch headers và kernel C flags từ KDIR đúng T09. -C đổi directory; M=absolute external module dir. KDIR có prepared tree và artifacts, không /usr/include/linux user UAPI. Với O= riêng dùng output tree. Không gọi gcc lifecycle.c -o lifecycle.

```flow
External sources | lifecycle.c và Kbuild Makefile, tree/config đúng.
Compile | Kbuild chọn kernel flags, architecture, generated headers.
MODPOST | Exported symbols, version CRC và metadata theo config.
Link .ko | Relocatable ELF, sections/relocations và modinfo.
Inspect | file, readelf, modinfo trước transfer; chưa module runtime.
```

ELF ET_REL và e_machine target; readelf -r xem relocations, -S sections, nm -u undefined refs (cần kernel resolve). Undefined symbol trong .ko có thể bình thường nếu exported kernel symbol tồn tại. Không link libc để suppress. CONFIG_MODVERSIONS yêu cầu full Module.symvers, modules_prepare không tạo CRC đủ. BTF/signing/debug info tùy kernel config, warning không như fatal, đọc actual log và exit. Module compile thành công chưa chắc load được guest; headers, config, ABI, signature, architecture đều liên quan.

### Hai lần parse Makefile

ifneq ($(KERNELRELEASE),) cho Kbuild đọc obj-m; lần make ngoài đọc wrapper KDIR default /lib/modules/$(uname -r)/build, phù hợp native distro compile-only, không phải guest cross. Recursive $(MAKE) truyền command-line vars như ARCH=arm CROSS_COMPILE=prefix. Host model dùng CC native riêng. Không clean KDIR full kernel khi chỉ xóa external module outputs. KDIR wrong version sửa path và SDK, không ép loader.

## 06 · Kernel loader và state machine nội bộ

insmod gửi module load request (finit_module/init_module tùy tool/kernel). Kernel kiểm privilege/policy (CAP_SYS_MODULE, signing...), ELF format/arch, sections, license/symbol version, allocate module memory, resolve symbols, apply architecture relocations, thiết lập runtime metadata/permissions, gọi init. Nếu init return success, module live. Nếu init fail, loader thu module image và load structures, nhưng resource do module acquire qua APIs phải rollback chính module. Normal unload cần policy/refcount cho phép, gọi exit rồi thu module memory. Không invoke exit tự động khi init fail.

```flow
Load request | .ko và params, kiểm quyền/policy, format.
COMING | Prepare memory, symbols, relocation và gọi init.
LIVE | Init return 0; module usable theo API đã publish.
Init fail | Code module tự unwind trước negative errno; loader thu module image.
GOING / remove | Khi refs/policy cho phép, gọi exit, thu memory.
```

Linux có MODULE_STATE_UNFORMED/COMING/LIVE/GOING; xem kernel/module/main.c đúng tag để biết ordering chi tiết. Sơ đồ giản lược, module có thể xuất hiện sysfs trong transitional states; không coi lsmod là đồng nghĩa mọi hardware đã probe. Kernel loader không hiểu pointer a trỏ allocation nào, callback timer nào vừa đăng ký, lock và device resource cần dọn. Nếu init fail sau register callback mà không unregister, callback có thể nhảy tới code memory freed, không chỉ leak. Phải thiết kế error path cùng với success path trước khi code.

## 07 · Metadata, license, module parameter và exported symbol

MODULE_LICENSE/AUTHOR/DESCRIPTION/VERSION tạo metadata. License khai đúng quyền/license thật, không gắn GPL chỉ để vượt restrictions. EXPORT_SYMBOL và EXPORT_SYMBOL_GPL publish symbols kernel có thể dùng từ modules; internal static function không tự available dù vmlinux có tên. Module dependency có thể cần symbol provider module, MODPOST và loader validate; namespace có thể yêu cầu import theo version. Không dùng địa chỉ tự tra từ /proc/kallsyms để bypass export. Internal API có thể thay across kernel builds.

module_param(fail_step, uint, 0444) cho tham số unsigned parse lúc load, mode 0444 expose read-only sysfs khi phù hợp. Code static unsigned int fail_step default 0: normal; 1 fail sau A; 2 sau B; >2 reject. Quyền đọc parameter khác quyền load module. Nếu parameter writable, phải xét concurrency, validation và state. Chọn immutable để test reproducible. modinfo -p cho parameter info, -F vermagic kiểm metadata trước load. T09 đã nhắc same vermagic chưa chứng minh ABI. Signing policy có thể reject module unsigned; học trong guest riêng đúng policy, không bypass host. Out-of-tree module có thể taint kernel; taint không tự chứng minh WARN.

```bash
modinfo ./lifecycle.ko
modinfo -p ./lifecycle.ko
modinfo -F vermagic ./lifecycle.ko
readelf -hW ./lifecycle.ko
```

## 08 · insmod, modprobe, depmod và rmmod

insmod direct load file .ko, thường không tự resolve/load dependencies; modprobe dùng module tree /lib/modules/<release>, modules.dep, aliases/config, load deps theo metadata. depmod sinh dependency database, modules_install có INSTALL_MOD_PATH cho staging. T10 dùng insmod path rõ trong guest, không cài system-wide vào host. BusyBox có thể cung cấp subset, kiểm actual options; modinfo host đọc file cross ELF nếu hỗ trợ.

| Công cụ | Vai trò | Giới hạn |
|---|---|---|
| modinfo | Đọc metadata | Chưa init |
| insmod | Direct load file | Không tự load mọi dependency |
| lsmod / /proc/modules | Module table | Không đảm bảo probe |
| modprobe | Name/alias/dependencies | Vẫn cần ABI/policy đúng |
| rmmod | Unload module theo tên | Không force đang dùng |
| dmesg | Kernel log | Không tự chứng minh không leak |

Nếu in use, tìm caller và reference cần stop/close đúng ABI. Không rmmod -f vì có thể jump freed code. Kernel loader giữ module lifetime, driver giữ resource/object lifetime. File operations .owner ở T11 giữ module ref, phải close handles trước gỡ. Sample T10 không publish callbacks nên đơn giản. Không tạo node /dev bằng mknod vì module này không đăng ký dev_t.

## 09 · Resource ownership và dependency graph

Resource gồm allocation, region/device number, mapped MMIO, IRQ registration, timer/workqueue, clock/regulator, device/class/cdev, reference object. Mỗi cái có pair, owner, lifetime và context. Nếu B hoặc callback dùng A, acquire A trước B và publish cuối. Teardown stop new calls, đồng bộ in-flight, release B rồi A. Free A khi callback còn dùng gây UAF. Nếu B acquire fail, chưa own B; chỉ cleanup A. Đây là stack discipline phổ biến, nhưng real dependency graph có async path cần thêm wait/cancel và ordering.

Sample A/B là RAM nhỏ, b[0] đọc a[0] sau acquire. Không mutex vì không publish interface hay schedule work, init/exit tuần tự, parameter read-only. Không suy globals mọi driver an toàn. T11 cdev_add publish có thể open ngay; state/locks sẵn trước publish. Platform driver module init register driver, mỗi device probe acquire riêng; module lifetime khác device lifetime, module live không đồng nghĩa probe thành công. T10 singleton RAM, không hotplug, không hardware.

Ghi invariant:

- `a != NULL` khi A acquired; `b != NULL` khi B acquired.
- B usable khi A/B owned; lúc module live cả hai valid.
- Sau rollback/exit không còn ownership A/B.

Gán NULL sau free giúp code đọc rõ, không phải synchronization. Null check trong concurrent callback không giữ lifetime nếu thread khác free ngay sau check.

## 10 · kmalloc, kzalloc, kfree: kernel allocator

kmalloc(size, GFP flags) trả kernel virtual pointer hoặc NULL khi allocation dương fail. Small objects thường qua slab cache/size classes, backing pages từ page allocator; implementation tùy config/version. Kmalloc trả memory theo API physically contiguous, không có nghĩa bus address DMA trực tiếp. kzalloc zero-initialized allocation. kfree giải phóng pointer kmalloc-family đúng; kfree(NULL) safe, không free interior pointer/double free. Với 32,64 byte dùng small object, kmalloc chưa init, không đọc b[1..] hay copy tới userspace vì có thể leak kernel contents. a[0] zero nhờ kzalloc.

vmalloc cấp virtual contiguous nhưng không nhất thiết physical contiguous, vfree; kvmalloc có fallback, kvfree phù hợp. DMA có constraint address mapping/cache/coherence/device ownership, dùng DMA API T04, không lấy kernel virtual pointer ghi register. Kernel stack hữu hạn theo arch/config, không array lớn/VLA. Typed allocation dùng sizeof(*ptr), array kmalloc_array/kcalloc giúp tránh multiplication overflow. Size user cần validation. Allocation luôn có failure path dù 32 byte. Không giả sử system memory đủ. Error injection mô phỏng failure không cần exhaust kernel RAM.

### So sánh với userspace

malloc libc có heap allocator riêng, có thể xin memory qua brk/mmap, trả userspace VA; kfree không nhận malloc pointer. kmalloc allocator kernel, scope và flags context rõ. Không gọi free hoặc printf trong .ko. Allocation pointer lifetime qua module memory khác: kernel loader free module global variable storage không tự free buffer kmalloc mà nó trỏ tới. Do đó mất pointer trong init fail có thể leak. Khi driver expose data, dùng zero/initialization và validate len trước copy, học T11. T10 không expose buffers.

## 11 · GFP flags và context khi cấp phát

GFP_KERNEL phù hợp normal sleepable context, allocator có thể reclaim/sleep. Hard IRQ, atomic context, spinlock-held không cho sleep; dùng GFP_ATOMIC nếu thật sự cần non-sleeping allocation và chuẩn bị fail, hoặc preallocate/defer. GFP_ATOMIC không guarantee, có thể dùng reserve theo policy; không phải mọi case nhanh/đúng hơn. GFP_NOWAIT, GFP_NOFS/NOIO là constraints cụ thể; đọc call chain/docs. Không thay mọi GFP_KERNEL thành GFP_ATOMIC để che warning sleeping function invalid context.

```flow
Process context | Init/read/write/workqueue thường sleepable nếu lock/context cho phép.
Atomic context | Hard IRQ hoặc spinlock-held không block/sleep.
Allocate | GFP_KERNEL có reclaim; GFP_ATOMIC không ngủ nếu phù hợp.
Failure | NULL vẫn xảy ra, caller rollback/drop/defer theo contract.
```

Init mẫu allocate A/B với GFP_KERNEL, không giữ spinlock. Real driver IRQ nên preallocate buffer trong init, push FIFO bounded rồi schedule work nếu cần xử lý dài; IRQ handler không gọi sleeping allocation. Dùng bounded queues T03, xem lock context. Đo timing tránh spam printk trong IRQ. GFP flag là hợp đồng giữa call site và allocator. Senior hỏi context nào, lock nào giữ, memory pressure/failure làm state gì, không chỉ chọn macro từ example. T37 học IRQ/deferred work chính thức; ở T10 nắm boundary.

## 12 · Reverse-order unwind và labels

Vẽ ownership từng bước:
- Trước A: none; A fail return -ENOMEM.
- A success: B chưa own; B fail hoặc fail_step1 -> release A.
- B success: own A/B; fail_step2 -> release B rồi A.
- Success/live: normal exit release B/A (sau stop callbacks nếu có).
- Invalid fail_step: reject trước acquire.

Dùng err_b và err_a fallthrough. Helpers release_a/b gọi đúng resource đã own. Không gọi module_exit cho init fail; exit có thể được annotated, assume live. Nếu add C, thêm err_c release C rồi B/A. Preserve original negative errno. Failure injection trả -ENOMEM minh họa đường lỗi, không chứng minh allocator cạn RAM.

| Case | Đã lấy | Thứ tự release | Kết quả init |
|---|---|---|---|
| Allocation A fail | none | none | -ENOMEM |
| fail_step1 / B fail | A | A | -ENOMEM |
| fail_step2 | A,B | B,A | -ENOMEM |
| normal | A,B | B,A khi unload | 0 |
| invalid | none | none | -EINVAL |

Kfree(NULL) an toàn không đồng nghĩa mọi release APIs safe NULL. unregister/disable/put có precondition; double remove có thể lỗi. Label names biểu thị obligation, không tên generic cleanup khiến review khó. Với real register IRQ + work + DMA, không chỉ reverse syntax, cần dừng producer, flush in-flight trước free buffer. T13/T14 học context và lock chi tiết.

## 13 · Lifetime, references và concurrent teardown

Module refcount giữ code alive theo subsystem consumer, khác object state reference. Ví dụ fops .owner (T11) hold module reference, private_data per-open pointer driver tự quản. Unregister ngăn opens mới không nhất thiết quiesce in-flight calls hoặc existing fd. Device removal và module unload khác; remove cần offline state và refs. Dùng kref/refcount_t theo API, không atomic counter tùy tiện thay ownership. Không đặt check null rồi free ở thread khác vì race.

Conceptual teardown driver: stop publish/new users, mark offline, wake blocked readers, disable IRQ source/unregister, cancel/flush asynchronous work và timers, drain outstanding references theo subsystem, stop DMA, unmap/release backing. Exact order tùy driver, không blindly copy. Không giữ mutex worker cần trong khi cancel_work_sync vì deadlock; handler atomic không sleep. Nếu hardware vẫn DMA vào RAM đã free, có thể corrupt object khác. Sample T10 không async, nên release B/A đủ. Khi thêm callback cần revise invariant, not simply add .exit lines. T11 có cdev lifetime và T37–40 race/IRQ.

## 14 · pr_info, pr_err và kernel log

pr_* macros ghi printk infrastructure, level pr_err/pr_warn/pr_info/pr_debug. Ring buffer log có giới hạn, console loglevel lọc output; dmesg đọc kernel log theo permission. pr_debug có thể no output tùy compile/dynamic debug. Acquire log sau allocation thành công, live sau init state, release sau kfree. Prefix lifecycle: phân biệt module. Không in addresses/payload nhạy cảm; rate limit hot path. dmesg log trước lần load vẫn tồn tại, cần baseline/boundary; không dmesg -c để xóa system log. Timestamp since boot không precise timing do printk overhead và scheduling.

Dự kiến fail_step1 có acquire A, release A, rollback; không acquire B, không exit. Nếu no log và insmod fail, có thể loader reject trước init (vermagic/signature/permissions). Nếu exit log normal nhưng kernel WARN mới, không kết luận pass. Stop VM, giữ evidence, restore known-good. Release log không tự chứng minh no heap leak; cần stronger observation KASAN/kmemleak/allocator instrumentation trong guest phù hợp. Host model chỉ logical ownership. Không dùng timing printk để đo performance thật.

## 15 · Code lifecycle.c đầy đủ và đọc từng nhánh

File labs/t10/lifecycle.c chỉ lấy memory RAM nhỏ, không /dev, không phần cứng. Trước chạy, viết expected logs cả ba trường hợp. Chạy module trong VM riêng theo T09, không trên CI hay host. Nếu chưa có guest, model host đủ để học policy, không đánh dấu runtime.

```c
#include <linux/errno.h>
#include <linux/init.h>
#include <linux/module.h>
#include <linux/slab.h>

static unsigned int fail_step;
module_param(fail_step, uint, 0444);
MODULE_PARM_DESC(fail_step, "Inject init failure after resource 1 or 2");

static u8 *a;
static u8 *b;

static void release_a(void)
{
    kfree(a);
    a = NULL;
    pr_info("lifecycle: release A\n");
}
static void release_b(void)
{
    kfree(b);
    b = NULL;
    pr_info("lifecycle: release B\n");
}
static int __init lifecycle_init(void)
{
    int ret = -ENOMEM;
    if (fail_step > 2)
        return -EINVAL;
    pr_info("lifecycle: init teaching-v1\n");
    a = kzalloc(32, GFP_KERNEL);
    if (!a)
        return -ENOMEM;
    pr_info("lifecycle: acquire A\n");
    if (fail_step == 1)
        goto err_a;
    b = kmalloc(64, GFP_KERNEL);
    if (!b)
        goto err_a;
    pr_info("lifecycle: acquire B\n");
    if (fail_step == 2)
        goto err_b;
    b[0] = a[0];
    pr_info("lifecycle: live\n");
    return 0;
err_b:
    release_b();
err_a:
    release_a();
    pr_info("lifecycle: rollback %d\n", ret);
    return ret;
}
static void __exit lifecycle_exit(void)
{
    release_b();
    release_a();
    pr_info("lifecycle: exit\n");
}
module_init(lifecycle_init);
module_exit(lifecycle_exit);
MODULE_LICENSE("GPL");
MODULE_AUTHOR("Embedded Linux Mastery");
MODULE_DESCRIPTION("Teaching module: acquisition and reverse-order unwind");
MODULE_VERSION("1.0");
```

### Walkthrough

static a/b ban đầu NULL, fail_step=0. lifecycle_init kiểm range trước acquire; >2 return -EINVAL, kernel param parser có thể reject input invalid sớm hơn. ret mặc định -ENOMEM. kzalloc(32,GFP_KERNEL) có thể NULL; fail -> return khi chưa sở hữu gì. Sau log acquire A, fail_step1 -> err_a. Nếu b allocation fail cũng err_a vì chưa sở hữu B. B success -> acquire B, fail_step2 -> err_b -> err_a. b[0]=a[0] hợp lệ cả size dương, a[0]=0 zero-init; b bytes còn lại không đọc. Log live trước return 0; kernel chuyển internal state theo loader sau callback. Khi normal exit release_b rồi release_a, log exit. Release helper kfree và reset pointer; không gọi helper nếu chưa acquire.

Tại sao init failure không call lifecycle_exit? Vì module chưa hoàn thành init; loader chỉ biết status và quản module memory, không biết acquisition stage. Exit assumes both buffers; nếu dùng chung enter-state mà chưa đảm bảo có B, có thể double free hoặc unregister sai. Helpers dùng lại tốt hơn, labels chỉ rõ tài nguyên. Bài học: thiết kế đường lỗi trước khi viết success path, mỗi lần thêm resource update bảng. Label order nên nhìn từ "release cái gì?" không phải "fail reason nào?" Vì fail reasons khác nhau có thể cùng obligation. Error code negative vẫn truyền về caller; không nuốt error vì cleanup xong. Khi log rollback -12 trên Linux thông dụng -ENOMEM, đừng ghi số cứng làm contract, dùng symbolic errno; actual platform Linux errno value tra headers.

## 16 · Makefile và biên dịch module

```makefile
ifneq ($(KERNELRELEASE),)
obj-m := lifecycle.o
else
KDIR ?= /lib/modules/$(shell uname -r)/build
CC ?= cc
.PHONY: module check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
check:
	$(CC) -std=c11 -Wall -Wextra -Wpedantic -Werror model.c -o model
	./model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f model
endif
```

```bash
# Host, trong labs/t10:
make check
# Sau khi xác minh KDIR/PREFIX từ guest T09:
make module KDIR="$KDIR" ARCH=arm CROSS_COMPILE="$PREFIX"
file lifecycle.ko
readelf -hW lifecycle.ko
modinfo ./lifecycle.ko
```

make check compile model user space bằng native cc, không cần headers. make module dùng Kbuild wrapper. KDIR default chỉ build native với headers distro matched release; không nạp vào host. Khi cross ARM32 override absolute KDIR/PREFIX. Check e_machine, release/vermagic, parameter và metadata trước transfer. T09 check_release gate. Nếu toolchain/KDIR chưa có, ghi pending, không tạo fake .ko. Không dùng gcc standalone cho module, không include libc. Clean target chỉ với KDIR hợp lệ, không xóa kernel tree. Generated binary không đưa vào labs.zip. CI build-only khi headers distro có, không load.

Đọc .modinfo bằng readelf -p .modinfo nếu modinfo không cài; find undefined refs bằng nm có hỗ trợ target. Muốn xem assembly, dùng objdump đúng architecture và version, không ghi address thực vào docs. Hàm printk/kfree có relocation target symbols, kernel loader resolve. Module license/param/version xuất trong modinfo; không tiết lộ keys. Nếu build warning compiler differs, kiểm SDK provenance. Nếu MODPOST báo missing Module.symvers, dùng full kernel build đúng config thay vì dummy. Artifact path source đúng, không reuse module từ khác version.

## 17 · Host model: kiểm ownership và lỗi cấp phát

model.c biểu diễn A/B/live bằng bool, releases order encoded decimal (drop B=2, drop A=1 →21). Không dùng malloc để mô phỏng failure deterministic, không gọi kernel APIs. Assertions drop_b chỉ khi A/B owned, drop_a chỉ khi A true/B false. fail=3 tương đương A alloc fail, 4 B alloc fail. Kernel module parameter chỉ 0–2; hai case model bổ sung để verify design, không phải parameter của kernel code. Test 10 normal cycles với state mới mỗi lần, không coi là mười kernel loads.

```c
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>

struct state { bool a, b, live; unsigned releases; };
static void drop_a(struct state *s)
{
    assert(s->a && !s->b);
    s->a = false;
    s->releases = s->releases * 10 + 1;
}
static void drop_b(struct state *s)
{
    assert(s->b && s->a);
    s->b = false;
    s->releases = s->releases * 10 + 2;
}
static bool start(struct state *s, unsigned fail)
{
    assert(!s->a && !s->b && !s->live);
    if (fail == 3) return false; /* A allocation fails */
    s->a = true;
    if (fail == 1 || fail == 4) goto err_a; /* B not acquired */
    s->b = true;
    if (fail == 2) goto err_b;
    s->live = true;
    return true;
err_b:
    drop_b(s);
err_a:
    drop_a(s);
    return false;
}
static void stop(struct state *s)
{
    assert(s->live);
    s->live = false;
    drop_b(s);
    drop_a(s);
}
int main(void)
{
    const unsigned expected[] = {21, 1, 21, 0, 1};
    for (unsigned i = 0; i < 5; ++i) {
        struct state s = {0};
        if (start(&s, i)) stop(&s);
        assert(!s.a && !s.b && !s.live && s.releases == expected[i]);
        printf("case=%u release-order=%u\n", i, s.releases);
    }
    for (unsigned i = 0; i < 10; ++i) {
        struct state s = {0};
        assert(start(&s, 0));
        stop(&s);
        assert(!s.a && !s.b && !s.live && s.releases == 21);
    }
    puts("PASS: lifecycle model (not kernel runtime)");
    return 0;
}
```

```bash
make check
# case=0 release-order=21
# case=1 release-order=1
# case=2 release-order=21
# case=3 release-order=0
# case=4 release-order=1
# PASS: lifecycle model (not kernel runtime)
```

Nếu sửa stop trong bản copy gọi drop_a trước drop_b, assertion fail vì B still owned. Đây là independent negative check, không cố gây kernel corruption. Không dùng -DNDEBUG vì sẽ bỏ asserts; CI flags không tắt. Model pass không chứng minh .ko source identical semantic: review mapping labels và code actual. Kernel heap tracking đòi instrumentation guest. Model có lợi vì test error path không phụ thuộc scheduling và memory pressure, nhanh, portable. Khi chuyển complex state, dùng tests concurrency/locks riêng; bool model không prove absence of races.

## 18 · Nạp/gỡ trong guest và xác nhận artifact

T09 guest boot ổn, build .ko cùng SDK và KDIR. Copy vào overlay riêng /opt/elm/lifecycle.ko, rebuild rootfs image mà giữ kernel build tree unchanged; boot snapshot. Không mount host disk hoặc sửa file hệ thống host. Trong guest xác minh uname -r/-m và module chưa loaded. BusyBox có thể cung cấp insmod/rmmod/lsmod/dmesg, nếu thiếu applet enable đúng config. Guest root quyền load riêng, không sudo host. Kiểm SHA-256 artifact nếu sha256sum applet sẵn.

```bash
# Chỉ guest lab đã kiểm release, cwd /opt/elm:
uname -r
uname -m
cd /opt/elm
ls -l lifecycle.ko
grep -w lifecycle /proc/modules || true
insmod ./lifecycle.ko
lsmod | grep -w lifecycle
cat /sys/module/lifecycle/parameters/fail_step
dmesg | grep 'lifecycle:' | tail -12
rmmod lifecycle
dmesg | grep 'lifecycle:' | tail -12
```

Nếu đã loaded, dừng xác minh current module và refs trước khi nạp lại. Dự kiến init teaching-v1, acquire A, acquire B, live; unload release B, release A, exit; parameter 0. Không /dev/lifecycle vì không register cdev. Timestamp, module address và errno wording actual phụ thuộc environment. Nếu permission/signature reject, check đang đúng guest và policy, không tắt host protections hoặc force load; chọn guest lab policy phù hợp. Nếu rmmod fail, dừng và giữ log; nếu cần reset disposable VM, không ép remove. Log before/after để không nhầm logs lần trước.

## 19 · Failure injection trong guest và mười vòng normal

Hai failure cases được inject sau từng acquire, không làm kernel cạn RAM và không intentionally crash. Precondition module chưa load, /proc/modules available, artifact đúng. Với fail_step1, acquire A rồi release A; fail_step2 acquire A/B, release B/A. Cả hai fail return, rollback; no live, no exit. Invalid parameter 3 fail trước acquire; parser unsigned có thể reject dữ liệu khác. Success sau fail cho thấy lỗi không ngăn load lại. Kiểm output stderr và kernel log, không suy tự động no leak.

```bash
# Guest riêng, module đã unload và cwd /opt/elm:
test -r /proc/modules || exit 1
for step in 1 2; do
  if insmod ./lifecycle.ko fail_step="$step"; then
    echo "unexpected success $step"; rmmod lifecycle; exit 1
  fi
  if grep -w lifecycle /proc/modules; then exit 1; fi
done
dmesg | grep 'lifecycle:' | tail -20
for i in 1 2 3 4 5 6 7 8 9 10; do
  insmod ./lifecycle.ko || exit 1
  rmmod lifecycle || exit 1
  if grep -w lifecycle /proc/modules; then exit 1; fi
done
echo '10 normal lifecycle cycles completed'
```

Nếu unexpected success, rmmod bình thường chỉ chính module lab rồi dừng, không loop tiếp. Nếu failure bình thường nhưng log missing acquire (loader rejected trước init) test chưa chứng minh injected path; phải thấy đúng marker. Không đọc echo cuối như evidence nếu command trước fail mà script không stop. So baseline WARN/oops và acquire/release logs actual, note ring truncation. Dọn VM riêng nếu detect warning. 10 vòng host model không thay guest 10 vòng. KASAN/kmemleak ở guest phù hợp là nhánh nâng cao, không bắt buộc; đo memory pressure cần design riêng và không trên host.

## 20 · Debug scenario: init trả lỗi nhưng allocation còn lại

Ví dụ sai chỉ để đọc:
```c
a = kzalloc(32, GFP_KERNEL);
if (!a)
    return -ENOMEM;
b = kmalloc(64, GFP_KERNEL);
if (!b)
    return -ENOMEM; /* BUG: mất ownership A */
return 0;
```

A acquired, b fail, init error. Loader thu module image và storage global pointer a, buffer kmalloc vẫn thuộc allocator và pointer mất. Exit không gọi. Sửa goto err_a, release a rồi return original error. Nếu trước đó register IRQ/timer hoặc callback, init fail mà không unregister còn nguy hiểm hơn vì callback trỏ vào module code đã giải phóng. Không chạy code bug trên kernel, dùng model/analysis. Add fault injection sạch để xác minh labels.

Giả thuyết nếu fail_step2 log acquire A/B, rollback nhưng không release B: cleanup label sai hoặc log instrumentation thiếu. Review source actual, use model và log after release, build đúng artifact. Nếu load fail ngay không có init marker, phân biệt loader failure vs module init failure (permission, signature, incorrect architecture, vermagic/symbol). Không thay tên module để tránh conflict registration sau failure; điều tra resource unwind. T11 sẽ có cdev/class/device/region, failure từng bước. Root cause giải thích theo state, không sửa triệu chứng bằng retry.

## 21 · Debug scenario: sleeping in atomic context và unknown symbol

Init chạy bình thường, sau này copy kmalloc(GFP_KERNEL) vào hard IRQ path. Allocator có quyền sleep, có thể warning/deadlock khi pressure. Không chỉ đổi GFP_ATOMIC rồi bỏ failure. Xem context và locks, preallocate hoặc defer work, chọn bounded buffer và drop policy. Chạy lab host model không chứng minh IRQ semantics; đọc kernel docs, source caller, sau có guest/board phù hợp mới test. Không stress host kernel.

Unknown symbol: kernel export thiếu, module provider chưa load, config khác, GPL-only restriction, namespace/CRC mismatch. Read dmesg actual, inspect modinfo depends/vermagic, Module.symvers, undefined refs và export sites. Dùng modprobe đúng module tree nếu cần dependency; không force. Nếu compile thiếu linux/module.h, check KDIR/headers. MODPOST undefined khác runtime loader unknown symbol; cả hai xảy ra trước init pathway. Khi error message không đủ, giữ artifact hash, source commit, compiler version và kernel log liên quan. Không dùng API từ blog kernel cũ mà không tra tag.

## 22 · Đọc source Linux 6.12 và quan hệ với phần cứng

include/linux/module.h: module macros, metadata và ref APIs; include/linux/init.h: annotations; kernel/module/main.c tìm load_module, do_init_module, delete_module path và states. Tên helper, ordering phụ thuộc version; đừng thuộc số dòng. Xem branch init returns negative và normal exit, đâu loader cleanup, đâu resource module chịu. Kbuild docs về obj-m/M/Module.symvers; include/linux/slab.h về kmalloc/kzalloc/kfree, core-api/mm-api context. Printk basics cho level và ring. Đọc docs contract trước đọc implementation để biết câu hỏi.

Board thật module init có thể register driver, mỗi instance probe theo DT/bus/resources. Module live không nghĩa mọi probe success, probe fail có cleanup riêng. Remove một device không nhất thiết unload module. Driver cần clock, regulator, pinctrl, MMIO, IRQ, DMA, user interface. Resource graph lớn hơn RAM model; teardown dừng hardware/async/callback trước free. T11 thêm dev_t/cdev/class/device, uaccess/file_operations, private_data, .owner; T21–22 DT/platform; T37 IRQ. Không ghi MMIO chưa có datasheet/address ownership. Thử RAM module giảm variables để debug, không coi QEMU module success là hardware proof.

## 23 · Engineering Mindset – Tư duy kỹ sư

AI có thể nói "kernel tự gọi exit khi init fail, GFP_ATOMIC luôn tốt hơn, kfree(NULL) safe nên goto exit, force unload để test." Phản biện bằng loader path, context, ownership table và safety. Dự đoán exact acquire/release logs mỗi branch. Thử đảo thứ tự model host để assert fail, không cố leak/crash kernel. Yêu cầu AI nêu assumptions về KDIR/ARCH/CONFIG_MODULES, caller context, locks, refs và teardown. Hỏi tối thiểu hai giả thuyết và test phân biệt; kiểm source chính thức, compile, test độc lập. Không upload binary/log private công ty.

Senior engineer muốn biết nếu add IRQ hoặc workqueue thì fail sau registration phải undo đâu, nếu device remove nhưng fd vẫn open làm sao giữ lifetime, khi module unload thì callback nào in-flight. Chưa học chi tiết tất cả nhưng cần nhận ra invariant. Không chỉ dịch code AI sang Linux API. Review ownership từng dòng, đặt label, test both success/failure, giữ actual evidence và giới hạn. Ghi rõ các thử nghiệm đã làm trên host/guest, không tự ghi PASS hardware. Đưa thiết kế cho người khác review bằng bảng state, không bằng "trông hợp lý".

## 24 · Kế hoạch sáu buổi và chuẩn trước T11

Buổi 1 built-in/module, context/libc và source init/exit. Buổi 2 alloc/GFP, ownership và reverse unwind; bảng branch. Buổi 3 make check model, mutate copy theo challenge, đọc Kbuild và metadata. Buổi 4 cross-build .ko đúng KDIR, inspect và transfer overlay. Buổi 5 guest hai failure paths, 10 normal cycles, log before/after. Buổi 6 viết minimal module từ folder trắng, interview, quiz, challenge. Nếu guest chưa sẵn, host model PASS chỉ host; runtime pending. Lưu actual artifact manifest, log trong notebook. Tóm tắt: tự viết init/exit, choose allocation context, cleanup đúng resource và error code, biết module refs/object lifetime và loader failures. T11 Character Device Driver đã có, bây giờ prerequisites T07–10 hoàn chỉnh về lý thuyết; sử dụng guest/KDIR khi thực hành. Không sao chép code từng dòng mà không giải thích được state.

## 25 · Bài mở rộng: thêm resource C mà không phá invariant

Giả sử sau B có C là công việc asynchronous đã được khởi tạo và đăng ký. Đầu tiên phân biệt init_work (thiết lập structure) với schedule_work (publish hoạt động). Nếu acquire C fail trước schedule, chỉ cần release B/A tùy API C. Nếu work được schedule rồi mà bước D fail, không được kfree B/A trong lúc worker có thể dùng; unpublish/stop schedule mới, cancel_work_sync phù hợp context, sau đó release B/A. Nếu worker có thể requeue, phải thiết kế flag/lock để ngăn requeue trước cancel; nếu giữ lock worker cần sẽ deadlock. T10 không schedule work thật, chỉ vẽ model để thấy reverse-order không đủ nếu lifetime concurrent.

Bài giấy: vẽ A/B/C flags và active_callbacks count hoặc trạng thái pending/running. Viết precondition của release B là callback C đã quiesced và không thể tạo mới. Nếu fail ngay sau A -> release A; sau B -> B/A; sau C -> stop C/drain rồi B/A. Trong normal exit cũng cùng teardown dependency, nhưng entry state live. Nếu reference đến B được pass sang subsystem, cần contract ref/put và release cuối, không chỉ assert bool. Đó là bước tiến từ quản bộ nhớ C đơn luồng T02/T05 đến quản object/driver T11–16.

Liên hệ hardware: nếu C là IRQ registration thay vì workqueue, disable source và synchronize IRQ theo API, không free context handler trước khi driver không còn dùng. Nếu C là DMA, hardware engine phải dừng và completion được xác nhận theo subsystem. Không áp dụng một thứ tự chung cho mọi device, hãy đọc contract của từng API và thiết kế deterministic test trong guest. Chưa thực hiện IRQ/DMA ở lab này, kết quả host model chỉ kiểm A/B. Nếu code AI thêm C, reviewer hỏi ngay callback có thể chạy vào thời điểm nào, ai own state, lỗi ở mỗi bước và điều gì chứng minh không còn use-after-free.
