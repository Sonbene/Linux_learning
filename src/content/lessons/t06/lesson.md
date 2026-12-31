## System call là hợp đồng qua ranh giới đặc quyền

Ứng dụng cần đọc file, tạo process, yêu cầu bộ nhớ, gửi dữ liệu và chờ thiết bị. Các thao tác ảnh hưởng tài nguyên toàn hệ thống do kernel quản lý. System call là giao diện ABI để user space yêu cầu kernel thực hiện. lib C cung cấp nhiều wrapper tiện dùng như open/read/write/close; printf, malloc và strlen là API library, không nhất thiết tạo syscall cho mỗi lần gọi. Một số API như clock_gettime có đường vDSO tùy nền tảng.

Ví dụ khi read(fd, buf, 8), caller chuẩn bị fd, địa chỉ buffer và số byte theo ABI. CPU chuyển mức đặc quyền qua instruction phù hợp, kernel nhận số syscall, tra descriptor và validate yêu cầu, gọi subsystem liên quan, trả số byte hoặc lỗi. Đây là mô hình tổng quát; register, entry path và cách trả lỗi phụ thuộc kiến trúc. Chuyển mode không mặc nhiên chuyển sang process khác. Nếu cần chờ I/O, scheduler có thể chọn task khác rồi tiếp tục task cũ sau khi sẵn sàng.

## API, libc wrapper, syscall ABI và CPU privilege

API C không nhất thiết syscall. strlen logic user, malloc có thể lấy memory allocator đã có, printf buffer rồi write lúc flush, clock_gettime có thể vDSO tùy kernel/arch. open() glibc có thể syscall openat. Syscall ABI quy định number, arg registers, entry instruction, return/error theo architecture. Khác calling convention C function.

Linux x86-64 syscall thường rax number, rdi,rsi,rdx,r10,r8,r9 args, instruction syscall; C ABI SysV dùng rcx arg4 thay r10. AArch64 Linux x8 number, x0..x5 args, svc #0. Riêng architecture, không áp ARM32/compat. Dùng libc portability. Kernel thường negative errno; libc chuyển lỗi sang -1, đặt errno thread-local. Không hardcode syscall number.

```flow
Application read(fd,buf,count) | Type/contract C; buffer writable, count hợp lệ.
libc wrapper | Theo syscall ABI; cancellation tùy implementation.
CPU syscall entry | Chuyển privilege, lưu state, thiết lập kernel context.
Kernel dispatch | Kiểm number, task context, fd/mode/user range, VFS.
Subsystem I/O | Có thể trả data, wait, bị ngắt hoặc lỗi.
Return | Kernel result, libc chuyển lỗi; user kiểm ssize_t/errno.
```

Mode switch không context switch. Read page cache có thể trả ngay; pipe empty còn writer ngủ, scheduler chọn task khác. Writer ghi, wake reader runnable, khi schedule recheck. IRQ không đảm bảo deadline. Kernel user access mechanisms vì user pointers không dereference tùy tiện; range/permission/fault; copy_to_user/copy_from_user (T11). User buffer có thể bị thread khác thay nếu không synchronization. Không lấy VA làm PA/DMA. Quan sát offsets.c với strace -f; syscall names có thể openat/pread64, khác arch. Xem syscall(2), read(2), source tag.

## Process, thread, descriptor và tài nguyên

Process có không gian địa chỉ, credentials và các tài nguyên; thread trong một process thường chia sẻ address space và fd table nhưng có register/stack thực thi riêng. Linux biểu diễn các task, cơ chế clone quyết định phần nào chia sẻ. fork tạo process con với các descriptor tham chiếu cùng open file description tương ứng. exec thay chương trình và address space, có thể giữ descriptor trừ descriptor có close-on-exec. luồng cùng bảng fd cần phối hợp close; nếu một luồng đóng rồi fd number được tái sử dụng, luồng khác có thể thao tác nhầm tài nguyên.

Một fd là số nguyên không âm của handle trong bảng, không phải địa chỉ, không phải inode number và không đảm bảo số luôn cố định. Thường 0/1/2 là stdin/out/err do shell thiết lập. Khi mở lần sau kernel có thể dùng lại số thấp nhất còn rảnh. Kiểm tra fd < 0 thay vì fd == 0.

## Task, thread, fork, exec và wait

Linux task là execution context; clone flags quyết share mm, files, signal handlers/namespaces. Pthread thường chia sẻ address space/fd table, mỗi thread register, stack, TLS, signal mask riêng. PID/TID namespace, không dùng ID như pointer. Context switch lưu/restore state theo ISA, TLB/cache tùy config; thread không có fd table riêng mặc định.

fork tạo child private mapping semantics COW thông thường, fd table copy entries cùng descriptions với parent. Đóng entry child không xóa parent entry; child đọc thay offset chung. Cùng fd number không chứng minh cùng description sau reopen. Child return0, parent child PID, fail -1. waitpid reap exit status, zombie tránh giữ mãi. WIFEXITED trước WEXITSTATUS, WIFSIGNALED trước WTERMSIG. PID reuse.

execve thay program image, không tạo PID mới theo nghĩa process thông thường. Fd không FD_CLOEXEC giữ, cwd và state khác theo contract. Success không return, fail -1 old image còn. Sau fork trong process đa luồng, child chỉ thread gọi fork; trước exec chỉ async-signal-safe function phù hợp vì lock thread mất có thể còn giữ. posix_spawn hoặc quy trình đã thiết kế. _exit không flush libc buffer duplicate như exit. T04 pages.c dùng _exit.

