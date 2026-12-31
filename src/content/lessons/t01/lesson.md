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

## Vòng đời từ lúc cấp nguồn đến khi thấy shell

Một người học thường biết lệnh ls nhưng không biết ai khiến chương trình ls có thể chạy. Hãy đặt mình vào tình huống board mới mất điện rồi bật lại. CPU chưa có process nào, RAM có thể chưa được thiết lập, filesystem chưa được mount. Linux không thể chạy lệnh shell ở bước này. Trình tự điển hình có các pha sau, nhưng không phải SoC nào cũng dùng U-Boot hoặc chuỗi giống hệt nhau.

```flow
Reset / BootROM | CPU bắt đầu ở điểm boot do nền tảng quy định. Mã ROM chọn nguồn boot, có thể xác minh firmware.
Boot firmware / bootloader | Thiết lập clock, DRAM và tài nguyên cần thiết; tìm image kernel, command line và thông tin mô tả phần cứng.
Kernel entry | Kernel khởi tạo CPU, bộ nhớ ảo, interrupt, scheduler, driver và các filesystem cần thiết.
Root filesystem | Kernel mount root thật hoặc chạy init từ initramfs tạm thời. Driver storage và format phải phù hợp.
PID 1 | Kernel chạy chương trình user-space đầu tiên, thường init hoặc systemd. Nó quản lý service và tiến trình con.
Shell hoặc ứng dụng | Serial console/getty, SSH hoặc service khởi tạo chương trình. Lúc này mới có môi trường để chạy ls, cat, code C.
```

### Đọc lỗi theo stage thay vì sửa mò

Nếu không có dòng boot nào trên serial, cần biết console đúng, dây và thiết lập nguồn theo tài liệu board; chưa thể kết luận rootfs lỗi. Nếu kernel in thông báo nhưng không tìm được root, xác minh command line, driver storage và filesystem có sẵn ở đúng stage. Nếu PID 1 thất bại vì file không tồn tại, kiểm tra rootfs, quyền, interpreter và kiến trúc. Nếu shell đã xuất hiện nhưng binary riêng lỗi, vấn đề có thể nằm ở user space. Mỗi stage có đối tượng và công cụ quan sát khác nhau.

Lệnh chỉ đọc trên máy học:

```bash
cat /proc/cmdline
ps -p 1 -o pid,comm,args
ls -l /proc/1/exe
findmnt -T /
```

Không phải container nào cũng cho đọc tất cả và BusyBox có thể không cung cấp cùng option. WSL và container có môi trường boot riêng hoặc chia sẻ kernel host; đừng gán kết quả của PID 1 hay /proc/cmdline cho một board chưa đo. Linux có thể chạy program C trực tiếp làm init, nhưng đó là bài boot sau. Bây giờ hãy nhớ: shell là tiến trình thường, không phải kernel; shell không có quyền truy cập thiết bị chỉ vì nó có dấu nhắc.

### Cách các lớp giao tiếp

Khi ứng dụng cảm biến nhận byte, khả năng phổ biến là nó mở interface do driver hoặc subsystem cung cấp. Kernel lưu trạng thái thiết bị, nhận interrupt, quản lý buffer và đánh thức reader khi phù hợp. User space phân tích protocol, quyết định lúc ghi dữ liệu và xuất thông tin. Không cần đưa thuật toán Python hoặc UI vào kernel chỉ để nhận dữ liệu GPIO. Ngược lại, không tự truy cập thanh ghi bằng địa chỉ số từ một ứng dụng bình thường chỉ vì đọc được datasheet.

## Mô hình tài nguyên: tại sao cần hệ điều hành?

Nếu viết firmware bare-metal, một vòng lặp có thể trực tiếp quyết định đọc thanh ghi, đợi cờ status rồi gửi UART. Khi có nhiều ứng dụng cùng muốn dùng CPU, storage hoặc UART, lời gọi trực tiếp không còn là giải pháp tổng quát. Linux phân quyền và phân phối tài nguyên, tạo các abstraction để các chương trình khác nhau dùng chung interface.

- Scheduler chọn tác vụ có thể chạy và tổ chức thời gian CPU; có nhiều trạng thái, không đồng nghĩa mỗi process luôn chiếm một core.
- Memory manager tạo không gian địa chỉ và bảo vệ vùng nhớ; RAM thực được chia sẻ có kiểm soát.
- VFS biểu diễn namespace của file; driver tham gia cung cấp thao tác cho một kiểu đối tượng.
- Networking stack, GPIO, IIO, input, tty là các subsystem có interface và quy tắc riêng. Character device chỉ là một trong các giao diện.

Giả sử có ba tác vụ ghi log, đọc sensor và vẽ màn hình. Khi tác vụ đọc sensor phải đợi, scheduler có thể cho tác vụ khác chạy. Kernel vẫn chạy handler hoặc worker liên quan khi thích hợp. Không phải lúc nào vào syscall cũng đổi tiến trình; mode switch và context switch là hai khái niệm khác nhau. Nếu sensor dùng hệ thống không có gì báo trạng thái, việc polling liên tục có thể lãng phí CPU. Cơ chế blocking và wakeup ở T06 sẽ cho thấy sự khác biệt.

