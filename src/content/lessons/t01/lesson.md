## Linux là gì, Embedded Linux gồm những lớp nào?

Hãy hình dung một thiết bị đo nhiệt độ gửi kết quả qua mạng. Cảm biến nối với board, chương trình C đọc số đo, một dịch vụ xử lý và gửi đi. Linux đứng giữa các thành phần này, tổ chức cách dùng CPU, bộ nhớ, thiết bị và tài nguyên chung.

### Phân biệt Linux kernel, hệ điều hành và ứng dụng

Linux kernel là phần mã chạy với quyền đặc biệt để quản lý bộ nhớ, lập lịch tác vụ, xử lý ngắt, điều phối I/O và cung cấp giao diện cho chương trình. Một hệ Linux hoàn chỉnh còn cần user space: thư viện, trình khởi động dịch vụ, shell và chương trình tiện ích. Ubuntu là một distribution với tập hợp phần mềm, cấu hình, trình quản lý gói và chính sách cập nhật. Embedded Linux thường đóng gói một tập nhỏ phần mềm phục vụ chức năng cụ thể. Kernel Linux có thể được cấu hình cho nhiều thiết bị có kiến trúc khác nhau.

Ở mức tối giản, hệ thống nhúng thường có các thành phần sau.

- **Hardware** — SoC chứa CPU, controller bộ nhớ, timer, interrupt controller và các ngoại vi. Board cung cấp RAM, nguồn, flash, connector và cảm biến.
- **Firmware và bootloader** — chuẩn bị điều kiện cần thiết rồi chuyển quyền thực thi đến kernel. BootROM, các stage loader, U-Boot và firmware bảo mật phụ thuộc nền tảng.
- **Linux kernel** — thiết lập không gian bộ nhớ, thiết bị, scheduler và các subsystem. Driver nối API của subsystem với phần cứng.
- **Root filesystem** — cây thư mục mà user space nhìn thấy từ dấu /. Chứa chương trình, thư viện, cấu hình và điểm mount. Kernel có thể dùng initramfs hoặc root filesystem khác tùy thiết kế.
- **Application** — chương trình thu mẫu, dịch vụ mạng, giao diện và thuật toán điều khiển.

Bạn có thể nhìn Linux trên laptop và Linux trên board bằng cùng mô hình. Khác biệt trong thực tế thường nằm ở dung lượng, kiến trúc CPU, thiết bị, năng lượng, độ trễ, chuỗi khởi động và vòng đời cập nhật. Board ít RAM có thể không dùng desktop, có BusyBox thay nhiều chương trình GNU, khởi động từ flash và chỉ có serial console.

### User mode, kernel mode và system call

Ứng dụng không mặc nhiên có quyền thao tác bảng trang hoặc thanh ghi controller. CPU có các mức đặc quyền. Khi ứng dụng yêu cầu đọc một file, nó gọi API của thư viện C. Wrapper thường thực hiện system call theo ABI để đi vào kernel. Kernel xác thực yêu cầu, thực thi hoặc đưa tác vụ chờ, rồi trả kết quả về user space.

Đây là ranh giới rất quan trọng. Lỗi của ứng dụng thường chỉ ảnh hưởng tiến trình đó. Lỗi driver có thể làm hỏng hệ thống. Trong cả hai trường hợp vẫn cần kiểm tra hợp đồng, lifetime và quyền. T06 sẽ mở rộng cơ chế read xuống VFS. T04 sẽ giải thích MMU và thiết bị.

## Cài môi trường và nhận biết mình đang chạy ở đâu

Bạn có thể học phần này trên Ubuntu cài trực tiếp, WSL2 hoặc Linux VM. Android có thể dùng web để đọc và mô phỏng lệnh. Terminal mô phỏng trong web chỉ có hệ tệp ảo, không chạy GCC hoặc kernel thật. Khi cần thực hành C, chuyển sang Linux thật. WSL2 có Linux kernel nhưng tập thiết bị và chuỗi boot khác board nhúng.

Trên Ubuntu, trong máy lab do bạn quản lý, cài các công cụ nếu chưa có.

```bash
sudo apt update
sudo apt install build-essential binutils man-db manpages-dev strace
```

Sau khi có shell, nhận diện môi trường bằng các lệnh chỉ đọc.

