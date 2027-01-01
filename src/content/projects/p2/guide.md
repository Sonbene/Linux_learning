## Bài toán: một file đặc biệt không phải file thường

P2 thể hiện kỹ năng kernel driver căn bản: userspace mở device node, gọi read/write/ioctl, kernel gọi callbacks của driver qua VFS. Driver giữ một record nhị phân tối đa 64 byte trong RAM. Đây là thiết bị teaching, không truy cập MMIO hay peripheral. Phải định nghĩa chính xác record semantics, lifetime, lock và ABI rồi mới đưa vào guest. T11 là mẫu cơ chế character device; T12–16 mở rộng thành các contracts riêng. /dev/labrec snapshot, control ioctl, FIFO và /dev/p2ctl lifecycle không phải cùng binary. Không giả định mọi test của chúng chạy được trên một device.

## Kiến trúc và ownership

```flow
Userspace client | fd, byte buffer, ioctl command và expected errno
VFS | struct file, file position, file_operations
cdev and device registration | dev_t mapping và publication/lifecycle
open / release | Per-open private snapshot hoặc reference tới object
write / read / ioctl | Validate inputs, copy boundary, lock và commit
record | Global latest bytes + length; snapshot không rách
remove / teardown | Stop new opens, quiesce callbacks, release refs cuối
```

Một descriptor trỏ vào struct file thông qua fd table của process. dup có thể chia sẻ open file description; hai open riêng không nhất thiết chia sẻ f_pos/private_data. cdev ánh xạ major/minor với fops; device model tạo sysfs/device node theo cơ chế cấu hình. File node tồn tại không chứng minh driver probe thành công; kiểm inode/device identity và actual open. Gỡ publication không làm mất tất cả reference ngay lập tức.

## Record contract và copy boundary

T12 giữ latest record, mỗi reader snapshot riêng. Write 0 không thay state; count 1..64 copy toàn bộ từ user vào buffer tạm; nếu lỗi residual, trả -EFAULT và không commit. >64 trả -EMSGSIZE. Khi commit, lock bảo vệ record bytes và len; zero phần còn lại để không lộ dữ liệu cũ. Reader snapshot private sao chép latest ở thời điểm open/theo contract, sau đó read tại offset; đọc <= count và remaining, cập nhật position theo bytes đã copy. EOF là 0 khi offset tới snapshot len. Phải đọc source cụ thể: một driver có thể quy định khác, không suy POSIX file thường lên mọi device.

| Phép thử | Expected | State |
|---|---|---|
| write n=0 | 0 | latest giữ nguyên |
| write n=65 | -EMSGSIZE | không đụng payload user |
| partial copy_from_user | -EFAULT | no commit |
| write 4 bytes NUL FF 41 7F | 4 | len=4, tail zero |
| read snapshot 2 rồi 2 | 2, 2, 0 | offset tăng, không lẫn writer mới |
| read residual 2/4 | 2 nếu đã chuyển 2 | offset tăng đúng bytes |
| ioctl lạ | -ENOTTY | state không đổi |

```formula
Read length :: n = min(count, snapshot_len - pos) :: Kiểm pos>=len trước; không trừ unsigned underflow.
Actual copy :: copied = n - residual :: Nếu copied=0 vì fault, errno; nếu chuyển một phần, cập nhật pos đúng copied theo contract.
ABI width :: sizeof(__u32) = 4 bytes :: Không dùng unsigned long cho width cố định.
```

copy_to_user/from_user trả số byte chưa copy, không phải errno trực tiếp; dereference con trỏ userspace trong kernel sai về protection/fault/lifetime. Các hàm copy có thể sleep tùy context, không gọi dưới spinlock nếu có thể sleep. Nên copy ngoài lock khi phù hợp và commit atomically, hoặc dùng private snapshot để không giữ lock trong page fault. Cố định lock order và scope. Không dùng sizeof(pointer) làm payload size.

## ioctl là giao thức, không phải function gọi từ user

