## 1. Từ truyền dữ liệu đến điều khiển thiết bị

Một chương trình đọc record từ /dev/labrec ở T12 có được byte, nhưng nếu muốn biết capacity, bản ghi hiện tại đã được thay bao nhiêu lần, hay xóa record an toàn thì phải làm sao? Không nên tự đặt một byte đặc biệt trong payload: record có thể chứa mọi giá trị từ 0 đến 255. Cũng không nên tạo một syscall mới chỉ để giải quyết một thiết bị. Linux có nhiều cơ chế trao đổi control information, và ioctl là một cơ chế quen thuộc cho thao tác đặc thù trên file descriptor.

Chương này xây dựng /dev/labctrl như biến thể riêng của T12: data path giữ snapshot-at-open và write replacement; control path có GET_STATS và CLEAR. Mỗi lần thay record thành công tăng generation. CLEAR chỉ thành công nếu generation của yêu cầu còn khớp. Như vậy ta thực sự cần một invariant xuyên qua nhiều syscall, không chỉ thêm một hàm nhận lệnh. Mục đích chính là hiểu cách một struct C trở thành cam kết giữa kernel và ứng dụng, cách validate dữ liệu không tin cậy, và trách nhiệm tương thích lâu dài.

## 2. Mục tiêu, kiến thức đầu vào và phạm vi

Sau bài này, bạn giải thích được sự khác nhau giữa API và ABI, hướng _IOR/_IOW, size encoded trong request, struct padding, alignment, compat, pointer conversion và error return. Tự viết header chung cho app/kernel, kiểm layout bằng compile-time assertions, phân tích race của một ioctl đọc trạng thái rồi xóa, và chọn cơ chế giao tiếp hợp lý thay vì dùng ioctl vì dễ viết.

### Điều kiện

Hoàn thành T12 (uaccess, snapshot, mutex, errno) và T02 (C types, ownership, lifetime). Ôn T08 về ABI, ELF và kiến trúc 32/64-bit. Bài đối chiếu kernel 6.12, chạy layout host bằng C11; chỉ build/load module trên guest Linux riêng có headers đúng. Không gắn bất cứ thiết bị thật hay thử ioctl chưa rõ nguồn gốc vào node ngoài bài. Những lệnh của bài dành riêng /dev/labctrl sau khi xác minh. Video là bổ trợ: lý thuyết và thí nghiệm ở đây nguyên gốc, không suy đoán nội dung từ khoảng trống phụ đề.

## 3. Data path và control path

Data path là đường tải dữ liệu chính, ví dụ đọc mẫu ADC, frame UART hay record trong RAM. Control path cấu hình hoặc hỏi trạng thái, ví dụ chọn chế độ, đọc capability, thiết lập tốc độ qua API đã định nghĩa. Một giao diện tốt phải nói rõ cái nào là thao tác destructive, cái nào chỉ quan sát, và quyền nào cần thiết. Một lệnh GET_STATS không nên bí mật đổi position; một lệnh CLEAR không nên nhìn nhầm một record cũ rồi xóa record mới.

```flow
Application | fd trỏ file description; chuẩn bị request theo UAPI header.
read/write | Data path truyền byte của snapshot hoặc thay last record.
ioctl | Control path gửi command number và argument phù hợp.
Kernel ABI boundary | Exact command dispatch, permission, uaccess và validation.
State machine | Lock chung bảo vệ length, bytes và generation.
Response | Output struct hoặc errno; app quyết định retry theo hợp đồng.
```

Hình dung sensor: data là dãy mẫu; control là requested sample rate hay cờ trigger. Đôi khi subsystem đã có giao diện chuẩn và không cần custom ioctl. Trước khi tự thiết kế, tìm tài liệu subsystem và user tools. ioctl mang semantics do driver định nghĩa, không tự có authentication, copy struct hay kiểm quyền.

## 4. API, ABI và UAPI: ba tầng cam kết

API là tên kiểu dữ liệu, hàm, macro và semantics mà người viết source sử dụng. ABI là cách code đã compile giao tiếp: syscall number, thanh ghi hoặc calling convention, representation của scalar, layout struct, request integer và return value. UAPI (userspace API) là giao diện kernel công bố cho user space, thường có header trong include/uapi. Một ứng dụng đã compile với header năm trước không tự nhận struct mới khi nâng kernel.

Ví dụ header ban đầu khai báo struct gồm int len; long time;. App 32-bit dùng long 4 byte, app 64-bit LP64 thường dùng 8 byte; padding giữa len và time tùy alignment. Nếu command dùng _IOR và struct này thì size encoded có thể khác; kernel mới không nhận đúng command. Ngay cả khi compiler không báo lỗi, binary cũ vẫn gửi số cũ và vùng nhớ cũ. Đây là break ABI. Internal struct driver có thể đổi theo refactoring vì app không được đọc trực tiếp. Đừng export internal struct chỉ vì cho nhanh, đặc biệt nếu chứa pointer, spinlock, list_head, kref hoặc bitfield.

## 5. Hành trình của syscall ioctl

Ở phía chương trình, prototype thường được thấy là int ioctl(int fd, unsigned long request, ...); tùy libc khai báo request khác nhau. Argument thứ ba phụ thuộc command; thường truyền pointer tới struct cho I/O, đôi khi scalar hoặc không có argument có ý nghĩa. Không suy từ macro hướng rằng kernel sẽ tự copy. Cơ chế dispatch trong fs/ioctl.c kiểm file và các ioctl chung trước khi đi vào đường callback phù hợp. Với custom char device thường đến file_operations.unlocked_ioctl, nhận struct file *, unsigned int cmd và unsigned long arg.

