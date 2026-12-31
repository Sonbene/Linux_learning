## 1. Mục tiêu: driver còn sống sau khi thiết bị biến mất

Một lỗi đặc biệt nguy hiểm trong kernel không nằm ở phép tính mà ở thời điểm sử dụng bộ nhớ. Từ T11 đến T14 ta đã xây device file, record hữu hạn, ioctl và FIFO. Bây giờ giả sử một tiến trình đang giữ fd khi thiết bị bị tháo hoặc bị vô hiệu hóa. File node có thể biến mất nhưng callback vẫn được gọi từ fd cũ. Nếu driver đã giải phóng vùng nhớ mà callback sử dụng thì lỗi use-after-free có thể làm hỏng dữ liệu của cả kernel, ngay cả khi người dùng không nhìn thấy lỗi tại lần chạy đầu tiên.

### Kết quả cần đạt

Bạn sẽ hoàn thiện P2 dạng module RAM có hai device: /dev/p2ctl quản lý vòng đời, /dev/labrec-p2 biểu diễn một instance record. Sau STOP, fd cũ trả ENODEV theo hợp đồng, không tự chuyển sang instance mới. Khi mọi fd cũ đóng, bộ nhớ instance cũ được giải phóng. START tạo instance có record rỗng. Một client thực tế kiểm tra 100 lần open và nhiều đường biên. Một model pthread chạy ngay trên máy thường để luyện chứng minh ownership mà không cần nạp kernel.

## 2. Vì sao đây là kỹ năng driver quan trọng?

Thiết bị USB, driver platform unbind, overlay Device Tree, lỗi firmware và hệ thống suspend có thể khiến nguồn dữ liệu không còn sẵn sàng trong khi tiến trình vẫn đang chạy. Kernel không thể yêu cầu mọi tiến trình đóng fd đồng thời rồi mới tháo hardware. Driver phải định nghĩa điều gì còn hợp lệ và tài nguyên nào cần sống đến thời điểm nào. Tính đúng gồm safety (không truy cập vùng đã free), liveness (không treo người đọc đang ngủ), semantics (errno và dữ liệu đúng hợp đồng). Ba điều này độc lập: chương trình không crash nhưng treo forever vẫn sai; chương trình trả ENODEV đúng nhưng worker ghi vào RAM đã free vẫn sai.

## 3. Kiến thức tiên quyết và liên hệ playlist

Đọc lại T10 về module_init/module_exit, T11 về VFS và fops, T12 về snapshot mỗi open, T13 về generation và exact command, T14 về mutex và wait queue. Bài này là phần luyện bổ sung có chủ đích, không xem video như bằng chứng cho một API cụ thể. Tài liệu chuẩn là kref, workqueue và VFS của Linux 6.12. Bài tập nâng cao với hardware thật yêu cầu driver bus thực tế; module RAM mô phỏng một phép STOP logic chứ không phải một cổng USB thật.

## 4. Ba vòng đời không đồng nhất

Một nhầm lẫn thường gặp là nói cả driver, device và fd đều cùng một object. Hãy tách rõ chương trình module chứa mã máy và static data, instance heap chứa state của một thiết bị, và open file description chứa private_data. Một module có thể tạo nhiều instance trong suốt thời gian được load. Mỗi open thành công làm tăng tham chiếu đến instance cụ thể. Việc dup một fd tăng tham chiếu open file description, không nhất thiết gọi open một lần nữa.

```flow
Module code | fops và hàm destroy phải tồn tại trong lúc callback chạy
Published instance | active trỏ tới object A và giữ một reference
Open description | session tham chiếu A, chứa snapshot riêng
Process fd | fd hoặc dup cùng tham chiếu description
STOP | active trở thành NULL; A offline nhưng còn reference
Last release | session cuối put A; destroy mới free A
```

| Đối tượng | Owner điển hình | Kết thúc khi |
|---|---|---|
| Module text | Module loader và fops owner | Không còn module reference và unload hợp lệ |
| Instance | Published owner và open sessions | Last kref_put |
| Session | Open file description | release của VFS |
| Node | misc device registration | misc_deregister |

Đừng dùng thời gian node tồn tại để suy ra heap object còn sống. Node là đường vào, không phải khóa hay reference count.

## 5. Module reference không phải device reference

Trong struct file_operations, .owner = THIS_MODULE cho phép kernel giữ reference module khi dùng fops. Một rmmod thông thường sẽ bị từ chối nếu open file còn giữ module. Thiết lập này bảo vệ text và static data khi unload; không tự biết rằng d->latest hoặc driver data bị cấp phát động rồi được destroy bởi remove. Driver có thể bị unbind trong khi module vẫn resident. Một module quản lý nhiều thiết bị có thể remove A nhưng tiếp tục vận hành B. Vì thế phải có chiến lược reference cho từng instance.