```bash
uname -r
uname -m
cat /etc/os-release
id
printf '%s\n' "$SHELL"
command -v cc
cc --version
getconf LONG_BIT
```

- uname -r là phiên bản kernel đang chạy, không phải tên bản phân phối.
- uname -m thường in x86_64 hoặc aarch64, tùy máy. Nó mô tả kiến trúc mà hệ thống báo. Binary của một kiến trúc cần loader/môi trường thích hợp mới chạy được ở kiến trúc khác.
- os-release mô tả user space của distribution. Một container có thể dùng user space khác host.
- id cho biết định danh user và các group. Quyền root không cần cho phần lớn bài này.
- Biến SHELL thường chỉ shell đăng nhập được cấu hình, không chứng minh shell hiện tại chính xác.
- getconf LONG_BIT chỉ kích thước kiểu long trong môi trường thực thi được hỏi, không cho biết bề rộng của mọi kiểu C.

Đừng cố bắt output trùng tên máy trong ví dụ. Ghi kết quả thật của mình. Nếu một tiện ích thiếu, xem tài liệu bản phân phối hoặc BusyBox trên board. Đừng thay đổi quyền hệ thống để làm tiếp một lệnh chỉ đọc.

## Shell, terminal và cách một lệnh được thực hiện

Terminal là môi trường tương tác nhập xuất ký tự. Shell là chương trình hiểu câu lệnh. Khi bạn gõ một dòng, shell phân tích quoting, mở rộng biến, wildcard và các chuyển hướng, rồi thực hiện builtin hoặc gọi chương trình bên ngoài. Builtin cd phải đổi thư mục của shell đang chạy. Nếu một chương trình con tự cd rồi kết thúc, thư mục của cha không thay đổi.

Mỗi lần khởi động chương trình bên ngoài, shell cần cung cấp đối số, môi trường, thư mục làm việc và các descriptor phù hợp. PATH là danh sách thư mục dùng để tìm executable khi tên lệnh không chứa dấu /. Viết ./tool nói trực tiếp dùng đường dẫn tương đối đến file tool. Dấu ./ hữu ích khi chạy chương trình vừa build.

### Thực hành với tham số và quoting

```bash
mkdir -p "$HOME/elm-intro"
cd "$HOME/elm-intro"
pwd
name='sensor 1'
printf '<%s>\n' "$name"
printf '<%s>\n' $name
command -v ls
```

Lệnh printf đầu nhận một đối số có chứa dấu cách và in <sensor 1>. Với shell POSIX thông thường, lệnh sau không quote subject đến word splitting nên có thể in <sensor> và <1> trên hai dòng. Có ký tự wildcard còn có thể sinh thêm tên file. Dùng quote cho các biến đường dẫn và dữ liệu. Single quote giữ nguyên nội dung thông thường; double quote vẫn cho phép mở rộng biến, nhưng giữ kết quả mở rộng trong cùng đối số.

Một đường dẫn do ứng dụng nhúng nhận từ config có thể chứa khoảng trắng hoặc ký tự đặc biệt. Khi truyền argv trực tiếp cho exec, dữ liệu được phân định bằng mảng đối số. Ghép thành chuỗi shell vừa khó xử lý vừa có rủi ro từ ký tự được shell hiểu như cú pháp. Trong code sản phẩm tránh gọi shell tùy tiện để thực hiện file I/O.

## Cây thư mục, mount và cách tìm file

Linux đưa các filesystem được mount vào một cây thư mục. Dấu / là gốc mà tiến trình đang thấy. Đĩa, phân vùng, filesystem mạng và filesystem do kernel tạo đều có thể xuất hiện ở các nhánh khác nhau. Mount là thao tác gắn một filesystem vào một vị trí. Sau khi mount, nhìn vào vị trí đó sẽ gặp nội dung từ filesystem mới; nội dung trước đó có thể bị che đến lúc unmount.

Các thư mục thường gặp:

- /bin, /usr/bin chứa executable phổ biến. /bin có thể là symlink vào /usr/bin.
- /etc chứa cấu hình hệ thống. Thư mục này thường được cân nhắc riêng trong image chỉ đọc.
- /lib, /usr/lib chứa thư viện hoặc thành phần hỗ trợ; có khác biệt giữa layout distro.
- /var dành cho dữ liệu thay đổi như log, cache. Trên thiết bị nhúng, việc ghi liên tục vào flash cần chính sách dung lượng và độ bền.
- /tmp là vùng tạm, có thể bị xóa khi reboot và có thể nằm trong RAM.
- /dev chứa device node và các đối tượng liên quan. Một path như /dev/ttyS0 tùy cấu hình có thể dẫn tới character device.
- /proc chứa thông tin tiến trình và hệ thống do kernel cung cấp. /proc/self là ngữ cảnh của tiến trình truy cập.
- /sys phản ánh đối tượng và một số thuộc tính kernel qua sysfs. Đây không phải cây file cấu hình ordinary có thể sửa tùy ý.

Path tuyệt đối bắt đầu ở /. Path tương đối bắt đầu từ working directory. Dấu . nghĩa thư mục hiện tại, .. đi tới cấp cha theo quy tắc path resolution. Symlink có thể trỏ tới path khác, kể cả target chưa tồn tại. Hard link là tên khác tham chiếu cùng inode trong phạm vi filesystem hỗ trợ. Mở qua hai hard link không sinh hai bản sao nội dung.

```bash
cd "$HOME/elm-intro"
mkdir -p logs
printf 'OK boot\nWARN uart timeout\n' > logs/boot.log
ln logs/boot.log logs/alias.log
ln -s boot.log logs/current.log
ls -li logs
stat logs/boot.log
find logs -type f
grep -n WARN logs/boot.log
df -T .
```

Bạn kỳ vọng hai tên hard link có cùng inode trong cùng filesystem. current.log là symlink chứa đường dẫn tương đối boot.log, được giải từ thư mục chứa link. find -type f thông thường tìm ordinary file chứ không tự follow mọi symbolic link. df -T cho biết filesystem chứa working directory và dung lượng theo cách tiện ích hỗ trợ. Chạy ba lệnh ln trong thư mục thử lần đầu, hoặc đổi tên fixture nếu đã tồn tại.

## Quyền truy cập, owner và group

Mỗi ordinary file có mode bit cho owner, group và others. Quyền r là đọc dữ liệu, w cho sửa nội dung, x cho thực thi (còn phụ thuộc loại file và mount option). Với thư mục, r cho phép liệt kê tên, w cho phép thay đổi entry nếu có thêm quyền cần thiết, x cho phép đi xuyên qua thư mục để tra path. Quyền x trên các thư mục cha ảnh hưởng khả năng mở file bên dưới.

Cách đọc -rw-r----- là owner có read/write, group có read, others không có quyền. Bát phân 640 tương ứng 6=4+2, 4=4, 0=0. umask hạn chế các bit quyền mà chương trình yêu cầu khi tạo file mới, không đổi quyền các file có sẵn. Linux còn có ACL, capability, chính sách LSM, quyền trên mount và kiểm tra của driver.

```bash
cd "$HOME/elm-intro"
touch logs/accounting.txt
chmod 640 logs/accounting.txt
ls -l logs/accounting.txt
umask
id
```

Không đặt mọi thứ thành 777 khi thấy Permission denied. Xác định tiến trình chạy dưới user nào, quyền tra path, owner/group và thiết bị nào được phép dùng. Cấp đúng quyền tối thiểu trên fixture. Với board của công ty, thay đổi quyền phải theo quy trình của hệ thống. Nếu ứng dụng cần mở UART, có thể do group của device node hoặc chính sách sandbox, không chỉ do mode của file binary.

## Process, luồng nhập xuất và pipe

Binary trên đĩa là dữ liệu mô tả chương trình. Process là thực thể đang chạy với tài nguyên và trạng thái, ví dụ PID, không gian địa chỉ, descriptor và môi trường. Scheduler của kernel chọn tác vụ được chạy trên CPU. Một tác vụ có thể chuyển sang đợi nếu cần dữ liệu. Nhiều process có thể chạy luân phiên trên một CPU hoặc song song trên nhiều core. Thread chia sẻ nhiều tài nguyên trong cùng process, sẽ học sâu hơn ở các bài đồng bộ.

Thư viện và chương trình Linux hay bắt đầu với fd 0 (stdin), 1 (stdout) và 2 (stderr) đã được thiết lập bởi caller. Đây là quy ước phổ biến, fd có thể đã đóng hoặc được chuyển hướng. Không phải mọi stdout đều là màn hình.