### Hardware và software nhìn cùng một sự kiện

Nút bấm đổi điện áp tại pin. Controller có thể phát interrupt nếu cấu hình đúng, nhưng giá trị user space đọc phụ thuộc pinmux, hướng chân, polarity và subsystem. App không thấy điện áp trực tiếp, nó thấy kết quả qua hợp đồng driver. Việc lưu file tương tự: app thấy byte count hoặc error, không thấy tín hiệu trên bus. Bởi vậy một log "write thành công" chứng minh hoạt động ở interface được gọi, chưa chứng minh điện áp hay độ bền của flash.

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

## Host, VM, container và target: phân tách ba loại tương thích

Ở embedded, host thường là máy phát triển chạy x86_64, target có thể là aarch64. Toolchain chạy trên host nhưng tạo mã cho target. Khi bạn chuyển một file binary giữa hai môi trường, ba thứ phải đúng: ISA của CPU, ABI của binary và các thành phần runtime (dynamic loader, thư viện, phiên bản symbol). Cùng extension hoặc tên file không đủ.

```flow
Host developer | Tạo source, build, chạy test mô hình. Kiến trúc host có thể khác target.
Artifact | ELF mang class, machine, kiểu liên kết, interpreter và dependency cụ thể.
Target kernel | Kiểm tra format executable và thiết lập process image.
Target user space | Dynamic loader tìm thư viện đúng ABI; init/service trao environment và permission.
Target hardware | Controller thực, clock và interrupt quyết định hành vi đã được đo.
```

Lấy một ví dụ: executable build với libc trên Ubuntu x86_64 sẽ không chạy natively trên ARM dù kernel của board cũng là Linux. Một binary ARM đúng machine vẫn có thể báo not found vì interpreter ghi trong ELF không hiện diện trong rootfs. T03 sẽ phân tích chính xác từng bước. T01 chỉ cần tách rõ "build được", "chạy được" và "đúng hành vi trên target". Đây là ba loại bằng chứng.

Các môi trường có điểm mạnh khác nhau. VM chứa kernel guest riêng với cấu hình phần cứng ảo; dễ snapshot và tập module. Container thường chia sẻ kernel host, phù hợp build/test user space nhưng không phải môi trường an toàn thay thế VM khi nạp kernel module. QEMU user-mode dịch instruction và chuyển nhiều syscall tới host kernel; system-mode mô phỏng cả hệ thống guest. Terminal của trang này chỉ mô phỏng tập lệnh học, không có kernel/ELF thật. Chỉ kết luận điều nằm trong môi trường đã thử.

## Shell nhận dòng lệnh như thế nào?

Khi bạn viết `echo "a b" > result.txt`, tiến trình echo không nhất thiết biết về file result.txt. Shell phân tích chuỗi, giữ "a b" là một đối số do dấu quote, mở hoặc tạo file cho redirection, rồi bố trí stdout. Nếu mở file thất bại thì shell có thể báo lỗi trước khi chương trình chính thực thi. Với pipeline, shell tạo pipe rồi sắp đặt descriptor cho mỗi stage. Các thành phần sẽ biết byte đi đâu thông qua fd chứ không cần biết tên file đầu ra.

```flow
Dòng ký tự | Terminal gửi cho shell, không trực tiếp gửi tới syscall.
Parse + expansion | Tách từ/cấu trúc, xử lý biến, quote, wildcard và command substitution nếu có.
Redirection | Chuẩn bị fd đích trước khi thực thi command; thứ tự redirection có ý nghĩa.
Builtin hoặc exec | Builtin như cd có thể thực thi trong shell; external program được chạy trong tiến trình với args/env/fd phù hợp.
Wait và status | Với foreground shell chờ theo quy tắc; dùng status để điều khiển lệnh kế.
```

### Thí nghiệm một shell con

```bash
root=$(mktemp -d)
cd "$root" || exit 1
mkdir 'sensor logs'
touch 'sensor logs/note.txt'
printf '<%s>\n' "sensor logs/note.txt"
printf '<%s>\n' sensor logs/note.txt
pwd
sh -c 'cd "sensor logs" && pwd'
pwd
sh -c 'exit 7'
printf 'status=%s\n' "$?"
```

Dòng đầu printf nhận một đối số có dấu cách; dòng sau nhận hai đối số, in hai dòng. sh con thay đổi working directory của chính nó rồi thoát; pwd cuối của shell cha vẫn ở root. Exit status 7 chỉ là số do chương trình chọn, không tự biểu diễn errno 7. Shell thông thường kiểm tra 0 thành công và khác 0 thất bại theo hợp đồng của command. Luôn lấy `$?` ngay sau lệnh quan tâm vì lệnh tiếp theo có thể thay nó.

Cũng phân biệt quote đơn (literal, không mở rộng biến bên trong), quote kép (cho phép một số expansion nhưng giữ grouping), và không quote. Tên file thực tế có dấu cách, newline hoặc ký tự bắt đầu bằng dấu gạch; đừng xử lý output ls như protocol đáng tin. Trong script kiểm tra, dùng quote cho biến đường dẫn, `--` khi tool hỗ trợ, giữ trạng thái lỗi từ lệnh thật.

