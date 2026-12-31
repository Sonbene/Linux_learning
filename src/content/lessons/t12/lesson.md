## 1. Từ driver chạy được đến driver có hợp đồng

Ở T11 ta đã đi hết đường từ một lời gọi open ở ứng dụng tới callback của character device. Bước tiếp theo khó hơn việc đăng ký thiết bị: khi ứng dụng gửi 64 byte mà driver nhận được 63 byte, chính xác byte nào thuộc về hệ thống? Khi ứng dụng đọc lần thứ hai, tại sao không nên nhận lại byte đầu? Nếu hai chương trình mở thiết bị cùng lúc, chúng nhìn thấy cùng một bản ghi hay mỗi chương trình giữ một bản sao? Không thể trả lời những câu này chỉ bằng sơ đồ major/minor.

Trong chương này chúng ta định nghĩa một thiết bị RAM tên /dev/labrec. Đây là đoạn nối từ driver cdev T11 đến P2. Thiết bị giữ record cuối cùng, có dung lượng 64 byte, cho phép một write thay thế nguyên record và mỗi open nhận một snapshot. Không có MMIO, DMA hay thiết bị vật lý. Mục tiêu là hiểu hợp đồng I/O trước khi thêm sự phức tạp của phần cứng thật. Đừng học thuộc callback; hãy tập viết một bảng trạng thái có thể dự đoán được và dùng chương trình test để phản bác giả thuyết.

## 2. Mục tiêu và kiến thức đầu vào

Sau bài này, bạn phải tự giải thích được đường đi của đối số count và user pointer, cách tính số byte thực sự được truyền, cách chọn semantics khi usercopy lỗi, và tại sao việc giữ dữ liệu chung khác với việc giữ vị trí đọc. Bạn phải dự đoán được kết quả ở count 0, 1, 64, 65; phân biệt hai open độc lập với một dup; kiểm chứng EOF; và phát hiện thiết bị đọc vô hạn.

### Chuẩn bị

Đọc lại T02 về vùng nhớ, pointer và lifetime; T04 về virtual memory; T06 về file description và short I/O; T11 về fops và module reference. Môi trường thực hành là Linux VM riêng có snapshot, GCC, make, kernel headers đúng kernel đang chạy. Dùng terminal web cho thao tác file văn bản, không giả lập syscall thật. Lab model chạy được trên Linux userspace, không cần root. Mã module hướng tới Linux 6.12; kiểm tra API đúng cây kernel đích trước khi build. Các video Tech HD nếu có mốc đã lưu chỉ là phần liên hệ, không thay cho hợp đồng bên dưới.

## 3. Tại sao I/O là một hợp đồng?

Hình dung ứng dụng thu log gửi một thông điệp cấu hình tới driver. Nếu write trả 10, người gọi có lý do tin rằng 10 byte được chấp nhận theo semantics của thiết bị; họ có thể chuyển con trỏ đến phần tiếp theo. Nếu driver thực sự chỉ nhận 2 byte nhưng trả 10, giao thức đã mất đồng bộ. Đó là lỗi correctness, không đơn giản là lỗi hiển thị. Một ứng dụng C theo chuẩn thường phân biệt return âm, return 0 và return dương; không kiểm tra nội dung printf để suy luận thành công.

Driver không phải máy đọc chuỗi C. Linux trao buffer và độ dài. Binary record có thể chứa byte 0 ở giữa và không có NUL ở cuối. Không dùng strlen trên user pointer, không tự thêm ký tự kết thúc nếu ABI chưa yêu cầu. Khi giao thức là dòng văn bản, ký tự newline cũng là một byte có ý nghĩa do giao thức quy định. Thiết bị RAM này không hiểu chữ Z hay số 42, chỉ giữ một dãy byte cùng chiều dài.

## 4. Nhìn đường gọi read/write từ hai phía

```flow
Application | read(fd, buf, count) hoặc write(fd, buf, count); buf là địa chỉ trong không gian ứng dụng.
Syscall boundary | CPU vào kernel; VFS tra fd, kiểm quyền thao tác và định tuyến gọi.
VFS / fops | Đưa struct file, user pointer, count và vị trí đọc vào callback.
Policy | Driver kiểm tra dung lượng, offset, kiểu giao dịch và khóa cần thiết.
uaccess | Sao chép qua ranh giới user/kernel theo API có xử lý fault.
Return | Callback trả số byte, 0 hoặc errno âm; libc chuyển lỗi thành -1 và errno.
```

Ở Linux 6.12 hãy xem fs/read_write.c, đặc biệt ksys_read, vfs_read và vfs_write. Dấu vết cụ thể phụ thuộc loại file và nhánh iter I/O; bài tập chỉ dùng callback read/write cổ điển. VFS có kiểm tra FMODE_READ/FMODE_WRITE và một số giới hạn kích thước; driver vẫn phải kiểm tra giới hạn nhỏ 64 byte và semantics riêng. Một ứng dụng không thể truyền file position âm cho thiết bị này bằng lseek vì nonseekable_open tắt seek và positioned I/O.

Ở phía kernel, return type là ssize_t. count là size_t không âm. Nếu cần báo lỗi, trả -EINVAL, -EFAULT, -EMSGSIZE như số âm, không viết errno global. Ở phía chương trình C, gọi read/write của libc; khi gặp lỗi thông thường nhận -1 và đọc errno ngay. Khi nhận số dương, không xem errno cũ để kết luận lỗi: nó có thể còn giá trị của syscall trước.