Không dùng force unload để kiểm chứng safety. Force unload cố ý phá hợp đồng reference và có thể dẫn đến kernel crash. Test STOP luôn thực hiện trong module vẫn load, để kiểm tra vòng đời instance thật sự, không lẫn với việc kiểm tra loader.

## 6. Kref từ nguyên lý đến quy tắc sở hữu

kref chứa bộ đếm tham chiếu; kref_init khởi tạo một owner. kref_get chỉ hợp lệ khi caller đã sở hữu reference hoặc việc lấy reference được đồng bộ với owner hợp lệ. kref_put giảm count và gọi release callback khi đến zero. kref không phải mutex và không bảo vệ nội dung record khỏi cập nhật đồng thời. Nó chỉ bảo vệ tuổi thọ object. Nếu pointer đã dangling, việc gọi kref_get lên pointer đó cũng là truy cập sai, dù hàm tăng count có atomic.

### Ví dụ lỗi giữa lookup và get

```c
/* Minh họa lỗi; KHÔNG dùng trong driver. */
d = active;
/* CPU B: active=NULL, kref_put(d), kfree(d) */
kref_get(&d->ref);
```

Cửa sổ giữa hai dòng mới là vấn đề. Không thể sửa bằng việc thêm msleep, volatile hay kiểm tra d != NULL lần thứ hai. Dữ liệu có thể được allocator tái sử dụng tại đúng địa chỉ đó. Phải đồng bộ cả lookup lẫn việc lấy reference. Trong P2 gate là mutex bảo vệ active; STOP cũng cần gate trước khi detach. Sau khi lấy được reference, session giữ object an toàn cho tới release. Một thiết kế khác có thể dùng RCU kết hợp refcount_inc_not_zero và protocol lifetime thích hợp, nhưng không nên đưa RCU vào driver đầu tiên khi mutex đã đủ.

## 7. State machine: đóng cửa trước, dọn dẹp sau

Dùng hai trạng thái online/offline cho instance; global active biểu diễn object hiện được publish. Không tái kích hoạt object đã offline. Một START mới cấp phát object mới. Nhờ đó fd cũ không thể tình cờ đọc record của thế hệ mới. generation của T13 là version của record bên trong một instance, không phải ID toàn cục của thiết bị.

```flow
START | Khởi tạo mutex, kref, work, record; cấp owner
Publish | Đặt active dưới gate, đăng ký cửa vào
Online | open có thể lấy reference; write có thể commit
STOP | Set offline dưới lock và bỏ active dưới gate
Drain | misc_deregister; cancel_work_sync ngoài state lock
Zombie RAM | Chỉ còn session đã tồn tại; I/O từ chối
Free | Last session release hoặc owner put cuối
```

Sự kiện remove gồm nhiều bước có quan hệ thứ tự. Không gọi kfree ngay sau misc_deregister. Deregister đóng đường lookup device tương lai, không thu hồi fd đã trả cho ứng dụng. Xác định thứ tự các hành động bằng câu hỏi: sau bước này có nguồn nào còn tạo reference mới hay queue công việc mới không?

## 8. Lập bảng quyền sở hữu

| Trạng thái | Published owner | Session R | Session W | Tổng reference |
|---|---:|---:|---:|---:|
| START | 1 | 0 | 0 | 1 |
| open R | 1 | 1 | 0 | 2 |
| open W | 1 | 1 | 1 | 3 |
| STOP đã drain | 0 | 1 | 1 | 2 |
| close R | 0 | 0 | 1 | 1 |
| close W | 0 | 0 | 0 | 0 |

Nếu R gọi dup, VFS giữ description cho đến khi cả hai numeric fd được đóng; bảng session không đổi ở thời điểm dup. Sau STOP nếu START tạo B, B có một reference riêng và không được cộng vào cột A. Hãy tự tính trường hợp close W trước STOP: count giảm còn 2; STOP bỏ owner còn 1; R release cuối kích hoạt destroy. Dù thứ tự của các close thay đổi, destroy đúng một lần.

```formula
Lifetime của instance A :: refs = owner + sessions :: Đếm owner được publish và các session sở hữu reference, không đếm numeric fd sau dup.
Sau open R và W :: refs = 1 + 1 + 1 = 3 :: STOP bỏ 1 owner; còn 2 session.
Sau close hai session :: refs = 2 − 1 − 1 = 0 :: Reference cuối kích hoạt release đúng một lần.
```

## 9. Locking: bảo vệ cái gì và theo thứ tự nào?