### Lỗi exit status của pipeline

```bash
sh -c 'exit 7' | cat
printf 'pipeline status=%s\n' "$?"
```

Trong POSIX shell thông thường, status pipeline là status stage cuối, nên có thể là 0 dù stage đầu lỗi. Bash có pipefail (không phải option POSIX portable). Một service streaming không được đánh giá thành công chỉ vì cat cuối thoát 0. Tạo thí nghiệm riêng để phân biệt status mỗi stage. Đưa thông báo lỗi ra stderr; dữ liệu máy đọc ở stdout. Đừng trộn khi consumer cần format ổn định.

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

## Mount, inode, tên và dentry nhìn theo hai lớp

Đường dẫn chỉ là cách tìm object, không phải định danh toàn cục bất biến. Trong filesystem như ext4, nội dung thư mục liên kết tên với inode number. Linux VFS biểu diễn lookup qua dentry và inode, có cache dentry (kể cả kết quả không tồn tại). Inode chứa metadata và liên hệ với dữ liệu/operations của filesystem. Đối tượng filesystem nằm sau mount; inode number chỉ có ý nghĩa trong filesystem đó. Trong cùng tiến trình, cặp st_dev và st_ino là cách quan sát xem hai path có trỏ cùng object không, với các giới hạn của filesystem và lifetime.

```flow
Path từ caller | Absolute bắt đầu ở root của tiến trình, relative tại cwd/dirfd.
Mount + dentry | Mỗi thành phần phải được tìm, quyền search trên directory được kiểm. Có thể đi qua mountpoint hoặc symbolic link.
Inode | Object chứa kiểu file, mode, owner, metadata; nhiều tên hard link có thể cùng inode.
Mở file | Kernel tạo trạng thái lần mở và cấp fd, giữ tham chiếu object khác với tên.
Thay tên hoặc unlink | Namespace thay đổi; fd đã mở vẫn có thể tồn tại đến khi đóng reference.
```

### Thực nghiệm an toàn trong thư mục tạm

```bash
cd "$root" || exit 1
printf 'A\n' > original
ln original alias
ln -s original shortcut
ls -li original alias shortcut
stat original alias
mv original renamed
ls -l shortcut
cat alias
cat shortcut
```

Hai hard link original và alias cùng inode; symlink là file riêng chứa tên đích. Sau rename, shortcut trở thành dangling nhưng alias vẫn đọc được A. Hard link đến regular file không dùng qua filesystem khác; symlink lưu path và có thể trỏ tới đích ở mount khác. Không dùng inode number một mình để nhận diện khi mount khác. Rename cùng filesystem thay tên theo quy tắc atomic namespace, nhưng không bảo đảm nếu mất nguồn; mv qua filesystem có thể copy rồi xóa.

Trên Linux, /proc và /sys không đơn giản là thư mục trên đĩa. Chúng là filesystem ảo với nội dung sinh từ trạng thái kernel; đọc một node có thể gọi code sinh text hoặc thao tác device. /dev quản lý device node, pipe/FIFO là dạng object khác. Nội dung size trong stat thường không nói số byte đọc được từ sysfs. File type quyết định behavior rất nhiều. Đừng dùng find -size để suy luận dung lượng thiết bị character theo size node.

### Lần theo mount

Dùng `findmnt -T /proc/self/status` nếu có. Kernel resolve path từ root của process trong mount namespace, nhận ra mount /proc rồi giao lookup cho procfs. Root filesystem là cây mount ghép; cùng một path trên host và container có thể trỏ tới filesystem khác. `df -h .` nói về filesystem chứa directory hiện tại, còn `du -sh .` cộng kích thước file theo phương pháp khác; xóa file vẫn mở có thể làm df và du khác. Không mount/unmount hoặc chạy lệnh ghi trên board sản xuất để minh họa.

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

## Tính quyền từng thành phần, không chỉ file cuối

Permission bits là một nhóm kiểm tra, không phải toàn bộ security model. Linux có credential, UID/GID, supplementary group, capability, ACL, mount flags và lớp LSM như SELinux/AppArmor. Root không đồng nghĩa mọi thao tác luôn thành công: read-only filesystem, LSM, namespace hoặc policy của driver vẫn có thể từ chối. Đối với ví dụ quyền cổ điển, xét owner trước; nếu không khớp thì group; nếu không, others. Không cộng tất cả các nhóm bit tùy ý.

Directory khác regular file: read cho liệt kê tên, execute cho search/traverse, write cho thay đổi entry (còn cần search và các ràng buộc khác). Permission của file kiểm đọc/ghi nội dung. Vì unlink thay đổi directory entry, có thể xóa tên của file chỉ đọc nếu directory cho phép và không bị sticky bit, ACL hoặc policy cản. Ngược lại, file mode 666 không giúp mở được nếu không có search trên thư mục cha.

### Tính mode bằng octal

Bit r=4, w=2, x=1 mỗi nhóm; 0640 nghĩa owner đọc+ghi, group đọc, others không có quyền. Trong C, 0 đứng đầu literal biểu thị octal. Không dùng 640 thập phân thay cho 0640. Khi tạo file với mode 0666 và umask 0027, mode permission thông thường là 0640 (0666 & ~0027); directory 0777 thành 0750. Default ACL có thể thay đổi cách tính. umask không đổi quyền file đã tồn tại.

