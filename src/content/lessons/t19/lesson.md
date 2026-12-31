## 1. sysfs: giao diện giữa kernel object và userspace

Khi viết một driver, không phải mọi cấu hình đều cần thêm ioctl. Ví dụ driver có threshold một số nguyên từ 0 đến 100, cần app hoặc operator đọc biết giá trị hiện tại, thay đổi và kiểm tra. sysfs phù hợp với attribute ngắn, có nghĩa ổn định. Nhưng sysfs không phải filesystem lưu file text bình thường: read/write đi qua callback kernel, validation và contract là trách nhiệm driver. Bài này xây module threshold.ko tạo attribute /sys/kernel/elm_threshold/threshold, giải thích kobject, kernfs, show/store, sysfs_emit, locking, permissions, error handling, teardown. Ta dùng parser C thuần chung giữa host và module, client syscall kiểm binary invalid input và state không đổi.

### Đầu ra

Bạn chọn đúng sysfs so với character device, ioctl, debugfs và configfs; thiết kế text ABI với unit, range, syntax, permissions và lỗi; đọc/viết attribute bằng callback an toàn; chứng minh invalid write không làm đổi state; hiểu lifetime kobject khác fd và device; chạy tối thiểu 13 parser cases, kiểm concurrent access và unload trong VM nếu có.

## 2. Kiến thức tiên quyết

T11 về char device, T12 usercopy, T13 ioctl, T15 lifetime và T18 GPIO v2. Linux kernel 6.12 docs filesystems/sysfs, kobject, driver model, ABI documentation là nguồn chuẩn. T17 đã nói GPIO sysfs legacy deprecated: điều đó không đồng nghĩa mọi sysfs attribute của kernel đều deprecated. Lab viết module RAM riêng trong /sys/kernel, không thay attribute hiện có. Tài liệu bài độc lập không dùng video timestamp chưa xác minh. Dùng host C compiler và guest kernel đúng build tree; không insmod hoặc ghi sysfs production từ terminal web.

## 3. Mental model: file không chứa sẵn dữ liệu

Đọc /sys không giống đọc record trong một file ext4. sysfs biểu diễn object hierarchy và attributes của kernel; nền tảng kernfs quản lý nodes và access. VFS path lookup tìm node, khi đọc attribute thông thường gọi show để sinh nội dung từ state thật; write gọi store để parse text và có thể thay state hoặc trigger action nếu ABI thiết kế như vậy. Nội dung show không phải file bytes đã lưu trên disk. Một lần open/read có thể được kernfs buffer; không suy rằng mọi read nhỏ gọi show một lần. Theo docs, show được gọi để tạo buffer; các partial reads phục vụ từ buffer, userspace seek về đầu/reopen để đọc mới theo semantics.

```flow
User process | open/read/write pathname trong /sys
VFS / kernfs | Path lookup, permissions, active operation handling
sysfs attribute | Metadata tên, mode, ops và owner kobject
show/store | Tạo snapshot text hoặc parse input và commit
Driver state | Biến, mutex, hoặc hardware operation phù hợp
User return | Số byte hoặc errno; không phải disk file
```

## 4. Kobject, kset và device model

kobject là cơ sở cho object lifetime và hierarchy trong kernel. Nhiều struct cấp cao hơn (device, driver...) nhúng kobject. Nó có name, parent, type, reference management; kobject hierarchy có thể biểu diễn ở sysfs. kset giúp nhóm kobjects và liên quan uevent. Khi làm driver platform thật, không tự tạo một root kobject nếu object đã là struct device: dùng device attributes/groups gắn với device lifecycle. Lab standalone không có device hardware, nên tạo dynamic kobject bằng kobject_create_and_add("elm_threshold", kernel_kobj), biểu diễn group thuộc /sys/kernel. Sau đó sysfs_create_group gắn attribute; nếu fail, put kobject. Không cấp phát static struct kobject rồi tự kfree tùy ý; type và release cần đúng quy tắc kobject lifetime.

### Phân biệt types callback

struct attribute chứa name, mode và metadata; struct kobj_attribute chứa attribute cùng show/store cho kobject. Device attribute dùng struct device_attribute, callback nhận struct device; driver attribute và bus attribute có signature riêng. Macro __ATTR tạo kobj_attribute trong lab. DEVICE_ATTR_RW hữu ích cho device attribute, nhưng không cast tùy tiện signature từ struct device sang kobject. Đọc API tương ứng subsystem. Cùng là sysfs nhưng object ownership khác nhau.