P2 sử dụng control_lock tuần tự hóa START và STOP để hai ioctl quản lý không đan xen. gate bảo vệ global active và quyền lấy reference. lock bên trong instance bảo vệ offline, record, generation, và work_runs. Không cần giữ control_lock trong data read/write: session đã có reference riêng. Các đường cần cả gate lẫn instance lock luôn đi gate trước, rồi lock. Worker chỉ lấy instance lock.

### Vì sao không gọi misc_register dưới gate?

misc subsystem có khóa nội bộ khi quản lý danh sách và gọi open callback. Nếu giữ gate rồi gọi API cần khóa misc core trong khi open giữ khóa misc core và đợi gate, tạo vòng chờ. Do đó P2 không giữ gate khi gọi register/deregister. Control lock chỉ dành cho lifecycle; data_open không lấy control lock. Việc publish trước misc_register an toàn trong mô hình C này vì chưa có device mới được đăng ký; nếu register thất bại, active được bỏ và owner put. Khởi tạo toàn bộ fields trước khi publish, tránh reader quan sát mutex chưa init.

## 10. Định nghĩa điều gì xảy ra với I/O đang chạy

Một read vào immutable snapshot nếu đã kiểm tra offline=false có thể tiếp tục copy sang user trong khi STOP bắt đầu; session vẫn giữ RAM. Read kiểm tra offline sau STOP thì trả -ENODEV kể cả đã từng đến EOF. Đây là một hợp đồng được chọn rõ ràng, không phải bắt mọi callback dừng tức thì tại cùng một đồng hồ. Một write copy staged bytes từ user ngoài state lock, sau đó lấy lock, kiểm offline và mới commit. Nếu STOP thắng lock, write không commit. Một ioctl GET_STATS đã tạo snapshot trước STOP có thể copy kết quả sau STOP; CLEAR kiểm version, generation và offline dưới lock tại commit. Các lỗi validation trước commit có thể xuất hiện trước ENODEV; client kiểm cụ thể với request hợp lệ.

```flow
Thread W | copy_from_user vào staged RAM; có thể ngủ hoặc fault
STOP | Lấy gate rồi instance lock, set offline, detach
Thread W | Lấy instance lock, thấy offline; trả ENODEV
Worker | Được cancel hoặc kết thúc sau khi lock được nhả
Owner drop | Sau drain; session W còn giữ instance
Close W | VFS release; kref_put có thể free cuối
```

## 11. Workqueue và nguồn bất đồng bộ

Work item nhúng trong object, callback dùng container_of để tìm instance. schedule_work có thể chạy ngay trên CPU khác hoặc hợp nhất nhiều yêu cầu đã pending. Không coi work_runs là number of writes: schedule_work không tạo một ticket cho mỗi call. Trong lab nó chỉ là audit biểu diễn công việc bất đồng bộ, không bảo đảm mọi record được xử lý. Worker dùng mutex và kiểm offline trước cập nhật. STOP ngăn mọi enqueue mới bằng chính lock bảo vệ offline. Sau khi bỏ lock, cancel_work_sync chờ công việc đã queue/running kết thúc. Chỉ khi drain xong mới bỏ owner reference.

Sai lầm: gọi cancel_work_sync trong khi giữ mutex mà worker cần. Nếu worker đang đợi mutex đó và STOP đợi worker, cả hai không thể tiến triển. Một sai lầm khác: cancel trước khi offline rồi để một writer queue lại work sau cancel. Phải chứng minh cửa vào tất cả producer đã đóng, kể cả IRQ, timer, callback tự requeue nếu chúng tồn tại. T15 không có IRQ/timer; đừng suy việc cancel một work item đủ cho mọi hardware.

## 12. Khi FIFO có blocked reader, cần làm thêm gì?

P2 hiện tại là finite snapshot không có wait blocking vì thiếu dữ liệu: read trả EOF. Với T14 FIFO, read có thể ngủ ở wait_event_interruptible khi empty; STOP phải set offline rồi wake_up_interruptible (hoặc wake tất cả waiter theo thiết kế). Điều kiện thức dậy cần gồm data available OR offline, nếu không thread tỉnh dậy rồi ngủ tiếp. Read kiểm lại predicate dưới lock. Poll phải báo terminal condition phù hợp (POLLERR/POLLHUP theo hợp đồng; nhớ phân biệt dữ liệu đang còn có thể drain với từ chối ngay). Writer cũng có thể chờ space, cần thức dậy. Không gọi wake trước khi publish state và không chỉ dựa vào một cờ global thiếu đồng bộ.

## 13. Quan hệ phần cứng: từ virtual STOP tới remove thật