## 5. User pointer: tại sao không memcpy trực tiếp?

Trên hệ thống có MMU, virtual address 0x1234 trong process A không nhất thiết trỏ vào cùng page vật lý với 0x1234 trong process B. Khi ứng dụng vào syscall, CPU đang chạy ở đặc quyền kernel nhưng địa chỉ người dùng vẫn chịu mapping và permission. Có thể page chưa có backing, có thể địa chỉ vượt vùng được phép, có thể mapping thay đổi do thread khác. Một pointer khác NULL vẫn có thể không đọc được. Trên kiến trúc có cơ chế PAN hoặc SMAP, truy cập user memory từ kernel còn có điều kiện kiến trúc riêng.

### uaccess không phải một phép xác thực vĩnh viễn

Kiểu char __user * nhắc người viết và công cụ sparse rằng địa chỉ đến từ user space; nó không biến pointer thành vùng nhớ tin cậy. access_ok là kiểm sơ bộ miền địa chỉ theo kiến trúc, không đảm bảo mọi byte truy cập thành công. copy_from_user và copy_to_user có xử lý đường fault và trả số byte chưa sao chép. Không cast để bỏ __user rồi dereference. Không lưu raw user pointer vào state để dùng sau khi syscall kết thúc: ownership và lifetime không nằm ở driver. Nếu cần truy cập lâu dài, phải thiết kế pinning/mapping theo subsystem, khác hẳn lab này.

## 6. Fault trong quá trình sao chép và ý nghĩa residual

Giả sử chương trình tạo hai trang liên tiếp, trang đầu đọc được, trang sau PROT_NONE. Nó gửi buffer bắt đầu ở byte cuối trang đầu, count 2. Byte đầu có thể đọc được, byte tiếp theo fault. Kernel uaccess có thể sao chép một phần hoặc không có phần nào tùy triển khai; không giả định residual chính xác là 1. Điều chắc chắn là không được báo copy toàn bộ thành công khi residual khác 0.

```c
unsigned char tmp[64];
size_t n = 12;
unsigned long remain = copy_from_user(tmp, user_buf, n);
size_t done = n - remain;
```

Nếu remain = 3 thì done = 9. API copy_from_user thông thường zero phần chưa sao chép ở đích khi copy ngắn; tuyệt đối không dựa vào zero đó để coi user data hợp lệ. Các biến thể __copy_from_user không có cùng bảo đảm. Đọc tài liệu uaccess theo phiên bản. Ở driver truyền byte liên tục có thể chấp nhận prefix và trả 9, nhưng thiết bị thay nguyên record phải từ chối toàn bộ bằng -EFAULT trước khi sửa state. Đó là quyết định ABI chủ động. Không được đổi tùy hứng giữa các lần gọi.

```formula
Số byte copy thành công :: done = 12 − 3 = 9 :: Với API thay nguyên record, prefix 9 byte chưa đủ để commit.
```

## 7. Count, capacity, length và offset là bốn đại lượng khác nhau

Capacity là giới hạn bộ nhớ được cấp; cố định 64. Length là số byte valid trong record hiện tại; 0 đến 64. Count là lượng ứng dụng muốn lấy hoặc gửi lần này, có thể lớn hơn capacity. Offset là vị trí kế tiếp trong đối tượng đọc; thuộc file description, không phải số byte valid của device. Dùng một biến cho hai nhiệm vụ này là nguồn lỗi kinh điển.

Với snapshot length 4, pos 1 và count 99, số byte có thể đọc chỉ là min(99, 4-1)=3. Nếu pos >= length, read yêu cầu dương trả EOF. Nếu pos âm, helper báo lỗi. Kiểm pos trước phép trừ; nếu tính length - pos trên unsigned khi pos lớn hơn length, kết quả có thể underflow thành số khổng lồ. Không tính pos+count rồi mới lấy min nếu phép cộng có thể tràn. Có thể lấy phần còn lại bằng phép trừ sau khi biết pos hợp lệ.

```formula
Số byte còn lại :: available = 4 − 1 = 3 :: Chỉ trừ khi offset đã được kiểm tra hợp lệ.
Số byte tối đa của read :: n = min(99, 3) = 3 :: Count 99 không đồng nghĩa có 99 byte hợp lệ.
```

### Ví dụ truy vết

| Lần gọi | pos trước | count | bytes | pos sau |
|---|---:|---:|---|---:|
| read | 0 | 0 | không | 0 |
| read | 0 | 1 | A | 1 |
| read | 1 | 2 | BC | 3 |
| read | 3 | 10 | D | 4 |
| read | 4 | 1 | EOF | 4 |

Length giữ nguyên 4 suốt bảng. EOF không tự giảm length hay reset position.

## 8. EOF, short read và lỗi không giống nhau

read trả 0 khi count dương và đã đến hết snapshot là EOF theo ABI thiết bị hữu hạn. Với count bằng 0, return 0 chỉ nói rằng không yêu cầu byte nào, không chứng minh còn hay hết dữ liệu. Short read dương là bình thường: caller yêu cầu 4096 byte, nhưng snapshot có 4, thì read trả 4. App phải tiếp tục nếu muốn hết dữ liệu; không tự suy luận short read là EOF trong mọi loại thiết bị.