Tên unlocked_ioctl không nghĩa là không cần lock; lịch sử liên quan việc bỏ Big Kernel Lock, driver phải tự xác định concurrency policy. Callback có thể chạy song song trên hai description và cùng description. Không gọi ioctl từ interrupt handler như user API; code ở process context có thể ngủ nếu không vào vùng atomic. VFS chỉ xử lý một phần kiểm tra chung, quyền truy cập cụ thể của command do driver quyết định. .compat_ioctl có vai trò riêng khi process compat 32-bit chạy trên kernel 64-bit hỗ trợ tương thích.

## 6. Giải mã ioctl number

Các macro thường dùng:
```c
#define EXAMPLE_NOP _IO('R', 99)
#define EXAMPLE_GET _IOR('R', 0, struct rec_stats)
#define EXAMPLE_SET _IOW('R', 1, struct rec_clear)
```

_IO dùng cho lệnh không có data buffer; _IOR là user đọc từ kernel; _IOW user ghi vào kernel; _IOWR cả hai hướng. Hướng đặt theo góc nhìn user space, không phải hướng vật lý CPU với bus. Macro nhận type (kiểu magic), nr (số lệnh trong nhóm), và kiểu đối tượng, không đưa sizeof(struct) vào đối số kiểu bởi macro đã dùng sizeof. Nếu sai cách, request có thể encode kích cỡ sizeof(size_t) thay vì struct thực.

Các trường xem bằng _IOC_TYPE, _IOC_NR, _IOC_SIZE, _IOC_DIR. Số bit và cách mã hóa có thể khác architecture; không hand-code hex từ x86 vào chương trình đa kiến trúc. Magic 'R' ở lab chỉ là minh họa cục bộ, không tự tuyên bố đã đăng ký không gian ioctl chính thức. Với driver upstream, kiểm tài liệu ioctl-number và subsystem để tránh trùng. Kích thước encoded có giới hạn tùy architecture; không gửi buffer MB bằng struct inline tùy tiện. Kích thước trong command chỉ là thông tin, không đảm bảo pointer thật hay user cấp đủ memory.

## 7. Hướng copy và validation chính xác

| Command | Buffer ứng dụng | Kernel thao tác | Thành công |
|---|---|---|---|
| GET_STATS | vùng có thể ghi, struct rec_stats | tạo snapshot metadata, copy_to_user | 0 |
| CLEAR | vùng đọc được, struct rec_clear | copy_from_user, kiểm version/reserved và generation | 0 |
| Unknown | không cần truy cập | từ chối theo exact cmd | ENOTTY |

Ai tạo payload? GET_STATS phải khởi tạo toàn bộ output gồm reserved trước khi copy. Nếu kernel chỉ gán vài field vào biến stack, byte padding hoặc field còn lại có thể chứa thông tin từ stack trước đó. Đây là nguy cơ disclosure. Dùng memset toàn struct rồi gán rõ field. Không trả trực tiếp địa chỉ biến kernel cho user.

CLEAR sao chép cả request vào object local, chỉ tiếp tục nếu residual bằng 0; không vừa đọc field version từ user pointer vừa đọc generation ở một lần khác vì có thể xảy ra TOCTOU với thread khác thay memory. Local copy không bảo đảm app tạo một struct atomic khi chính app viết đồng thời, nhưng đảm bảo validation và sử dụng cùng một ảnh kernel đã nhận. Giá trị hợp lệ về representation vẫn chưa chắc hợp lệ về logic; kiểm version, reserved, permission rồi state.

## 8. Tại sao fixed-width chưa đủ nếu không xét padding?

Trong C, compiler đặt member theo yêu cầu alignment. Ví dụ struct bad { __u32 a; __u64 b; __u32 c; }; có thể cần b ở offset8 trên x86-64, c offset16, total24. Trên i386 b có thể align4, offset4, c offset12, total16. __u64 đúng 8 byte ở cả hai, nhưng offsets không giống nhau. Đừng thêm __attribute__((packed)) như phản xạ: packed có thể buộc load unaligned, tăng chi phí hoặc rủi ro trên architecture khác, và chưa giải quyết endian hay semantics.

### Bố cục của lab

```flow
Byte 0–7 | generation (__u64), đặt đầu để giữ alignment tự nhiên.
Byte 8–11 | version (__u32): phiên bản ABI.
Byte 12–15 | len (__u32): số byte valid.
Byte 16–19 | capacity (__u32): giới hạn 64 byte.
Byte 20–23 | reserved (__u32): output luôn zero.
```

Tổng 24 byte, không có khoảng trống không đặt tên theo các ABI được thiết kế ở đây. Hãy kiểm sizeof và offsetof trên toolchain thực tế thay vì chỉ tin sơ đồ.


Ta đặt __u64 generation ở đầu, theo sau bốn __u32; cả 24 byte đều có tên. rec_clear gồm 8+4+4 = 16. Offset các trường giống trên những ABI Linux phổ biến như x86-64/i386 và ARM EABI, nhưng vẫn phải kiểm bằng toolchain tương ứng; chưa chạy 32-bit thì không khẳng định đã test compat. __u32/ __u64 lấy từ linux/types.h được dùng chung user/kernel. Không dùng size_t, long, enum có size phụ thuộc compiler hoặc pointer C trong layout. Các framework UAPI đôi khi dùng __aligned_u64 để giữ alignment cụ thể; đọc tài liệu subsystem.

```formula
Kích thước rec_stats :: 8 + 4 × 4 = 24 :: Một __u64 và bốn __u32, đơn vị byte; đo layout thực tế bằng toolchain.
Kích thước rec_clear :: 8 + 4 + 4 = 16 :: Một __u64 và hai __u32, đơn vị byte.
```