```formula
Quyền của owner :: 6 = 4 + 2 :: Read + write, không execute.
Quyền của group và others :: 4 = 4 + 0; 0 = 0 :: Group chỉ read; others không có quyền.
File mới — bitmask bát phân :: 0666 AND NOT 0027 = 0640 :: Trong C: 0666 & ~0027; áp dụng các bit quyền, giả sử không có default ACL.
Directory mới — bitmask bát phân :: 0777 AND NOT 0027 = 0750 :: Chỉ xét các bit permission thông thường.
```

```bash
(
  umask 027
  touch newfile
  mkdir newdir
  stat -c '%a %n' newfile newdir
)
```

Chạy trong thư mục tạm mới để tránh nhận mode cũ. Dùng subshell để umask cha không đổi. Nếu default ACL, quyền khác, dùng getfacl khi được cài. Đừng chmod 777 để che lỗi. Xác định user thật, owner/group, path và chính sách đúng, rồi cấp đúng quyền cần thiết cho riêng lab.

### File descriptor và thay quyền

Khi open thành công, descriptor giữ quyền truy cập và trạng thái lần mở. Trên regular file local thông thường, chmod sau đó không tự thu hồi fd đã mở; security policies hoặc filesystem đặc biệt có thể kiểm tra thêm mỗi lần thao tác. Muốn thiết kế quyền sử dụng device hãy suy nghĩ về quyền tạo node, ai mở, ai truyền fd qua socket, và cơ chế thu hồi. File permission không bảo vệ một buffer trong quá trình reader đã nhận nó.

Kernel thực hiện kiểm tra tại ranh giới syscall. Trong app, việc thử `access(path, R_OK)` rồi open không bảo đảm kết quả vì object/path và credential có thể thay đổi giữa hai lời gọi. Hãy cố open với operation cần thiết, xử lý error đích thực. openat với dirfd giúp thao tác tương đối với directory đã mở, không phải giải pháp đầy đủ chống mọi symlink race. Security-sensitive code cần chính sách phù hợp, ví dụ openat2 và các constraint Linux; ta chỉ dùng thư mục lab tự tạo.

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

## Process và descriptor: vì sao redirect chỉ đổi một đường dữ liệu?

Process có nhiều loại trạng thái: virtual address space, credential, cwd, fd table, threads, signal dispositions, scheduling state. FD 0,1,2 thường dành cho stdin, stdout, stderr theo quy ước, nhưng thực tế có thể được đóng hoặc chuyển tới file, tty, pipe, socket. Chương trình không nên giả định stdout là thiết bị hiển thị. Khi shell chạy `command >out 2>err`, file đích được bố trí trước, không cần sửa chương trình command.

```bash
sh -c 'printf "value=42\n"; printf "warn\n" >&2' > out.txt 2> err.txt
cat out.txt
cat err.txt
sh -c 'printf "value=42\n"; printf "warn\n" >&2' > merged.txt 2>&1
cat merged.txt
```

Thứ tự quan trọng: `> merged.txt 2>&1` nghĩa 1 chuyển vào file rồi 2 sao chép 1; `2>&1 > merged.txt` nghĩa 2 sao chép đích cũ của 1 trước, sau đó chỉ 1 đổi. Kernel không liên kết tên "stdout" với terminal mãi mãi. dup2 đổi descriptor để trỏ open file description được chọn.

### Pipeline là kết nối hữu hạn giữa hai producer/consumer

```flow
Producer | Ghi vào write end. Có thể bị block nếu pipe đầy.
Pipe kernel buffer | Byte stream trong RAM; không có boundary packet ứng dụng mặc định.
Consumer | Đọc ít/nhiều hơn một lần write, kiểm count thực.
Last writer closes | Reader sau khi đọc hết dữ liệu sẽ nhận 0. Còn bất kỳ writer reference thì chưa EOF.
```

cat, grep, wc hoạt động vì shell nối fd, không phải vì các chương trình biết nhau. Nếu một process con quên đóng đầu write không dùng, consumer có thể chờ vô hạn. T06 sẽ làm thí nghiệm nonblocking. Đừng dùng sleep rồi suy luận pipe đã sẵn sàng; cùng một script chạy khác khi CPU bận. Ghi nhận exit code từng stage, số byte đã đọc và descriptor nào còn mở.

## /proc là ảnh chụp trạng thái đang chạy

```bash
ps -p "$$" -o pid,ppid,comm,args
ls -l "/proc/$$/fd"
cat "/proc/$$/status" | head -20
```

Process ID là số do kernel cấp trong PID namespace; có thể tái sử dụng sau khi process kết thúc. /proc/PID/fd chứa symlink đặc biệt mô tả đích descriptor. Label path có thể hiện deleted nếu tên đã bị xóa. Khi dùng `/proc/self`, "self" là process đang truy cập path, chẳng hạn ls, không nhất thiết shell bạn gõ lệnh. Muốn xem shell dùng $$ theo ngữ cảnh shell.