Đối với stream thật như dữ liệu cảm biến, trạng thái tạm chưa có byte khác kết thúc stream. Nếu trả 0 mỗi khi chưa có, cat có thể kết thúc ngay trước khi ngắt phần cứng đầu tiên đến. Khi đó thiết kế thường cần block hoặc -EAGAIN với O_NONBLOCK, được học T14. Ở T12 snapshot bất biến, không chờ writer: EOF là dừng bản đọc hiện tại. Muốn record mới, mở lại thiết bị. Một design dùng read để lấy snapshot và design dùng read để dequeuing frame có thể cùng tên syscall nhưng hợp đồng hoàn toàn khác.

## 9. Write cũng có nhiều semantics

File thường cho phép ghi ở vị trí hiện tại, append, hoặc pwrite. T11 mô phỏng positional overwrite; khi đầy capacity có short write và ENOSPC. Với P2 muốn một record nguyên vẹn cuối cùng, ta chọn semantics khác: một write 1..64 byte thay toàn bộ record trước đó. 0 byte là no-op; >64 trả EMSGSIZE; copy lỗi trả EFAULT; thành công trả đúng count. Một record có length 64 được thay bằng length 1 thì 63 byte ngoài length không còn hợp lệ và được zero trong policy model. Không tự ghép nhiều write thành một record.

### Điều này ảnh hưởng client thế nào?

Với byte stream, một vòng write_all thường lặp pointer += n đến khi hết. Với record replacement, nếu giao diện trả short dương thì cần hiểu rằng record ngắn đã được commit; ghi phần đuôi trong syscall mới sẽ thay snapshot. Lab cố ý không có short write thành công: hoặc nhận toàn bộ record hoặc lỗi trước commit. Không dùng retry mù với bất cứ ABI nào. Với lỗi signal, xem điểm commit và hợp đồng. T12 dùng mutex_lock_interruptible trước commit nên đường đó chưa sửa dữ liệu. Driver thiết bị thật có side effect phần cứng có thể không rollback được; ghi chú phải chỉ rõ.

## 10. File descriptor, open file description và snapshot

```flow
open lần 1 | Tạo struct file A, cấp session A; copy record hiện tại, pos = 0.
dup A | Descriptor mới giữ reference tới A, không chạy rec_open lần mới.
open lần 2 | Tạo struct file B với session B và vị trí riêng.
write từ W | Thay record latest dưới khóa; không sửa A, B đã có snapshot.
close từng fd | Giảm reference; release khi file description thực sự hết reference.
```

struct file của kernel đại diện lần mở, có private_data và f_pos. Inode đại diện đối tượng trong filesystem; nhiều lần open cùng node có thể cùng inode nhưng không cùng struct file. Khi mở thiết bị misc, core ban đầu cung cấp private_data trỏ miscdevice; open callback ghi đè bằng session tự cấp. Mỗi session copy latest dưới data_lock, sau đó chỉ đọc dữ liệu immutable. Khi có lỗi cấp phát hoặc bị ngắt lúc khóa, không để private_data trỏ session chưa hoàn chỉnh. Release dùng kfree đúng một lần.

Hai descriptor tạo bằng dup chia sẻ cùng session và vị trí. Bảng dưới thử tuần tự trên cùng description; concurrent read trên descriptor chia sẻ không có cam kết f_pos atomic riêng trong ABI character device này. Nếu app cần nhiều thread đọc, dùng mỗi thread open riêng hoặc serialize ở client. Khóa latest không tự giải quyết mọi vấn đề liên quan f_pos.

## 11. Đọc snapshot hay đọc live: quyết định nhất quán

Ví dụ writer ghi ABCD, reader mở A rồi lấy A. Writer thay latest bằng Z. Nếu reader đọc live từ pos1 thì nó lập tức EOF do len mới là 1, mất BCD. Nếu writer thay bằng QWER, nó nhận WER, một record trộn hai thế hệ. Driver dùng mutex riêng cho mỗi read vẫn có vấn đề vì khóa chỉ giữ một syscall, không giữ toàn bộ quá trình nhiều syscall.

Snapshot-at-open tránh điều đó bằng cách copy đủ cả record và length vào session khi mở. Mỗi reader đọc ổn định, writer không chờ cho tới khi reader kết thúc; chi phí O(capacity) cho mỗi open. Với 64 byte, chi phí nhỏ và ownership rõ; với buffer hàng megabyte, cần cân nhắc refcount immutable buffer, copy-on-write hay cơ chế khác. Không hứa snapshot cập nhật tự động. Ngay cả file O_RDWR tự write xong, read trên chính lần mở vẫn trả record cũ. Đây là policy món học, không phải quy tắc của mọi character driver.

## 12. Thiết kế invariant và các điểm commit

Một invariant là điều phải đúng sau mỗi transition hợp lệ. Với latest và session: len <= REC_CAP, bytes 0..len-1 đã khởi tạo; không đọc vùng sau len; snapshot không thay đổi sau open. Với phép ghi: nếu syscall trả dương n thì latest đã chứa toàn bộ n byte tại điểm tuyến tính hóa dưới mutex; nếu báo lỗi trước commit thì latest không bị ảnh hưởng bởi chính phép ghi đó. Một writer khác có thể vẫn thay dữ liệu trong thời gian này, do vậy không suy từ lỗi rằng toàn hệ thống bất biến.