## 9. Endianness, signedness và khoảng giá trị

Struct UAPI của ioctl thông thường là native endian giữa userspace và kernel của cùng máy. Đây không phải network packet hay format lưu trên flash trao đổi giữa thiết bị. Nếu chuyển metadata qua mạng, phải serialize từng field theo wire spec (little/big endian rõ). Dù cùng size, 8 byte native endian trên máy little-endian đọc khác với máy big-endian khi mở file raw. Không memcpy toàn struct ra file rồi coi đó là format portable.

generation là __u64, counter unsigned tăng modulo 2^64. Nó không phải timestamp, không phải monotonic vĩnh viễn sau module reload; chỉ để so sánh equality tại thời điểm kiểm dưới lock. Trong một lifetime, wrap sau 2^64 update có thể tạo ABA, một giới hạn lý thuyết rõ ràng. Không dùng generation làm secret token hoặc quyền truy cập. len và capacity là unsigned, đơn vị byte; len <= 64. Version định nghĩa layout và semantics; reserved phải zero khi input, output luôn zero. Ghi rõ đơn vị giúp tránh lỗi giữa số byte và số record trong client.

```formula
Counter 64 bit :: next = (generation + 1) mod pow(2;64) :: Chỉ so equality theo hợp đồng dưới lock; không coi là timestamp.
```

## 10. Phiên bản hóa mà không phá binary cũ

Một struct có version field không tự cứu ABI nếu bạn thay sizeof: command number _IOW đổi, driver cũ/new không nhận lệnh tương ứng. Nếu tương lai muốn thêm cấu trúc, tạo command number mới (ví dụ GET_STATS_V2 với nr khác), giữ handler V1 và semantics cũ. Không bắt V1 client truyền version2 hoặc viết thêm field vào vùng 24 byte. Với reserved, quy ước input zero tạo khả năng extension tương thích nếu design rõ; không âm thầm đổi ý nghĩa của output reserved trên client cũ. Version trong lab chủ yếu là validation và nhận diện.

Một lựa chọn nâng cao là size-tagged struct và copy_struct_from_user trong kernel phù hợp, với quy tắc zero extension; cần đọc contract và kiểm tất cả ca size. Không triển khai nửa chừng trong bài. Quan trọng hơn là viết tài liệu UAPI như một mini protocol: request, input/output size, version, invariant, side effects, permission, error code, behavior với signal và concurrency. UAPI ổn định là khoản nợ bảo trì: thêm interface dễ, xóa interface khó vì binary đã phát hành có thể vẫn chạy nhiều năm trên sản phẩm.

## 11. Bản header dùng chung

```c
/* SPDX-License-Identifier: GPL-2.0 WITH Linux-syscall-note */
#ifndef ELM_REC_UAPI_H
#define ELM_REC_UAPI_H
#include <linux/types.h>
#include <linux/ioctl.h>
#define REC_ABI_VERSION 1U
#define REC_IOC_MAGIC 'R' /* Local teaching ABI, not globally allocated. */
struct rec_stats {
    __u64 generation;
    __u32 version;
    __u32 len;
    __u32 capacity;
    __u32 reserved;
};
struct rec_clear {
    __u64 expected_generation;
    __u32 version;
    __u32 reserved;
};
#define REC_GET_STATS _IOR(REC_IOC_MAGIC, 0, struct rec_stats)
#define REC_CLEAR _IOW(REC_IOC_MAGIC, 1, struct rec_clear)
#endif
```

Header chứa duy nhất kiểu và macro cần thiết cho hai phía, không chứa cấu trúc internal, code lock hoặc kernel module API. UAPI của một sản phẩm upstream cần quy trình license và review phù hợp; đây là header lab riêng. Dùng include guard giữ tránh định nghĩa lặp. struct rec_clear lưu expected_generation bằng 64 bit, version và reserved. Giá trị reserved không phải vùng để truyền pointer. Header không tự enforce permission; cài đặt phần kernel phải thực thi.

### Tài liệu contract

GET_STATS dùng fd có FMODE_READ, đọc metadata live, không yêu cầu snapshot mới và không đổi f_pos. CLEAR cần FMODE_WRITE; nếu generation khớp, zero latest, len = 0, tăng generation kể cả latest vốn rỗng; nếu không khớp -EAGAIN. Old snapshot ở file description khác vẫn đọc được vì nó copy dữ liệu trước. CLEAR không phải secure erase xóa mọi bản dữ liệu trên hệ thống: không xóa các snapshot, log, bản sao trong app hay thiết bị lưu trữ. Nếu có yêu cầu bảo mật thực sự, design ownership và retention khác.

## 12. Race giữa GET_STATS và CLEAR

App A gọi GET_STATS thấy generation 9, len 4. App B ghi record mới và generation thành 10. A muốn xóa record nó vừa kiểm. Nếu CLEAR chỉ reset latest bất kể generation, nó sẽ xóa B mới commit. Lấy mutex quanh mỗi ioctl không giải quyết race giữa hai syscall. Chúng ta biến yêu cầu thành compare-and-clear, giống optimistic concurrency control: user gửi expected_generation; kernel kiểm dưới cùng lock trước khi commit.

```flow
A GET_STATS | Lock, quan sát generation 9, copy output; unlock.
B WRITE | Stage 4 byte, lock, replace record, generation 10, unlock.
A CLEAR(expected=9) | Copy request, validate, lock; generation thực tế 10.
Mismatch | Unlock và trả -EAGAIN; record của B không bị clear.
A cân nhắc lại | Đọc stats mới, quyết định có thực sự muốn clear bản 10 hay không.
```