## 5. sysfs hierarchy và đường dẫn

| Path (ví dụ) | Ý nghĩa |
|---|---|
| /sys/devices | Device hierarchy thực trong kernel |
| /sys/bus | Bus, device và driver liên kết |
| /sys/class | View theo class |
| /sys/module | Module metadata và parameters |
| /sys/kernel/elm_threshold | Object riêng của lab |

Nhiều paths là symlinks tới cùng objects; không ghi app dựa vào cấu trúc symlink tùy tiện. Stable userspace ABI phải được tài liệu hóa. Không đưa topology paths từ một board làm mặc định cho board khác. Với device attributes, app xác định đúng device identity trước khi mở. Lab path cố định vì object duy nhất được module tạo. Nếu module khác trùng name hoặc tạo group fail, init trả lỗi và unwind, không overwrite node khác.

## 6. Thiết kế ABI: một giá trị, unit rõ ràng

Guideline sysfs ưu tiên ASCII text và một value per file (array homogeneous cũng có thể phù hợp). Attribute threshold ở lab là percent-like integer 0..100, không phải hardware temperature hay volts. Hợp đồng: mặc định 50; show decimal canonical và newline; store chấp nhận 1..3 chữ số ASCII, newline cuối tùy chọn, leading zeros được phép, không whitespace khác, dấu +/-, embedded NUL, nhiều dòng; giá trị ngoài 0..100 với syntax hợp lệ trả ERANGE; invalid syntax trả EINVAL. Store đúng trả count bằng số bytes người gọi ghi, kể cả newline. Không dùng error 0 cho failed store. Empty write syscall có thể được syscall layer xử lý mà không gọi callback; parser từ chối empty nhưng không assert runtime 0-byte write trả EINVAL.

| Input bytes | Syntax | Result |
|---|---|---|
| 0 | hợp lệ | threshold=0 |
| 100 + newline | hợp lệ | threshold=100 |
| 07 | hợp lệ | threshold=7 |
| 101 | số đúng cú pháp, vượt range | ERANGE |
| -1 | dấu không hợp lệ | EINVAL |
| 1 NUL x | ký tự ngoài ASCII digits | EINVAL |
| 1 newline 2 | nhiều dòng | EINVAL |

Nếu app đọc 07 sau store 07 thì đó là lỗi canonical output trong contract này: show phải là 7 newline. Canonical giúp app parse đơn giản, không cần lưu input lexical form.

## 7. show: PAGE_SIZE buffer và sysfs_emit

Theo sysfs docs, show receives buffer PAGE_SIZE, trả số bytes đã tạo. Dùng sysfs_emit(buf, format, ...) (hoặc sysfs_emit_at khi cần) thay vì sprintf không cận. Không hardcode PAGE_SIZE=4096; architecture/config có thể khác. Attribute lab output tối đa "100\n" 4 bytes, dễ tuân thủ contract. Không return sizeof buf vì buf là pointer. Không ghi bytes ngoài output length, không copy user pointer trực tiếp: buffer do sysfs cung cấp trong kernel memory, khác user pointer của T12 character driver. sysfs framework lo copy ra userspace. show nên snapshot state dưới lock, nhả lock rồi format local value; giảm thời gian giữ lock, nhất quán.

```c
static ssize_t demo_show(struct kobject *obj,
                         struct kobj_attribute *attr, char *buf)
{
    unsigned value;
    mutex_lock(&lock);
    value = threshold;
    mutex_unlock(&lock);
    return sysfs_emit(buf, "%u\n", value);
}
```

Ví dụ minh họa dùng biến lab. Không tự append NUL vào output count; format helper xử lý terminating NUL trong buffer, count là bytes nội dung. Khi app dùng cat, newline giúp prompt không dính vào số.

## 8. store: dữ liệu từ user đã copy nhưng vẫn untrusted

store nhận const char *buf và size_t count. Sysfs đảm bảo buffer được NUL terminate theo docs, nhưng text ABI không phải C string tùy ý. Nếu user ghi embedded NUL rồi thêm suffix, strlen chỉ thấy prefix và vô tình accept. Dùng count để kiểm từng byte. Parser lab chấp nhận optional newline cuối bằng cách giảm n một lần; nếu còn ký tự newline trong giữa hoặc thêm newline thứ hai, vòng digit check fail. Không trim arbitrary whitespace nếu contract không cho phép. Check length trước parse ngăn overflow: 3 chữ số tối đa 999, rồi range check 100. Value candidate local chỉ được ghi ra pointer out sau khi mọi validation thành công.