```bash
cd "$HOME/elm-intro"
grep WARN logs/boot.log > warnings.txt
grep WARN missing.txt 2> errors.txt
cat warnings.txt
cat errors.txt
cat logs/boot.log | grep WARN
printf 'OK again\n' >> logs/boot.log
ps -p "$$" -o pid,ppid,comm
ls -l "/proc/$$/fd"
```

Dấu > thường khiến shell mở output, tạo hoặc truncate file trước khi lệnh chạy. >> mở để append; 2> đổi đích stderr. Pipe nối đầu ghi của một pipeline với đầu đọc khác. Nó mang byte, có khả năng chờ và giới hạn buffer, không phải tên file lưu trữ vô hạn. Xem T06 để phân biệt EOF và EAGAIN.

Exit status giúp script tự quyết định bước sau. Sau grep, status 0 có match, 1 không match, số khác có thể báo lỗi (xem đúng tài liệu tiện ích). Kiểm tra ngay bằng echo "$?". stdout có thể rỗng vì không có match, vì lỗi hay vì toàn bộ output đi nơi khác.

## Đọc man page và hiểu hợp đồng API

Tự tra tài liệu là kỹ năng cốt lõi. Man page được chia theo nhóm. Nhóm 1 thường là lệnh, 2 là system call, 3 là hàm thư viện, 5 là định dạng file và 7 là mô tả hệ thống. Một từ có thể xuất hiện ở nhiều nhóm. Ví dụ man 2 open mô tả API C, khác man của tiện ích có tên trùng.

```bash
man 2 open
man 2 read
man 2 write
man 2 lseek
man 3 fopen
man 7 path_resolution
```

Khi đọc API, ghi lại header cần include, chữ ký, phạm vi tham số, return value, errno, yêu cầu đồng thời và ví dụ. Đọc phần NOTES để tìm hành vi Linux đặc thù. API POSIX là giao ước có thể dùng ở nhiều hệ; Linux extensions cần dựa vào nền tảng và phiên bản. Không kết luận một chức năng gồm đúng một syscall chỉ vì tên hàm C giống tên system call.

## File descriptor và trạng thái của một lần mở

Hãy tưởng tượng nhiều người đọc cùng cuốn tài liệu. Mỗi người có thể có thẻ riêng và đánh dấu trang riêng; cũng có thể hai thẻ cùng trỏ vào một dấu trang chung.

- Tên file để tra tìm. Dentry và inode thuộc mô hình filesystem, sẽ học kỹ T06.
- **Open file description** được thiết lập khi open thành công. Linux dùng struct file giữ trạng thái như file offset và status flags. Hai lần open độc lập thường tạo hai trạng thái mở khác nhau.
- **File descriptor** là số nguyên trong bảng của process. dup tạo fd khác nhưng chia sẻ mô tả mở. close bỏ tham chiếu ở một fd; số đó có thể tái sử dụng.
- **FILE \*** của stdio là đối tượng thư viện C, thường có buffer và dựa trên fd đối với file Linux. Đừng coi FILE \* là số fd. fopen/fread/fclose và open/read/close có hợp đồng khác nhau.

Ví dụ, open đường dẫn bằng O_RDONLY chỉ cho đọc, O_WRONLY chỉ cho ghi, O_RDWR cho cả hai. O_CREAT có thể tạo file nếu chưa có và cần mode thích hợp trong tham số bổ sung. O_TRUNC có thể xóa nội dung cũ của regular file khi mở để ghi. O_APPEND yêu cầu chọn cuối file cho từng lần ghi theo ngữ nghĩa API. Thao tác trên một descriptor chưa chắc là thao tác trên một file lưu trên đĩa.

## Đọc, ghi, seek và kết quả trả về

File offset là vị trí byte của lần I/O tuần tự tiếp theo nếu đối tượng hỗ trợ. Với regular file mới có quyền đọc ghi, giả sử write đủ ABCD. Offset ban đầu 0, nội dung sau ghi dài 4, offset hiện tại 4. Lần read tiếp yêu cầu tối đa 4 byte từ vị trí 4 nên không còn byte nào.