Driver thật có thể sở hữu GPIO descriptors, IRQ, mapped MMIO, clock, regulator, DMA buffer và workqueue. Các tham chiếu còn sống có thể giữ struct instance nhưng không được phép tiếp tục truy cập MMIO sau iounmap hoặc sau khi bus mất thiết bị. Thông thường cần ngăn path mới, vô hiệu hóa nguồn interrupt, synchronize IRQ theo API thích hợp, chặn timer/work, dừng DMA và xác nhận hardware thật sự ngừng truy cập memory, sau đó giải phóng tài nguyên theo dependency. Thứ tự chính xác phụ thuộc subsystem và datasheet. devm_* giúp quản lý release của tài nguyên gắn device; không kéo dài bất kỳ resource đó theo fd cũ. Không dùng kref làm lý do để đọc thanh ghi đã bị unmap.

## 14. Hợp đồng giao tiếp P2

Node quản lý có quyền 0600; P2_START và P2_STOP là ioctl không có payload. START khi đã online trả EBUSY, STOP khi không có instance trả ENODEV. Data node dùng ABI fixed-width của T13. Record tối đa 64 byte, không dùng strlen; payload có thể chứa NUL. Mỗi open snapshot tại thời điểm open, write thay latest all-or-none, read finite theo ppos. GET_STATS là version record hiện tại, CLEAR có expected_generation. Một client không thể suy hiện trạng từ snapshot; hai thứ có mục đích khác nhau.

| Thao tác | Điều kiện | Kết quả |
|---|---|---|
| START | active không tồn tại | Device mới, record rỗng |
| STOP | active tồn tại | Unpublish và drain |
| read fd cũ | Instance offline | ENODEV |
| read fd mới | Snapshot rỗng | EOF, 0 |
| write 65 byte | Vượt capacity | EMSGSIZE |
| CLEAR stale | Generation không khớp | EAGAIN |

## 15. Mã nguồn hoàn chỉnh: shared ABI

Download gói lab rồi vào labs/t15. Header record.h và rec_uapi.h được giữ giống các tuần trước để sử dụng lại logic đã kiểm thử. p2_uapi.h thêm control commands, không đổi struct ABI. Đọc header trước để xác định biến nào thuộc userspace, biến nào chỉ có trong kernel. Cột size/padding của T13 vẫn áp dụng.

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

```c
/* SPDX-License-Identifier: GPL-2.0 WITH Linux-syscall-note */
#ifndef ELM_P2_UAPI_H
#define ELM_P2_UAPI_H
#include "rec_uapi.h"
#define P2_START _IO('L', 0)
#define P2_STOP _IO('L', 1)
#endif
```

## 16. Mã nguồn hoàn chỉnh: kernel module

Đọc code theo nhóm: cấp phát, open và release, read/write/ioctl, register và shutdown, file_operations. Kernel build cần đúng headers, chạy trong VM bỏ được. Giải thích đặc biệt: nonseekable_open đặt chế độ file không seek; private_data ban đầu được misc core đặt thành miscdevice, P2 thay bằng session riêng sau khi open thành công. Khi open thất bại, code giải phóng session chưa publish và không có release của session đó. destroy chỉ kfree instance vì STOP đã drain work; không gọi unregister từ last put, tránh interdependence. Trong data_write, rec_replace chỉ dùng staged RAM sau successful usercopy. Không copy pointer user vào object dùng lâu dài.