Không tự động retry với expected mới nếu người dùng không cho phép xóa record vừa thay. EAGAIN ở đây nghĩa là precondition state đã thay đổi, khác EAGAIN khi stream tạm rỗng ở T14 nhưng cùng ý "chưa thể thực hiện theo yêu cầu này". Generation và data được bảo vệ một mutex để không đọc length của thế hệ A cùng generation B; counter atomic riêng không giải quyết invariant ghép nhiều field.

## 13. Khóa, copy_to_user và snapshot metadata

Khi GET_STATS, driver memset output, lock, đọc len/generation, gán capacity/version rồi unlock. Sau unlock mới copy_to_user. Có thể writer khác thay dữ liệu trước khi app nhận output; kết quả vẫn là snapshot hợp lệ ở một thời điểm giữa khi gọi và return, không phải lời hứa state không đổi. Đây là linearization point của GET_STATS. Copy ngoài lock để giảm tranh chấp và tránh fault kéo dài mutex; output nằm trên stack của syscall, không còn alias state.

Với CLEAR, copy_from_user trước lock, validate input bất biến trước lock; kiểm expected_generation dưới lock. Nếu fault hoặc version sai thì không đụng latest. Khi update thành công, không có bước copy_to_user sau commit; _IOW không yêu cầu response, giúp tránh một lỗi khó là app nhận EFAULT dù side effect đã xảy ra. Nếu dùng _IOWR và commit rồi trả result bị fault, phải ghi rõ retry semantics, có thể dùng transaction ID hoặc idempotent op. Không giả sử mọi ioctl trả EFAULT đều hoàn toàn rollback.

## 14. Mã driver điều khiển đầy đủ

```c
// SPDX-License-Identifier: GPL-2.0
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/mutex.h>
#include <linux/slab.h>
#include <linux/uaccess.h>
#include <linux/compat.h>
#include "record.h"
#include "rec_uapi.h"

static DEFINE_MUTEX(lock);
static struct record latest;
static __u64 generation;
static int ctrl_open(struct inode *inode, struct file *f)
{
    struct record *s;
    int ret;
    if (f->f_flags & O_APPEND)
        return -EINVAL;
    ret = nonseekable_open(inode, f);
    if (ret)
        return ret;
    s = kzalloc(sizeof(*s), GFP_KERNEL);
    if (!s)
        return -ENOMEM;
    if (mutex_lock_interruptible(&lock)) {
        kfree(s);
        return -ERESTARTSYS;
    }
    *s = latest;
    mutex_unlock(&lock);
    f->private_data = s;
    return 0;
}
static int ctrl_release(struct inode *inode, struct file *f)
{
    (void)inode;
    kfree(f->private_data);
    return 0;
}
static ssize_t ctrl_read(struct file *f, char __user *buf,
                         size_t n, loff_t *pos)
{
    struct record *s = f->private_data;
    return simple_read_from_buffer(buf, n, pos, s->bytes, s->len);
}
static ssize_t ctrl_write(struct file *f, const char __user *buf,
                          size_t n, loff_t *pos)
{
    unsigned char tmp[REC_CAP];
    (void)pos;
    if (!n)
        return 0;
    if (f->f_flags & O_APPEND)
        return -EINVAL;
    if (n > REC_CAP)
        return -EMSGSIZE;
    if (copy_from_user(tmp, buf, n))
        return -EFAULT;
    if (mutex_lock_interruptible(&lock))
        return -ERESTARTSYS;
    rec_replace(&latest, tmp, n);
    ++generation;
    mutex_unlock(&lock);
    return n;
}
static long ctrl_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    void __user *p = (void __user *)arg;
    struct rec_stats stats;
    struct rec_clear req;
    long ret;
    switch (cmd) {
    case REC_GET_STATS:
        if (!(f->f_mode & FMODE_READ))
            return -EBADF;
        memset(&stats, 0, sizeof(stats));
        if (mutex_lock_interruptible(&lock))
            return -ERESTARTSYS;
        stats.generation = generation;
        stats.version = REC_ABI_VERSION;
        stats.len = latest.len;
        stats.capacity = REC_CAP;
        mutex_unlock(&lock);
        return copy_to_user(p, &stats, sizeof(stats)) ? -EFAULT : 0;
    case REC_CLEAR:
        if (!(f->f_mode & FMODE_WRITE))
            return -EBADF;
        if (copy_from_user(&req, p, sizeof(req)))
            return -EFAULT;
        if (req.version != REC_ABI_VERSION || req.reserved)
            return -EINVAL;
        if (mutex_lock_interruptible(&lock))
            return -ERESTARTSYS;
        if (req.expected_generation != generation) {
            ret = -EAGAIN;
        } else {
            memset(&latest, 0, sizeof(latest));
            ++generation;
            ret = 0;
        }
        mutex_unlock(&lock);
        return ret;
    default:
        return -ENOTTY;
    }
}
static const struct file_operations ctrl_fops = {
    .owner = THIS_MODULE,
    .open = ctrl_open,
    .release = ctrl_release,
    .read = ctrl_read,
    .write = ctrl_write,
    .unlocked_ioctl = ctrl_ioctl,
#ifdef CONFIG_COMPAT
    .compat_ioctl = compat_ptr_ioctl,
#endif
};
static struct miscdevice ctrl_dev = {
    .minor = MISC_DYNAMIC_MINOR,
    .name = "labctrl",
    .fops = &ctrl_fops,
    .mode = 0600,
};
static int __init ctrl_init(void)
{
    return misc_register(&ctrl_dev);
}
static void __exit ctrl_exit(void)
{
    misc_deregister(&ctrl_dev);
}
module_init(ctrl_init);
module_exit(ctrl_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM fixed-layout ioctl teaching ABI");
```