```flow
Parent open | fd entry tham chiếu description A.
fork | Child entry riêng cùng A; private memory COW.
Child close/dup2 | Thay entries child, không xóa parent; pos A shared.
execve | Image đổi; FD_CLOEXEC entries đóng khi exec thành công.
Parent waitpid | Thu status child, xử lý signal.
```

### O_CLOEXEC nên đặt ngay khi open

FD_CLOEXEC là descriptor flag (F_GETFD/F_SETFD), O_NONBLOCK status flag shared OFD (F_GETFL/F_SETFL). Dup thường fd mới không cloexec; dup3(...,O_CLOEXEC), F_DUPFD_CLOEXEC atomically. Thread A open rồi fcntl FD_CLOEXEC có race với B fork+exec; leak descriptor. O_CLOEXEC trong open/pipe2 tránh window. Nếu pass fd làm stdout child, dup2 bố trí, close fd thừa. Pipe EOF phụ thuộc mọi write-end refs parent/child/exec; leak fd làm reader chờ mãi, vấn đề resource/security.

## VFS: một API đọc, nhiều loại đối tượng

Nếu mỗi filesystem và thiết bị có API đọc khác nhau ở cấp ứng dụng, code chung khó tái sử dụng. Virtual File System (VFS) cung cấp abstraction để các filesystem và driver triển khai các thao tác khác nhau phía dưới. regular file trên ext4, pipe, socket, char device, pseudo-file /proc đều có thể dùng fd, nhưng semantics rất khác nhau.

### Bốn đối tượng cần nhớ

- superblock: mô tả filesystem instance và thông tin/operation cấp filesystem.
- inode: đại diện đối tượng filesystem và metadata liên quan; tên nằm trong cấu trúc thư mục/dentry, không phải thuộc tính duy nhất của inode.
- dentry: biểu diễn thành phần đường dẫn và quan hệ tên, hỗ trợ cache lookup; negative dentry có thể ghi nhận tên không tồn tại.
- struct file: đại diện open file description với trạng thái của lần mở, operation, reference và vị trí nếu phù hợp.

File descriptor table trỏ tới struct file rồi tới đối tượng filesystem/device. Mount gắn filesystem vào cây tên trong mount namespace. Symlink chứa đường dẫn cần phân giải; hard link thêm tên cho inode phù hợp trong cùng filesystem. Sau unlink, tên mất đi nhưng lần mở còn reference vẫn có thể giữ đối tượng; khả năng truy cập tên mới và lifetime dữ liệu là hai câu hỏi riêng.

### Mở file khác mở thiết bị ở đâu?

open("/dev/...") vẫn đi qua pathname lookup. Device node character/block có major/minor; kernel ánh xạ tới subsystem/driver đã đăng ký. struct file mang operations hiện thực hành vi cụ thể. Một driver có thể không hỗ trợ seek và có read kiểu stream. Không suy ra "mọi thứ là file" nghĩa là tất cả đều là mảng byte trên disk, hoặc cat mọi node đều an toàn. Chỉ thử với file tạm, thiết bị ảo hoặc thiết bị do lab cấp phép.

## VFS từ pathname lookup tới file operation (Linux 6.12)

VFS định abstraction/caches, không chứa mọi file data. Mount namespace cây mount của process; mount gắn root dentry FS vào mountpoint. Superblock trạng thái FS instance, inode và ops. Dentry parent/name/inode hoặc negative cache, nhiều dentries hard links. Inode memory metadata/ref không nhất thiết raw on-disk inode. struct file có f_path (mount+dentry), f_inode, f_op, f_flags, f_mode, f_pos khi phù hợp, private_data tùy implementation. Fd table trỏ struct file. Lifetime bằng refs, không free ngay khi name mất.

```flow
openat(dirfd,path,flags,mode) | Root nếu absolute, cwd/dirfd nếu relative.
Path walk | Dentry/cache, permission search, symlink, mount, constraints.
Inode/filesystem | Xác định object hoặc create theo flags/policy.
struct file | Khởi tạo open state và file_operations, open callback nếu phù hợp.
Install fd | Cấp slot/cài ref, unwind lỗi; trả integer.
```

Linux 6.12 fs/open.c do_sys_openat2/do_filp_open/fd_install, fs/namei.c lookup/open, fs/file.c fd, fs/read_write.c read/write. Sơ đồ rút gọn: fast/slow paths, RCU, locks, permission hooks, ordering phức tạp. Source tag đúng, tìm definition/caller/macro SYSCALL_DEFINE*, entry names tùy arch. Đọc error paths, không copy code kernel vào app.

Regular ext4 read qua filesystem/page cache; char node chrdev_open thay f_op theo cdev (T11), pipe ops đọc buffer, socket networking. Không mọi subsystem có .read, có .read_iter/kiocb/iov_iter/async path. API kernel implementation không stable ABI module xuyên release; syscall ABI user theo contract. T01 names.c cho unlink name khi fd sống: lookup mới ENOENT, fstat old fd vẫn metadata, data còn refs. Link count0 không đồng nghĩa free ngay. Dentry cache khác page cache. Driver remove/open refs/hardware lifetime cần protocol, cdev_del không auto callbacks cũ biến mất.

## Hợp đồng open và close

```c
#include <fcntl.h>
#include <unistd.h>
int fd = open("samples.bin",
              O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC,
              0600);
if (fd == -1) {
    /* inspect errno here */
} else {
    /* write and check results */
    if (close(fd) == -1) {
        /* report close error; don't retry blindly on Linux */
    }
}
```