T13 dùng fixed-width UAPI layout, command macro _IO/_IOR/_IOW/_IOWR gắn direction và size theo convention. Kernel handler so exact command, version/reserved fields, copy đúng chiều và xác minh generation khi compare-clear. GET_STATS snapshot metadata copy_to_user; CLEAR copy_from_user, validate rồi commit theo lock. Unknown command trả ENOTTY. Không tin size từ client thay cho compile-time ABI; compat cần phân tích layout và pointer width. Không đổi struct cũ một cách silently incompatible.

Cần phân biệt return 0 của ioctl thành công với số bytes thực chuyển của read/write. Nếu AI đề xuất kiểm chỉ _IOC_NR, phản ví dụ command có cùng number nhưng size/direction khác phải reject. Nếu snapshot stats thay đổi sau unlock và copy ra user, đó là consistent snapshot tại một thời điểm, không phải guarantee không biến động.

## Concurrency: snapshot không cùng contract với FIFO

Latest-wins record có thể bỏ intermediate generations mà không sai nếu requirement chỉ latest. FIFO competing readers yêu cầu record dequeue đúng một lần, order tại điểm pop, not order printf sau unlock. T14 tách FIFO; wait_event/poll dựa predicate queue nonempty hoặc terminal; wakeup không thay state condition. Mutex lock bảo vệ head/used/record; blocking waiter phải recheck predicate. Có EAGAIN cho nonblocking, terminal empty EOF hoặc EPIPE tùy side.

Trong bộ p2_snapshot.c, writer publish seq=1..1000; chờ cả hai reader copy generation trước, rồi mới ghi tiếp. Shared record và published/observed được bảo vệ bằng cùng mutex. Reader copy struct khi lock, đánh observed, unlock rồi verify private bytes. Hai observed array slots độc lập, writer không publish tiếp khi reader chậm. Điều này tạo interleaving có kiểm soát, kiểm chính xác 2000 snapshot. Không chứng minh driver kernel, arbitrary scheduler hoặc latest-wins không chờ. Nếu thay policy không chờ reader, oracle phải cho phép skip generation và kiểm record không rách.

## Lifetime và teardown

Refcount chỉ bảo vệ đối tượng chưa free, không bảo vệ fields khỏi race. Khi remove, ngăn open mới, mark offline, wake waiters, cancel work/IRQ/timer theo context, drop publication ref, free khi cuối cùng không còn người dùng. Nếu đã copy data private, reader có thể vẫn đọc snapshot theo contract; nếu offline chặn operation, cần errno rõ. T15 model cho thấy held object cũ vẫn tồn tại sau start object mới, serial phân biệt instance. Kết quả model hai frees đúng không kiểm kernel module owner. Dùng T16 guest script để test actual client 100 lần, dmesg baseline và new messages. Không kết luận không WARN nếu log wrap/incomplete.

## Build và kiểm thử từ host đến guest

```bash
python3 labs/projects/check.py p2 --report p2-host.json
```

Runner chỉ run make check của model, layout, pthread, mutation. Không thực thi module load. Trong VM snapshot, exact kernel headers phải khớp uname -r; build .ko với Kbuild, modinfo identity, client cùng UAPI. T10/T15 cung cấp procedure. Chỉ khi có quyền và môi trường lab, làm module lifecycle riêng, không dùng host sản xuất. Không force unload; nếu module busy, inspect open fds và lifecycle. Kernel WARN, Oops hoặc sanitizer report là lý do dừng suite và lưu log; chạy lại xanh không xóa failure.

## Debug theo tầng

Scenario: client read được 4 bytes nhưng writer mới len=1 làm read lần sau trả data khác. Giả thuyết 1: dùng latest thay snapshot; giả thuyết 2: f_pos dùng global; giả thuyết 3: copy residual updating offset sai. Tạo hai clients A/B, write binary four bytes, open A, write new record, open B; read từng byte A và B, compare exact expected. Nếu A thay đổi sau write B thì contract violation. Truy source open/private_data, read lock, offset, write commit. Không chỉ thêm printk. Nếu concurrent data race, fix ownership/predicate chứ không thêm volatile.