Module khác tên và node T12, để có thể so sánh policy mà không trộn ABI giữa hai bài. record.h cùng policy từ T12. Open cấp ảnh snapshot cho mỗi description; read dùng helper; write replace toàn bộ record và tăng generation dưới lock. ctrl_ioctl switch trên toàn bộ command value, không chỉ nr; lệnh có size/dir khác bị từ chối. Permission theo f_mode: O_RDONLY có thể GET, không CLEAR; O_RDWR có cả hai. Kiểm mode trong ioctl vì FMODE_WRITE do VFS kiểm ở write không tự áp cho lệnh điều khiển custom.

Không cấp phát dựa vào _IOC_SIZE do user cung cấp; chỉ copy sizeof kiểu đã biết ở nhánh command chính xác. GET output calloc-like bằng memset; CLEAR input copy rồi kiểm. Trả -ENOTTY nếu lệnh không được hỗ trợ. .owner và misc đăng ký static state đúng thứ tự; module không có interrupt, DMA hoặc dynamic device lifetime. Normal unload khi không còn file; chưa giải vấn đề hot unplug. Không dùng ioctl để nhận địa chỉ kernel hay để ghi register tùy ý.

## 15. Compat 32-bit userspace trên 64-bit kernel

Một CPU 64-bit có thể chạy process 32-bit nếu kernel, architecture, loader và runtime hỗ trợ. Process gửi pointer 32 bit, calling convention compat; syscall compat dispatch có thể cần translate. Từ Linux 5.5, subsystem phải xử lý compat của chính mình, không dựa vào fallback lịch sử. Nếu mọi lệnh của driver đều truyền pointer tới struct có layout giống giữa ABI, compat_ptr_ioctl là helper chuyển compat pointer rồi gọi unlocked_ioctl. Có kiến trúc (ví dụ s390) cần xử lý bit đặc thù; compat_ptr khác cast đơn giản.

Ở lab, cả hai command nhận pointer, không scalar, struct fixed-width được sắp bố cục rõ, nên dùng .compat_ioctl = compat_ptr_ioctl khi CONFIG_COMPAT bật. Nếu lệnh truyền integer chứ không phải pointer, dùng helper này tùy tiện có thể đổi ý nghĩa, cần handler riêng phân biệt lệnh. Với struct chứa pointer native hay long, phải có compat layout/translation tương ứng hoặc thiết kế lại UAPI trước khi phát hành. Hỗ trợ compile không chứng minh runtime: kiểm CONFIG_COMPAT, binary file, loader, và chạy client 32-bit trên chính kernel 64-bit. Ghi rõ kiến trúc nào chỉ được compile và kiến trúc nào chạy thật.

```flow
Client 32-bit | Compile header cùng layout, pointer 32-bit; syscall compat.
Compat callback | compat_ptr_ioctl đổi biểu diễn pointer phù hợp với kiến trúc.
Native handler | Exact command và struct 24/16 byte; không dịch native long vì không có.
uaccess và lock | Copy theo kích cỡ đã biết, kiểm input, đọc/mutate dưới mutex.
Return | Giá trị success 0 hoặc errno; kiểm trên kernel64 CONFIG_COMPAT thật.
```

## 16. Kiểm bố cục tại compile time

```c
/* Compile natively, and separately with a real 32-bit SDK if available. */
#include <stddef.h>
#include <stdio.h>
#include "rec_uapi.h"

_Static_assert(sizeof(struct rec_stats) == 24, "stats ABI");
_Static_assert(sizeof(struct rec_clear) == 16, "clear ABI");
_Static_assert(offsetof(struct rec_stats, generation) == 0, "generation");
_Static_assert(offsetof(struct rec_stats, version) == 8, "version");
_Static_assert(offsetof(struct rec_stats, len) == 12, "len");
_Static_assert(offsetof(struct rec_stats, capacity) == 16, "capacity");
_Static_assert(offsetof(struct rec_stats, reserved) == 20, "reserved");
_Static_assert(offsetof(struct rec_clear, version) == 8, "clear version");
_Static_assert(offsetof(struct rec_clear, reserved) == 12, "clear reserved");
_Static_assert(_IOC_SIZE(REC_GET_STATS) == 24, "encoding");
_Static_assert(_IOC_SIZE(REC_CLEAR) == 16, "encoding");
_Static_assert(_IOC_DIR(REC_GET_STATS) == _IOC_READ, "output");
_Static_assert(_IOC_DIR(REC_CLEAR) == _IOC_WRITE, "input");

int main(void)
{
    printf("stats=%zu clear=%zu pointer=%zu long=%zu\n",
           sizeof(struct rec_stats), sizeof(struct rec_clear),
           sizeof(void *), sizeof(long));
    printf("GET type=%u nr=%u size=%u dir=%u cmd=0x%lx\n",
           (unsigned)_IOC_TYPE(REC_GET_STATS),
           (unsigned)_IOC_NR(REC_GET_STATS),
           (unsigned)_IOC_SIZE(REC_GET_STATS),
           (unsigned)_IOC_DIR(REC_GET_STATS),
           (unsigned long)REC_GET_STATS);
    puts("PASS: native UAPI layout");
}
```

_Static_assert khiến build thất bại nếu layout hoặc direction/size không như đã công bố. offsetof từ stddef.h đo offset field thay vì đoán. Chương trình in sizeof pointer, long và request number để so sánh môi trường. Trên Linux x86-64 thông thường dự kiến stats=24, clear=16, pointer=8, long=8. Nếu toolchain/ABI khác, hai giá trị sau có thể khác; bất biến là sizes/offsets và request direction theo header của target. Không khẳng định magic hex cố định trên mọi architecture.