```c
// SPDX-License-Identifier: GPL-2.0
/* Finite record teaching driver; load only in an isolated Linux VM. */
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/mutex.h>
#include <linux/kref.h>
#include <linux/slab.h>
#include <linux/uaccess.h>
#include <linux/workqueue.h>
#include <linux/compat.h>
#include "record.h"
#include "p2_uapi.h"

struct instance {
    struct kref ref;
    struct mutex lock;
    struct work_struct work;
    struct record latest;
    __u64 generation;
    unsigned int work_runs;
    bool offline;
};
struct session {
    struct instance *dev;
    struct record snapshot;
};
static DEFINE_MUTEX(control_lock);
static DEFINE_MUTEX(gate);
static struct instance *active; /* Owns one reference while published. */

static void destroy(struct kref *ref)
{
    struct instance *d = container_of(ref, struct instance, ref);
    kfree(d);
}
static void audit_work(struct work_struct *work)
{
    struct instance *d = container_of(work, struct instance, work);
    mutex_lock(&d->lock);
    if (!d->offline)
        ++d->work_runs;
    mutex_unlock(&d->lock);
}

static int data_open(struct inode *inode, struct file *f)
{
    struct session *s;
    int ret;
    if (f->f_flags & O_APPEND)
        return -EINVAL;
    ret = nonseekable_open(inode, f);
    if (ret)
        return ret;
    s = kzalloc(sizeof(*s), GFP_KERNEL);
    if (!s)
        return -ENOMEM;
    mutex_lock(&gate);
    if (!active) {
        mutex_unlock(&gate);
        kfree(s);
        return -ENODEV;
    }
    s->dev = active;
    kref_get(&s->dev->ref); /* Pointer lookup + get protected together. */
    mutex_lock(&s->dev->lock);
    s->snapshot = s->dev->latest;
    mutex_unlock(&s->dev->lock);
    mutex_unlock(&gate);
    f->private_data = s;
    return 0;
}
static int data_release(struct inode *inode, struct file *f)
{
    struct session *s = f->private_data;
    (void)inode;
    kref_put(&s->dev->ref, destroy);
    kfree(s);
    return 0;
}
static ssize_t data_read(struct file *f, char __user *buf,
                         size_t n, loff_t *pos)
{
    struct session *s = f->private_data;
    bool dead;
    mutex_lock(&s->dev->lock);
    dead = s->dev->offline;
    mutex_unlock(&s->dev->lock);
    /* A read admitted before STOP may finish against immutable RAM. */
    if (dead)
        return -ENODEV;
    return simple_read_from_buffer(buf, n, pos, s->snapshot.bytes,
                                   s->snapshot.len);
}
static ssize_t data_write(struct file *f, const char __user *buf,
                          size_t n, loff_t *pos)
{
    struct instance *d = ((struct session *)f->private_data)->dev;
    unsigned char staged[REC_CAP];
    ssize_t ret;
    (void)pos;
    if (n > REC_CAP)
        return -EMSGSIZE;
    if (f->f_flags & O_APPEND)
        return -EINVAL;
    if (n && copy_from_user(staged, buf, n))
        return -EFAULT;
    mutex_lock(&d->lock);
    if (d->offline) {
        ret = -ENODEV;
    } else if (!n) {
        ret = 0;
    } else {
        rec_replace(&d->latest, staged, n);
        ++d->generation;
        /* All enqueues are gated by the same state lock as STOP. */
        schedule_work(&d->work);
        ret = n;
    }
    mutex_unlock(&d->lock);
    return ret;
}
static long data_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    struct instance *d = ((struct session *)f->private_data)->dev;
    void __user *p = (void __user *)arg;
    struct rec_stats stats;
    struct rec_clear req;
    long ret = 0;
    switch (cmd) {
    case REC_GET_STATS:
        if (!(f->f_mode & FMODE_READ))
            return -EBADF;
        memset(&stats, 0, sizeof(stats));
        mutex_lock(&d->lock);
        if (d->offline)
            ret = -ENODEV;
        else {
            stats.generation = d->generation;
            stats.version = REC_ABI_VERSION;
            stats.len = d->latest.len;
            stats.capacity = REC_CAP;
        }
        mutex_unlock(&d->lock);
        if (ret)
            return ret;
        return copy_to_user(p, &stats, sizeof(stats)) ? -EFAULT : 0;
    case REC_CLEAR:
        if (!(f->f_mode & FMODE_WRITE))
            return -EBADF;
        if (copy_from_user(&req, p, sizeof(req)))
            return -EFAULT;
        if (req.version != REC_ABI_VERSION || req.reserved)
            return -EINVAL;
        mutex_lock(&d->lock);
        if (d->offline)
            ret = -ENODEV;
        else if (req.expected_generation != d->generation)
            ret = -EAGAIN;
        else {
            memset(&d->latest, 0, sizeof(d->latest));
            ++d->generation;
        }
        mutex_unlock(&d->lock);
        return ret;
    default:
        return -ENOTTY;
    }
}

static const struct file_operations data_fops = {
    .owner = THIS_MODULE,
    .open = data_open, .release = data_release,
    .read = data_read, .write = data_write, .unlocked_ioctl = data_ioctl,
#ifdef CONFIG_COMPAT
    .compat_ioctl = compat_ptr_ioctl,
#endif
};
static struct miscdevice data_dev = {
    .minor = MISC_DYNAMIC_MINOR, .name = "labrec-p2",
    .fops = &data_fops, .mode = 0600,
};

/* Called only with control_lock; never hold gate while misc core locks. */
static int start(void)
{
    struct instance *d;
    int ret;
    if (active)
        return -EBUSY;
    d = kzalloc(sizeof(*d), GFP_KERNEL);
    if (!d)
        return -ENOMEM;
    kref_init(&d->ref);
    mutex_init(&d->lock);
    INIT_WORK(&d->work, audit_work);
    mutex_lock(&gate);
    active = d;
    mutex_unlock(&gate);
    data_dev.minor = MISC_DYNAMIC_MINOR;
    ret = misc_register(&data_dev);
    if (ret) {
        mutex_lock(&gate);
        active = NULL;
        mutex_unlock(&gate);
        kref_put(&d->ref, destroy);
    }
    return ret;
}
static int stop(void)
{
    struct instance *d;
    mutex_lock(&gate);
    d = active;
    if (!d) {
        mutex_unlock(&gate);
        return -ENODEV;
    }
    mutex_lock(&d->lock);
    d->offline = true;
    active = NULL;
    mutex_unlock(&d->lock);
    mutex_unlock(&gate);
    misc_deregister(&data_dev);
    /* Worker needs d->lock: do not wait while holding it. */
    cancel_work_sync(&d->work);
    /* Last open session, not necessarily STOP, releases the object. */
    kref_put(&d->ref, destroy);
    return 0;
}
static long ctl_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    int ret;
    (void)arg;
    if (cmd != P2_START && cmd != P2_STOP)
        return -ENOTTY;
    if (!(f->f_mode & FMODE_WRITE))
        return -EBADF;
    mutex_lock(&control_lock);
    ret = cmd == P2_START ? start() : stop();
    mutex_unlock(&control_lock);
    return ret;
}
static const struct file_operations ctl_fops = {
    .owner = THIS_MODULE, .unlocked_ioctl = ctl_ioctl,
#ifdef CONFIG_COMPAT
    .compat_ioctl = ctl_ioctl,
#endif
};
static struct miscdevice ctl_dev = {
    .minor = MISC_DYNAMIC_MINOR, .name = "p2ctl",
    .fops = &ctl_fops, .mode = 0600,
};
static int __init p2_init(void) { return misc_register(&ctl_dev); }
static void __exit p2_exit(void)
{
    mutex_lock(&control_lock);
    if (active)
        stop();
    mutex_unlock(&control_lock);
    misc_deregister(&ctl_dev);
}
module_init(p2_init);
module_exit(p2_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM P2 finite record, explicit stop and reference lifetime");
```