O_RDONLY/O_WRONLY/O_RDWR chọn access mode. O_CREAT tạo file nếu thiếu và cần mode argument; quyền còn chịu umask. O_TRUNC có thể làm mất nội dung file hiện hữu khi mở ghi, chỉ dùng với file lab. O_APPEND khiến mỗi write tới file thường đặt vị trí ghi ở cuối theo hợp đồng trên filesystem hỗ trợ; không ghép nhiều write thành transaction. O_NONBLOCK có tác dụng tùy loại đối tượng. O_CLOEXEC yêu cầu descriptor close khi exec, tránh race so với mở rồi chỉnh flag trong chương trình đa luồng.

close giảm reference; không nhất thiết xóa inode hoặc flush bền vững mọi dữ liệu. Kiểm tra lỗi ghi/đóng; trên Linux không retry close một cách mù quáng vì descriptor number có thể đã giải phóng và tái sử dụng. Không close hai lần cùng handle. Xác định rõ hàm nào sở hữu fd.

## Open flags và lifecycle: phân nhóm thay vì nhớ thuộc

| Nhóm | Ví dụ | Tác dụng |
|---|---|---|
| access mode | O_RDONLY, O_WRONLY, O_RDWR | không OR ba mode |
| creation flags | O_CREAT, O_EXCL, O_TRUNC | lúc open, mode/umask; truncate mất data |
| status flags | O_APPEND, O_NONBLOCK | OFD, dup chia sẻ |
| descriptor flag | O_CLOEXEC → FD_CLOEXEC | riêng entry, exec |
| path constraints | O_DIRECTORY, O_NOFOLLOW | type/final symlink; không full resolver |

O_RDONLY=0 Linux, flags & O_RDONLY luôn 0, dùng O_ACCMODE. O_APPEND regular file position EOF + write atomic theo contract với append, không cả logical record nhiều write hoặc NFS nuance. Pread offset explicit không đổi f_pos; Linux pwrite O_APPEND nuance vẫn append, xem man-page BUGS. O_NONBLOCK regular file thường không tránh disk I/O block. Driver có thể reject unsupported flags. Fd=0 hợp lệ. Linux close thường release number sớm dù lỗi xử lý sau; không retry mù số có thể reuse. Kiểm write/fsync/close delayed errors. Thread khác close fd blocked không cancellation reliable, operation có ref tiếp tục. Thiết kế shutdown/wakeup/cancel.

## Đường read ở VFS: return byte count là nguồn sự thật

Linux 6.12 syscall lấy fd ref, mode/access, vfs_read, dispatch .read/.read_iter. Position cập nhật khi phù hợp, stream khác, lock phụ thuộc mode/object. Count giới hạn thực thi, không vô hạn size_t. access_ok không guarantee mọi page valid và fault-free. Regular file len4 pos4 read8 => 0; pos2 => 2 nếu không lỗi; count0 0 không proof EOF. Pipe request8 với 3 available có thể 3 dù writer còn. n>0 preserve progress dù signal; -1 EINTR trước data retry policy. Không đọc errno success.

```flow
fd lookup | Description ref; invalid EBADF.
Validate | Mode/count/user buffer/security checks.
Dispatch | VFS file ops regular/pipe/char/socket.
Produce data | Page cache/pipe buffer/driver, có thể sleep.
Copy/position | Copy tới user, advance bytes theo contract, partial/error.
Return | n>0 consume, 0 theo object/count, -1 errno.
```

### Hàm write_all cho blocking fd

```c
static int write_all(int fd, const unsigned char *p, size_t n)
{
    size_t off = 0;
    while (off < n) {
        ssize_t k = write(fd, p + off, n - off);
        if (k > 0) { off += (size_t)k; continue; }
        if (k < 0 && errno == EINTR) continue;
        if (k == 0) errno = EIO;
        return -1; /* partial write may have occurred */
    }
    return 0;
}
```

Caller giữ valid buffer, length hợp lý, blocking fd. Production expose bytes_done khi lỗi để resume/abort, deadline/cancellation thay infinite EINTR retry. Nonblocking giữ off qua EAGAIN, poll POLLOUT; không busy loop. Short write gửi suffix, không resend command không idempotent. Pipe all readers closed SIGPIPE default có thể terminate; nếu ignored/handled EPIPE. Thiết kế signal policy riêng, không ignore tất cả.

## read, write, errno và short I/O

read yêu cầu tối đa count byte và trả ssize_t. Nếu >0, đúng số byte đó có nghĩa; có thể ít hơn count. 0 với file thường ở cuối file, với pipe là không còn writer và dữ liệu, nhưng một số đối tượng như terminal có semantics khác. -1 là lỗi và errno cho biết nguyên nhân. Đừng đọc errno sau thành công để quyết định. write cũng có thể thành công một phần. Không giả định buffer binary có NUL hoặc mọi write hoàn tất.

### Viết vòng lặp đúng

```c
#include <errno.h>
#include <unistd.h>
#include <stddef.h>
/* blocking descriptor; report failure, no all-or-nothing guarantee */
int write_all(int fd, const unsigned char *p, size_t len) {
    while (len) {
        ssize_t n = write(fd, p, len);
        if (n > 0) {
            p += (size_t)n;
            len -= (size_t)n;
        } else if (n < 0 && errno == EINTR) {
            continue;
        } else {
            return -1;
        }
    }
    return 0;
}
```

Caller bảo đảm p hợp lệ với len byte, mỗi request trong giới hạn hỗ trợ của write, fd blocking phù hợp. Nếu write trả 2 khi xin 5, vòng lặp tiếp ở p+2 còn 3 byte. Nếu -1/EINTR trước tiến triển, thử lại theo chính sách; nếu -1/EAGAIN trong nonblocking thì cần lưu phần còn lại và chờ, bản hàm đơn giản này chưa hỗ trợ. Nếu gặp EPIPE khi pipe không còn reader, SIGPIPE có thể chấm dứt chương trình theo mặc định; ứng dụng cần chính sách signal phù hợp. Lỗi sau một phần không tự rollback dữ liệu đã ghi. Trong hệ nhúng, timeout và shutdown phải là phần thiết kế.