```bash
make check client
file layout ctrl_client
# Dự kiến PASS: native UAPI layout
# Nếu SDK và libc 32-bit đã được cài:
cc -m32 -std=c11 -Wall -Wextra -Werror layout.c -o layout32
file layout32
./layout32
```

Nếu -m32 lỗi tìm bits/libc-header-start.h, đó là thiếu multilib headers, không chứng minh C struct sai. Nếu binary có mà chạy ENOENT, kiểm PT_INTERP như T08. Không cần cài thư viện trên thiết bị production để thử. Dùng VM/SDK riêng. Một bộ static assert đúng trên hai ABI không xác nhận compat ioctl dispatch đã hoạt động; chạy actual client là bước riêng.

## 17. Build module và kiểm chứng guest

```makefile
obj-m += control.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: module client check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: ctrl_client
ctrl_client: client.c rec_uapi.h
	$(HOSTCC) $(UCFLAGS) $< -o $@
layout: layout.c rec_uapi.h
	$(HOSTCC) $(UCFLAGS) $< -o $@
check: layout
	./layout
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f ctrl_client layout
```

Mục tiêu make check chạy layout ở user space; client target chỉ compile, không tự mở device. make module gọi Kbuild. Không lưu binary tạo được trong repo; chỉnh code ở thư mục lab riêng. Trong guest có snapshot, xác nhận uname -r và KDIR, build module rồi modinfo. Sau khi nạp đúng node, test timeout hữu hạn. Kiểm /sys/class/misc/labctrl/dev; node có mode theo hệ thống. Nếu thiếu node, debug đường devtmpfs/udev, không đổi quyền hệ thống tùy tiện.

```bash
make check client
# Chỉ guest VM riêng, headers tương ứng
make module
modinfo ./control.ko
sudo insmod ./control.ko
cat /sys/class/misc/labctrl/dev
ls -l /dev/labctrl
sudo timeout 10s ./ctrl_client
sudo rmmod control
```

Kết quả mong đợi từ guest client: PASS: ioctl layout, stale/version/permission/fault and clear. Chưa có guest runtime thì ghi trạng thái chưa chạy; kiểm layout host không thay cho test .ko. Khi cần ABI 32-bit, compile client cùng header bằng -m32 trong môi trường có support, chạy lại trên guest 64-bit với module và CONFIG_COMPAT. Không dùng --force.

## 18. Client kiểm thử lệnh đúng, sai và biên

```c
/* Runtime test only in a dedicated guest with the labctrl module. */
#define _DEFAULT_SOURCE
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <unistd.h>
#include "rec_uapi.h"

int main(void)
{
    int fd = open("/dev/labctrl", O_RDWR);
    assert(fd >= 0);
    struct rec_stats a, b;
    assert(ioctl(fd, REC_GET_STATS, &a) == 0);
    assert(a.version == REC_ABI_VERSION && a.capacity == 64 &&
           a.reserved == 0 && a.len <= a.capacity);
    assert(write(fd, "ABCD", 4) == 4);
    assert(ioctl(fd, REC_GET_STATS, &b) == 0);
    assert(b.generation == a.generation + 1 && b.len == 4);
    struct rec_clear req = {a.generation, REC_ABI_VERSION, 0};
    assert(ioctl(fd, REC_CLEAR, &req) == -1 && errno == EAGAIN);
    req.expected_generation = b.generation;
    req.version = 2;
    assert(ioctl(fd, REC_CLEAR, &req) == -1 && errno == EINVAL);
    req.version = REC_ABI_VERSION;
    req.reserved = 1;
    assert(ioctl(fd, REC_CLEAR, &req) == -1 && errno == EINVAL);
    req.reserved = 0;
    int ro = open("/dev/labctrl", O_RDONLY);
    assert(ro >= 0);
    assert(ioctl(ro, REC_CLEAR, &req) == -1 && errno == EBADF);
    assert(ioctl(fd, _IO(REC_IOC_MAGIC, 99), 0UL) == -1 &&
           errno == ENOTTY);
    assert(ioctl(fd, _IOR(REC_IOC_MAGIC, 0, __u32), &a) == -1 &&
           errno == ENOTTY);
    long pg = sysconf(_SC_PAGESIZE);
    assert(pg > 0);
    void *bad = mmap(NULL, (size_t)pg, PROT_NONE,
                     MAP_PRIVATE|MAP_ANONYMOUS, -1, 0);
    assert(bad != MAP_FAILED);
    assert(ioctl(fd, REC_CLEAR, bad) == -1 && errno == EFAULT);
    assert(ioctl(fd, REC_GET_STATS, bad) == -1 && errno == EFAULT);
    assert(munmap(bad, (size_t)pg) == 0);
    assert(ioctl(fd, REC_GET_STATS, &a) == 0);
    assert(a.generation == b.generation && a.len == 4);
    assert(ioctl(fd, REC_CLEAR, &req) == 0);
    assert(ioctl(fd, REC_GET_STATS, &a) == 0);
    assert(a.generation == b.generation + 1 && a.len == 0);
    char snapshot[4];
    assert(read(ro, snapshot, 4) == 4 && snapshot[0] == 'A');
    assert(close(ro) == 0 && close(fd) == 0);
    puts("PASS: ioctl layout, stale/version/permission/fault and clear");
}
```

Chương trình mở O_RDWR, GET ban đầu kiểm version, capacity, reserved và length. Write ABCD, GET lần nữa kiểm generation+1. CLEAR với expected cũ phải EAGAIN; version2 và reserved1 phải EINVAL; ro fd báo EBADF khi clear; command lạ hoặc nr đúng nhưng size sai phải ENOTTY. Dùng mmap(PROT_NONE) để tạo vùng không thể copy; chỉ gửi tới module lab. Kernel phải báo EFAULT và state giữ nguyên. Sau clear đúng, len=0 và generation tăng, ro snapshot cũ vẫn đọc ABCD. Không kỳ vọng generation ban đầu bằng 0 nếu module đã được dùng; test so sánh tương đối.