```formula
Tích lũy từng chữ số :: v_new = 10 × v + digit :: digit là giá trị 0–9. Bắt đầu v = 0 và kiểm syntax từng byte.
Miền tối đa ba chữ số :: 999 = 9 × 100 + 9 × 10 + 9 :: Không overflow kiểu unsigned int ở fixture; vẫn phải từ chối giá trị > 100 theo ABI.
```

```flow
write(buffer,count) | Bytes đã copy vào sysfs kernel buffer
Syntax check | Optional one newline; length 1..3; digits ASCII
Range check | <=100, nếu không ERANGE
Candidate | Local variable, không đụng current state nếu fail
Commit | Mutex lock, gán threshold, unlock
Return | count hoặc negative errno
```

## 9. Vì sao không dùng atoi, sscanf tùy tiện?

atoi không có error reporting rõ và chấp nhận prefix; "12garbage" có thể thành 12. sscanf với format %u có thể parse prefix, whitespace hoặc sign theo rule không trùng ABI; phải kiểm toàn input. Kernel có kstrtouint/kstrtoint cho nhiều sysfs attributes thông thường, phù hợp khi syntax của chúng đúng contract; user-supplied buffer được NUL terminate, nhưng nếu muốn reject embedded NUL và mọi suffix phải xử lý theo count. Bài này dùng parser nhỏ explicit vì grammar rất hẹp. Bài khác có numeric range rộng nên dùng helper kernel phù hợp, kiểm overflow thay vì tự viết parser tùy ý. Không mắc lỗi signed/unsigned khi so n; size_t count không âm, chỉ decrement nếu n != 0.

### Tính tay parser

Input "100\n" n=4; last newline → n=3; loop v=1, 10, 100; <=100, out=100. Input "101" n=3; v=1,10,101; range fail, out giữ giá trị sentinel. Input "1\0x" có n=3 theo syscall; byte đầu 1, byte thứ hai 0 không nằm trong '0'..'9', fail trước out. Input "001" có n=3, v=0,0,1; chấp nhận, canonical show "1\n". Input "0000" n=4 reject syntax dù numeric value 0; grammar có giới hạn length. Điều làm nên ABI là explicit choice, không phải toàn bộ text parse theo trực giác.

## 10. Atomicity và mutex

show và store có thể chạy từ nhiều process. Một store parse candidate ngoài lock, chỉ giữ lock lúc commit. Với scalar unsigned, CPU có thể store atomic theo architecture/alignment nhưng không dùng điều đó thay cho protocol nếu state có nhiều fields, constraints, hardware operation hoặc future extension. Mutex cho snapshot rõ và tránh data race ở C/kernel memory model. Hai stores A/B đồng thời đều hợp lệ: mỗi commit giữ lock, kết quả cuối là whichever commits last. Không cam kết thứ tự theo thời điểm shell command bắt đầu. Nếu yêu cầu read-modify-write atomic kiểu compare-and-swap, text scalar không đủ; ioctl generation T13 là ví dụ hợp đồng mạnh hơn.

### Interleaving

Writer A parse 20, B parse 80; A lock commit20, reader R lock đọc20, B lock commit80, reader R format local20 sau B. R trả 20 hợp lệ: snapshot linearized lúc đọc dưới lock. Không cần giữ lock qua toàn syscall hoặc format. Nếu show đọc direct threshold hai lần để tạo multi-field text, hai fields có thể lấy từ hai thời điểm khác nhau. Lấy toàn state liên quan dưới lock rồi format. Với hardware read có thể sleep hoặc fail, contract cần trả negative errno hợp lý; không trả 0 giả vờ EOF khi hardware lỗi.

## 11. Permissions và security: mode không phải validation

0644 nghĩa owner read/write, group/other read; object thường root-owned trong /sys/kernel. Mode được VFS kiểm trước callback, nhưng root có thể ghi dữ liệu sai, nên vẫn validate. Không cấp 0666 để tiện demo. App production dùng policy least privilege, service hoặc admin interface phù hợp. Secret/config nhạy cảm không nên lộ qua world-readable attribute. sysfs có conventions về allowable modes; đọc docs và subsystem rules trước khi chọn. Những lệnh sudo tee dưới đây dùng guest lab, không thay quyền hệ thống.

### Shell redirection