```flow
Validate count | count = 0 no-op; >64 EMSGSIZE; O_APPEND không hỗ trợ.
Stage | copy_from_user vào stack local; residual khác 0 thì bỏ bản tạm.
Acquire | data_lock có thể chờ, trả lỗi khi bị signal.
Commit | copy staged vào latest và đặt length khi lock đang giữ.
Publish | unlock; lần open tiếp theo copy record mới dưới cùng lock.
Return | Trả count; mọi lối lỗi trước commit không làm record dở dang.
```

Từ góc nhìn thread khác, commit là critical section chứ không phải một instruction nguyên tử. Nếu cần generation để xác định thứ tự thay thế, T13 thêm counter và ABI đọc trạng thái.

## 13. Cấu trúc RAM dùng chung với model

Mở file record.h. Không phụ thuộc Linux kernel header để có thể dùng cùng một hàm policy trong model user space. Cấu trúc này là internal representation, không phải UAPI wire format; không gửi cả struct ra ngoài. n là unsigned int vì giới hạn đã kiểm trước 64. Việc chuyển từ size_t count sang unsigned int tại lời gọi chỉ an toàn sau khi so sánh với REC_CAP.

```c
/* SPDX-License-Identifier: GPL-2.0 */
#ifndef ELM_RECORD_H
#define ELM_RECORD_H
#define REC_CAP 64
/* Shared RAM policy; caller serializes access. */
struct record {
    unsigned char bytes[REC_CAP];
    unsigned int len;
};
static inline void rec_replace(struct record *r, const unsigned char *src,
                               unsigned int n)
{
    unsigned int i;
    /* Precondition: 0 < n <= REC_CAP, entire src initialized. */
    for (i = 0; i < n; ++i)
        r->bytes[i] = src[i];
    for (; i < REC_CAP; ++i)
        r->bytes[i] = 0;
    r->len = n;
}
#endif
```

Hàm rec_replace giả định src đã khởi tạo và n hợp lệ, ghi byte đầu rồi zero phần còn lại, cập nhật len cuối. Nó không tự khóa vì owner của cấu trúc biết context. Trong kernel caller giữ data_lock; model đơn luồng không cần mutex. Tại sao không zero toàn bộ trước rồi memcpy? Cả hai có thể đúng nếu staging không alias state và lock đúng; loop hiện rõ loại dữ liệu nào valid. Không gọi hàm này với src trỏ vào record và vùng chồng lấn tùy tiện. Viết precondition bên cạnh code để reviewer biết trách nhiệm nằm ở đâu.

## 14. Driver đầy đủ sử dụng miscdevice

T11 dùng cdev và class để minh họa mọi tầng đăng ký. T12 dùng miscdevice để tập trung vào hợp đồng read/write. Misc core chia sẻ major của subsystem, cấp minor động, quản lý đăng ký và device node. Đây vẫn là character device có file_operations, không bỏ qua VFS. Namespace node /dev/labrec do hệ thống guest quản lý; xác nhận sysfs và node thực tế trước khi thử. Không dùng trên board đang làm việc.

```c
// SPDX-License-Identifier: GPL-2.0
/* Linux 6.12 teaching module, disposable VM only. */
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/slab.h>
#include <linux/mutex.h>
#include <linux/uaccess.h>
#include "record.h"

static DEFINE_MUTEX(data_lock);
static struct record latest;
struct session {
    struct record snapshot;
};

static int rec_open(struct inode *inode, struct file *file)
{
    struct session *s;
    int ret;
    if (file->f_flags & O_APPEND)
        return -EINVAL;
    ret = nonseekable_open(inode, file);
    if (ret)
        return ret;
    s = kzalloc(sizeof(*s), GFP_KERNEL);
    if (!s)
        return -ENOMEM;
    if (mutex_lock_interruptible(&data_lock)) {
        kfree(s);
        return -ERESTARTSYS;
    }
    s->snapshot = latest;
    mutex_unlock(&data_lock);
    file->private_data = s;
    return 0;
}

static int rec_release(struct inode *inode, struct file *file)
{
    (void)inode;
    kfree(file->private_data);
    return 0;
}

static ssize_t rec_read(struct file *file, char __user *buf,
                        size_t count, loff_t *pos)
{
    struct session *s = file->private_data;
    /* Immutable per-open snapshot; VFS position is not a record lock. */
    return simple_read_from_buffer(buf, count, pos,
                                   s->snapshot.bytes, s->snapshot.len);
}

static ssize_t rec_write(struct file *file, const char __user *buf,
                         size_t count, loff_t *pos)
{
    unsigned char staged[REC_CAP];
    (void)pos; /* Record replacement, not positional overwrite. */
    if (!count)
        return 0;
    if (file->f_flags & O_APPEND)
        return -EINVAL;
    if (count > REC_CAP)
        return -EMSGSIZE;
    if (copy_from_user(staged, buf, count))
        return -EFAULT; /* No committed prefix on fault. */
    if (mutex_lock_interruptible(&data_lock))
        return -ERESTARTSYS;
    rec_replace(&latest, staged, count);
    mutex_unlock(&data_lock);
    return count;
}
static const struct file_operations rec_fops = {
    .owner = THIS_MODULE,
    .open = rec_open,
    .release = rec_release,
    .read = rec_read,
    .write = rec_write,
};
static struct miscdevice rec_dev = {
    .minor = MISC_DYNAMIC_MINOR,
    .name = "labrec",
    .fops = &rec_fops,
    .mode = 0600,
};
static int __init rec_init(void)
{
    return misc_register(&rec_dev);
}
static void __exit rec_exit(void)
{
    misc_deregister(&rec_dev);
}
module_init(rec_init);
module_exit(rec_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM finite snapshot record");
```