Phép kiểm errno sau syscall lỗi là bằng chứng contract. assert expression dùng && short-circuit để chỉ đọc errno khi syscall trả -1. Các test có side effect nên compile không dùng NDEBUG. Test giả định không có app khác ghi vào module trong khi chạy; nếu muốn thêm concurrent tests, dùng lịch có barrier hoặc generation và kỳ vọng tập hợp kết quả, không bịa ordering. Sau khi xong đóng fd và unload bình thường.

## 19. Phân tích trace và lỗi thường gặp

```bash
# Trong guest, module đúng và client đã build
sudo strace -f -e trace=openat,ioctl,write,read,close -o /tmp/labctrl.trace timeout 10s ./ctrl_client
```

Custom request có thể hiện số hex hoặc cách decode _IOC tùy strace version; không phụ thuộc tên REC_GET_STATS vì tool không biết header lab. Nhìn fd trả từ open /dev/labctrl và match các ioctl trên fd đó. Nếu GET trả ENOTTY, kiểm đúng node, magic/nr/dir/size, kernel module đang dùng, header client và compat. Nếu EFAULT, kiểm địa chỉ và mapping, copy direction; nếu EINVAL, kiểm trường version/reserved. Nếu EBADF mặc dù open thành công, có thể fd mode không phù hợp. Lỗi permission lúc open (EACCES) khác error driver kiểm f_mode.

Đừng sửa bằng việc cho mọi command trả 0 hoặc tắt validation. Trace chỉ cho thấy lệnh và return tại ranh giới; cần đọc nguồn, viết layout assertions và thí nghiệm đổi một field một lần. Khi debug kernel, không log raw pointer hay toàn bộ dữ liệu nhạy cảm. Trong VM này có thể log command type/size và return code ở phạm vi controlled, remove log spam trước khi hoàn thành.

## 20. Khi nào nên tránh ioctl?

| Cơ chế | Chi phí và tình huống hợp lý | Điều cần tránh |
|---|---|---|
| read/write | dữ liệu byte hoặc stream, dễ test với công cụ dòng lệnh | nhét control byte mơ hồ vào payload |
| ioctl | thao tác đặc thù gắn fd, struct nhị phân có hợp đồng rõ | quá nhiều lệnh tự chế, ABI khó mở rộng |
| sysfs | thuộc tính đơn giản thuộc device model, giá trị text | dùng như stream high-throughput hoặc protocol nhiều field |
| netlink | trao đổi message có attributes, multicast/event và subsystem Linux | tự thiết kế khi subsystem có family chuẩn |
| subsystem có sẵn | IIO, input, V4L2, termios, GPIO character API | tạo lại API gây overhead bảo trì |

Không phải sysfs luôn thay thế được ioctl; một thuộc tính device-global không có per-open session như fd; hai file text riêng khó cập nhật atomically cùng nhau. Nếu GET_STATS chỉ đọc capacity cố định, có thể expose một thuộc tính read-only. Nếu cần compare-and-clear tied to descriptor và snapshot semantics thì ioctl có lý hơn. Netlink có parsing, sequence, policy attribute và message lifetime, thiết kế khác. Quyết định bằng người dùng API, nhu cầu atomicity, hiệu năng, versioning và quyền, không bằng số dòng code ít nhất.

## 21. Phần cứng thật, side effect và quyền truy cập

Trong một driver ADC, control path có thể cấu hình trigger hoặc gain; thay đổi giá trị có thể đòi runtime PM, clock, quiesce sampling, validate datasheet ranges. Khi cấu hình thất bại giữa chuỗi transaction qua I2C, không giả định trạng thái phần cứng rollback như RAM. Cần xác định error recovery và state "unknown" nếu không đọc lại được. Không nhận địa chỉ register do user đưa rồi ghi tuỳ ý; đó là phá ranh giới bảo vệ kernel. Tìm ABI subsystem để người sử dụng không phải biết register layout của từng chip.

Mode 0600 trong misc device là lớp access control node, có thể do udev override. f_mode kiểm khả năng của description được mở, không chứng minh caller hiện tại là owner ban đầu (fd có thể truyền giữa process). Với thao tác đặc quyền cần đánh giá credentials/capability cụ thể và subsystem policy; không thêm CAP_SYS_ADMIN bừa vì tạo gánh nặng phân quyền. Lab không phải device bảo mật; mục đích là phân biệt quyền đọc, quyền clear và quyền hệ thống. CLEAR chỉ xóa latest, không đảm bảo erase toàn bộ copies.

## 22. Ca debug thực tế: nâng 64-bit kernel nhưng app 32-bit lỗi

### Hiện tượng và giả thuyết

Sau nâng cấp SoC, ứng dụng 64-bit mới GET thành công, binary 32-bit cũ báo ENOTTY. Có thể cũ dùng struct có long khiến sizeof/request đổi, driver thiếu .compat_ioctl, hoặc app mở nhầm node. Không mặc định "kernel mới bị lỗi". Đầu tiên ghi file output của hai binaries, release, config, exact request value và sizeof/offsetof từ layout probe xây bằng đúng toolchain. Khớp node qua sysfs. Sau đó so sánh source handler và ABI header phát hành cũ. Nếu chỉ số nr bằng nhau mà full cmd khác, tìm nguyên nhân size/dir. Nếu full cmd giống nhưng compat không gọi native, kiểm CONFIG_COMPAT và handler.