```formula
Ghi một phần :: remaining = 5 − 2 = 3 :: write yêu cầu 5 byte, thực tế trả 2.
Địa chỉ cho lần ghi tiếp :: next = p + 2 :: Dịch con trỏ byte qua đúng phần đã ghi, không ghi lặp prefix.
```

## Mã đầy đủ offsets.c và bảng open file description

```c
#define _POSIX_C_SOURCE 200809L
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

int main(void)
{
    int rc = 1, b = -1, c = -1;
    char name[] = "./vfs-XXXXXX";
    int a = mkstemp(name);
    if (a == -1) { perror("mkstemp"); return 1; }
    b = dup(a);
    c = open(name, O_RDONLY);
    if (unlink(name) < 0 || b < 0 || c < 0) goto done;
    if (write(a, "ABCD", 4) != 4 || lseek(a, 0, SEEK_SET) != 0) goto done;
    char w, x, y, z;
    if (read(a, &w, 1) != 1 || pread(b, &x, 1, 3) != 1 ||
        read(b, &y, 1) != 1 || read(c, &z, 1) != 1) goto done;
    off_t pa = lseek(a, 0, SEEK_CUR), pb = lseek(b, 0, SEEK_CUR);
    off_t pc = lseek(c, 0, SEEK_CUR);
    printf("bytes=%c%c%c%c offsets=%lld,%lld,%lld\n", w,x,y,z,
           (long long)pa,(long long)pb,(long long)pc);
    rc = !(w=='A' && x=='D' && y=='B' && z=='A' && pa==2 && pb==2 && pc==1);
done:
    if (close(a)<0) rc=1;
    if (b>=0 && close(b)<0) rc=1;
    if (c>=0 && close(c)<0) rc=1;
    return rc;
}
```

a=mkstemp, b=dup(a) cùng A, c=open O_RDONLY B, unlink name. write ABCD Apos4; seek A0. read a A→Apos1; pread b offset3 D, Apos1; read b B→Apos2; read c A→Bpos1.

| Op | Byte | A pos | B pos |
|---|---|---:|---:|
| seek a0 | — | 0 | 0 |
| read a | A | 1 | 0 |
| pread b at3 | D | 1 | 0 |
| read b | B | 2 | 0 |
| read c | A | 2 | 1 |

Expected bytes=ADBA offsets=2,2,1. Cleanup all; fixture nhỏ exactly read/write không general loop. Thử c=dup(a) thay open và sửa oracle: read c C, all pos3. Thay pread bằng seek b3/read b -> Apos4, read b tiếp EOF nên fail. Pread không share position, không chống concurrent content modification (truncate/overwrite), lock/snapshot tùy requirement.

## Offset, buffered I/O và tính bền vững

Open file description giữ offset cho file seekable. read/write thường cập nhật vị trí. lseek thay đổi offset, không đọc dữ liệu. pread/pwrite có offset chỉ định và thường không thay offset chung; lưu ý Linux pwrite trên fd O_APPEND có lệch so với chuẩn POSIX về vị trí ghi. File pipe không seekable.

FILE * dùng trong stdio như fopen/fread/fprintf có buffer ở user space và trạng thái riêng; fileno cho underlying fd. stdout có thể line-buffered khi terminal, full-buffered khi redirect. fflush đẩy buffer C xuống hệ thống, không đảm bảo dữ liệu tồn tại qua mất điện. File thường có thể dùng Linux page cache: write báo thành công khi kernel nhận dữ liệu nhưng dirty page được ghi ra sau. fsync yêu cầu đồng bộ file theo hợp đồng; khi tạo/rename cần xem thêm fsync thư mục để đảm bảo durability của directory entry, và khả năng filesystem/storage. Không nhầm sync với transaction hoàn chỉnh. Với thiết bị ghi flash, kiểm tra chính sách mất điện và atomic update.

## Stdio buffering, page cache, sync và storage

FILE* stream libc buffer/error/EOF indicator, fileno cho fd. fread/fwrite trả element count, byte khi size1. stdout tty thường line buffered, file/pipe fully; stderr không fully buffered mặc định theo C. Newline không luôn flush. fflush(output) tới underlying stream/kernel, không durability. Kernel buffered write thường dirty page cache + delayed writeback; fsync data+metadata cần thiết, fdatasync bỏ metadata không cần cho data; close không fsync. Directory fsync khi durability name/rename. Controller/FS contract vẫn ảnh hưởng. Không trộn stdio buffered input và read/lseek chung description không phối hợp: read-ahead làm stream logical pos khác kernel f_pos, POSIX active handle rules. Chọn một interface data path. feof chỉ indicator sau read phát hiện EOF, kiểm fread count và ferror. FILE* owns fd, không close riêng. Logger embedded chọn batching/flush/fsync theo loss tolerance, latency/wear; không test power-cut thật.

## Blocking, nonblocking và multiplexing

Một pipe rỗng có writer: read blocking có thể đợi. Với O_NONBLOCK, thường trả -1/EAGAIN hoặc EWOULDBLOCK theo object. Readiness API giúp chờ nhiều fd cùng lúc thay vì busy-loop.

- select dùng fd set và có giới hạn FD_SETSIZE trong mô hình libc phổ biến.
- poll nhận mảng struct pollfd, mỗi phần tử có fd, events và revents.
- epoll của Linux duy trì tập được quan tâm trong kernel, phù hợp số fd lớn; level-triggered và edge-triggered cần quy tắc đọc khác nhau.