Trong debug service, log PID, timestamp monotonic hoặc wall-clock phù hợp, phiên bản binary, descriptor và trạng thái. Không tiết lộ nội dung /proc/PID/environ, core hoặc fd của process khác; chúng có thể chứa secret. Với process đa luồng, snapshot quan sát không atomic. Đừng sử dụng PID cũ để gửi signal sau khi người dùng đổi phiên bản, có khả năng tác động process khác. Thực hành chỉ trong process của mình.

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

## Tách ba khái niệm: fd, open file description và inode

Dùng hình dung một phòng đọc có hai thẻ và hai vị trí đọc. Một lần open tạo một open file description với offset ban đầu và status flags (ví dụ O_APPEND, O_NONBLOCK). Descriptor là số nguyên tra trong bảng fd của process. Một fd mới do dup trỏ cùng description; mở cùng tên lần thứ hai tạo description khác. Inode của regular file có thể được dùng cho cả hai. Các khái niệm này thường được ánh xạ trong Linux tới fd table, struct file, dentry/inode; T06 và T11 sẽ lần sâu source.

```flow
fd 3 / fd 4 | dup(3) tạo một entry khác nhưng cùng open file description A.
Description A | Offset và file status flags chia sẻ giữa hai fd.
fd 5 | open lần nữa tạo description B với offset riêng.
Inode | File object chung có dữ liệu ABCD. Offset không nằm trong inode.
```

Ví dụ a=open(file), b=dup(a), c=open(file). Sau khi đọc một byte qua a, vị trí A=1, B=0. Đọc qua b sẽ tiêu thụ byte thứ hai B và A=2. Đọc qua c nhận A, offset B=1. Descriptor number chỉ là integer có thể được sử dụng lại sau close: đừng lưu fd đã đóng để dùng tiếp. FD_CLOEXEC là thuộc tính của entry, không phải status flag chia sẻ của description. T06 giải thích exec.

| Thao tác | fd table | Offset A | Offset B |
|---|---|---:|---:|
| open a + dup b + open c | 3 và 4 → A; 5 → B (số chỉ minh họa) | 0 | 0 |
| read(a,1) | giống | 1 | 0 |
| read(b,1) | giống | 2 | 0 |
| read(c,1) | giống | 2 | 1 |
| close(a) | b vẫn tham chiếu A | 2 | 1 |
| lseek(b,0,SEEK_SET) | giữ nguyên object | 0 | 1 |

Read trên regular file dùng offset theo hợp đồng; pipe và thiết bị streaming có thể không seek và có semantics khác. Không suy luận read 0 là "hỏng phần cứng". Khi yêu cầu count=0, kết quả 0 cũng không chứng minh EOF. Điều kiện của test phải là count > 0 và kiểu object phù hợp. EOF trên stream khác "chưa có dữ liệu" khi vẫn có writer.

## Đọc write, read và errno như một hợp đồng

Chữ ký read trong unistd.h dùng ssize_t (signed) cho kết quả, size_t cho số byte yêu cầu. Nếu đọc tối đa 10 byte nhưng trả 3, ba byte đầu là dữ liệu mới. Không gán một ký tự NUL ở buf[3] trừ khi capacity đủ 4 và cần chuyển sang string. Nếu trả -1, đọc errno ngay và chỉ khi hợp đồng chỉ ra lỗi. errno không được tự reset về 0 ở lần gọi thành công. Dùng perror hoặc chuyển nguyên nhân thành thông báo phù hợp, đừng gửi error text thay dữ liệu sensor.

Với write, count > 0 và return k dương nhỏ hơn yêu cầu là tiến bộ, không phải thất bại hoàn toàn. Để gửi n byte cần giữ vị trí đã gửi. Không tự retry toàn bộ sau short write; nếu gửi command thiết bị lần nữa có thể lặp hành động. Nếu lỗi EINTR chưa chuyển byte, xem hợp đồng và retry; nếu EAGAIN, chờ readiness hoặc return caller theo chính sách. T06 sẽ triển khai state machine. Lab đầu tuần cố tình dùng file tạm và I/O nhỏ, có kiểm tra số byte đúng, không khẳng định đây là hàm I/O tổng quát.

```c
char buf[8];
ssize_t n = read(fd, buf, sizeof buf);
if (n < 0) {
    perror("read");
    /* xử lý hoặc trả lỗi, không convert n sang size_t */
} else if (n == 0) {
    /* EOF cho regular file với count > 0 */
} else {
    /* chỉ n byte đầu là dữ liệu mới, dùng fwrite nếu binary */
    fwrite(buf, 1, (size_t)n, stdout);
}
```

Việc fwrite có thể buffer và lỗi riêng; code thực tế cần kiểm số phần tử ghi và flush theo yêu cầu. Một chương trình trả 0 (exit status thành công) dù đã báo lỗi read khiến automation báo xanh giả. Xây đường cleanup, giữ lỗi gốc, kiểm close. Hãy đọc RETURN VALUE cùng ERRORS và NOTES của man page, không chỉ SYNOPSIS.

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

## Mã nguồn hoàn chỉnh: tên file thay đổi nhưng fd vẫn sống