sudo echo 42 > /sys/... không nhất thiết thành công vì shell của user mở file trước khi sudo chạy echo. printf '42\n' | sudo tee path dùng tee process có quyền trong guest. Nhưng luôn kiểm status của tee và readback; printf thêm newline đúng grammar. Không dùng echo -e để ghi binary thay vì C client vì shell behavior khác nhau. Không chmod node để vượt permission. Khi permission test, thử user thường và phân biệt EACCES open với EINVAL store sau khi open thành công.

## 12. Kobject lifetime và sysfs removal

Trong init, create kobject → create group → thành công. Nếu create_group fail, kobject_put để drop reference; không giữ dangling node. Exit remove group rồi kobject_put. Sysfs/kernfs active protection đồng bộ việc gỡ attributes với active callbacks theo API; không tự free data mà callback còn dùng. Trong lab state static trong module, không có worker/IRQ/async reference, exit chỉ gỡ group và put. Với dynamic per-device state, phải bảo đảm mọi callback đã dừng trước free, kết hợp device lifetime và teardown theo T15. Không gọi remove attribute tùy tiện từ chính show/store vì có thể tạo self-deadlock nếu API không hỗ trợ; dùng helper phù hợp khi cần self removal, đọc docs.

```flow
module_init | Create kobject; initial threshold=50
sysfs_create_group | Publish name/mode/callbacks
User operations | Active show/store, sync state
module_exit | Remove group; stop future operations and drain active ones
kobject_put | Drop ownership and release dynamic kobject
No node | New pathname lookup fails; old fd no longer guarantees callback
```

Đừng khẳng định fd sysfs giữ module theo cách .owner fops của T15. Kernfs có lifecycle riêng, node reference không tự kéo dài driver private state vô hạn. Thiết kế không gọi callback sau teardown. Nếu giữ fd qua unload, chỉ định contract cho own driver nếu cần, không hứa một errno cố định khi VFS/kernfs version khác nhau. Test chính kiểm node mất và không có diagnostic; không force unload.

## 13. sysfs, ioctl, chardev, debugfs, configfs

| Interface | Phù hợp | Không nên dùng |
|---|---|---|
| sysfs | Attribute text ngắn, stable ABI, config/state | Binary stream, large logs, transactions phức tạp |
| ioctl | Structured operation, fixed ABI, versioned contract | Thứ có thể đơn giản thành một scalar |
| chardev read/write | Record, stream, poll, event queue | Mọi config đều nhét vào text protocol |
| debugfs | Debug/testing diagnostics, không hứa stable ABI | Interface sản phẩm bắt buộc cho app |
| configfs | Userspace tạo/cấu hình kernel objects theo subsystem | Generic read/write attribute thay sysfs |

T17 gpio-sim dùng configfs để tạo fixture rồi synthetic sysfs attribute để kích thích pull, còn GPIO chardev dùng request fd. Ba interface cùng tồn tại vì semantics khác. GPIO sysfs export là legacy specific ABI bị deprecated; sysfs threshold custom không bị cấm. Nếu thiết bị thuộc chuẩn subsystem (hwmon có units/conventions, IIO có attributes/buffer, LEDs có brightness), dùng subsystem thay vì tùy tiện phát minh ABI riêng. Đọc Documentation/ABI và binding.

## 14. Hardware relationship: threshold có phải register không?

Trong lab threshold chỉ là RAM state; chưa liên kết hardware. Với ADC comparator threshold, có thể cần chuyển đơn vị mV sang code based on reference voltage/resolution, giới hạn register width, quantization. Không giả định write 50 nghĩa ghi MMIO 50. Kiểm spec, unit, rounding, validation, hardware transaction error và readback. I2C write có thể sleep và fail; nếu hardware update lỗi, state software chỉ commit khi biết semantics đã chọn (có thể cần recovery). Một hardware transaction gồm nhiều register không nhất thiết atomic; mutex không đảm bảo điện hardware không đổi giữa operations. Define postcondition: desired vs effective setting, rollback nếu có thể, expose error khi không thể. Không dùng sysfs store ghi địa chỉ tùy ý hoặc unvalidated register values.

## 15. Shared parser: một logic cho model và module

```c
#ifndef ELM_THRESHOLD_H
#define ELM_THRESHOLD_H
#ifdef __KERNEL__
#include <linux/errno.h>
#include <linux/types.h>
#else
#include <errno.h>
#include <stddef.h>
#endif
/* Input is bytes, not necessarily a NUL-terminated string. */
static inline int parse_threshold(const char *s, size_t n, unsigned *out)
{
    unsigned v = 0;
    size_t i;
    if (n && s[n - 1] == '\n')
        --n;
    if (!n || n > 3)
        return -EINVAL;
    for (i = 0; i < n; ++i) {
        if (s[i] < '0' || s[i] > '9')
            return -EINVAL;
        v = v * 10 + (unsigned)(s[i] - '0');
    }
    if (v > 100)
        return -ERANGE;
    *out = v;
    return 0;
}
#endif
```