Scenario ioctl CLEAR sai generation: compare and clear phải diễn ra chung lock. Dùng snapshot generation g, writer updates g+1, clear(g) phải fail contract và không xóa record mới. Mutation check outside lock tạo TOCTOU; thiết kế test state transition hoặc VM controlled schedule, không hứa test random sẽ bắt tất cả.

## Portfolio và bảo vệ

Tách host model, build-only kernel module, guest runtime và optional HW. Một hồ sơ tốt gồm ABI table, source versions, error unwinding diagram, client and golden vectors, tests with raw log, negative regression, RCA và ADR snapshot/FIFO. Hãy giải thích khi nào f_pos thuộc struct file, vì sao snapshot copy cần lock, uaccess residual, ioctl ABI compatibility, wakeup predicate và teardown reference. Nếu không biết, mở source đúng tag rồi tự lần caller. Năng lực cần chứng minh bằng thay đổi yêu cầu nhỏ, không chỉ demo happy path.

## Mã nguồn bộ kiểm chứng tích hợp

Đây là p2_snapshot.c từ gói labs/projects, dùng để đọc source và xây independent oracle. Hãy dự đoán trước khi đọc phần assertion. Bộ test này không phải tự động chấm năng lực hoặc chứng nhận sản phẩm.

```c
/* HOST model: mutex-protected record replacement, not a loaded kernel module. */
#include <assert.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "record.h"
enum { N = 1000 };
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t changed = PTHREAD_COND_INITIALIZER;
static struct record latest;
static unsigned published, observed[2];

static void fill(unsigned char b[REC_CAP], unsigned seq)
{
    for (unsigned j = 0; j < REC_CAP; j++)
        b[j] = (unsigned char)((seq * 37u + j * 13u) & 255u);
    b[0] = (unsigned char)seq;
    b[1] = (unsigned char)(seq >> 8);
}
static void *writer(void *unused)
{
    (void)unused;
    for (unsigned seq = 1; seq <= N; seq++) {
        unsigned char b[REC_CAP];
        fill(b, seq);
        assert(pthread_mutex_lock(&lock) == 0);
        /* Deterministic handshake: both readers copied last generation. */
        while (observed[0] != published || observed[1] != published)
            assert(pthread_cond_wait(&changed, &lock) == 0);
        rec_replace(&latest, b, REC_CAP);
        published = seq;
        assert(pthread_cond_broadcast(&changed) == 0);
        assert(pthread_mutex_unlock(&lock) == 0);
    }
    return NULL;
}
static void *reader(void *arg)
{
    unsigned id = *(unsigned *)arg;
    for (unsigned seq = 1; seq <= N; seq++) {
        struct record snapshot;
        unsigned char expected[REC_CAP];
        assert(pthread_mutex_lock(&lock) == 0);
        while (published < seq)
            assert(pthread_cond_wait(&changed, &lock) == 0);
        assert(published == seq);
        snapshot = latest;
        observed[id] = seq;
        assert(pthread_cond_broadcast(&changed) == 0);
        assert(pthread_mutex_unlock(&lock) == 0);
        /* A writer may replace latest now; snapshot is private. */
        fill(expected, seq);
        assert(snapshot.len == REC_CAP && memcmp(snapshot.bytes, expected, REC_CAP) == 0);
    }
    return NULL;
}
int main(void)
{
    pthread_t w, r[2];
    unsigned ids[] = {0, 1};
    assert(pthread_create(&r[0], NULL, reader, &ids[0]) == 0);
    assert(pthread_create(&r[1], NULL, reader, &ids[1]) == 0);
    assert(pthread_create(&w, NULL, writer, NULL) == 0);
    assert(pthread_join(w, NULL) == 0);
    assert(pthread_join(r[0], NULL) == 0);
    assert(pthread_join(r[1], NULL) == 0);
    assert(published == N && observed[0] == N && observed[1] == N);
    assert(pthread_mutex_destroy(&lock) == 0);
    assert(pthread_cond_destroy(&changed) == 0);
    puts("PASS: 1000 replacements, 2000 verified private snapshots (HOST model)");
}
```