Ví dụ names.c là thí nghiệm Linux user space hoàn chỉnh. Chỉ tạo thư mục tạm riêng. Không cần root. Chương trình dùng openat, linkat, symlinkat, renameat và unlinkat tương đối với một directory fd đã mở. Kết quả tự kiểm chứng inode, link count, symlink và dữ liệu sau unlink. Thiết kế kiểm tra lỗi ở mọi bước chính, cleanup chỉ thao tác tên biết trước trong directory do chương trình tạo.

```c
#define _POSIX_C_SOURCE 200809L
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

int main(void)
{
    char dir[] = "./names-XXXXXX";
    int root = -1, a = -1, b = -1, rc = 1;
    struct stat sa, sb, sl;
    char buf[3] = {0};

    if (!mkdtemp(dir)) { perror("mkdtemp"); return 1; }
    root = open(dir, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    if (root < 0) goto out;
    a = openat(root, "original", O_RDWR | O_CREAT | O_EXCL | O_CLOEXEC, 0600);
    if (a < 0 || write(a, "OK", 2) != 2) goto out;
    if (linkat(root, "original", root, "alias", 0) < 0 ||
        symlinkat("original", root, "shortcut") < 0) goto out;
    b = openat(root, "alias", O_RDONLY | O_CLOEXEC);
    if (b < 0 || fstat(a, &sa) < 0 || fstat(b, &sb) < 0 ||
        fstatat(root, "shortcut", &sl, AT_SYMLINK_NOFOLLOW) < 0) goto out;
    int same = sa.st_dev == sb.st_dev && sa.st_ino == sb.st_ino;
    printf("same inode=%d links=%lu symlink=%d\n", same,
           (unsigned long)sa.st_nlink, !!S_ISLNK(sl.st_mode));
    if (!same || sa.st_nlink != 2 || !S_ISLNK(sl.st_mode)) goto out;

    if (renameat(root, "original", root, "renamed") < 0 ||
        unlinkat(root, "renamed", 0) < 0 ||
        unlinkat(root, "alias", 0) < 0 ||
        fstat(a, &sa) < 0 || read(b, buf, 2) != 2) goto out;
    printf("links after unlink=%lu data=%s\n", (unsigned long)sa.st_nlink, buf);
    rc = !(sa.st_nlink == 0 && memcmp(buf, "OK", 2) == 0);
out:
    if (b >= 0 && close(b) < 0) rc = 1;
    if (a >= 0 && close(a) < 0) rc = 1;
    if (root >= 0) {
        /* Only names in our own private temporary directory. */
        (void)unlinkat(root, "shortcut", 0);
        (void)unlinkat(root, "original", 0);
        (void)unlinkat(root, "renamed", 0);
        (void)unlinkat(root, "alias", 0);
        if (close(root) < 0) rc = 1;
    }
    if (rmdir(dir) < 0) rc = 1;
    return rc;
}
```

### Walkthrough từng giai đoạn

- mkdtemp: tạo directory riêng, tên duy nhất; root là descriptor directory, không phải user root. O_DIRECTORY yêu cầu kiểu object là directory; O_CLOEXEC ngăn fd lọt sang chương trình exec.
- openat với O_CREAT|O_EXCL tạo file mới, không ghi đè file tồn tại. O_RDWR cho A đọc/ghi. Mode 0600 chỉ chủ sở hữu; umask có thể giảm quyền. Ghi hai byte OK, A có offset=2.
- linkat thêm alias tới cùng inode, còn symlinkat tạo object link chứa tên original. b=openat alias tạo trạng thái mở khác với a (offset của b=0).
- fstat trên a và b so cặp st_dev/st_ino, fstatat với AT_SYMLINK_NOFOLLOW lấy metadata link chứ không follow target. Link count regular file bằng 2.
- renameat original thành renamed: không đổi nội dung hay inode; shortcut trỏ tên original không còn. unlink renamed và alias giảm link count về 0. Inode/data vẫn được giữ bởi open descriptions a,b.
- read b nhận OK vì offset B bắt đầu 0. Dùng buf[3] khởi tạo zero để in %s ở thí nghiệm hai ký tự ASCII. Với protocol binary dùng memcmp/hex và length.
- close các fd, unlink phần symlink và rmdir. Nếu một thao tác thất bại, chương trình trả khác 0. Nó không retry short I/O hay fsync vì đây là lab riêng trên regular file, không phải storage service.

```bash
cd labs/t01
cc -std=c11 -Wall -Wextra -Werror names.c -o names
./names
```

Đầu ra dự kiến trên filesystem Linux hỗ trợ hard link:

```text
same inode=1 links=2 symlink=1
links after unlink=0 data=OK
```

Không so số inode, tên mkdtemp hay fd cụ thể. Trường mode và link count được quan sát từ fstat. Nếu chạy trên filesystem thiếu hard link hoặc policy không cho, chương trình trả lỗi; thử trên filesystem Linux của guest (ví dụ ext4), không chạy sudo để bỏ qua policy. Hãy tự thêm perror ở đường lỗi để thấy điều kiện nào không thỏa.

### Bài thực hành độc lập: dự báo trước khi đổi code