Code dùng include conditional kernel/userspace để lấy errno và size_t. Không dùng dynamic allocation, không đọc quá n, không thay out khi lỗi. Parser được gọi với pointer hợp lệ và n đúng; không tự check user memory vì framework cung cấp. Nếu muốn fuzz parser, giới hạn input buffer theo memory thật của test. Đây là pure unit phù hợp KUnit hoặc host test. Không gắn errno âm sang API userspace trực tiếp; C model trả -EINVAL, syscall driver VFS chuyển thành -1 và errno=EINVAL ở app.

## 16. Module đầy đủ

```c
#include <linux/init.h>
#include <linux/kernel.h>
#include <linux/kobject.h>
#include <linux/module.h>
#include <linux/mutex.h>
#include <linux/sysfs.h>
#include "threshold.h"

static struct kobject *node;
static DEFINE_MUTEX(lock);
static unsigned threshold = 50;

static ssize_t threshold_show(struct kobject *obj,
                              struct kobj_attribute *attr, char *buf)
{
    unsigned snapshot;
    mutex_lock(&lock);
    snapshot = threshold;
    mutex_unlock(&lock);
    return sysfs_emit(buf, "%u\n", snapshot);
}

static ssize_t threshold_store(struct kobject *obj,
                               struct kobj_attribute *attr,
                               const char *buf, size_t count)
{
    unsigned candidate;
    int rc = parse_threshold(buf, count, &candidate);
    if (rc)
        return rc;
    mutex_lock(&lock);
    threshold = candidate;
    mutex_unlock(&lock);
    return count;
}

static struct kobj_attribute threshold_attr =
    __ATTR(threshold, 0644, threshold_show, threshold_store);
static struct attribute *attrs[] = { &threshold_attr.attr, NULL };
static const struct attribute_group group = { .attrs = attrs };

static int __init threshold_init(void)
{
    int rc;
    node = kobject_create_and_add("elm_threshold", kernel_kobj);
    if (!node)
        return -ENOMEM;
    rc = sysfs_create_group(node, &group);
    if (rc) {
        kobject_put(node);
        node = NULL;
    }
    return rc;
}

static void __exit threshold_exit(void)
{
    sysfs_remove_group(node, &group);
    kobject_put(node);
}
module_init(threshold_init);
module_exit(threshold_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM bounded text attribute");
```

Static threshold=50 khởi tạo mỗi module load. Group attrs null-terminated; sysfs_create_group nhận pointer tới group, giữ callback metadata cần sống trong module. __ATTR(threshold,0644,...) tạo name. init trả rc, không in PASS giả. exit chỉ chạy nếu init thành công. Module description và license giúp modinfo; không ghi dmesg mỗi store gây log flood. Production có thể dùng dev_dbg/trace khi cần, không log secret. Code dùng kobject_put đúng owner, không gọi kfree node thô.

## 17. Host tests: syntax, bounds và failure preservation

```c
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "threshold.h"
int main(void)
{
    const struct { const char *s; size_t n; int rc; unsigned value; } cases[] = {
        {"0",1,0,0}, {"100\n",4,0,100}, {"07",2,0,7}, {"99",2,0,99},
        {"101",3,-ERANGE,0}, {"-1",2,-EINVAL,0}, {"+2",2,-EINVAL,0},
        {"1\0x",3,-EINVAL,0}, {"",0,-EINVAL,0}, {"1\n2",3,-EINVAL,0},
        {"1000",4,-EINVAL,0}, {" 5",2,-EINVAL,0}, {"\n",1,-EINVAL,0}
    };
    for (size_t i=0;i<sizeof cases/sizeof cases[0];++i) {
        unsigned v=42;
        assert(parse_threshold(cases[i].s,cases[i].n,&v)==cases[i].rc);
        assert(v==(cases[i].rc ? 42 : cases[i].value));
    }
    puts("PASS: 13 parser cases; invalid input preserves output");
}
```