Ví dụ chờ pipe có dữ liệu trong 1000 ms bằng poll: đặt events=POLLIN, kiểm tra return >0, 0 timeout, -1 lỗi. Kiểm tra revents gồm POLLIN, POLLHUP và POLLERR/POLLNVAL. POLLHUP không nhất thiết nghĩa là buffer rỗng; drain dữ liệu còn lại rồi xử lý EOF. Readiness không hứa read đủ frame. Nonblocking fd vẫn hữu ích để tránh block ngoài ý muốn khi có nhiều consumer. T07 sẽ mở rộng timeout và state machine.

## Blocking, wait queue và readiness

Blocking pipe empty còn writer có thể sleep đến data/EOF/signal. Kernel check condition, wait, scheduler task khác. Writer update/wake, reader runnable rồi schedule và recheck. Race giữa poll ready và read: thread khác consume, event loop nonblocking. O_NONBLOCK không hứa mọi object I/O ngay; driver contract. Readiness không byte count/packet; POLLIN có thể read EOF tùy object. Poll/select/epoll không đọc data thay app.

```flow
No progress | read nonblocking EAGAIN, partial giữ.
Register interest | poll/select/epoll đợi condition, timeout.
Ready | Inspect revents và ERR/HUP/NVAL, không chỉ n>0.
Drain | read vòng theo policy, giữ frame/used, có thể EAGAIN.
End/error | Clean end vs truncated, cleanup.
```

poll(array,nfds,timeout_ms) số entries revents!=0, 0 timeout, -1 error; fd<0 ignored; POLLERR/HUP/NVAL báo dù không request. Bitmask, không == POLLIN vì HUP+IN. select fd_sets giới hạn FD_SETSIZE libc, sets cập nhật qua call. epoll interest/ready lists, epoll_ctl add/mod/del, epoll_wait. Level-triggered mặc định còn ready báo tiếp; edge-triggered nonblocking drain tới EAGAIN, partial và fairness; không đảm bảo event lần nữa vì còn bytes. EPOLLONESHOT rearm. Không chọn epoll chỉ O(1); workload, latency, complexity. Timeout deadline monotonic, retry EINTR cùng timeout có thể kéo dài. ppoll/pselect thay signal mask atomically khi đợi; tránh race check/wait. Không sleep readiness.

## Pipe, socket và IPC là mô hình khác nhau

Pipe anonymous read/write ends byte stream finite. FIFO có tên FS, open semantics riêng. PIPE_BUF atomicity đảm bảo write điều kiện size/mode không interleave writer khác; không read boundary trùng write. Full block hoặc EAGAIN/short theo flags/size. EOF bytes hết và tất cả writer refs closed; empty còn writer nonblock EAGAIN. Readers hết SIGPIPE/EPIPE. lseek ESPIPE.

Unix domain stream socket bidirectional, socketpair hai fd; shutdown half-close báo peer EOF một chiều; semantics khác pipe. TCP byte stream, app framing; UDP datagram message boundary nhưng loss/reorder/size/truncation. Message queue, shared memory + mutex/semaphore, eventfd, signals: chọn theo transfer semantics, ownership/trust. Shared memory không auto sync. Signal là event không data queue general; standard signals coalesce, realtime queue khác. Handler chỉ async-signal-safe calls (không printf/malloc/locks tùy tiện), sig_atomic_t flag hoặc self-pipe theo protocol. SA_RESTART restart một số syscall, không tất cả; handle EINTR.

## IPC và signal: dữ liệu và sự kiện

Pipe tạo hai đầu fd cho byte stream. Parent/child có thể kế thừa descriptor qua fork, phải đóng đầu không dùng để EOF hoạt động. Socket stream (UNIX domain hoặc TCP) cũng truyền byte stream, cần framing; datagram giữ boundary theo API nhưng có giới hạn/truncation khác. Shared memory giảm copy cho một số thiết kế nhưng cần synchronization. Message queue dùng semantics message. Signals thông báo sự kiện bất đồng bộ; không dùng signal thường như kênh truyền lượng lớn dữ liệu.

Một signal có thể ngắt syscall, hoặc syscall được restart theo loại và cấu hình SA_RESTART. Handler bị hạn chế hàm async-signal-safe; printf và malloc không dùng tùy tiện trong handler. Có thể đặt cờ volatile sig_atomic_t cho mô hình signal đơn giản hoặc dùng cơ chế phù hợp như signalfd trên Linux. Signal khác hardware IRQ mặc dù IRQ có thể gián tiếp dẫn tới sự kiện ứng dụng. Khi thiết kế worker, phối hợp shutdown và close đúng ownership.

## Mã stream.c: state machine bảo toàn partial frame