```c
char buf[5] = {0};
ssize_t w = write(fd, "ABCD", 4);
ssize_t n = read(fd, buf, 4);
```

Đoạn trên là phần logic rút gọn, giả định fd đã mở và syscall thành công. Code thật cần kiểm tra mỗi kết quả. ssize_t là kiểu có dấu, dùng được cả số byte và -1. size_t chứa kích thước không dấu. Nếu ép -1 sang size_t trước khi kiểm tra, bạn có thể nhận số rất lớn.

- read trả số dương là số byte đã nhận, có thể nhỏ hơn count. Đó là dữ liệu hợp lệ.
- read trả 0 với count dương trên regular file ở cuối báo hết dữ liệu tại thời điểm ấy. Count bằng 0 có hợp đồng riêng. Với pipe và thiết bị, học ngữ nghĩa tại T06.
- read trả -1 báo lỗi, xem errno ngay. Không kiểm tra errno sau kết quả thành công để đoán lỗi.
- write cũng có thể trả số dương nhỏ hơn số yêu cầu. Khi đầu ra cần đầy đủ dữ liệu, xử lý phần còn lại hoặc báo thất bại cụ thể.

lseek(fd, 0, SEEK_SET) đưa offset về đầu trên file seek được. SEEK_CUR dùng vị trí hiện tại làm gốc; SEEK_END lấy cuối file làm gốc. lseek không đọc byte, không xóa dữ liệu và không đồng bộ xuống flash. pread đọc tại offset chỉ định mà không thay đổi offset dùng chung. T06 sẽ giải thích khi nào cần dùng pread.

Vì sao ghi được mà đọc lại rỗng? Tách vị trí hiển thị trên đồng hồ của người đọc khỏi nội dung file. Việc cần làm thường là thay cách mở, đưa vị trí về đúng nơi hoặc chọn pread theo hợp đồng. Không tăng sleep để đợi storage khi lỗi nằm ở vị trí.

## Ví dụ C hoàn chỉnh và cách quan sát

Chương trình sau tự tạo file tạm bằng mkstemp, xóa tên khi vẫn đang mở, ghi bốn byte rồi đọc ở cuối và sau khi seek về đầu. Đây là thí nghiệm nhỏ độc lập. Mở editor, lưu thành intro_io.c trong thư mục riêng. Mọi output bên dưới được xác định theo ca các syscall thành công.

```c
#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <string.h>

int main(void) {
    char path[] = "./intro-XXXXXX";
    int fd = mkstemp(path);
    if (fd == -1) {
        perror("mkstemp");
        return 1;
    }
    int rc = 1;
    if (unlink(path) == -1) {
        perror("unlink");
        goto done;
    }
    if (write(fd, "ABCD", 4) != 4) {
        fputs("write failed or short\n", stderr);
        goto done;
    }

    char buf[4];
    ssize_t n = read(fd, buf, sizeof buf);
    if (n != 0) goto done;
    printf("at end: %zd\n", n);

    if (lseek(fd, 0, SEEK_SET) != 0) goto done;
    n = read(fd, buf, sizeof buf);
    if (n != 4 || memcmp(buf, "ABCD", 4) != 0)
        goto done;
    printf("from start: %zd, %.*s\n", n, (int)n, buf);
    rc = 0;
done:
    if (close(fd) == -1) rc = 1;
    return rc;
}
```

```bash
cc -std=c11 -Wall -Wextra -Werror intro_io.c -o intro_io
./intro_io
echo "$?"
```

Dự kiến in at end: 0 rồi from start: 4, ABCD, exit 0. Ví dụ cố ý kiểm tra đúng 4 byte, báo lỗi nếu short I/O. Đây là test cho fixture nhỏ chứ chưa phải hàm I/O tổng quát. Chuỗi ABCD là ASCII đã biết. Để xử lý bản ghi nhị phân, so n và memcmp; printf với %.*s vẫn dừng tại NUL.

Thử bỏ riêng lseek ở bản sao. Dự đoán lần đọc thứ hai trả 0, chương trình báo thất bại qua exit 1. Bạn đã có một test hồi quy đo được thay đổi một dòng.

Trong gói lab chính, lab t01/offset.c có sẵn phiên bản cố ý mắc lỗi để dùng cùng quy trình.

```bash
make
./offset
make observe
```