## 17. Mô hình host: kiểm chứng ownership, không phải kernel

Model pthread mô phỏng lookup, refcount và restart; code không gọi kernel kref hoặc misc subsystem. Việc model chạy đúng cho phép phát hiện một số sai sót trong logic thiết kế trước khi cần VM, nhưng không chứng minh lịch CPU trong kernel, error unwinding, uaccess và module unloading. Hãy đọc assertion đếm số object freed và liên hệ bảng ownership.

```c
/* Ownership model, not kernel kref or workqueue runtime. */
#include <assert.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
struct object { unsigned refs, serial; bool offline; };
static pthread_mutex_t gate = PTHREAD_MUTEX_INITIALIZER;
static struct object *active;
static unsigned serial, destroyed;
static void start(void)
{
    assert(pthread_mutex_lock(&gate) == 0);
    assert(!active);
    active = calloc(1, sizeof(*active));
    assert(active);
    active->refs = 1;
    active->serial = ++serial;
    assert(pthread_mutex_unlock(&gate) == 0);
}
static struct object *get(void)
{
    assert(pthread_mutex_lock(&gate) == 0);
    struct object *o = active;
    if (o) { assert(o->refs); ++o->refs; }
    assert(pthread_mutex_unlock(&gate) == 0);
    return o;
}
static void put_locked(struct object *o)
{
    assert(o->refs);
    if (!--o->refs) {
        assert(o->offline);
        ++destroyed;
        free(o);
    }
}
static void put(struct object *o)
{
    assert(pthread_mutex_lock(&gate) == 0);
    put_locked(o);
    assert(pthread_mutex_unlock(&gate) == 0);
}
static void stop(void)
{
    assert(pthread_mutex_lock(&gate) == 0);
    struct object *o = active;
    assert(o);
    o->offline = true;
    active = NULL;
    put_locked(o);
    assert(pthread_mutex_unlock(&gate) == 0);
}
static void *opener(void *unused)
{
    (void)unused;
    for (unsigned i=0; i<50; ++i) {
        struct object *o = get();
        assert(o && o->serial == 2);
        put(o);
    }
    return NULL;
}
int main(void)
{
    pthread_t a,b;
    start();
    struct object *held = get();
    assert(held && held->refs == 2);
    stop();
    assert(!get() && held->offline && destroyed == 0);
    start();
    assert(pthread_create(&a,NULL,opener,NULL) == 0);
    assert(pthread_create(&b,NULL,opener,NULL) == 0);
    assert(pthread_join(a,NULL) == 0 && pthread_join(b,NULL) == 0);
    assert(held->serial == 1 && held->offline && destroyed == 0);
    put(held);
    assert(destroyed == 1);
    stop();
    assert(destroyed == 2);
    assert(pthread_mutex_destroy(&gate) == 0);
    puts("PASS: held lifetime, restart, 100 opens and exactly two frees (model)");
}
```

## 18. Client thực sự dùng syscall