```c
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

enum status { COMPLETE, WAIT, END, TRUNCATED, IO_ERROR };
static const char *const names[] = {"complete","wait","end","truncated","error"};

static enum status receive(int fd, char frame[4], size_t *used)
{
    while (*used < 4) {
        ssize_t n = read(fd, frame + *used, 4 - *used);
        if (n > 0) { *used += (size_t)n; continue; }
        if (n == 0) return *used ? TRUNCATED : END;
        if (errno == EINTR) continue;
        if (errno == EAGAIN || errno == EWOULDBLOCK) return WAIT;
        return IO_ERROR;
    }
    return COMPLETE;
}

/* The producer writes in two phases, with a read between them.
 * No assumption that a pipe preserves write boundaries.
 */
static int check(size_t first, size_t total)
{
    int p[2], rc = 1;
    size_t used = 0;
    char buf[4] = {0};
    if (pipe(p) != 0) return 1;
    int flags = fcntl(p[0], F_GETFL);
    if (flags < 0 || fcntl(p[0], F_SETFL, flags | O_NONBLOCK) < 0) goto done;
    if (lseek(p[0], 0, SEEK_CUR) != -1 || errno != ESPIPE) goto done;
    if (first && write(p[1], "ABCD", first) != (ssize_t)first) goto done;
    enum status s = receive(p[0], buf, &used);
    if (s != WAIT || used != first) goto done;
    if (total > first && write(p[1], "ABCD"+first, total-first) != (ssize_t)(total-first))
        goto done;
    int result = close(p[1]);
    p[1] = -1;
    if (result != 0) goto done;
    s = receive(p[0], buf, &used);
    printf("ESPIPE wait=%zu final=%s bytes=%zu\n", first, names[s], used);
    enum status expected = total == 4 ? COMPLETE : total ? TRUNCATED : END;
    rc = s != expected || used != total || memcmp(buf, "ABCD", total) != 0;
done:
    if (close(p[0]) != 0) rc=1;
    if (p[1]>=0 && close(p[1]) != 0) rc=1;
    return rc;
}

int main(void)
{
    return check(1,4) || check(2,4) || check(3,3) || check(0,0);
}
```

Enum COMPLETE,WAIT,END,TRUNCATED,IO_ERROR. receive buf[4], *used<=4 và giữ old bytes. while used<4 read remaining. n>0 used+=n, n0 used?TRUNCATED:END, -1 EINTR retry, EAGAIN/EWOULDBLOCK WAIT giữ used, khác IO_ERROR. Used4 complete. Caller reset used sau consume cho next frame; không strlen. Variable length cần header state, validate cap và nhiều frames. Interleave fixture same process deterministic, không sleep.

check pipe, O_NONBLOCK read via F_GETFL/F_SETFL, lseek ESPIPE, write first, receive WAIT used first; write suffix, close writer, receive lại. total4 COMPLETE, total1..3 TRUNCATED, 0 END. Main 1+3,2+2,3 then EOF,0. Write nhỏ expected full fixture capacity/no signal, không universal. Cleanup status.

## Cách đọc tài liệu và lần source kernel

Đọc man 2 open, man 2 read, man 2 write, man 2 dup, man 2 poll và man 7 pipe. Phần RETURN VALUE, ERRORS, NOTES, STANDARDS rất quan trọng. Sau đó chọn tag Linux cụ thể, ví dụ v6.12, đọc fs/open.c, fs/read_write.c, fs/file.c và include/linux/fs.h. Tìm definition rồi caller, xem điều kiện và lock. Không coi chi tiết source một tag là lời hứa ABI mãi mãi.

```bash
man 2 read
man 2 open
man 7 pipe
man 2 poll
```

Sau khi hiểu mô hình chung, hai lab bên dưới cô lập hai vấn đề rất thường gặp trong ứng dụng thiết bị: nhiều fd dùng cùng offset và ghép packet từ luồng có short read. Kỹ năng này dùng lại cho UART, socket và driver char device.

## Lab poll thực: POLLIN và POLLHUP cùng lúc

events.c Linux fixture không sleep/scheduling. pipe2 O_NONBLOCK|O_CLOEXEC, dup writer F_DUPFD_CLOEXEC. poll timeout0 snapshot; mỗi stage kiểm predicate. Close một writer chưa EOF, cuối cùng HUP+data; bỏ data khi HUP mất BCD.

```c
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

static int observe(int fd, short required, short forbidden, const char *label)
{
    struct pollfd p = { .fd = fd, .events = POLLIN };
    int n;
    do { n = poll(&p, 1, 0); } while (n < 0 && errno == EINTR);
    if (n < 0 || (required ? n != 1 : n != 0) ||
        (p.revents & required) != required || (p.revents & forbidden))
        return -1;
    printf("%s: readable=%d hup=%d\n", label,
           !!(p.revents & POLLIN), !!(p.revents & POLLHUP));
    return 0;
}
int main(void)
{
    int p[2], extra = -1, rc = 1;
    char buf[4] = {0};
    if (pipe2(p, O_NONBLOCK | O_CLOEXEC) != 0) return 1;
    extra = fcntl(p[1], F_DUPFD_CLOEXEC, 0);
    if (extra < 0) goto out;
    if (observe(p[0], 0, POLLIN | POLLHUP, "empty/open") ||
        write(p[1], "A", 1) != 1 ||
        observe(p[0], POLLIN, POLLHUP, "one byte") ||
        read(p[0], buf, 1) != 1 || buf[0] != 'A') goto out;
    int result = close(p[1]);
    p[1] = -1;
    if (result != 0 ||
        observe(p[0], 0, POLLIN | POLLHUP, "duplicate writer still open") ||
        read(p[0], buf + 1, 3) != -1 || errno != EAGAIN) goto out;
    if (write(extra, "BCD", 3) != 3) goto out;
    result = close(extra);
    extra = -1;
    if (result != 0 ||
        observe(p[0], POLLIN | POLLHUP, POLLERR | POLLNVAL, "data plus hangup") ||
        read(p[0], buf + 1, 3) != 3 || memcmp(buf, "ABCD", 4) ||
        observe(p[0], POLLHUP, POLLIN, "drained") ||
        read(p[0], buf, sizeof buf) != 0) goto out;
    puts("received ABCD, then EOF");
    rc = 0;
out:
    if (extra >= 0 && close(extra) != 0) rc = 1;
    if (p[1] >= 0 && close(p[1]) != 0) rc = 1;
    if (close(p[0]) != 0) rc = 1;
    return rc;
}
```