Điểm quan trọng: state static được zero-initialized trước publish; DEFINE_MUTEX khởi tạo khóa. .owner bảo đảm code module không bị unload bình thường khi file còn mở. Module không có resource phần cứng, work hoặc IRQ riêng, không suy từ đó rằng misc_deregister đủ cho mọi hot unplug. Các đường lỗi ở open trả trước khi publish session. nonseekable_open loại lseek, pread/pwrite; driver có read/write nhưng offset write cố ý không đổi, do snapshot chỉ dùng vị trí khi read. mode 0600 là cấu hình node mong muốn, hệ thống có thể áp chính sách quyền riêng. Không chmod node thành 666 để tiện học.

## 15. Walkthrough rec_open và release

Thứ tự thực hiện: kiểm O_APPEND tại open, gọi nonseekable_open, cấp vùng nhớ kzalloc(GFP_KERNEL), lấy mutex_interruptible, copy cấu trúc latest rồi unlock. GFP_KERNEL có thể ngủ; open ở process context cho phép. Bộ nhớ session được sở hữu riêng bởi struct file sau khi callback thành công. Nếu bị ngắt khi chờ mutex, kfree ngay và trả -ERESTARTSYS; VFS có thể restart syscall hoặc trả EINTR phụ thuộc signal handling. Không gọi release trên một object chưa publish như cách thay cleanup.

Một process open device, fork process con hoặc dup fd: file description có nhiều tham chiếu, session vẫn một. Release không nhất thiết chạy tại thời điểm đóng descriptor đầu, mà khi reference cuối được trả. Trong driver thật có thể có mmap hay async request giữ reference dài hơn. Ở đây không hỗ trợ chúng. Đừng đặt session trên stack của rec_open; stack frame hết hiệu lực ngay khi hàm return, private_data sẽ dangling. Đây là vận dụng ownership từ T02 vào kernel.

## 16. Walkthrough rec_read và simple_read_from_buffer

read không lấy data_lock vì nó truy cập snapshot immutable. Việc không khóa hợp lý chỉ vì không có đường sửa snapshot sau open; nếu đổi design thành live read cần review lại. Linux 6.12 simple_read_from_buffer nhận user pointer, count, ppos, kernel buffer, available. Nó kiểm position, clamp count, copy_to_user; nếu không copy được byte nào khi count dương trả -EFAULT, nếu copy một phần trả số byte thành công và tăng ppos đúng số ấy. Nếu cuối vùng valid, trả 0. Xem fs/libfs.c để đối chiếu.

Phân biệt lỗi read và write ở đây: partial read có thể hợp lệ vì consumer đọc từng đoạn snapshot. Nếu copy_to_user lỗi một phần, user buffer có thể đã đổi; app dựa vào số byte trả về, không coi phần ngoài số byte ấy hợp lệ. Khi write lỗi một phần, staged buffer bị bỏ; không sửa latest. Không dùng một boolean thành công/thất bại cho cả hai đường. Return của helper có thể âm, cần giữ ssize_t, không cast thành size_t để tính số byte.

## 17. Walkthrough rec_write và vấn đề chờ

count là số user yêu cầu; không cấp phát count byte ngay. Với count vượt 64 trả -EMSGSIZE; không truncate một record. copy_from_user diễn ra trước mutex vì dữ liệu staging thuộc stack của syscall hiện tại, không ai khác truy cập. Điều này giảm thời gian khóa bị giữ khi page fault. Nếu user thay buffer song song lúc kernel copy, kernel không bảo đảm ảnh chụp atomic của user memory: chương trình phải sở hữu buffer ổn định trong lúc syscall. Sau khi copy xong, kernel có bản tạm độc lập.

Mutex_lock_interruptible cho phép thread ngủ trong lúc lock bận. Nếu lỗi trước commit thì không giữ lock, không gọi mutex_unlock. Khi có lock, rec_replace chạy nhanh, thực hiện toàn bộ state update. Sau unlock, open khác có thể quan sát record mới. Không gọi copy_from_user dưới spinlock: API có thể fault và ngủ. Mutex có thể được giữ qua uaccess ở process context nếu design bảo đảm không deadlock, nhưng staging tránh kéo dài lock chung. T14 sẽ thảo luận khi copy_to_user dưới mutex làm reader khác chờ.

## 18. Build và đọc kết quả một cách có bằng chứng

```makefile
obj-m += labrec.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: module client check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: rec_client
rec_client: client.c
	$(HOSTCC) $(UCFLAGS) $< -o $@
rec_model: model.c record.h
	$(HOSTCC) $(UCFLAGS) $< -o $@
check: rec_model
	./rec_model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f rec_client rec_model
```