Client kiểm được payload binary, 64/65 bytes, stale CLEAR, held fd, START mới và hai thread mỗi thread 50 open-read-close. Một pass có giá trị chỉ khi module được build, load và node thực tồn tại. Assert thất bại sẽ dừng client; khi đó không chạy tiếp trên state đang dang dở, ghi lại lỗi, đóng tiến trình, khôi phục snapshot nếu cần.

```c
/* Dedicated disposable-VM lab only; assumes fresh idle module. */
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>
#include "p2_uapi.h"
static const char *node = "/dev/labrec-p2";
static void *openers(void *arg)
{
    (void)arg;
    for (unsigned i=0;i<50;++i) {
        int fd=open(node,O_RDONLY);
        assert(fd>=0);
        char b[4];
        assert(read(fd,b,sizeof b)==0); /* New generation is empty. */
        assert(close(fd)==0);
    }
    return NULL;
}
int main(void)
{
    int ctl=open("/dev/p2ctl",O_RDWR);
    assert(ctl>=0 && ioctl(ctl,P2_START,0UL)==0);
    assert(ioctl(ctl,P2_START,0UL)==-1 && errno==EBUSY);
    int w=open(node,O_RDWR);
    unsigned char p[65]={0,0xff,0x41,0x7f}, out[4];
    assert(w>=0 && write(w,p,0)==0);
    assert(write(w,p,64)==64);
    assert(write(w,p,65)==-1 && errno==EMSGSIZE);
    assert(write(w,p,4)==4);
    int r=open(node,O_RDONLY);
    assert(r>=0);
    struct rec_stats s;
    assert(ioctl(w,REC_GET_STATS,&s)==0 && s.len==4 && s.reserved==0);
    assert(write(w,"Z",1)==1);
    struct rec_clear c={s.generation,REC_ABI_VERSION,0};
    assert(ioctl(w,REC_CLEAR,&c)==-1 && errno==EAGAIN);
    for (unsigned i=0;i<4;++i) assert(read(r,out+i,1)==1);
    assert(!memcmp(out,p,4) && read(r,out,1)==0);
    assert(ioctl(ctl,P2_STOP,0UL)==0);
    assert(read(r,out,1)==-1 && errno==ENODEV);
    assert(write(w,p,1)==-1 && errno==ENODEV);
    assert(ioctl(w,REC_GET_STATS,&s)==-1 && errno==ENODEV);
    int miss=open(node,O_RDONLY);
    assert(miss<0 && (errno==ENOENT || errno==ENXIO || errno==ENODEV));
    assert(ioctl(ctl,P2_START,0UL)==0);
    pthread_t a,b;
    assert(pthread_create(&a,NULL,openers,NULL)==0);
    assert(pthread_create(&b,NULL,openers,NULL)==0);
    assert(pthread_join(a,NULL)==0 && pthread_join(b,NULL)==0);
    assert(read(r,out,1)==-1 && errno==ENODEV);
    assert(close(r)==0 && close(w)==0);
    assert(ioctl(ctl,P2_STOP,0UL)==0);
    assert(close(ctl)==0);
    puts("PASS: P2 finite ABI, held fd, restart, 100 opens");
}
```

```makefile
obj-m += p2.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: module client check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: p2_client
p2_client: client.c p2_uapi.h rec_uapi.h
	$(HOSTCC) $(UCFLAGS) -pthread $< -o $@
p2_model: model.c
	$(HOSTCC) $(UCFLAGS) -pthread $< -o $@
check: p2_model
	./p2_model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f p2_client p2_model
```

## 19. Lab 1: dự đoán, chạy model và làm phản chứng

Trên Linux userspace không cần root:
```bash
cd labs/t15
make check client
```
Dự đoán count của hai object sau START mới nhưng fd cũ còn giữ. Đọc PASS của model, kiểm exit code. Dùng bản sao riêng, thay một nhánh reference trong model rồi chạy lại (không sửa bản gốc). Nếu bỏ get của một session, invariant sẽ sai hoặc sanitizer có thể bắt lỗi; không chạy biến thể sai trong kernel. Hãy phục hồi bản sao ngay sau khi quan sát, giải thích tại sao một test chạy đúng do timing không phải chứng minh race không tồn tại.

## 20. Lab 2: STOP và restart trong VM

Dùng guest có snapshot, devtmpfs/udev và matching headers. Không chạy lệnh nạp module trên host đang sử dụng.
```bash
uname -r
test -d "/lib/modules/$(uname -r)/build"
make module client
modinfo ./p2.ko
sudo insmod ./p2.ko
ls -l /dev/p2ctl
sudo timeout 15s ./p2_client
sudo dmesg | tail -n 40
sudo rmmod p2
```
Kỳ vọng client thông báo thành công; đó là expected output, không phải log từ một board đã chạy. Nếu /dev/p2ctl thiếu, đối chiếu devtmpfs và kernel log, không đoán major/minor. Nếu timeout, kiểm thread nào bị treo, giữ log, đừng force unload. Khi exit client thành công, cả hai phiên đóng và device STOP; rmmod thông thường có thể thực hiện. Sau rmmod kiểm /sys/module/p2 không tồn tại.