Không sửa bằng switch (_IOC_NR(cmd)) bỏ qua type/size; attacker hoặc app lỗi có thể chọn số trùng và kernel copy kích cỡ không đúng. Cách khôi phục sản phẩm đã phát hành là giữ command cũ, viết compat translation có kiểm tra và test cặp binary cũ/mới, hoặc cung cấp version mới rõ ràng. Với bài chưa phát hành, sửa header thiết kế trước, rồi lưu assertions. Ghi bằng chứng đã compile architecture nào và chạy architecture nào. Nếu SDK 32-bit thiếu, ghi test còn nợ, không tự điền PASS.

## 23. Ca debug: metadata hợp lệ nhưng clear nhầm record

A log generation 12 length4. B write thế hệ13. A CLEAR báo success, sau đó B phát hiện lost state. Hai quyền có vẻ hợp lệ; mutex không bị lockdep cảnh báo. Đây là logic race chứ không nhất thiết data race ở C. Viết thí nghiệm deterministic với hai fd: đọc stats A, write B, clear expected12. Dự đoán EAGAIN, GET generation13 và len payload B. Nếu sai, xem compare và update có nằm cùng critical section hay không. Không tách unlock sau compare rồi lock lại để clear. Khi thêm log, ghi sequence/return chứ không phun payload.

Mô hình compare-and-clear giải đúng một loại stale update; không cấp quyền giữa các user và không bảo đảm fairness. Nếu app muốn lock giao dịch qua mạng hoặc qua nhiều device, cần design transaction khác. Nếu dùng generation equality, module reload đặt lại generation và state; fd cũ phải đóng trước normal unload; không reuse generation sau reconnect như ID persistent. Đưa giả định lifetime vào tài liệu client.

## 24. Engineering Mindset – Tư duy kỹ sư

Hãy thử review một answer do AI giả định: "Dùng _IOR vì driver đọc struct; thay struct bằng long để tận dụng CPU64, thêm version field là không bao giờ break ABI; copy_to_user sau khi commit lỗi thì app cứ retry; đổi tất cả unknown cmd thành EINVAL." Mỗi mệnh đề cần một phản ví dụ. Vẽ hướng user/kernel. Compile layout với hai ABI hoặc dự đoán offsets trên giấy. Tìm man-pages ioctl và tài liệu kernel ioctl based interfaces. Viết một bảng output/error/side effect của hai lệnh lab. Phân biệt copy lỗi trước commit và response lỗi sau commit (hypothetical _IOWR).

Prompt tốt không cần API ngoài: "Review contract GET_STATS/CLEAR: tìm lỗi về size, padding, permission, compat, TOCTOU và idempotence. Chỉ ra giả định nào chưa kiểm bằng test thực tế; cho một test ngắn không sửa sản phẩm." Sau khi có gợi ý, tự chạy test hoặc đọc source phiên bản chính xác. Nếu không thể kiểm, đánh dấu giả thuyết chưa chứng minh. Senior xem UAPI như giao diện sống lâu hơn một module; tính chi phí hỗ trợ userspace cũ, attack surface, fuzzing, log và tài liệu trước khi thêm command.

## 25. Kế hoạch sáu buổi, thử thách và bằng chứng

Buổi 1 viết ADR so sánh read/write, sysfs, netlink và ioctl. Buổi 2 tự tính layout rec_stats và struct bad trên hai ABI, dùng offsetof để đối chiếu native. Buổi 3 đọc callback, lập bảng control flow, permission, residual và lock. Buổi 4 build guest và chạy client nếu có môi trường, hoặc compile user space và ghi rõ runtime còn thiếu. Buổi 5 điều tra command size sai, ca stale expected, lỗi pointer; thiết kế đối chứng đổi từng yếu tố. Buổi 6 hoàn thành challenge, quiz, flashcards, phỏng vấn. Đừng đọc solution trước khi viết dự đoán.

Năng lực cuối bài: giải thích tại sao magic/type không tự authorize, tự định nghĩa UAPI với fixed width, chỉ ra ba test đúng/sai/biên và cách thêm version2 không đổi version1. Viết ngắn một ABI contract gồm scope, input/output, expected error và concurrency policy; ghi chính xác native sizeof, target chưa test. Nếu học trên Android chỉ đọc bài và lập bảng, sau đó tải mã sang VM Linux để thực hành. Terminal mô phỏng không chạy GCC hay ioctl.

## 26. Tóm tắt và tài liệu đọc tiếp

Data path và control path không đồng nhất. ioctl number mã hóa direction, type, nr, size theo kiến trúc; exact dispatch không thay validation. _IOR hướng từ kernel đến user; _IOW ngược lại. Struct public cần layout ổn định, padding rõ, không native long/pointer; compat pointer conversion chỉ phù hợp các lệnh pointer tương thích. Output zero toàn bộ trước copy, input stage rồi kiểm. Generation giúp phát hiện state stale; compare và update trong cùng lock. Unknown command ENOTTY; validation EINVAL; pointer fault EFAULT; permission lab EBADF; conditional conflict EAGAIN.

Đọc Linux 6.12 ioctl documentation, ioctl numbers, fs/ioctl.c và include/uapi/asm-generic/ioctl.h, man-pages ioctl và GCC static assertion. Bài này là custom teaching ABI, không thay subsystem chuẩn hay hướng dẫn ghi register. T14 mở rộng từ mutex bảo vệ record sang producer/consumer, wait queue và poll. Khi đó EAGAIN sẽ có nghĩa "chưa sẵn sàng", và bạn phải tập suy nghĩ bằng predicate/recheck chứ không chỉ đọc return value.