Makefile có target check và client riêng; không yêu cầu kernel headers. make module dùng KDIR mặc định từ uname -r, nhưng khi cross-build cần chỉ đường dẫn build tree của kernel đích với toolchain thích hợp. Chạy build trong thư mục lab đã giải nén. File .ko đúng tên không chứng minh chạy được; kiểm vermagic và kernel đang boot. Không dùng force load. Có snapshot VM trước khi insmod, tuyệt đối không nạp trên host của dịch vụ hay thiết bị đang vận hành.

```bash
make check client
uname -r
# Chỉ VM disposable; headers đúng release
make module
modinfo ./labrec.ko
sudo insmod ./labrec.ko
ls -l /dev/labrec
cat /sys/class/misc/labrec/dev
sudo timeout 10s ./rec_client
sudo rmmod labrec
```

Kết quả pass từ model và compile khác với client chạy với module. Ghi riêng bằng chứng mỗi mức. Nếu node chưa xuất hiện, kiểm sysfs và devtmpfs/udev như T11, không mknod tùy ý. Nếu rmmod báo đang sử dụng, đóng mọi descriptor của lab theo cách bình thường.

## 19. Chạy model policy trong userspace

```c
#include <assert.h>
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include "record.h"

/* User-space policy model, NOT uaccess, VFS, or module execution. */
static int replace(struct record *r, const unsigned char *p,
                   unsigned int n, unsigned int residual)
{
    if (!n) return 0;
    if (n > REC_CAP) return -EMSGSIZE;
    if (residual) return -EFAULT;
    rec_replace(r, p, n);
    return (int)n;
}
static int read_at(const struct record *r, unsigned int *pos,
                   unsigned char *out, unsigned int count,
                   unsigned int residual)
{
    unsigned int n;
    if (*pos >= r->len || !count) return 0;
    n = r->len - *pos;
    if (n > count) n = count;
    assert(residual <= n);
    n -= residual;
    if (!n) return -EFAULT;
    memcpy(out, r->bytes + *pos, n);
    *pos += n;
    return (int)n;
}
int main(void)
{
    struct record latest = {0}, a, b;
    unsigned char p[65] = {0, 0xff, 0x41, 0x7f}, out[64];
    unsigned int pa = 0, pb = 0;
    assert(read_at(&latest, &pa, out, 1, 0) == 0);
    assert(replace(&latest, p, 4, 0) == 4);
    a = latest;
    assert(replace(&latest, p, 0, 0) == 0);
    assert(replace(&latest, p, 65, 0) == -EMSGSIZE);
    assert(replace(&latest, p, 3, 1) == -EFAULT);
    assert(!memcmp(&a, &latest, sizeof(a)));
    assert(replace(&latest, p + 2, 1, 0) == 1);
    b = latest;
    assert(read_at(&a, &pa, out, 0, 0) == 0 && pa == 0);
    for (unsigned int i = 0; i < 4; ++i)
        assert(read_at(&a, &pa, out+i, 1, 0) == 1);
    assert(read_at(&a, &pa, out, 1, 0) == 0);
    assert(!memcmp(out, p, 4));
    assert(read_at(&b, &pb, out, 1, 1) == -EFAULT && pb == 0);
    assert(read_at(&b, &pb, out, 1, 0) == 1 && out[0] == 0x41);
    assert(replace(&latest, p, 64, 0) == 64);
    assert(replace(&latest, p, 1, 0) == 1);
    for (unsigned int i = 1; i < REC_CAP; ++i)
        assert(latest.bytes[i] == 0);
    pa = 0;
    assert(read_at(&a, &pa, out, 4, 2) == 2 && pa == 2);
    puts("PASS: boundaries, snapshot, residual and EOF (model)");
}
```

Model có hàm replace giả lập residual do test truyền vào; read_at tính prefix tương tự contract helper. Nó không gọi thay uaccess thật, không xác nhận MMU, context, fops hay kernel build. Dùng assert để biến invariant thành test rõ ràng: record mới rỗng, count64 thành công, count65 lỗi; copy lỗi giữ nguyên record; snapshot A giữ dữ liệu 4 byte khi latest thành một byte; b snapshot nhìn byte mới; offset thay đổi theo return.

```bash
make check
# Dự kiến:
# PASS: boundaries, snapshot, residual and EOF (model)
```

Thử tự sửa model để luôn trả count thay vì n, hoặc tăng pa ngay trước khi kiểm residual. Dự đoán assert nào sẽ hỏng trước khi chạy. Sau thử nghiệm phục hồi file. Nếu test không bắt bug, không phải bug vô hại; viết thêm ca read ngắn, copy lỗi toàn phần hoặc EOF. Không so sánh output ngẫu nhiên của dmesg với chuỗi cố định. Test policy nên deterministic và có input nhỏ để dễ thu hẹp.

## 20. Client kiểm thử ABI trên Linux thật