## 21. Lab 3: timeline và race review

Mục tiêu là phân tích ít nhất ba lịch khác nhau trước khi mở VM. Lịch một: open có gate, STOP đợi; open lấy ref rồi snapshot, STOP mới detach. Lịch hai: STOP có gate, active=NULL, open đến sau thấy không có object. Lịch ba: write stage xảy ra trước STOP nhưng lock đến sau; không commit. Thêm lịch work chạy trước và sau khi offline được set. Với mỗi lịch, đánh dấu reference, lock, điểm linearization và lỗi có thể trả. Dùng client thật kiểm các trường hợp tuần tự đã có, sau đó đề xuất mở rộng race giữa nhiều người mở mới và STOP. Cần phân biệt EBUSY từ START, ENODEV từ callback và ENOENT do pathname chưa tồn tại.

## 22. Debugging scenario: crash sau remove dù rmmod đã bị chặn

Giả định driver cũ dùng .owner nhưng remove kfree driver_data ngay sau misc_deregister. App R đang giữ fd, gọi ioctl metadata sau remove. Log có thể là KASAN slab-use-after-free, hoặc lỗi im lặng. Không đoán allocator hay stack cụ thể. Tái tạo bằng sơ đồ ownership trên host model trước; trong guest dành riêng nếu cần chạy bản lỗi có KASAN và snapshot, không thử trên host. Câu hỏi đầu tiên: pointer được lấy tại open, reference nào giữ nó, đường cuối free ở đâu? Tiếp theo: có callback đang chạy hoặc công việc pending vẫn chứa pointer không? Fix không phải rải NULL check, mà giữ lifetime đúng và đánh dấu terminal state. Kiểm bằng regression held fd cũ, restart, unload bình thường.

## 23. Independent challenge: thực hiện review teardown FIFO

Không mở lời giải ngay. Dựa T14, viết pseudocode remove FIFO có reader/writer blocking, poll và worker. Liệt kê 6 nguồn reference/producer và thứ tự disable. Dự đoán return của 2 waiter đã ngủ. Sau đó thử vẽ một deadlock nếu giữ state lock trong cancel_work_sync. Deliverable là timeline và 5 invariant, không cần nạp module mới. Nếu muốn code thật, test lần lượt model host, VM với timeout và chỉ nâng cấp khi có snapshot.

## 24. Engineering Mindset – Tư duy kỹ sư

Independent: trước chạy client, hãy xác định contract của read đã được admit trước STOP và sau STOP; không ghi một yêu cầu mơ hồ như tất cả I/O dừng ngay. Guided: nếu sai, xem thứ tự lock lookup-get và phân biệt owner với session. AI-Assisted: yêu cầu AI review đoạn open/stop, đưa ra lịch giữa hai CPU và chứng minh không có dereference sau free; kiểm lại với tài liệu kref/workqueue. Nếu AI đề nghị dùng atomic pointer hoặc cancel_work_sync trong mutex, tự dựng lịch phản ví dụ. Chỉ chấp nhận patch kèm invariant, test tái lập và cleanup. Một senior engineer cân nhắc độ phức tạp, latency teardown, workload, code review và observability; không chọn RCU chỉ vì tên nó có vẻ chuyên nghiệp.

## 25. Interview, checklist, quiz và flashcards

Tập trả lời không nhìn code: vì sao .owner không ngăn remove? kref_get có thể gọi từ pointer tùy ý không? Khi nào reference count bằng zero? misc_deregister có đóng fd đang mở không? Hãy giải thích lock inversion và worker self-requeue. Sau đó làm phần quiz, đánh dấu checklist của bài; dùng flashcards để ôn lại ở lần học tiếp theo. Ghi vào journal một lịch race bạn từng hiểu sai, lý do và test mới.

## 26. Tổng kết, tài liệu và bước tiếp theo

Teardown là protocol chứ không chỉ là hàm giải phóng. Publish object sau init, lấy reference atomically với lookup, detach trước drain, cấm producer mới, trả terminal error hợp đồng, free tại last put. Tài liệu kref, workqueue, VFS và misc framework đi cùng lab. T16 biến các invariant thành evidence tái lập, tổ chức test failure, regression và review release. Phần RAM không xác nhận remove hardware; khi làm board thật phải đọc bus lifecycle và thiết kế quyền sở hữu riêng cho resource vật lý.