Bản gốc in w=4 n=0 data=[]. Bản observe cho thấy offset theo thứ tự 0, 4, 4. Lưu stdout, stderr riêng nếu cần. Khi đọc trace, theo dõi fd ứng với file tạm sau mkstemp. Đừng dùng số fd cố định vì dynamic loader và môi trường có thể làm khác thứ tự.

## Từ file đến controller, cache và độ bền dữ liệu

Kernel phối hợp I/O qua VFS, filesystem, page cache, lớp block và driver với regular file trên block device. Mô hình này khác với procfs hoặc file trên tmpfs. File có thể đọc được từ RAM mà không giao dịch storage trong lần gọi đó. Write thường có thể thành công khi dữ liệu đã được kernel chấp nhận mà chưa ghi bền xuống thiết bị.

Khi sản phẩm cần bền qua mất điện, đọc kỹ fsync, fdatasync, flush của thiết bị, quy tắc metadata, rename và directory sync. fsync không giải quyết nghĩa logic của offset. Độ bền còn phụ thuộc firmware storage và thiết kế nguồn. Đừng so sánh tốc độ chỉ với một lần gọi write. Đo riêng cache, flush, tải và chế độ power cycle được phép.

Với một device node, thao tác có thể đi tới driver. read của UART chờ byte theo termios và trạng thái của driver. Không thể mặc định lseek(fd, 0, SEEK_SET) có tác dụng trên UART hoặc pipe. Luôn xác định loại đối tượng trước khi áp dụng ví dụ regular file.

## Các lỗi điển hình và kịch bản kỹ sư

### Trường hợp A — dịch vụ chạy từ terminal nhưng không chạy lúc boot

Giả sử app đọc cfg/settings.json bằng path tương đối. Khi bạn cd vào thư mục project rồi chạy, nó tìm thấy. Service manager có thể chạy từ thư mục khác. Giả thuyết thứ nhất là cwd khác; giả thuyết thứ hai là user hoặc quyền khác. Thu thập working directory, UID, path và errno. Chạy cùng binary với cwd khác trong thư mục lab. Chọn đường dẫn config rõ ràng hoặc cấu hình working directory trong service. Không tự sửa chmod 777.

### Trường hợp B — log chỉ hiện A dù nhận bốn byte

Giả sử record có hex 41 00 42 43. Không có căn cứ suy ra write hỏng chỉ từ printf %s. Ghi n, so từng byte trong phạm vi hợp lệ và xem parser có nhầm byte NUL với ký tự kết thúc chuỗi không. Thử memcmp với fixture gồm cả NUL. Bài T02 nối trực tiếp bài toán này với pointer, lifetime và kiểm tra độ dài.

### Trường hợp C — log biến mất sau reboot

Trước tiên xác định filesystem chứa file (df, mount info), service có chạy không, file có nằm trong /tmp hoặc tmpfs, stdout đi đâu và shutdown/flush có hoàn tất hay không. Nếu log được giữ trên flash, đánh giá chính sách rotation, giới hạn dung lượng, lỗi ghi và độ bền. Lập test với tên file mới, đồng hồ và môi trường riêng; không gây mất điện thiết bị đang vận hành.

## Tổng kết — kiến thức phải có trước khi sang C hệ thống

Bạn nên tự giải thích được:

- Một Linux device gồm hardware, boot chain, kernel, root filesystem và ứng dụng; phân biệt kernel với distribution.
- Cách shell sinh argv, vai trò PATH, quote, cwd, quyền thư mục, hard link, symlink, stdin/stdout/stderr và exit status.
- Binary khác process. Process dùng descriptor để yêu cầu kernel thao tác. Hai fd có thể chia sẻ file offset.
- Hợp đồng open, read, write, lseek, close và pread đối với ordinary file. Phân biệt EOF, short read, lỗi và dữ liệu có NUL.
- Page cache và giới hạn kết luận từ log. Tìm bằng chứng bằng man page, test tối giản và đo đúng biến.

Nếu chưa tự nói được vì sao chmod khác với quyền truy cập controller, hãy đọc lại phần cây thư mục và quyền. Nếu chưa giải thích được offset, thực hiện hai lab rồi vẽ bảng trước/sau mỗi syscall. Khi sang T02, dùng chính lượng byte read trả về để xây dựng parser an toàn.