| Step | Data | Write refs | Linux events |
|---|---|---:|---|
| create + dup | empty | 2 | 0 |
| write A | A | 2 | POLLIN |
| read A + close original | empty | 1 | 0, read EAGAIN |
| write BCD + close dup | BCD | 0 | POLLIN + POLLHUP |
| read BCD | empty | 0 | POLLHUP, positive read0 |

observe retry EINTR, required=0 expect n0, nonzero mask expect n1. Check required/forbidden bits. HUP không xóa bytes; đọc hết rồi EOF. F_DUPFD_CLOEXEC new entry same description/ref. char[4] binary, memcmp; close mark -1 không retry. Pipe Linux, không general sockets/devices. Event loop thực handle race. Cleanup all refs.

```bash
cd labs/t06
cc -std=c11 -Wall -Wextra -Werror events.c -o events
./events
```

Expected:

```text
empty/open: readable=0 hup=0
one byte: readable=1 hup=0
duplicate writer still open: readable=0 hup=0
data plus hangup: readable=1 hup=1
drained: readable=0 hup=1
received ABCD, then EOF
```

Biến thể giữ extra mở tới cleanup: expected chỉ POLLIN, drain poll0/read EAGAIN; sửa oracle. Thử bỏ data khi HUP, test received count fail; phục hồi. Nếu writer dup ở program khác kiểm /proc PID fd và close/exec trace trong phạm vi quyền. Không kill process ngẫu nhiên.

## Hai file descriptor có phải hai con trỏ đọc?

Bạn log được hai số fd khác nhau. Tác vụ A vừa đọc byte đầu. Tác vụ B đọc tiếp và nhận byte thứ hai, trong khi thiết kế mong cả hai cùng bắt đầu ở byte đầu. Điểm cần tìm là **cách hai fd được tạo ra**. Trước khi sửa bằng lseek, vẽ bảng fd và đối tượng mà từng số trỏ tới.

Hãy dùng một file thường tên tạm chứa ABCD và chỉ một luồng để loại ảnh hưởng lịch chạy. Tạm gọi vị trí đọc là một con trỏ trên giấy. Đó là offset tính bằng byte, không phải con trỏ C trong RAM của chương trình.

## Từ đường dẫn tới lần mở

Trong Linux, khi phân giải đường dẫn, VFS đi qua các thành phần tên và mount. Dentry diễn tả một thành phần tên trong ngữ cảnh thư mục. Một dentry đã phân giải thành công thường tham chiếu inode biểu diễn đối tượng của filesystem. Nhiều tên có thể tham chiếu cùng inode, chẳng hạn hard link. Còn có dentry âm ghi nhận việc tra tên không tìm thấy.

Một lần open thành công tạo **open file description**, được biểu diễn ở Linux bằng struct file. Với file thường, nó giữ vị trí hiện tại, file status flags và bảng thao tác. fd là chỉ số trong bảng descriptor của tiến trình. `dup(a)` cho một chỉ số khác tham chiếu cùng lần mở. Mở lại cùng tên tạo lần mở riêng, ngay cả khi vẫn cùng inode. Cờ FD_CLOEXEC thuộc từng descriptor, còn O_NONBLOCK là file status flag.

Trong offsets.c, mkstemp tạo file tạm và mở đọc ghi. Chương trình nhân đôi fd rồi mở lại tên trước khi unlink. Tên biến mất khỏi thư mục nhưng các tham chiếu đang mở vẫn cho phép tiếp tục I/O. Không mở lại bằng tên cũ sau khi xóa tên để chứng minh điều này.

## Dự đoán bốn lần lấy byte

Đây là đoạn chính đã rút gọn. Mã đầy đủ trong lab kiểm tra kết quả trước khi dùng biến. a và b cùng lần mở, c được mở độc lập. Sau khi ghi ABCD qua a, đưa vị trí chung về 0.

```c
char w, x, y, z;
if (read(a, &w, 1) != 1 || pread(b, &x, 1, 3) != 1 ||
    read(b, &y, 1) != 1 || read(c, &z, 1) != 1)
    goto done;
```

Tự điền cột a, b, c sau từng lời gọi. Lần đầu lấy A, offset chung tăng lên 1. pread lấy D ở vị trí chỉ định 3 và không thay vị trí chung. read qua b lấy B. c vẫn bắt đầu ở 0 nên lấy A. Bất biến mong đợi là `bytes=ADBA offsets=2,2,1`. Dùng lseek với độ dời 0 và SEEK_CUR để quan sát file có hỗ trợ seek. Một phép đo qua lseek rồi đọc rồi khôi phục sẽ có cửa sổ tranh chấp nếu có người dùng chung offset.

## Đi qua biên user space và kernel

Trên Linux thông thường, wrapper libc chuẩn bị tham số cho system call theo ABI. CPU chuyển sang ngữ cảnh thực thi được đặc quyền theo kiến trúc. Đây không nhất thiết là một lần chuyển sang tiến trình khác. Theo đường đọc đồng bộ ở **Linux v6.12**, tìm `SYSCALL_DEFINE3(read` trong fs/read_write.c rồi lần tới `ksys_read` và `vfs_read`.

Lớp chung tra fd, xử lý vị trí nếu đối tượng có khái niệm vị trí, kiểm tra quyền đọc và vùng đích user space. Tùy file_operations, vfs_read gọi callback read hoặc đi qua new_sync_read tới read_iter khi có hỗ trợ. Kiểm tra vùng địa chỉ trước không bảo đảm mọi lần copy sau đều thành công. Đọc thêm fs/open.c và fs/file.c để tìm nơi tạo, cấp và cài descriptor.

