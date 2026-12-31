## System call là hợp đồng qua ranh giới đặc quyền

Ứng dụng cần đọc file, tạo process, yêu cầu bộ nhớ, gửi dữ liệu và chờ thiết bị. Các thao tác ảnh hưởng tài nguyên toàn hệ thống do kernel quản lý. System call là giao diện ABI để user space yêu cầu kernel thực hiện. lib C cung cấp nhiều wrapper tiện dùng như open/read/write/close; printf, malloc và strlen là API library, không nhất thiết tạo syscall cho mỗi lần gọi. Một số API như clock_gettime có đường vDSO tùy nền tảng.

Ví dụ khi read(fd, buf, 8), caller chuẩn bị fd, địa chỉ buffer và số byte theo ABI. CPU chuyển mức đặc quyền qua instruction phù hợp, kernel nhận số syscall, tra descriptor và validate yêu cầu, gọi subsystem liên quan, trả số byte hoặc lỗi. Đây là mô hình tổng quát; register, entry path và cách trả lỗi phụ thuộc kiến trúc. Chuyển mode không mặc nhiên chuyển sang process khác. Nếu cần chờ I/O, scheduler có thể chọn task khác rồi tiếp tục task cũ sau khi sẵn sàng.

## Process, thread, descriptor và tài nguyên

Process có không gian địa chỉ, credentials và các tài nguyên; thread trong một process thường chia sẻ address space và fd table nhưng có register/stack thực thi riêng. Linux biểu diễn các task, cơ chế clone quyết định phần nào chia sẻ. fork tạo process con với các descriptor tham chiếu cùng open file description tương ứng. exec thay chương trình và address space, có thể giữ descriptor trừ descriptor có close-on-exec. luồng cùng bảng fd cần phối hợp close; nếu một luồng đóng rồi fd number được tái sử dụng, luồng khác có thể thao tác nhầm tài nguyên.

Một fd là số nguyên không âm của handle trong bảng, không phải địa chỉ, không phải inode number và không đảm bảo số luôn cố định. Thường 0/1/2 là stdin/out/err do shell thiết lập. Khi mở lần sau kernel có thể dùng lại số thấp nhất còn rảnh. Kiểm tra fd < 0 thay vì fd == 0.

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

## Offset, buffered I/O và tính bền vững

Open file description giữ offset cho file seekable. read/write thường cập nhật vị trí. lseek thay đổi offset, không đọc dữ liệu. pread/pwrite có offset chỉ định và thường không thay offset chung; lưu ý Linux pwrite trên fd O_APPEND có lệch so với chuẩn POSIX về vị trí ghi. File pipe không seekable.

FILE * dùng trong stdio như fopen/fread/fprintf có buffer ở user space và trạng thái riêng; fileno cho underlying fd. stdout có thể line-buffered khi terminal, full-buffered khi redirect. fflush đẩy buffer C xuống hệ thống, không đảm bảo dữ liệu tồn tại qua mất điện. File thường có thể dùng Linux page cache: write báo thành công khi kernel nhận dữ liệu nhưng dirty page được ghi ra sau. fsync yêu cầu đồng bộ file theo hợp đồng; khi tạo/rename cần xem thêm fsync thư mục để đảm bảo durability của directory entry, và khả năng filesystem/storage. Không nhầm sync với transaction hoàn chỉnh. Với thiết bị ghi flash, kiểm tra chính sách mất điện và atomic update.

## Blocking, nonblocking và multiplexing

Một pipe rỗng có writer: read blocking có thể đợi. Với O_NONBLOCK, thường trả -1/EAGAIN hoặc EWOULDBLOCK theo object. Readiness API giúp chờ nhiều fd cùng lúc thay vì busy-loop.

- select dùng fd set và có giới hạn FD_SETSIZE trong mô hình libc phổ biến.
- poll nhận mảng struct pollfd, mỗi phần tử có fd, events và revents.
- epoll của Linux duy trì tập được quan tâm trong kernel, phù hợp số fd lớn; level-triggered và edge-triggered cần quy tắc đọc khác nhau.

Ví dụ chờ pipe có dữ liệu trong 1000 ms bằng poll: đặt events=POLLIN, kiểm tra return >0, 0 timeout, -1 lỗi. Kiểm tra revents gồm POLLIN, POLLHUP và POLLERR/POLLNVAL. POLLHUP không nhất thiết nghĩa là buffer rỗng; drain dữ liệu còn lại rồi xử lý EOF. Readiness không hứa read đủ frame. Nonblocking fd vẫn hữu ích để tránh block ngoài ý muốn khi có nhiều consumer. T07 sẽ mở rộng timeout và state machine.

## IPC và signal: dữ liệu và sự kiện

Pipe tạo hai đầu fd cho byte stream. Parent/child có thể kế thừa descriptor qua fork, phải đóng đầu không dùng để EOF hoạt động. Socket stream (UNIX domain hoặc TCP) cũng truyền byte stream, cần framing; datagram giữ boundary theo API nhưng có giới hạn/truncation khác. Shared memory giảm copy cho một số thiết kế nhưng cần synchronization. Message queue dùng semantics message. Signals thông báo sự kiện bất đồng bộ; không dùng signal thường như kênh truyền lượng lớn dữ liệu.

Một signal có thể ngắt syscall, hoặc syscall được restart theo loại và cấu hình SA_RESTART. Handler bị hạn chế hàm async-signal-safe; printf và malloc không dùng tùy tiện trong handler. Có thể đặt cờ volatile sig_atomic_t cho mô hình signal đơn giản hoặc dùng cơ chế phù hợp như signalfd trên Linux. Signal khác hardware IRQ mặc dù IRQ có thể gián tiếp dẫn tới sự kiện ứng dụng. Khi thiết kế worker, phối hợp shutdown và close đúng ownership.

## Cách đọc tài liệu và lần source kernel

Đọc man 2 open, man 2 read, man 2 write, man 2 dup, man 2 poll và man 7 pipe. Phần RETURN VALUE, ERRORS, NOTES, STANDARDS rất quan trọng. Sau đó chọn tag Linux cụ thể, ví dụ v6.12, đọc fs/open.c, fs/read_write.c, fs/file.c và include/linux/fs.h. Tìm definition rồi caller, xem điều kiện và lock. Không coi chi tiết source một tag là lời hứa ABI mãi mãi.

```bash
man 2 read
man 2 open
man 7 pipe
man 2 poll
```

Sau khi hiểu mô hình chung, hai lab bên dưới cô lập hai vấn đề rất thường gặp trong ứng dụng thiết bị: nhiều fd dùng cùng offset và ghép packet từ luồng có short read. Kỹ năng này dùng lại cho UART, socket và driver char device.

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

## Chuẩn bị cho P1

Tự vẽ lại hai lần mở, ba fd và một inode. Nộp bảng bốn dự đoán cùng test cho 1+3, 2+2, 3 rồi EOF, và EOF ngay. Ở T07, giữ nguyên nguyên tắc bảo toàn phần đã nhận khi ghép frame thay đổi độ dài, thêm timeout và xử lý sự kiện đóng khi vẫn còn dữ liệu cần đọc.