```c
/* Run only against the dedicated labrec node in a disposable VM. */
#define _DEFAULT_SOURCE
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>
int main(void)
{
    unsigned char p[65] = {0, 0xff, 0x41, 0x7f}, b[4];
    int w = open("/dev/labrec", O_WRONLY);
    assert(w >= 0);
    assert(write(w, p, 0) == 0);
    assert(write(w, p, 64) == 64);
    assert(write(w, p, 65) == -1 && errno == EMSGSIZE);
    assert(write(w, p, 4) == 4);
    int a = open("/dev/labrec", O_RDONLY), same = dup(a);
    assert(a >= 0 && same >= 0);
    long pg = sysconf(_SC_PAGESIZE);
    assert(pg > 0);
    unsigned char *m = mmap(NULL, (size_t)pg * 2, PROT_READ|PROT_WRITE,
                            MAP_PRIVATE|MAP_ANONYMOUS, -1, 0);
    assert(m != MAP_FAILED);
    m[pg-1] = 0x99;
    assert(mprotect(m+pg, (size_t)pg, PROT_NONE) == 0);
    assert(write(w, m+pg-1, 2) == -1 && errno == EFAULT);
    int faultcheck = open("/dev/labrec", O_RDONLY);
    assert(faultcheck >= 0);
    assert(read(faultcheck, b, 4) == 4 && !memcmp(p,b,4));
    assert(close(faultcheck) == 0);
    assert(munmap(m, (size_t)pg * 2) == 0);
    assert(write(w, "Z", 1) == 1);
    int fresh = open("/dev/labrec", O_RDONLY);
    assert(fresh >= 0);
    assert(read(a, b, 0) == 0);
    for (int i = 0; i < 4; ++i)
        assert(read(i % 2 ? same : a, b+i, 1) == 1);
    assert(!memcmp(b,p,4));
    assert(read(a,b,1) == 0);
    assert(read(fresh,b,1) == 1 && b[0] == 'Z');
    assert(read(fresh,b,1) == 0);
    assert(lseek(a, 0, SEEK_SET) == -1 && errno == ESPIPE);
    assert(close(fresh) == 0 && close(same) == 0 &&
           close(a) == 0 && close(w) == 0);
    puts("PASS: real labrec contract");
}
```

Client dùng binary p chứa 00 ff 41 7f, không dùng strlen; ghi count 64 và 65 thử biên, tiếp đó ghi 4 byte làm dữ liệu chuẩn. Sau open a và dup, tạo hai page rồi đặt page thứ hai PROT_NONE bằng mprotect. write xuyên biên phải lỗi và snapshot mở lại phải khớp record cũ; không giả định số byte fault chính xác. munmap trả lại mapping. Chỉ trong guest chạy phép thử này đối với node lab, không với driver ngoài bài.

Tiếp theo viết Z, mở fresh, đọc xen kẽ a và same mỗi lần 1 byte, tổng bốn lần khớp binary cũ. Lần thứ năm EOF; fresh đọc Z rồi EOF. lseek báo ESPIPE. Kiểm close mọi descriptor. Nếu assert hỏng, chương trình kết thúc và kernel tự đóng file, nhưng vẫn phải thu log rồi unload bình thường; không force unload. Test này giả định không có writer bên ngoài, nếu mở song song shell có thể làm kết quả khác dù driver đúng.

## 21. Demo bằng CLI và giới hạn của cat

```bash
# Chỉ sau khi kiểm đúng node trong VM
printf ABCD | sudo tee /dev/labrec >/dev/null
sudo timeout 2s cat /dev/labrec
sudo od -An -tx1 /dev/labrec
sudo strace -f -e trace=openat,read,close -o /tmp/labrec.trace timeout 2s cat /dev/labrec
```

printf và tee thuận tiện để minh họa nhưng không cam kết mọi shell/utility luôn gửi đúng một syscall write. Vì ABI là replacement, dùng client C để kiểm độ dài và ranh giới call; strace có thể cho biết tee đã write mấy lần. cat thường đọc một chunk lớn rồi kiểm EOF; timeout bảo vệ thử nghiệm nếu driver có bug lặp. od hiển thị hex giúp xem byte NUL thay vì tưởng chuỗi rỗng. Với output ABCD không newline terminal prompt có thể đứng cạnh chữ D; đó không phải bug driver.

Đối chiếu trace fd nào là /dev/labrec; loader và locale cũng mở nhiều file. Với strace -f nếu dùng timeout theo dõi child. Không đưa trace chứa đường dẫn cá nhân lên repo. Ghi input, return, errno và observed bytes; trace là bằng chứng về syscall boundary, không trực tiếp chứng minh lock đúng.

## 22. Debug: cat chạy mãi và dữ liệu bị rách

### Tình huống 1 — read vô hạn

Driver lỗi viết copy_to_user(buf, latest.bytes, len) rồi return len mỗi lần, không sử dụng ppos. cat in ABCD liên tục. Quan sát trong VM bằng timeout ngắn, trace các lần read trên đúng fd. Dự đoán offset đứng 0, hoặc bị tăng nhưng callback bỏ qua. Thu hẹp bằng client đọc từng byte, ghi mỗi return, kiểm lần thứ 5. Sửa căn nguyên: dùng helper hoặc mô hình min(count,len-pos), chỉ tăng pos số byte trả. Không vá bằng giới hạn số lần cat trong app: ABI vẫn sai cho mọi client khác.

### Tình huống 2 — record rách

Hai reader nhận AXXX dù writer chỉ gửi ABCD và XXXX. Đặt giả thuyết: live read nhiều syscall, snapshot copy không giữ lock, hoặc writer commit vào latest trước khi usercopy kết thúc. Dùng hai record có pattern rõ, writer thay một record hoàn chỉnh, reader mỗi lần open rồi đọc 1 byte nhiều lần. So sánh whole record với tập hợp cho phép. Đo trace thứ tự open và write; không dựa vào sleep để bảo đảm thứ tự. Với snapshot correct, reader có thể chọn A hoặc B theo lúc open, không được lai.