Một lần read có thể lấy dữ liệu đã nằm trong page cache, lấy từ pipe hoặc đi vào driver. Không suy ra một giao dịch bus từ một dòng strace. Với UART, controller, bộ đệm của driver và lớp TTY còn ảnh hưởng thời điểm byte xuất hiện. Chế độ termios có thể khiến đọc 0 mang ý nghĩa khác pipe.

## Quan sát có chọn lọc

```bash
cc -std=c11 -g -Wall -Wextra offsets.c -o offsets
./offsets
strace -f -yy -o offsets.log -e trace=openat,dup,read,pread64,lseek,write,close ./offsets
grep -E 'vfs-|pread64' offsets.log
```

Trên Linux x86-64 với glibc thường thấy openat, pread64 và tên tạm có thể kèm dấu đã xóa. `-f` theo tiến trình con nếu có, `-yy` bổ sung thông tin fd khi khả dụng. Tìm lần ghi ABCD rồi đọc các dòng lân cận theo thứ tự. Loader cũng mở và đọc file .so. Một số fd có thể được tái sử dụng sau close. Không đóng đinh số 3 hay địa chỉ buffer trong test.

## Pipe truyền byte, ai ghép frame?

Giao thức thí nghiệm thứ hai dùng frame cố định 4 byte. Pipe thường truyền dòng byte, không giữ ranh giới bản tin. Một lần write nhỏ thỏa điều kiện ghi nguyên tử đối với writer khác vẫn không hứa một lần read sẽ trả trọn bản tin. Dù xin bốn byte, bạn có thể chỉ nhận một.

```c
ssize_t n = read(fd, frame + *used, 4 - *used);
if (n > 0) { *used += (size_t)n; continue; }
if (n == 0) return *used ? TRUNCATED : END;
if (errno == EINTR) continue;
if (errno == EAGAIN || errno == EWOULDBLOCK) return WAIT;
return IO_ERROR;
```

Đoạn này nằm trong vòng lặp khi used nhỏ hơn 4. Caller phải giữ cả buffer và used qua lần WAIT. Chỉ đọc errno sau khi hàm báo lỗi. Khi bị ngắt trước khi nhận byte và read báo EINTR, thử lại theo chính sách của ứng dụng. Khi có tiến triển thì dùng số byte dương đã nhận. Với pipe nonblocking rỗng còn writer, EAGAIN báo chưa có dữ liệu lúc này. Hãy nhường điều khiển, chờ sẵn sàng rồi thử tiếp. Xoay vòng liên tục sẽ phí CPU.

## Điều tra gói cuối bị mất

Với pipe rỗng, yêu cầu đọc dương và mọi đầu ghi đã đóng, read trả 0. Nếu đang giữ 3 byte thì đã mất phần cuối frame. Nếu không giữ byte nào thì kết thúc sạch. Một bản sao đầu ghi chưa close cũng đủ làm thay đổi kết quả. lseek trên pipe trả -1 với ESPIPE, không thể tua lại để cứu phần đầu.

Trong stream.c, producer và consumer được gọi xen kẽ có chủ ý trong cùng chương trình. Đọc sau mảnh đầu rồi mới phát mảnh sau giúp lặp lại tình huống mà không dựa vào sleep. Nếu kết quả sai, log số byte xin, số trả về, used trước và sau, trạng thái đầu ghi. So với thiết kế chỉ read một lần và bỏ buffer khi chờ.

## Debug bộ thu UART/pipe mất phần cuối frame

Event HUP+POLLIN, code if(hup) close ngay. Chỉ prefix A, mất BCD. Hai hypothesis producer thiếu hoặc consumer bỏ data khi đóng. events.c tạo A+BCD, poll báo IN/HUP, read đủ4 trước EOF. Nếu trace write đủ, close trước read, state machine lỗi. Nếu producer short write không retry suffix, data chưa vào pipe. Log sequence, count request/actual, used trước/sau, revents hex, fd owners, errno khi -1, terminal state. Ca complete, EOF giữa, EOF ngay, EAGAIN giữa, EINTR, EIO. tests/interrupted.c injection logic EINTR/EAGAIN/EIO, không signal timing thật. Không reset used WAIT, sizeof(pointer) làm count, memcpy vượt remaining.

## Sáu buổi học và kiểm chứng syscall

1. Vẽ API→libc→syscall→kernel→return, mode/context switch/error conversion. Đọc syscall/read.
2. Vẽ fd, fork/exec/CLOEXEC, OFD, close refs, zombie/wait.
3. Đọc VFS 6.12 và fs/open.c,namei.c,file.c,read_write.c. Path walk, inode/dentry/mount/superblock/file/ops.
4. Chạy offsets.c, predict ADBA, đổi dup/pread. So stdio/page cache/fsync.
5. Chạy stream/events, EAGAIN/EOF/HUP+IN, trace nếu ptrace, vẽ partial/deadline/error.
6. Thiết kế P1 variable-length parser: header/capacity/ownership/backpressure/EOF, quiz, flashcards. Review AI nói một read=frame, HUP bỏ data, errno reset success; fixture phản ví dụ.

Nếu chưa giải thích EOF vs tạm hết data, descriptor vs description, syscall thành công chưa chứng minh hardware/durability, ôn lại. T11 dùng VFS/file_operations mở char device; T07 parser+queue.

## Chuẩn bị cho P1

Tự vẽ lại hai lần mở, ba fd và một inode. Nộp bảng bốn dự đoán cùng test cho 1+3, 2+2, 3 rồi EOF, và EOF ngay. Ở T07, giữ nguyên nguyên tắc bảo toàn phần đã nhận khi ghép frame thay đổi độ dài, thêm timeout và xử lý sự kiện đóng khi vẫn còn dữ liệu cần đọc.