13 cases bao gồm 0/100 boundaries, leading zero, 101, sign, NUL, empty, newline giữa, >3 digits, whitespace và newline only. out initialized 42 để test failure không mutate. Case "100\n" length4 chấp nhận vì optional newline; "1000" length4 fail trước parse. Hai lỗi khác nhau: syntax EINVAL, numeric range ERANGE. Nếu bạn đổi grammar có chủ đích, cần update ABI docs và tests, không thay expected chỉ để make check pass.

## 18. Client runtime: không nhầm zero bytes và errno

```c
#define _POSIX_C_SOURCE 200809L
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
static const char *path="/sys/kernel/elm_threshold/threshold";
static void write_case(const char *s, size_t n, int err)
{
    int fd=open(path,O_WRONLY);
    assert(fd>=0);
    ssize_t r=write(fd,s,n);
    int e=errno;
    assert(close(fd)==0);
    assert(err ? (r==-1 && e==err) : r==(ssize_t)n);
}
static void read_expect(const char *s)
{
    char b[32];
    int fd=open(path,O_RDONLY);
    assert(fd>=0);
    ssize_t n=read(fd,b,sizeof b);
    assert(n==(ssize_t)strlen(s) && !memcmp(b,s,(size_t)n));
    assert(read(fd,b,sizeof b)==0);
    assert(close(fd)==0);
}
int main(void)
{
    write_case("42\n",3,0); read_expect("42\n");
    write_case("101",3,ERANGE); read_expect("42\n");
    write_case("-1",2,EINVAL); read_expect("42\n");
    write_case("1\0x",3,EINVAL); read_expect("42\n");
    write_case("1\n2",3,EINVAL); read_expect("42\n");
    write_case("0",1,0); read_expect("0\n");
    write_case("100\n",4,0); read_expect("100\n");
    write_case("07",2,0); read_expect("7\n");
    puts("PASS: sysfs valid/invalid writes and readback");
}
```

```makefile
ifneq ($(KERNELRELEASE),)
obj-m := threshold.o
else
KDIR ?= /lib/modules/$(shell uname -r)/build
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check client module clean
model: model.c threshold.h
	$(CC) $(CFLAGS) $< -o $@
client: client.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
clean:
	rm -f model client
endif
```

Client mở fresh fd mỗi write/read, giữ errno ngay sau syscall vì close có thể thay errno. Valid write kiểm return exactly n. Read so bytes và expected length, lần hai EOF. Invalid write verify readback 42; đây là atomic failure check. Client root trong guest, không kiểm permission user thường. Không gọi write("",0) rồi require callback, vì VFS có thể return0 không invoke store. Model vẫn cover empty parser. Không test >PAGE_SIZE syscall vì framework có thể clamp trước callback; grammar được xác định theo count mà callback nhận.

## 19. Lab 1: model parser trên host

```bash
cd labs/t19
make check client
```
Dự đoán cả 13 case; viết bảng count, grammar, result expected. Sau run, sửa parser trong bản sao thành strlen, xem case NUL embedded bắt lỗi thế nào. Không dùng unsafe variant trong kernel. Thêm case "20\n\n", expected EINVAL và out unchanged. Thử "001" success canonical value 1. Giải thích vì sao check length trước phép nhân làm tránh overflow trong grammar này. Nếu test không compile, kiểm header includes và C standard; không thay assertion.

## 20. Lab 2: VM attribute thật

```bash
uname -r
make module client
sudo insmod ./threshold.ko
cat /sys/kernel/elm_threshold/threshold
printf '42\n' | sudo tee /sys/kernel/elm_threshold/threshold
cat /sys/kernel/elm_threshold/threshold
sudo ./client
cat /sys/kernel/elm_threshold/threshold
```
Expected default50, after tee42, after client7. Đây là expected, không phải đã đo. Nếu invalid write 101, tee in lỗi numerical result out of range có thể tùy locale; kiểm exit nonzero, readback giữ giá trị. Kiểm stat mode, user thường read được nếu permissions/base environment cho phép, write bị từ chối theo 0644. Không đổi chmod. Nếu kernel module build/unload fail, xem modinfo, dmesg và matching headers. Khi xong và không còn operations:
```bash
sudo rmmod threshold
test ! -e /sys/kernel/elm_threshold/threshold
```

## 21. Lab 3: concurrent writers và reader