## 23. Liên hệ hardware/software, giới hạn của lab

RAM device không có bus, register hay side effect phần cứng. Driver sensor có thể phải đọc FIFO của peripheral; một lần đọc register có thể làm mất sample. Không thể coi copy lỗi rồi đọc lại chính sample nếu hardware không còn. Thường chọn buffering trong kernel theo subsystem, record framing, cách báo overflow và timestamp. Nếu DMA dùng vùng nhớ chung, CPU cache coherence, ownership và barrier khác với mutex data_lock. User access không thay bằng memcpy vào I/O address; dùng API appropriate như readl/writel khi đã map resource đúng, chưa học cách thao tác ở đây.

Bài học chuyển sang thiết bị thật bằng nguyên tắc: tách nơi dữ liệu sinh ra, nơi được cam kết, nơi người dùng lấy; mô tả drop/overwrite và điều kiện kết thúc. Nếu physical sensor cung cấp stream vô tận, snapshot có ích để đọc cấu hình hoặc giá trị cuối, không thay stream events. Lựa chọn subsystem upstream như IIO/input thường tốt hơn tạo cdev tùy ý. Học P2 là rèn cách suy nghĩ, không phải lời khuyên mọi thiết bị dùng custom ABI.

## 24. Engineering Mindset – Tư duy kỹ sư

Trước khi mở gợi ý thực hành, tự vẽ state gồm latest.len, snapshot A.len, pos A, pos B và các bytes. Hãy dự đoán bảng khi write ABCD, open A, read1, write Z, open B, read A tiếp. Sau khi thực nghiệm, đối chiếu từng cạnh. Nếu kết quả khác, câu hỏi đầu là policy đã được ghi chính xác chưa, syscall thực sự gửi bao nhiêu byte, và mỗi file description được tạo lúc nào. Không hỏi AI "sửa code giúp" khi chưa mô tả trạng thái.

Một nhận định giả định do AI đưa ra: copy_from_user trả số đã copy nên cứ return ret; dùng strlen để tính record; giữ mutex quanh mỗi read là đủ snapshot consistent. Hãy tập phản biện từng điểm bằng đọc header, test byte 0, và lịch xen kẽ. Prompt hữu ích: "Cho tôi một counterexample nhỏ nhất trong hợp đồng snapshot đã định nghĩa; không sửa code; phân biệt giả thiết và điều có thể đo." Sau đó tự viết test, không tin counterexample nếu không tái lập. Đặt câu hỏi senior: nếu payload 4 MB, nếu hàng nghìn open, nếu nhiều writer, nếu quyền device thay đổi thì chi phí và threat model ra sao?

## 25. Kế hoạch học và thử thách

Buổi 1 đọc mục 3–8, lập bảng count/offset và uaccess residual. Buổi 2 đọc mục 9–13, viết ADR chọn record replacement, so sánh với T11. Buổi 3 đọc từng callback mã kernel, chạy model và client compile, ghi giải thích đường lỗi. Buổi 4 nếu có guest, build và chạy client, so sánh sysfs/trace/errno; nếu chưa có ghi rõ phần còn nợ. Buổi 5 tự thiết kế ca debug cat lặp và test hai reader. Buổi 6 giải challenge binary, quiz, flashcard và interview mà không xem đáp án sớm.

Bằng chứng hoàn thành: bảng len/pos theo syscall, log count 0/1/64/65, chứng cứ EOF lần 5, giải thích vì sao zero byte không phải empty record, và một dự đoán bị bác bỏ được ghi vào sổ tay. Không tick runtime đã làm chỉ vì model PASS. Trong các lab phía dưới, mỗi gợi ý là một bước điều tra; chỉ đọc solution sau khi có dự đoán và bằng chứng. Bài phỏng vấn nên trả lời từ invariant, không chỉ nêu API.

## 26. Tóm tắt, tài liệu và bước tiếp

Một read/write tốt được định nghĩa bằng semantics rõ ràng và return value trung thực. User pointer không phải kernel pointer; uaccess residual báo phần chưa copy. Count, capacity, length, offset khác vai trò. T12 chọn snapshot-at-open và replacement toàn bộ; không hỗ trợ seek, không đảm bảo atomic concurrent shared fd, zero byte no-op. Test model trả lời câu hỏi về policy, client guest là mức kiểm chứng khác. Hãy đọc Linux 6.12 VFS, fs/read_write.c, fs/libfs.c, include/linux/uaccess.h, misc devices, man-pages read/write/open/dup. Đọc file với tag tương ứng kernel đích; không kết luận mọi kernel cùng cách implementation.

Bước tiếp T13 giải bài toán control path: làm sao app biết latest generation và xóa record không vô tình xóa bản mà writer mới cập nhật? Từ đó học UAPI layout, validation và compat 32/64. T14 dùng FIFO khác contract finite T12 để học blocking, EAGAIN, wait queue và readiness. Trước khi sang bài tiếp hãy có thể giải thích lại toàn bộ luồng từ app buffer qua uaccess đến commit và từ snapshot tới EOF bằng lời của chính bạn.