Bỏ unlink alias ở bước kiểm chứng (giữ cleanup cuối), dự đoán st_nlink=1; sửa điều kiện test tương ứng. Sau rename, dùng fstatat của shortcut không có AT_SYMLINK_NOFOLLOW và dự đoán lỗi ENOENT; thử fstatat có cờ thì metadata link tồn tại. Hoán đổi b=dup(a) thay cho openat, dự đoán read b tại offset 2 trả 0. Hãy viết bảng trước rồi chỉ sửa một biến và chạy lại từng ca. Thí nghiệm này làm rõ namespace khác lifetime, không dùng rm tập tin thật.

## Từ file đến controller, cache và độ bền dữ liệu

Kernel phối hợp I/O qua VFS, filesystem, page cache, lớp block và driver với regular file trên block device. Mô hình này khác với procfs hoặc file trên tmpfs. File có thể đọc được từ RAM mà không giao dịch storage trong lần gọi đó. Write thường có thể thành công khi dữ liệu đã được kernel chấp nhận mà chưa ghi bền xuống thiết bị.

Khi sản phẩm cần bền qua mất điện, đọc kỹ fsync, fdatasync, flush của thiết bị, quy tắc metadata, rename và directory sync. fsync không giải quyết nghĩa logic của offset. Độ bền còn phụ thuộc firmware storage và thiết kế nguồn. Đừng so sánh tốc độ chỉ với một lần gọi write. Đo riêng cache, flush, tải và chế độ power cycle được phép.

Với một device node, thao tác có thể đi tới driver. read của UART chờ byte theo termios và trạng thái của driver. Không thể mặc định lseek(fd, 0, SEEK_SET) có tác dụng trên UART hoặc pipe. Luôn xác định loại đối tượng trước khi áp dụng ví dụ regular file.

## Ba tầng buffer và độ bền khi mất điện

Khi dùng printf hoặc fwrite, libc có thể giữ dữ liệu trong user-space buffer. Khi flush, nó dùng syscall write để chuyển vào kernel, thường là page cache với regular file buffered I/O. Kernel có thể trả thành công trước khi dirty page được ghi xuống controller/media. Controller hoặc thiết bị lưu trữ còn có cache riêng. Các tầng khác nhau; đừng đánh đồng "in log", "ghi vào page cache" và "đã bền sau mất nguồn".

```flow
Application / stdio | Có thể mới nằm ở buffer libc. fflush đưa dữ liệu ra stream theo hợp đồng, không phải bảo đảm flash.
Syscall write | Kiểm fd, access mode, nhận byte vào đối tượng kernel. Kết quả là count hoặc lỗi.
Filesystem / page cache | Dirty data và metadata được quản lý, writeback có thể xảy ra sau.
Block layer / controller | Hàng đợi, DMA, cache của thiết bị và completion; không áp một flow cho mọi filesystem.
Media / durability | fsync yêu cầu bền theo contract device/filesystem; với đổi tên mới thường cần sync directory nữa.
```

Ví dụ lưu config bằng "temp + rename": viết tất cả vào file tạm cùng filesystem, kiểm short write, fflush nếu có stdio, fsync file và kiểm error, rename lên đích rồi fsync directory khi cần đảm bảo name qua crash. Phải xử lý quyền, chính sách, lỗi nguồn, FS cụ thể và retry có giới hạn. Không xem fsync luôn giải quyết mọi firmware/controller nói dối hoặc thiết kế update nhiều file. Trên flash, ghi liên tục có wear và latency; batching có đánh đổi mất data khi nguồn đứt. Không chạy test power-cut trên thiết bị thật chưa có snapshot.

### Phân biệt file I/O và giao tiếp driver

Regular file offset thường cập nhật theo byte và có thể seek. /dev/null discard dữ liệu viết, read thường trả 0. /dev/zero tạo byte 0, không đồng nghĩa EOF vì len có thể dương. Device node không lưu data tương đương file text; nó là điểm dispatch tới driver, mode bits điều khiển truy cập. Pipe không seek vì là byte stream; sysfs có ABI text riêng theo subsystem. Chọn đúng abstraction. Nếu muốn lấy một số đo, đọc hợp đồng driver thay vì tự áp vòng lặp regular file vào mọi fd.

## Các lỗi điển hình và kịch bản kỹ sư

### Trường hợp A — dịch vụ chạy từ terminal nhưng không chạy lúc boot

Giả sử app đọc cfg/settings.json bằng path tương đối. Khi bạn cd vào thư mục project rồi chạy, nó tìm thấy. Service manager có thể chạy từ thư mục khác. Giả thuyết thứ nhất là cwd khác; giả thuyết thứ hai là user hoặc quyền khác. Thu thập working directory, UID, path và errno. Chạy cùng binary với cwd khác trong thư mục lab. Chọn đường dẫn config rõ ràng hoặc cấu hình working directory trong service. Không tự sửa chmod 777.

### Trường hợp B — log chỉ hiện A dù nhận bốn byte