Chạy trong guest có module load. Đặt P fixed path của lab. Hai process write valid 12 và 98 nhiều lần; reader mở fresh fd mỗi iteration, expected chỉ 12/98 sau init đã set12. Không đòi final value theo thứ tự command start. Dùng sudo authorization sẵn của lab.
```bash
P=/sys/kernel/elm_threshold/threshold
printf '12\n' | sudo tee "$P" >/dev/null
sudo sh -c 'for i in $(seq 1 100); do printf "12\n" > "$1" || exit; done' sh "$P" &
a=$!
sudo sh -c 'for i in $(seq 1 100); do printf "98\n" > "$1" || exit; done' sh "$P" &
b=$!
for i in $(seq 1 100); do
    v=$(cat "$P") || break
    case "$v" in 12|98) ;; *) printf 'unexpected: %s\n' "$v"; break;; esac
done
wait "$a"; wait "$b"
```
Đây là thủ công stress, không formal verdict nếu không capture lỗi và status; nếu thấy unexpected hay wait fail, ghi report. Dùng T16 cải tiến runner kiểm loop đủ 100 và status. Sau processes kết thúc, unload bình thường, kiểm node mất; không force remove trong lúc workers đang thao tác. Dmesg diagnostic phải review. Unit parser không chứng minh concurrent runtime.

## 22. Debugging scenario: ghi "101" lỗi nhưng readback đổi

Giả định store code cũ gán threshold trước range check. Client gọi write101, errno ERANGE, cat thấy 101. Đây là vi phạm failure atomicity. Kiểm exact syntax/errno, readback từ independent fd trước và sau, isolate không có writer khác. Root cause giả định được kiểm qua diff: parse output vào state thay vì local. Fix candidate local, validate, commit dưới lock. Regression model sentinel không đổi, runtime client giữ42. Nếu concurrent writers đang active, readback có thể đổi hợp lệ bởi writer khác; bố trí barrier hoặc single-client negative test trước khi kết luận.

## 23. Independent challenge: ABI calibration

Thiết kế một attribute calibration_offset theo unit milli-units có signed range -500..500. Không lấy code threshold rồi chỉ đổi max, vì syntax dấu âm, overflow, canonical, error và whitespace khác. Trên host viết parser hoặc chọn helper phù hợp, xác định boundary -501,-500,-1,0,500,501 và embedded NUL. Nêu liệu 0 prefix plus có được phép. Write invalid không đổi state. Nếu hai values phải đổi đồng thời, giải thích vì sao two sysfs writes không atomic; đề xuất ioctl versioned hoặc subsystem standard. Không nạp module cho challenge nếu chưa review.

## 24. Engineering Mindset – Tư duy kỹ sư

Independent: tự viết ABI description trước code; dự đoán result và readback của 7 inputs. Guided: khi sai, kiểm count khác strlen, syntax validation trước commit. AI-Assisted: yêu cầu AI generate show/store; review nếu dùng sprintf, atoi, copy_from_user vào buf sysfs, return0 cho success hoặc đổi state trước validation. Đọc docs sysfs_emit, compare parser tests, kiểm lifecycle. Nếu AI nói chmod777 để sửa permission, bác theo least privilege. Senior engineer chọn interface theo semantics, stable compatibility, code simplicity, hardware errors, concurrency và subsystem conventions.

## 25. Interview và checklist

Giải thích sysfs không phải disk storage; show/store signature và return; kobject lifetime; parse count vs NUL; group rollback; mutex snapshot; debugfs vs sysfs; GPIO sysfs deprecation. Làm quiz và flashcards. Checklist chỉ tick VM runtime khi thực sự có guest; host parser pass là evidence riêng. Ghi journal error path và recovery, đừng bịa log.

## 26. Tổng kết và bước tiếp theo

sysfs tốt khi attribute nhỏ, có interface rõ; không phải giải pháp cho mọi binary data. T19 đã đi từ kobject hierarchy đến ABI design, parser, snapshot locking, return codes và lifecycle. T20 sẽ dùng GPIO trace để xây state machine debounce; nếu cần cấu hình window qua sysfs ở driver thực tế, phải cân nhắc subsystem standard và contract dynamic config, không đơn giản thêm write raw. Tham khảo Linux sysfs docs, kobject, driver model và ABI docs. Giữ module RAM tách khỏi phần cứng.

### Phụ lục: vì sao text ABI được xem là hợp đồng lâu dài?