Giả sử record có hex 41 00 42 43. Không có căn cứ suy ra write hỏng chỉ từ printf %s. Ghi n, so từng byte trong phạm vi hợp lệ và xem parser có nhầm byte NUL với ký tự kết thúc chuỗi không. Thử memcmp với fixture gồm cả NUL. Bài T02 nối trực tiếp bài toán này với pointer, lifetime và kiểm tra độ dài.

### Trường hợp C — log biến mất sau reboot

Trước tiên xác định filesystem chứa file (df, mount info), service có chạy không, file có nằm trong /tmp hoặc tmpfs, stdout đi đâu và shutdown/flush có hoàn tất hay không. Nếu log được giữ trên flash, đánh giá chính sách rotation, giới hạn dung lượng, lỗi ghi và độ bền. Lập test với tên file mới, đồng hồ và môi trường riêng; không gây mất điện thiết bị đang vận hành.

## Ca debug thực tế: log rỗng nhưng lệnh chạy thành công

Giả sử chương trình ghi ABCD rồi đọc ngay và báo 0 byte. Người review đề xuất tăng buffer và chmod 777. Ta cần mô hình trước khi sửa: file có 4 byte, cùng fd offset sau write ở 4, read count=4 tại offset 4 sẽ nhận 0. Nếu file permissions đã cho phép mở, chmod không dịch offset. Nếu read thất bại thì kết quả -1 khác 0. Đề xuất phép đo có thể bác bỏ giả thuyết.

1. Tái hiện bằng offset.c trong lab, ghi lệnh build, exit status, output (không đo file riêng tư).
2. Dùng lseek(SEEK_CUR) trước và sau write/read, hoặc strace tại VM hỗ trợ ptrace. Trước write offset 0, sau write 4, sau read 0 byte vẫn 4.
3. Thử mở descriptor riêng O_RDONLY, không đổi code write. Nếu đọc được 4 byte thì dữ liệu tồn tại và lỗi liên quan position.
4. Thử lseek về 0 trên fd ban đầu, nếu success read đúng 4. Logic của ứng dụng phải chọn "đọc lại từ đầu" hay dùng fd khác, không vô điều kiện reset với stream.
5. Viết regression test: n=0 đúng khi ở EOF, n=4 sau seek, bytes đúng cả case có NUL và read count 0, đường lỗi close. Thử pipe không seek để phân biệt giả định.

Nếu output không như dự đoán, lưu read return, errno chỉ khi -1, real path, file type, stat size, open flags và process. Không nhảy thẳng tới driver hay điện áp. Một command trace cho thấy hợp đồng syscall tại thời điểm chạy; không cho biết toàn bộ scheduler hay bus.

## Kế hoạch tự học sáu buổi — kiểm chứng thay vì đọc thuộc

Buổi 1: vẽ chuỗi boot và lớp software/hardware, nhận dạng host/VM/target bằng uname, os-release và PID 1. Giải thích vì sao Ubuntu không phải kernel. Buổi 2: luyện quote, redirect, pipe và exit status, tự tạo cây thư mục tạm. Viết giải thích về mount, inode và permission bits cho từng thành phần path. Buổi 3: đọc open(2), read(2), lseek(2), path_resolution(7) và umask(2). Đọc prototype rồi tìm error, lập bảng offset và cases. Buổi 4: chạy intro_io/offset/shared sau dự đoán. Buổi 5: chạy names.c, thử ba thay đổi có đối chứng, ghi log và cleanup. Buổi 6: làm quiz, tự giới thiệu bằng sơ đồ fd → description → inode → filesystem; review đề xuất "chmod 777 + sleep 1 để sửa read 0", chỉ ra hai test độc lập.

Các tiêu chí làm chủ: tự giải thích được vì sao cùng tên không đồng nghĩa cùng fd, vì sao unlink không nhất thiết xóa bytes ngay, vì sao stdout và storage không giống nhau, và điều gì xảy ra ở kernel khi app gọi read. Nếu chưa diễn giải được bằng từ của bạn, làm lại lab và hỏi AI đưa câu hỏi dẫn dắt, không yêu cầu đáp án hoàn chỉnh. Chương C tiếp theo đi sâu ownership, array/byte và boundary mà bài này sử dụng.

## Tổng kết — kiến thức phải có trước khi sang C hệ thống

Bạn nên tự giải thích được:

- Một Linux device gồm hardware, boot chain, kernel, root filesystem và ứng dụng; phân biệt kernel với distribution.
- Cách shell sinh argv, vai trò PATH, quote, cwd, quyền thư mục, hard link, symlink, stdin/stdout/stderr và exit status.
- Binary khác process. Process dùng descriptor để yêu cầu kernel thao tác. Hai fd có thể chia sẻ file offset.
- Hợp đồng open, read, write, lseek, close và pread đối với ordinary file. Phân biệt EOF, short read, lỗi và dữ liệu có NUL.
- Page cache và giới hạn kết luận từ log. Tìm bằng chứng bằng man page, test tối giản và đo đúng biến.

Nếu chưa tự nói được vì sao chmod khác với quyền truy cập controller, hãy đọc lại phần cây thư mục và quyền. Nếu chưa giải thích được offset, thực hiện hai lab rồi vẽ bảng trước/sau mỗi syscall. Khi sang T02, dùng chính lượng byte read trả về để xây dựng parser an toàn.