Khi xác định threshold unit là phần trăm 0..100, ứng dụng có thể lưu profile 42 trong file và restore sau upgrade. Nếu bản kernel mới chuyển unit sang 0..1023 nhưng giữ tên attribute, người dùng cũ không biết semantics đổi. Đó là ABI break dù size output vẫn nhỏ và mọi lệnh cat/tee vẫn thành công. Nếu phải hỗ trợ range mới, giữ old meaning, thêm attribute mới có unit rõ hoặc chọn standard subsystem. Không trả format "threshold = 42%" nếu app cũ parse decimal. Dấu newline, range, permission và error policy cũng là phần contract. Document default lúc boot, reset conditions, desired/effective và version. Một attribute writable cần nêu ai được phép đổi và thay đổi có persistent qua reboot không; module RAM reset50 khi load, không phải persistent configuration storage.

### Dữ liệu nhiều trường và vấn đề giao dịch

Giả sử sensor yêu cầu low_threshold <= high_threshold. Nếu expose hai sysfs files, app muốn chuyển (20,40) thành (60,80); ghi low trước fail vì 60>40, ghi high trước hợp lệ. Trường hợp nhiều clients concurrent làm trình tự càng khó đảm bảo. Mutex mỗi store bảo vệ từng bước nhưng không tạo transaction xuyên hai syscall. Khi phải thay cả cặp atomically, cần design một interface chứa cả state theo subsystem convention hoặc ioctl có struct, validation và versioning. Nếu dùng một text tuple, guideline một value per file và standard subsystem cần được cân nhắc; không tự phát minh syntax nhiều dòng khó parse. Nếu chỉ có một writer known và update order documented, có thể giữ hai attributes nhưng disclose intermediate state. Đây là trade-off giữa simplicity và atomic update requirement.

### VFS: partial read, offset và readback thực tế

Nếu show tạo "100\n", userspace read(fd,b,1) b nhận '1', sau đó read 3 bytes nhận '0','0','\n' theo buffer semantics, rồi read tiếp trả 0. Nếu giữa các reads writer đổi value thành 5, không giả định partial read thứ hai lấy "5\n" vì sysfs buffer có snapshot; đọc fresh bằng reopen hoặc seek 0 theo docs. Cat mở file mới mỗi invocation, do đó đọc một snapshot mới. Một lỗi app giữ fd và gọi read liên tiếp mong nhận giá trị cập nhật, nhưng gặp EOF sau first pass. Không sửa show để trả data vô hạn; cách đúng là chọn semantics readback, file offset, hoặc event subsystem/notification nếu cần asynchronous notification. Sysfs notify có thể hỗ trợ poll trên attributes theo thiết kế, nhưng không tạo reliable edge event log. Đừng biến threshold attribute thành GPIO event stream.

### Phân tích các failure stages

| Symptom | Stage có thể fail | Evidence nên lấy |
|---|---|---|
| No such file | Module chưa load hoặc group fail | ls path, module status, init rc |
| Permission denied | VFS open | stat mode, identity của writer |
| Invalid argument | Store syntax | exact bytes và count |
| Numerical result out of range | Store range | parsed candidate, ABI limits |
| write success, value khác | Concurrent writer hoặc bug | Single-writer reproduction, mutex timeline |
| read 0 sau read trước | File position / EOF | Reopen, expected content |

Không nên viết tool tự động retry vô hạn mọi lỗi: EINVAL thường là input bug; EACCES phải giải quyết quyền đúng policy; ENOENT có thể là device lifecycle; transient hardware failure có thể có retry contract riêng. Runner cần lần lượt validate known path, mở fd, write, check return bytes, close, reopen, read exact canonical, rồi log expected/actual. Nếu write đã thành công nhưng close hoặc readback fail, không tự khẳng định commit không xảy ra; quan sát state từ fresh operation khi có thể. Một operation cần có status theo từng stage, không chỉ message "failed". Đây là cách tránh phân tích sai tầng.

### Bài tập trace unit và lock

Đặt threshold=50. Tại thời điểm A bắt đầu parse "101", B parse "10", C là reader. Nếu B commit10 trước C snapshot, C thấy 10; nếu C snapshot trước B thì 50. A trả ERANGE và không tạo snapshot mới; không có đường hợp lệ nào làm C thấy101. Nếu debug log hiển thị A started trước B thì không suy final value theo thứ tự log. Mỗi state mutation linearizes dưới lock. Hãy vẽ timeline khác với C format sau B, giải thích vì sao C vẫn có thể in 50. Thử xây unit test cho pure parse và integration test controlled concurrent riêng; một test không thể cover cả memory model và VFS. Khi thêm hardware transaction, xác định lock context có thể sleep, hardware rollback possible, sự khác biệt giữa cached value và measured readback. Ghi rõ assumptions thay vì coi một mutex đủ giải quyết mọi race.
