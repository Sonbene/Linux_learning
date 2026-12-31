## 01 · Bài toán: ứng dụng C giao tiếp với thiết bị như thế nào?

Hãy hình dung một máy Linux nhúng có cảm biến nhiệt độ, UART debug và LED. Application cần lấy sample, ghi cấu hình và nhận thông báo. Nhưng bạn không thể chỉ cast địa chỉ thanh ghi SoC thành con trỏ C rồi ghi. Từng thiết bị có quy tắc truy cập, địa chỉ và đặc tính điện riêng; CPU phân biệt quyền user/kernel. Hai ứng dụng không nên tự ý tranh chấp controller.

Device driver là mã quản lý tương tác giữa hệ điều hành và thiết bị hoặc tài nguyên logic. Application dùng một giao diện ổn định, chẳng hạn read(), write(), ioctl(), poll() hoặc thư viện gọi chúng. Driver hiểu đối tượng đang được thao tác, kiểm tra dữ liệu, tổ chức buffer và giao tiếp phần cứng nếu cần. Ta sẽ xây dựng **Character Device Driver** từ đầu. Không cần board: tạo thiết bị RAM 256 byte tên `/dev/vchar`. Kernel quản lý dữ liệu, ứng dụng C mở, đọc, ghi. RAM mất khi unload. Không có IRQ, MMIO, DMA thật; phần cuối chỉ rõ cách nối nguyên lý với board.

Sau bài này, bạn cần tự vẽ đường đi của open/read/write/close, hiểu major/minor, cdev, inode, file và fops; viết module có init/exit và error unwind; hiểu copy user, EOF, partial I/O, locking; build đúng headers, kiểm tra /sys, /dev và log. Đừng học thuộc một chuỗi hàm. Hãy học vì sao từng đối tượng tồn tại.

Chương gồm 26 phần, có thể chia 10 ngày. Nên đọc T01, T02, T04 và T06 trước. T09–10 về kernel build và lifecycle là điều kiện hữu ích; bài mẫu giải thích phần tối thiểu để đọc trước. Lab kernel chỉ tiến hành trong guest VM có snapshot.

## 02 · Device driver, kernel module và subsystem

Ba khái niệm liên quan nhưng khác nhiệm vụ. **Kernel module** là đơn vị mã nạp vào kernel đang chạy, nếu kernel cấu hình hỗ trợ. Nó có thể cung cấp driver, filesystem, thuật toán mã hóa hoặc tính năng khác. Driver cũng có thể built-in trong kernel image. File .ko là object ELF phù hợp architecture, có symbol, relocation và metadata, không phải executable user space để chạy bằng ./.

**Driver** xử lý behavior của loại thiết bị hoặc instance. Một platform driver có thể bind với nhiều platform_device; một I2C driver với nhiều i2c_client. Mỗi instance có state, resource và lifetime riêng. Lab chỉ có một instance vdev tĩnh.

**Subsystem** cung cấp mô hình dùng chung: TTY cho serial, input cho bàn phím, hwmon cho sensor, IIO cho đo lường, GPIO descriptor cho line. Driver nên sử dụng subsystem đúng, tránh tự phát minh ABI, power management và cơ chế event. Character device là một kiểu giao diện. Không phải mọi cảm biến cần cdev riêng. Ví dụ /dev/null là thiết bị logic không có hardware riêng, driver mạng dùng networking stack.

## 03 · User space, kernel space và system call

Cả ứng dụng và kernel chạy trên CPU, nhưng có quyền thực thi khác nhau. ARMv8-A thường chạy user code ở EL0, kernel ở EL1 (có biến thể khi có hypervisor). x86 có mức ring. MMU dịch địa chỉ ảo và kiểm tra quyền. Cùng giá trị địa chỉ ở process A/B chưa chắc trỏ cùng vùng vật lý. Pointer của user không tự trở thành kernel pointer an toàn.

```flow
User application | App cấp char buffer[16] trong không gian địa chỉ tiến trình và gọi read(fd, buffer, 16).
libc và syscall ABI | Chuẩn bị số syscall và tham số theo kiến trúc.
Kernel entry | CPU chuyển mức đặc quyền; kernel kiểm tra fd, quyền và tham số.
VFS và callback | VFS tìm struct file; driver kiểm tra hợp đồng và đọc RAM nó quản lý.
User return | API uaccess copy dữ liệu, kernel trả số byte hoặc lỗi, app đọc buffer.
```

Mode switch không nhất thiết là context switch sang task khác. Khi chờ mutex hoặc dữ liệu, scheduler có thể chạy task khác. Interrupt thiết bị là một sự kiện khác syscall. Kernel không dùng printf(), malloc(), fopen() của libc; có pr_info(), kmalloc(), kfree() và API kernel. Stack kernel giới hạn, không đặt mảng hàng trăm KiB trên stack. Một access sai trong kernel có thể làm hỏng cả hệ thống; vì vậy chỉ thử module trong VM có snapshot.

## 04 · Character, block và network device

### Character device

Character device thường cung cấp luồng byte, command hay event. Ví dụ /dev/ttyS0 (nếu có serial tương ứng), /dev/null, /dev/zero. Không có quy tắc mỗi read chỉ một ký tự. count có thể rất lớn; behavior do driver/ABI xác định. Có thể seek hoặc không, blocking hoặc không. /dev/null chấp nhận dữ liệu ghi rồi vứt bỏ, đọc EOF; /dev/zero cung cấp byte 0.

### Block device

Ví dụ /dev/mmcblk0 hoặc /dev/sda tùy phần cứng. Block subsystem tổ chức I/O storage theo block, request queue và sector. Filesystem có thể được xây trên thiết bị block. Đọc regular file qua filesystem/page cache khác truy cập trực tiếp block node. Không thực hành ghi vào block device chỉ để hiểu khái niệm, vì có thể phá dữ liệu.

### Network device

Network interface như eth0 tham gia networking stack. Application thường dùng socket, bind, send, recv, không open("/dev/eth0"). Có frame/packet, RX/TX và queue. Phân biệt giao diện để chọn subsystem. Character/block là loại special file; network interface có mô hình riêng.

## 05 · VFS và ý nghĩa của everything is a file

VFS là lớp cung cấp abstraction file chung. Khi app gọi read(fd, buf, n), nó không cần biết fd đại diện regular file, pipe hay node của driver. Kernel tìm đối tượng và gọi operations phù hợp. Mọi đối tượng không nhất thiết có /dev, hoặc cùng semantics.

```bash
ls -l /dev/null /dev/zero
stat /dev/null
cat /proc/devices
ls -l /proc/self/fd
```

Trong ls -l, ký tự đầu c chỉ character special file, b chỉ block special file, - regular, d thư mục, l symlink. Với node đặc biệt, cặp số thay vị trí thường là size chính là major/minor dưới dạng thập phân, không phải size buffer. /dev/vchar lưu số thiết bị để tra nơi xử lý, không chứa 256 byte của driver. Node có thể tồn tại dù không có driver, và xóa node không tự unload module hoặc hủy fd đã mở. Thử vẽ node như biển địa chỉ chỉ tới resource.

## 06 · Major, minor và dev_t

dev_t là kiểu kernel biểu diễn cặp major/minor. Major thường đại diện group/dải số đăng ký; minor phân biệt instance/channel. Có thể nhiều cdev cùng major nhưng khác dải minor. Không suy ra major là GPIO pin, IRQ hay địa chỉ hardware.

```c
/* Chỉ minh họa toán học, không cấp phát thực sự. */
dev_t ex = MKDEV(240, 3);
unsigned int maj = MAJOR(ex); /* 240 */
unsigned int min = MINOR(ex); /* 3 */
```

Không bắt chước layout bit bằng shift cố định. User space (glibc/Linux) dùng major()/minor() với st_rdev từ sys/sysmacros.h. Kernel dev_t và kiểu do libc biểu diễn có layout lịch sử khác. Số 240 chỉ là ví dụ, không hardcode cho lab thật.

```c
dev_t devno;
int ret = alloc_chrdev_region(&devno, 0, 1, "vchar");
if (ret < 0)
    return ret;
/* ... */
unregister_chrdev_region(devno, 1);
```

Baseminor 0, count 1; thành công trả 0 và ghi output vào &devno. Kernel chọn major phù hợp. Tên thường xuất hiện ở /proc/devices. Chưa đăng ký operation và chưa tạo node. register_chrdev_region nhận số chỉ định, có thể gặp trùng dải. Với 4 instances có thể cấp dải 4, cdev riêng hoặc chung; validate minor, state riêng và lifetime. Lab dùng một số động.

## 07 · Bốn đối tượng cần tách: dev_t, cdev, class và device

```flow
dev_t region | Dành dải số thiết bị, tránh xung đột registration.
struct cdev | Nhớ bảng file_operations; cdev_add liên kết số với operations, có thể live ngay.
struct class và struct device | Tổ chức device model, công bố dev_t qua sysfs và thông tin uevent.
devtmpfs hoặc udev | Tạo/quản lý tên, quyền và node /dev tùy môi trường.
Application | Mở node có số khớp, kernel dispatch callback. Không gọi driver qua tên string trực tiếp.
```

Đây là nhiệm vụ, không phải thứ tự lệnh cứng. cdev_init khởi tạo cdev và nhớ bảng ops; cdev_add publish mapping; cdev_del gỡ mapping và ngăn open mới, không tự giết fd cũ. class_create tạo nhóm lớp, device_create tạo device model instance. Nhiều tutorial gọi cdev_add trước device_create; sample chọn cdev_add sau cùng để không còn bước đăng ký dễ thất bại sau publish. Node có thể hiện sớm, open tạm thời fail; client đợi insmod thành công. State init trước publish bất kể thứ tự. Không nhầm struct device và struct file.

## 08 · file_operations — giao diện callback

```c
static const struct file_operations vchar_fops = {
    .owner   = THIS_MODULE,
    .open    = vchar_open,
    .release = vchar_release,
    .read    = vchar_read,
    .write   = vchar_write,
};
```

Bảng static const sống suốt module. .owner cho core lấy module reference, bình thường không unload khi reference còn; nó không khóa RAM hoặc giữ resource hardware khi unplug. VFS gọi callback phù hợp:

- open(struct inode *, struct file *): kiểm tra device, flags, setup per-open state.
- release(struct inode *, struct file *): dọn khi reference cuối open file description mất, không phải mỗi close(fd).
- read(struct file *, char __user *, size_t, loff_t *): copy byte ra user và trả số byte hoặc errno âm.
- write(struct file *, const char __user *, size_t, loff_t *): copy từ user, áp policy.
- llseek: thay vị trí nếu hỗ trợ; lab disable.
- unlocked_ioctl: command control path, cân nhắc compat_ioctl; chữ unlocked không nghĩa thread-safe.
- poll: báo readiness và liên kết wait queue; không tự đọc dữ liệu.
- mmap: thiết lập mapping theo hợp đồng, quyền và lifetime.

Linux 6.12 có legacy .read/.write và .read_iter/.write_iter; VFS đi nhánh phù hợp. Chỉ implement operation cần thiết. Callback rỗng trả0 cho mọi read mang nghĩa EOF, mọi write count>0 trả0 là không tiến triển, không phải "OK".

## 09 · inode, struct file, fd và private_data

Hình dung thư viện: tên trên kệ là path/dentry, cuốn sách và metadata là inode, mỗi phiên mượn với bookmark riêng giống struct file. Số thẻ là fd. Inode character special có i_rdev là dev_t và có thể cache i_cdev. Nó không chứa buffer. struct file chứa f_op, f_mode, f_flags, f_pos, private_data, reference và path. fd là chỉ số nguyên không âm trong bảng descriptor, có thể dùng lại sau close.

```flow
open A | fd a tham chiếu struct file A; f_pos ban đầu 0; private_data trỏ vdev.
dup(a) | fd same cũng tham chiếu struct file A, chung vị trí và file status flags.
open B | fd b tham chiếu struct file B riêng; f_pos=0; private_data trỏ cùng device.
Shared device | A/B dùng chung bytes và len; mutex giữ invariant.
Release | Khi reference cuối của một struct file mất, callback release dọn per-open state.
```

Struct file và fd là các lớp khác nhau. Callback có thể lấy device qua container_of:

```c
struct vchar_dev *d =
    container_of(inode->i_cdev, struct vchar_dev, cdev);
file->private_data = d;
```

container_of dựa trên layout struct C và địa chỉ member. Chỉ hợp lệ khi member thực sự ở trong object còn sống của đúng kiểu. private_data là slot driver/subsystem dùng để gắn context, VFS không tự hiểu nghiệp vụ. Nếu cần per-open memory, allocate session trong open với pointer tới device, release free session, device chỉ free khi hết reference. Lab dùng shared vdev tĩnh; offset theo file.

## 10 · Đường đi của open("/dev/vchar") trong Linux

Đối chiếu Linux v6.12, sơ đồ rút gọn (entry và nhánh phụ thuộc architecture, flags và filesystem).

```flow
open hoặc openat | Wrapper libc đi vào kernel; VFS phân giải path, kiểm tra quyền.
Character special inode | inode chứa i_rdev; default char operations dẫn tới chrdev_open.
chrdev_open | fs/char_dev.c tra cdev theo dev_t hoặc cache i_cdev; không có mapping có thể ENXIO.
replace_fops | Kernel lấy reference và thay file->f_op bằng operations thực của cdev.
vchar_open | Lấy device, kiểm flags, nonseekable_open, gắn private_data, tăng counter.
Trở về ứng dụng | Thành công trả số fd; lỗi trả -1 và errno.
```

Tìm def_chr_fops, chrdev_open, cdev_add và cdev_del trong source fs/char_dev.c. Default fops làm nhiệm vụ mở đúng driver. Sau open, mỗi read không cần phân giải lại path và major/minor theo kiểu naive: file đã gắn operations. Một fd có thể tiếp tục dùng khi tên node bị xóa.

Open cần hoàn tất setup trước return0; khi fail không tăng counter, hủy resource đã lấy. Driver thật có thể kiểm tra exclusive open, offline state hoặc device power. Lab không reset RAM mỗi open: reader mới không nên xóa state của producer.

## 11 · Đường đi của read và write

Read đi từ syscall qua fd lookup, vfs_read kiểm tra khả năng đọc và dispatch .read hay .read_iter. Write tương tự vfs_write. VFS có các kiểm tra chung, driver vẫn phải validate đặc tả. Kết quả tới app qua libc: số không âm hoặc -1 với errno.

```flow
write(fd, b, 5) | count là tối đa 5 byte app xin ghi, không phải số byte chắc chắn ghi.
fdget và VFS | Tra struct file đã mở, mode, access và operation.
vchar_write | private_data tới vdev, lấy mutex, tính số byte còn chỗ.
copy_from_user | Copy prefix vào staging buffer, có thể fault một phần.
RAM commit và offset | Chỉ ghi byte thành công; cập nhật len và pos tương ứng.
Return | App nhận số byte thực, 0 nếu yêu cầu 0, hoặc lỗi khi không tiến triển.
```

ssize_t có dấu để chứa số byte hoặc mã lỗi; size_t count không dấu; loff_t *ppos là vị trí của thao tác, VFS có thể dùng biến local rồi update struct file. Không dùng strlen(buf) vì payload binary có NUL; sizeof(buf) là độ rộng pointer. Driver không thể tin user nói count hợp lệ với buffer device. Nếu user xin 100, còn 3 byte thì return 3, không thêm 97 byte vô nghĩa. read trả0 trên finite buffer biểu diễn EOF; stream như UART có semantics khác, có thể chờ dữ liệu.

## 12 · Copy user: ranh giới bảo mật và error semantics

```c
/* SAI, buf đến từ user space và count không được validate. */
memcpy(kernel_buf, buf, count);
```

Pointer __user là annotation để tool như sparse kiểm tra. User pointer có thể không mapped, chỉ đọc, access lỗi page hoặc không đúng vùng. Kernel dùng uaccess. access_ok không đảm bảo mọi byte copy thành công. copy có thể sleep vì page fault; không gọi trong hard IRQ, khi interrupt disabled hoặc đang giữ spinlock.

```c
unsigned long not_copied = copy_from_user(tmp, buf, n);
size_t copied = n - not_copied;
if (!copied)
    return -EFAULT;
```

**copy_from_user/copy_to_user trả số byte CHƯA copy**, không trả số byte đã copy hay errno âm. n=10, return3 nghĩa prefix 7 byte copy được. get_user/put_user cho giá trị một kiểu có convention 0 hoặc -EFAULT. Khi n dương mà không tiến triển, trả -EFAULT; khi có prefix, trả số dương và cập nhật state đúng. Staging tmp[256] nhỏ cố định giúp không sửa vùng device ngoài prefix; copy_from_user có thể zero-pad phần chưa copy trong đích. Không copy thẳng vào data rồi giả vờ không thay đổi gì ở nhánh lỗi.

```formula
Số byte copy được :: done = n − remain = 10 − 3 = 7 :: remain là số byte chưa copy, không phải errno.
```

Read dùng simple_read_from_buffer trong fs/libfs.c: kiểm pos/count/available, copy_to_user, cập nhật pos theo số byte thực. Helper không tự lock, không quản lifetime và không hiểu policy device; phải truyền len đúng. Ta sẽ dùng helper dưới mutex.

## 13 · Thiết kế ABI vchar trước khi code

Một driver cần hợp đồng rõ, nếu không app và test không biết behavior đúng. Ta định nghĩa shared byte array capacity=256, len=0 ban đầu, mỗi lần open mới có offset=0. len là số byte hợp lệ, không phải capacity. Byte 0 là dữ liệu.

- Read tại p<len: copy tối đa min(count,len-p); tăng p theo số byte copy được. count=0 trả0, p>=len với count dương trả0 (EOF).
- Write tại p<256: ghi tối đa min(count,256-p), len=max(len,p+written). p>=256 và count dương trả -ENOSPC. count=0 là no-op.
- Mở mới không truncate. Ghi ABCD rồi mở mới ghi X cho XBCD, len vẫn 4. Đây là policy của sample, không tự có regular-file O_TRUNC semantics. O_APPEND bị từ chối lúc open và với write count dương nếu flag được bật sau open; seek/pread/pwrite tắt bằng nonseekable_open.
- Hai open độc lập có offset riêng, dup chia sẻ offset. Bytes/len dùng chung. Mutex bảo vệ dữ liệu. Nếu nhiều thread cùng thao tác một open description cần serialize phía caller để có vị trí nhất quán.
- Dữ liệu mất khi unload; không có storage, event/stream, wait queue hoặc ioctl thật.

```formula
Read khi offset còn hợp lệ :: n = min(count, len − p) :: Chỉ tính nếu p < len; count dương và p ≥ len thì EOF.
Write khi offset còn chỗ :: n = min(count, 256 − p) :: Chỉ tính nếu p < 256; biên hết chỗ với count dương là -ENOSPC.
Metadata sau write có tiến triển :: len_new = max(len, p + written) :: p là offset trước write. Chỉ tăng theo số byte thực tế đã ghi.
```

### Dự đoán trên giấy

A mở R/W, write "ABCD" trả4, pA=4, len=4. Read A count2 trả0 vì đã ở cuối. B mới mở, pB=0, read 10 trả4. C mới mở ghi X, pC=1, len=4, buffer XBCD. D mới mở đọc từ 0 thấy XBCD. E ghi 257 byte vào offset0, return256, pE=256; lần ghi dương tiếp theo ENOSPC. Không có lý do sleep để đọc lại A. Nếu muốn data mới, mở lại.

Ở trường hợp copy một phần p=254 count10, request thực n=2, copy thành công1: return1, p=255. len có thể tăng tới 255, không khẳng định 2 byte đã ghi. Nếu không copy byte nào, RAM/pos không đổi và báo EFAULT. Test phải kiểm cả data, length, offset và error.

## 14 · Module init/exit, resource lifetime và publish ordering

Kernel module có init trả int và exit trả void. Khi init thất bại, không kỳ vọng framework gọi exit để undo tài nguyên bạn đã lấy. Clean đúng thứ tự ngược phụ thuộc. __init/__exit đánh dấu section của entry; đừng gọi code init đã giải phóng.

```flow
Init state | Mutex, RAM và counter phải sẵn trước callback có thể chạy.
Reserve region | alloc_chrdev_region; lỗi thì trả ngay, chưa có region.
Create class | class_create trả pointer hoặc ERR_PTR; lỗi thì unregister region.
Create device | device_create công bố sysfs; lỗi thì destroy class rồi unregister.
Publish cdev | cdev_init và cdev_add sau cùng; node có thể visible trước dispatch, client đợi init thành công.
Exit | cdev_del, device_destroy, class_destroy, unregister region theo thứ tự ngược.
```

Các API có convention khác nhau. alloc_chrdev_region/cdev_add trả int, 0 hoặc negative errno. class_create/device_create trả pointer hoặc ERR_PTR: dùng IS_ERR rồi PTR_ERR, không chỉ so NULL. Đừng gọi class_destroy lên ERR_PTR. Nếu cdev_init đã init kobject mà cdev_add thất bại, kobject_put bỏ tham chiếu đã lấy; không dùng cdev_del như thể add thành công. Xem fs/char_dev.c theo tag.

Sample chủ ý không có bước registration dễ fail sau cdev_add. Một số driver gọi cdev_add trước device_create, nhưng cdev đã live ngay; nếu sau đó fail phải xem cả fd có thể đang mở và lifetime state. Cdev_device_add thuận tiện với struct device được khởi tạo đúng, cũng có lưu ý opens khi add fail trong API docs. Không kết luận một công thức cleanup đơn giản phù hợp mọi driver.

vdev tĩnh sống cùng module, .owner giữ reference bình thường. cdev_del ngăn mở mới, fd đang mở ở driver remove/hot-unplug vẫn có thể gọi fops. Khi hardware bị tháo, cần đánh dấu offline, ngăn công việc mới, dừng IRQ/work, wake waiters và chỉ free object khi refs về 0. Module reference không bảo đảm hardware còn tồn tại. Không force rmmod.

Failure injection của bài: fail_step=1 sau region, 2 sau class, 3 sau device (trước cdev publish), trả -EIO cố ý. Mỗi nhánh giải phóng đúng tài nguyên, không panic, không ghi MMIO. Đây là test có chủ đích cho rollback, không chứng minh mọi lỗi race.

## 15 · /sys, /dev, devtmpfs, udev và quyền

device_create đưa struct device với dev_t vào driver model, thông tin sysfs và uevent. Guest thường mount devtmpfs tại /dev; manager như udev tạo/quản lý symlink, tên và quyền theo policy. Image BusyBox có thể dùng mdev, node tạo sẵn, devtmpfs hoặc không có manager. Không mặc định device_create luôn đảm bảo /dev/node.

Sau insmod, kiểm /proc/devices có tên vchar? /sys/class/vchar/vchar/dev có M:m? /sys/dev/char/M:m trỏ tới đâu? ls -l /dev/vchar c và major/minor khớp? Nếu sysfs có số mà node thiếu, xem devtmpfs/udev; nếu EACCES, xem mode/user/group/ACL/LSM, không chmod 777. Module load cần quyền cao hơn mở node; sản phẩm dùng policy tối thiểu.

Manual mknod chỉ làm trong VM lab đã load đúng vchar, khi node thực sự vắng mặt.

```bash
pair=$(cat /sys/class/vchar/vchar/dev) || exit 1
printf 'actual device=%s\n' "$pair"
if [ ! -e /dev/vchar ] && [ ! -L /dev/vchar ]; then
    sudo mknod -m 600 /dev/vchar c "${pair%:*}" "${pair#*:}"
    ls -l /dev/vchar
fi
```

Không dùng số major cố định. Ghi nhận nếu tạo node bằng tay; cuối lab chỉ xóa node do chính mình tạo sau close và unload. Node manual không tự biến mất; node manager có thể có độ trễ khi remove. Không overwrite node có sẵn của hệ thống.

## 16 · Mã nguồn hoàn chỉnh: vchar_ram.h và vchar.c

Tải gói lab, giải nén labs/t11. Module nhắm API Linux 6.12. class_create(name) một argument áp dụng Linux >=6.4; kernel cũ có signature khác, đọc header của target. Kernel internal ABI không ổn định qua version như system call ABI.

### File vchar_ram.h

Header thuần memory dùng chung trong kernel và host test. vchar_space chặn phép tính theo capacity, vchar_store chỉ ghi prefix thực. pos signed được validate trong driver trước khi cast; invariant len<=256. Hai hàm gọi dưới mutex khi là driver.

```c
/* SPDX-License-Identifier: GPL-2.0 */
#ifndef VCHAR_RAM_H
#define VCHAR_RAM_H

#ifdef __KERNEL__
#include <linux/types.h>
#include <linux/string.h>
#else
#include <stddef.h>
#include <string.h>
#endif

#define VCHAR_CAP 256U
struct vchar_ram {
    unsigned char bytes[VCHAR_CAP];
    size_t len;
};

/* Pure buffer policy; caller validates signed offsets and serializes access. */
static inline size_t vchar_space(size_t pos, size_t count)
{
    if (pos >= VCHAR_CAP)
        return 0;
    return count < VCHAR_CAP - pos ? count : VCHAR_CAP - pos;
}

/* src contains the bytes successfully copied from user space, not the request. */
static inline size_t vchar_store(struct vchar_ram *ram, size_t pos,
                                  const unsigned char *src, size_t count)
{
    size_t n = vchar_space(pos, count);

    if (!n)
        return 0;
    if (pos > ram->len)
        memset(ram->bytes + ram->len, 0, pos - ram->len);
    memcpy(ram->bytes + pos, src, n);
    if (pos + n > ram->len)
        ram->len = pos + n;
    return n;
}
#endif
```

### File vchar.c

Đọc toàn bộ để thấy tương quan state, fops, init/exit. Đây là mã giáo học, không phải production driver.

```c
// SPDX-License-Identifier: GPL-2.0
/* Teaching driver for Linux 6.12 API; load only in a disposable Linux VM. */
#include <linux/module.h>
#include <linux/init.h>
#include <linux/fs.h>
#include <linux/cdev.h>
#include <linux/device.h>
#include <linux/mutex.h>
#include <linux/atomic.h>
#include <linux/uaccess.h>
#include <linux/err.h>
#include <linux/kobject.h>
#include <linux/kernel.h>
#include "vchar_ram.h"

#define VCHAR_NAME "vchar"

struct vchar_dev {
    struct cdev cdev;
    struct mutex lock;
    struct vchar_ram ram;
    atomic_t opens;
};

static struct vchar_dev vdev;
static dev_t devno;
static struct class *vclass;
static int fail_step;
module_param(fail_step, int, 0444);
MODULE_PARM_DESC(fail_step, "Inject init failure after region(1), class(2), device(3)");

static int vchar_open(struct inode *inode, struct file *file)
{
    struct vchar_dev *d = container_of(inode->i_cdev, struct vchar_dev, cdev);
    int ret;

    if (file->f_flags & O_APPEND)
        return -EINVAL;  /* Explicitly unsupported by this teaching ABI. */
    ret = nonseekable_open(inode, file);
    if (ret)
        return ret;
    file->private_data = d;
    pr_info("vchar: open descriptions=%d\n", atomic_inc_return(&d->opens));
    return 0;
}

static int vchar_release(struct inode *inode, struct file *file)
{
    struct vchar_dev *d = file->private_data;

    (void)inode;
    pr_info("vchar: release descriptions=%d\n", atomic_dec_return(&d->opens));
    return 0;
}

static ssize_t vchar_read(struct file *file, char __user *buf,
                          size_t count, loff_t *ppos)
{
    struct vchar_dev *d = file->private_data;
    ssize_t ret;

    if (mutex_lock_interruptible(&d->lock))
        return -ERESTARTSYS;
    /* Bounds, EOF, partial user copy and advancing *ppos are handled here. */
    ret = simple_read_from_buffer(buf, count, ppos, d->ram.bytes, d->ram.len);
    mutex_unlock(&d->lock);
    return ret;
}

static ssize_t vchar_write(struct file *file, const char __user *buf,
                           size_t count, loff_t *ppos)
{
    struct vchar_dev *d = file->private_data;
    unsigned char tmp[VCHAR_CAP];
    size_t n, copied;
    ssize_t ret;

    if (!count)
        return 0;
    if (file->f_flags & O_APPEND)
        return -EINVAL;
    if (mutex_lock_interruptible(&d->lock))
        return -ERESTARTSYS;

    if (*ppos < 0) {
        ret = -EINVAL;
        goto out;
    }
    if (*ppos >= VCHAR_CAP) {
        ret = -ENOSPC;
        goto out;
    }
    n = vchar_space((size_t)*ppos, count);
    /* copy_from_user returns the number of bytes NOT copied. */
    copied = n - copy_from_user(tmp, buf, n);
    if (!copied) {
        ret = -EFAULT;
        goto out;
    }
    /* Commit only the copied prefix; failed copy must not zero old RAM. */
    ret = vchar_store(&d->ram, (size_t)*ppos, tmp, copied);
    *ppos += ret;
out:
    mutex_unlock(&d->lock);
    return ret;
}

static const struct file_operations vchar_fops = {
    .owner   = THIS_MODULE,
    .open    = vchar_open,
    .release = vchar_release,
    .read    = vchar_read,
    .write   = vchar_write,
    /* nonseekable_open disables lseek, pread and pwrite. */
};

static int __init vchar_init(void)
{
    struct device *device;
    int ret;

    if (fail_step < 0 || fail_step > 3)
        return -EINVAL;
    mutex_init(&vdev.lock);
    atomic_set(&vdev.opens, 0);
    memset(&vdev.ram, 0, sizeof(vdev.ram));

    ret = alloc_chrdev_region(&devno, 0, 1, VCHAR_NAME);
    if (ret)
        return ret;
    if (fail_step == 1) {
        ret = -EIO;
        goto err_region;
    }

    vclass = class_create(VCHAR_NAME); /* Linux >= 6.4 */
    if (IS_ERR(vclass)) {
        ret = PTR_ERR(vclass);
        goto err_region;
    }
    if (fail_step == 2) {
        ret = -EIO;
        goto err_class;
    }

    device = device_create(vclass, NULL, devno, NULL, VCHAR_NAME);
    if (IS_ERR(device)) {
        ret = PTR_ERR(device);
        goto err_class;
    }
    if (fail_step == 3) {
        ret = -EIO;
        goto err_device;
    }

    /* Publish dispatch LAST: no fallible setup after cdev_add.
     * A node may briefly be visible before open can succeed.
     */
    cdev_init(&vdev.cdev, &vchar_fops);
    vdev.cdev.owner = THIS_MODULE;
    ret = cdev_add(&vdev.cdev, devno, 1);
    if (ret) {
        kobject_put(&vdev.cdev.kobj); /* init happened; add did not */
        goto err_device;
    }
    pr_info("vchar: ready %u:%u, capacity=%u\n",
            MAJOR(devno), MINOR(devno), VCHAR_CAP);
    return 0;

err_device:
    device_destroy(vclass, devno);
err_class:
    class_destroy(vclass);
err_region:
    unregister_chrdev_region(devno, 1);
    return ret;
}

static void __exit vchar_exit(void)
{
    /* .owner pins module while normal opens are held. Never force unload. */
    cdev_del(&vdev.cdev);
    device_destroy(vclass, devno);
    class_destroy(vclass);
    unregister_chrdev_region(devno, 1);
    pr_info("vchar: removed\n");
}

module_init(vchar_init);
module_exit(vchar_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("Embedded Linux Mastery: bounded RAM character device");
```

Dùng .owner và cdev.owner để core bảo vệ references bình thường. Mutex init trước publish. private_data nối open tới data path. simple_read_from_buffer làm bounds/copy/offset; write dùng staging rồi commit prefix. init chọn publish dispatch cuối, lỗi nào cũng có cleanup đúng lớp. Không có hardware hoặc ioctl/poll riêng. Code phải được build với header thật trước khi nạp trong guest.

## 17 · Phân tích open và release theo từng tham số

```c
static int vchar_open(struct inode *inode, struct file *file);
static int vchar_release(struct inode *inode, struct file *file);
```

Khi chrdev_open tìm đúng cdev, inode->i_cdev trỏ member trong vdev. container_of lấy d. Kiểm O_APPEND trước update counter. nonseekable_open tắt các mode cho seek/positional I/O, không tạo file mới hoặc xóa buffer. File mới có f_pos ban đầu. private_data gắn instance để read/write/release không cần lookup tên lần nữa.

opens đếm open file descriptions chưa release, không đếm fd numbers. atomic_inc_return/atomic_dec_return tránh mất cập nhật counter, không thay mutex/refcount. pr_info phục vụ học, log có thể xen kẽ nếu đồng thời; sản phẩm thường pr_debug hoặc trace. dup không gọi open lần nữa. close(a) vẫn còn dup(a) thì chưa release; core gọi release khi reference cuối mất (có thể sau close nếu refs khác). Lab không free vdev mỗi release, vì device tĩnh còn phục vụ client khác.

Nếu thiết kế session động, open allocate session và giữ ref device, thành công mới báo0; fail cleanup session; release giảm ref và free session. Nếu exclusive open, cần đồng bộ check/set busy. Nếu device offline, return mã lỗi theo ABI trước khi dùng resource đã tháo.

## 18 · Phân tích read, write và file position

### Read từng bước

D lấy từ private_data. mutex_lock_interruptible có thể chờ writer, bị signal thì trả -ERESTARTSYS (kernel có thể restart, user có thể thấy EINTR tùy signal). helper nhận buf, count, ppos, bytes, len; kiểm giới hạn, EOF và copy user. Thực sự copy bao nhiêu cập nhật offset bấy nhiêu. Unlock trên mọi đường sau khi lock. Không return len cho mọi request, không tự init user pointer.

### Write từng bước

count0 no-op, reject append; lock, check *ppos<0 và >=256 trước cast. n=min(count,256-p). copy_from_user vào tmp, residual; copied=n-residual. copied0 lỗi EFAULT không commit. copied>0 vchar_store cập nhật bytes, max(len,p+copied), ppos+=ret. Out label unlock cả success và failure.

Giả sử p=254, count=10: nếu copy đủ n=2 return2, p=256. App muốn gửi all phải xử lý short write, lần tiếp có thể ENOSPC; retry không vô hạn. Nếu copy 1/2, return1, p=255; slot 255 cũ không bị thay đổi. Nếu p âm không cast sang size_t rồi truy cập. Luôn tránh phép cộng p+count trước bounds check vì count có thể cực lớn.

### Vì sao lock không đảm bảo atomic offset cho mọi fd?

Một số VFS path lấy snapshot local pos trước callback. Mutex trong vchar bảo vệ bytes/len, không đủ cam kết hai luồng đồng thời trên cùng struct file có vị trí serialized. Bài kiểm chứng dup tuần tự. Caller serialize chung OFD nếu cần. Driver production cần định nghĩa concurrency contract, xem f_mode/VFS hoặc dùng per-open state khóa phù hợp. Hai file từ hai open độc lập có p riêng; ghi vào offset0 có thể overwrite nhau theo thứ tự lock, không tự append.

## 19 · Build đúng kernel: Kbuild, Makefile, toolchain

Không gcc vchar.c -o vchar.ko giống app. Kernel dùng generated headers, config, compile flags, symbol version, modpost và metadata. Makefile obj-m chọn module. Native client dùng HOSTCC, check chỉ chạy phần RAM thuần.

```makefile
# Linux >= 6.4, target header tree chosen explicitly.
obj-m += vchar.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2

.PHONY: all module client check clean
all: module client
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: vchar_test
vchar_test: test.c vchar_ram.h
	$(HOSTCC) $(UCFLAGS) test.c -o $@
vchar_model: model_test.c vchar_ram.h
	$(HOSTCC) $(UCFLAGS) model_test.c -o $@
check: vchar_model
	./vchar_model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f vchar_test vchar_model
```

### Chuẩn bị VM

Guest Linux snapshot do bạn kiểm soát (Ubuntu/Debian có kernel >=6.4, bài đối chiếu 6.12). Kiểm uname -r, uname -m và build tree chính xác. Kernel distro cần hỗ trợ module; /lib/modules/$(uname -r)/build trỏ headers đúng release. Nếu thiếu, cài package headers của guest theo distro rồi có thể reboot vào kernel tương ứng. Tự build kernel cần config/build artifacts; modules_prepare chưa chắc đủ nếu CONFIG_MODVERSIONS. Không tắt Secure Boot hoặc signature enforcement để ép nạp.

```bash
uname -r
uname -m
test -d "/lib/modules/$(uname -r)/build" || echo "Thiếu build tree"
make check client      # không cần headers/root
make                   # chỉ guest có headers
file vchar.ko vchar_test
modinfo vchar.ko
```

vermagic giúp phát hiện một số mismatch; Invalid module format kiểm dmesg, machine, headers, config, symbol versions. Unknown symbol có thể do dependency/export. Không insmod -f. Cross-build cần KDIR target đã chuẩn bị, ARCH và CROSS_COMPILE phù hợp (arm64/aarch64-linux-gnu- ví dụ nếu toolchain có). Client cũng cần target ABI/sysroot, không đưa binary host x86 chạy ARM. Test runtime trên môi trường đúng kernel.

## 20 · Nạp và kiểm tra driver trong guest

**Chỉ làm phần kernel trên VM có snapshot, không phải terminal web, máy công ty hay board đang vận hành.** Nếu không có VM, dùng make check client và đọc source; đó chưa phải thực thi driver.

```bash
sudo insmod ./vchar.ko
lsmod | grep -w vchar
grep -w vchar /proc/devices
cat /sys/class/vchar/vchar/dev
ls -l /dev/vchar
sudo dmesg | grep 'vchar:' | tail -12
```

Mong đợi module live, region được đăng ký, sysfs M:0 và node c matching nếu cơ chế node sẵn. Log ready in major thực tế, minor0, capacity256. Major có thể thay qua reload. Nếu node không có, xử lý mục 15 trước khi ghi. Không dùng node khác.

Với buffer rỗng mới nạp:

```bash
printf 'Hello Embedded Linux\n' | sudo tee /dev/vchar
sudo cat /dev/vchar
sudo dmesg | grep 'vchar:' | tail -12
sudo rmmod vchar
```

Dự kiến dòng Hello Embedded Linux (21 byte gồm newline). tee mở ghi và in ra stdout. cat mở đọc lại từ pos0, read có byte, lần tiếp EOF nên dừng. Nếu dùng cùng fd vừa ghi thì p ở cuối và read0 đúng. Sau rmmod, region/class được thu hồi. Node manual còn, node tự tạo có thể remove bất đồng bộ. Dữ liệu chỉ trong RAM. Đây là output dự kiến chứ không phải log đã thu từ guest. Reload mới để test client.

## 21 · User-space test.c — kiểm chứng toàn bộ ABI

Một lần echo/cat chỉ kiểm path happy case. Ta cần test boundary, NUL, short read/write, EOF, dup, open riêng, seek không hỗ trợ, append, ENOSPC và 10 lần open/close. Client dành cho /dev/vchar đúng của guest, fresh module, không có client khác. Client đọc dev_t từ sysfs, kiểm node character và major/minor trước open, kiểm fstat sau open. Hãy vẫn đối chiếu node thủ công; chỉ chạy trong VM lab. Test deterministic coi partial unexpected là fail; app production cần xử lý signal, I/O một phần và timeout theo ABI.

```c
/* Run only against the teaching /dev/vchar in a disposable guest.
 * Start with a fresh module, no other processes accessing it.
 */
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/sysmacros.h>
#include <unistd.h>
#include "vchar_ram.h"

#define PATH "/dev/vchar"

static void die(const char *what)
{
    perror(what);
    exit(EXIT_FAILURE);
}
static void check(int condition, const char *what)
{
    if (!condition) {
        fprintf(stderr, "FAIL: %s\n", what);
        exit(EXIT_FAILURE);
    }
}
static dev_t verify_node(void)
{
    unsigned int maj, min;
    struct stat st;
    FILE *attr = fopen("/sys/class/vchar/vchar/dev", "r");

    if (!attr) die("open sysfs dev");
    check(fscanf(attr, "%u:%u", &maj, &min) == 2, "parse actual device number");
    if (fclose(attr) < 0) die("close sysfs dev");
    if (stat(PATH, &st) < 0) die("stat " PATH);
    check(S_ISCHR(st.st_mode) && major(st.st_rdev) == maj &&
          minor(st.st_rdev) == min, "node must match the teaching module");
    return st.st_rdev;
}
static int open_dev(int flags)
{
    dev_t expected = verify_node();
    int fd = open(PATH, flags);
    struct stat st;

    if (fd < 0) die("open " PATH);
    if (fstat(fd, &st) < 0) die("fstat");
    check(S_ISCHR(st.st_mode) && st.st_rdev == expected, "opened wrong node");
    return fd;
}
static void close_dev(int fd)
{
    if (close(fd) < 0) die("close");
}

int main(int argc, char **argv)
{
    unsigned char b[4], blob[VCHAR_CAP + 1], out[VCHAR_CAP];
    const unsigned char packet[] = {0x41, 0x00, 0x42, 0x43};
    int fd, a, same, other;
    size_t i;

    if (argc == 2 && strcmp(argv[1], "--hold") == 0) {
        fd = open_dev(O_RDONLY);
        puts("fd held; press Enter to close");
        (void)getchar();
        close_dev(fd);
        return 0;
    }
    if (argc != 1) {
        fprintf(stderr, "usage: %s [--hold]\n", argv[0]);
        return 2;
    }

    fd = open_dev(O_RDWR);
    check(read(fd, b, 1) == 0, "fresh buffer empty (reload first)");
    check(write(fd, packet, sizeof packet) == (ssize_t)sizeof packet,
          "binary packet write");
    check(read(fd, b, sizeof b) == 0, "same fd already at EOF");
    close_dev(fd);

    a = open_dev(O_RDONLY);
    same = dup(a);
    if (same < 0) die("dup");
    other = open_dev(O_RDONLY);
    check(read(a, b, 1) == 1 && b[0] == 0x41, "first fd reads A");
    check(read(same, b, 1) == 1 && b[0] == 0, "dup shares offset, reads NUL");
    check(read(other, b, 1) == 1 && b[0] == 0x41, "new open starts at zero");
    check(read(a, b, sizeof b) == 2 && b[0] == 0x42 && b[1] == 0x43,
          "short read B,C");
    check(read(same, b, 1) == 0, "dup at EOF");
    errno = 0;
    check(lseek(a, 0, SEEK_SET) == -1 && errno == ESPIPE, "no seek");
    close_dev(same);
    close_dev(a);
    close_dev(other);
    puts("PASS: binary data, EOF, short read, dup, independent open, no seek");

    for (i = 0; i < sizeof blob; ++i)
        blob[i] = (unsigned char)(i & 0xff);
    fd = open_dev(O_WRONLY);
    check(write(fd, blob, sizeof blob) == VCHAR_CAP, "257-byte write is short");
    check(write(fd, blob, 0) == 0, "zero write at capacity");
    errno = 0;
    check(write(fd, blob, 1) == -1 && errno == ENOSPC, "full buffer ENOSPC");
    close_dev(fd);
    fd = open_dev(O_RDONLY);
    check(read(fd, out, sizeof out) == VCHAR_CAP, "read full capacity");
    check(memcmp(out, blob, VCHAR_CAP) == 0, "exact bytes preserved");
    check(read(fd, b, 1) == 0, "EOF after full read");
    close_dev(fd);
    puts("PASS: capacity, short write, zero write, ENOSPC, content");

    (void)verify_node();
    errno = 0;
    fd = open(PATH, O_WRONLY | O_APPEND);
    if (fd >= 0) close_dev(fd);
    check(fd == -1 && errno == EINVAL, "O_APPEND rejected");
    fd = open_dev(O_WRONLY);
    check(fcntl(fd, F_SETFL, O_APPEND) == 0, "set O_APPEND via fcntl");
    errno = 0;
    check(write(fd, blob, 1) == -1 && errno == EINVAL,
          "write rejects O_APPEND added after open");
    close_dev(fd);
    for (i = 0; i < 10; ++i) {
        fd = open_dev(O_RDONLY);
        close_dev(fd);
    }
    puts("PASS: append rejection and 10 open/close cycles");
    return 0;
}
```

```bash
sudo insmod ./vchar.ko
cat /sys/class/vchar/vchar/dev
ls -l /dev/vchar
sudo ./vchar_test
sudo dmesg | grep 'vchar:' | tail -20
sudo rmmod vchar
```

Dự kiến các dòng PASS: binary data/EOF/short read/dup/independent/no seek; capacity/short write/ENOSPC/content; reject append/10 open-close. Cần chính xác input mới, module mới. Nếu thất bại ghi giá trị ret/errno và bước, đừng sửa ngay code để in PASS. Ở môi trường thiếu kernel headers/guest, mức xác minh giới hạn host-only như bên dưới.

```bash
make check client
```

Host test model_test.c dùng chính vchar_ram.h, kiểm capacity, commit prefix, zero-fill gap, overwrite và bounds, compiler build client. Không mô phỏng VFS, module, syscall, user copy, mutex hay node. Đừng chạy vchar_test trên machine chưa có đúng driver.

## 22 · Debugging: tìm lỗi theo từng lớp

### Case 1 — insmod thành công nhưng open báo ENOENT

ENOENT là đường dẫn không tìm thấy. Đo /proc/devices, /sys/class/vchar/vchar/dev, /sys/dev/char/M:m, ls -l /dev/vchar. Nếu sysfs có dev mà node thiếu, xem devtmpfs/udev. Nếu sysfs cũng thiếu, kiểm registration/device và module live. Không sửa callback trước khi biết có tới nó không.

### Case 2 — node tồn tại nhưng open báo ENXIO

Node có thể mang số không ánh xạ cdev đang live. So số thực tế theo sysfs, xem cdev_add return/log ready. Node từ lần unload trước có thể stale vì major động. Nếu EACCES, kiểm quyền inode/LSM, phân biệt lỗi mapping. Không chmod 777.

### Case 3 — cat in mãi hoặc in rỗng

Nếu callback luôn return count mà không tăng *ppos, cat gọi read mãi không thấy EOF. Nếu p=len, read0 đúng finite buffer. Nếu data có NUL, printf("%s") hiển thị ít hơn số byte thật; dùng od và return. Log count, pos trước/sau và ret (không log payload nhạy cảm). Tách test một fd, dup và nhiều thread.

```bash
# Trong guest đã nạp đúng module và có data.
sudo strace -yy -e trace=openat,read,write,close cat /dev/vchar
sudo dmesg | grep 'vchar:' | tail -20
```

strace quan sát syscall, fd, return/errno; không thấy từng instruction của callback. Loader cũng có open/read. Chọn dòng /dev/vchar. Kernel log có thể giới hạn quyền đọc.

### Case 4 — dữ liệu sai hoặc len vượt capacity

Kiểm signedness, count, offset, bound trước copy và thứ tự commit. Nếu code return copy_from_user trực tiếp, full success trả0 làm app tưởng chưa ghi byte. Test n=8 residual0, residual3, residual8: return8,5,-EFAULT; state chỉ thay ở prefix thực. Không cố dereference một user pointer sai trong module để gây crash; dùng model/fault injection đúng trong guest.

### Case 5 — module in use

Trong guest terminal A chạy sudo ./vchar_test --hold; B thử sudo rmmod vchar. Mong đợi từ chối khi fd còn mở. Enter ở A, đóng fd, thử unload lại. Không force. Nếu vẫn bận, kiểm process, device refs và dependencies. .owner giữ code, không tự hủy mọi công việc hoặc quản state hardware.

### Kiểm tra rollback bằng fail_step

```bash
# Chỉ guest, module đang unloaded.
for step in 1 2 3; do
    if sudo insmod ./vchar.ko fail_step="$step"; then
        echo "unexpected success step=$step"
        sudo rmmod vchar
        break
    fi
    test ! -e /sys/class/vchar || { echo "class leaked"; break; }
    if grep -w vchar /proc/devices; then echo "region leaked"; break; fi
done
sudo dmesg | grep 'vchar:' | tail -20
```

Mong đợi cả ba load fail trước khi cdev live, region/class/device đã tạo được rollback, node manager có thể cần thời gian remove. Verify exit status, /proc/devices, /sys, /dev và log, rồi nạp bình thường chạy vchar_test để chứng minh không còn resource conflict. Không suy ra đây là mọi lỗi có thể của driver. Ca cdev_add allocation failure thật cần fault injection kernel phù hợp.

## 23 · Concurrency, locks, chờ và lifetime

Kernel có process context (khi syscall), hard IRQ, softirq, timer, workqueue, threaded IRQ. Process context có thể ngủ chờ mutex/copy user; hard IRQ không được sleep. Chọn lock theo context dùng state.

### Mutex và data race

Nếu writer update len trước byte, reader có thể đọc data chưa hợp lệ. Nếu writer ghi 100 byte giữa lúc reader copy, reader có thể lấy mixture. Mutex giữ bytes và len nhất quán trong callback. Staging copy user dưới mutex đơn giản nhưng có thể giữ lock lâu khi page fault. Ở driver throughput cao, cân nhắc snapshot, staging outside lock, kiểm lại state khi commit, lock ordering và lifetime, rồi đo. Không thay bằng spinlock chứa copy user.

atomic_t phù hợp counter độc lập nhưng không bảo vệ invariants nhiều field. Spinlock bảo vệ critical section ngắn ở context phù hợp; nếu chung với IRQ phải nghiên cứu IRQ safety. refcount_t/kref quản object lifetime, không thay data lock. volatile không tạo atomicity, ordering hay reference.

### Blocking I/O và wait queue

Sensor stream có thể tạm rỗng. Nếu read trả0 app hiểu EOF. Thiết kế blocking: chờ wait queue tới khi predicate data_available hoặc offline; O_NONBLOCK khi tạm rỗng trả -EAGAIN; producer thêm byte rồi wake_up; consumer kiểm lại predicate để xử lý wakeup/race. Poll callback dùng poll_wait đăng ký, trả readiness mask như EPOLLIN khi có dữ liệu, EPOLLHUP khi kết thúc theo hợp đồng. Không giữ lock gây deadlock khi chờ, không sleep ở IRQ. Lab vchar hữu hạn không có wait queue/poll riêng; không dùng kết quả select/epoll của sample suy ra readiness của thiết bị sản phẩm. T14 sẽ triển khai.

### Teardown và hot-unplug

cdev_del ngăn open mới nhưng fd đang sống có thể gọi fops. Driver remove của platform/I2C/USB phải tách offline logical state, ngăn I/O mới, disable/synchronize IRQ, cancel work, wake blocked users, chờ hoặc ref-count object rồi mới giải phóng resource. Thiết kế static vdev không có hardware/work; module ref ngăn normal unload khi mở. Bỏ .owner làm hỏng giả định lifetime, không thử bằng force unload. T15 sẽ dạy tháo thiết bị đúng thiết kế.

## 24 · ioctl, mmap, interrupts và kết nối phần cứng thật

Data path read/write hợp với byte. Control path có thể cần set mode, get version, reset counter. ioctl(fd,request,arg) linh hoạt nhưng là ABI phải duy trì. Dùng macros _IO/_IOR/_IOW/_IOWR theo direction nhìn từ userspace, data type đúng (không truyền sizeof(type) làm tham số type), request/version/flags/reserved, uaccess. Unknown request thường -ENOTTY. Dùng fixed-width UAPI types và layout rõ, xem compat 32/64 bit; tránh raw pointer/long với ABI không ổn định. T13 triển khai. vchar không có ioctl, đừng bịa request đã chạy.

mmap giảm copy trong một số trường hợp cần mapping memory, nhưng phải kiểm quyền, bounds, mapping lifetime, cache và DMA. Không expose toàn kernel memory hay MMIO chỉ vì đọc nhanh. Đo bottleneck trước tối ưu.

```flow
Application | Gửi data hoặc control request theo ABI đã công bố.
VFS và subsystem | Resolve fd, chọn operations phù hợp.
Device driver state | Kiểm input, quản buffer, lock và lifetime; với board lấy resource từ kernel core.
Controller | Truy cập qua framework I2C/SPI/GPIO/TTY hoặc MMIO accessor và resource theo TRM, không ghi địa chỉ đoán.
Event và data | IRQ hoặc DMA báo tiến triển; xử lý context đúng, queue work/wake, quản ownership và coherency.
Application | Nhận số byte, ready, lỗi hoặc timeout; đo bằng log và phép thử phù hợp.
```

Với cảm biến I2C nhiệt, ưu tiên hwmon/IIO driver chuẩn. UART thường qua TTY. LED dùng LED class và gpio-leds. Device Tree mô tả topology, platform driver probe lấy tài nguyên MMIO/IRQ/clocks. Major/minor là số logic, không phải physical address, GPIO pin, slave address hay IRQ number. Interrupt khác syscall: hardware có thể báo bất kỳ lúc nào; hard handler ngắn, threaded handler/workqueue tùy context. DMA có ownership/mapping/cache rules. Không sửa MMIO thật trong lab này.

### Khi nào miscdevice phù hợp?

misc_register với MISC_DYNAMIC_MINOR là cách gọn khi cần interface đơn giản, framework quản một phần region/class/cdev. Có thể mặc định private_data trỏ miscdevice. Không vì ít dòng hơn mà bỏ review uaccess/lock/lifetime. Nhiều instance/subsystem có framework riêng. Học cdev trực tiếp để hiểu đường dispatch và registration; biết miscdevice để chọn đúng độ phức tạp.

## 25 · Tự luyện: giải thích và review như kỹ sư

Trước khi xem gợi ý trong lab, ghi dự đoán và cách kiểm chứng.

- Vẽ một node, một dev_t, một cdev, một inode và hai struct file. Chỉ fd, offset, private_data và RAM ở đâu.
- A mở, B=dup(A), C=open riêng. Ghi ABCD qua A, đọc B, đọc C. Lập bảng state sau từng call. Xác định vì sao dữ liệu còn nhưng read B=0.
- Với buffer 256, write 257 byte, chương trình write-all có nên loop nếu ENOSPC? Chính sách của ứng dụng server là báo lỗi, chunk hay thiết kế stream?
- Đọc fs/char_dev.c Linux 6.12, đánh dấu lookup, replace_fops, open. Xem nơi cdev_add trở thành live. Không học thuộc cả hàm.
- AI đề xuất strcpy(d->ram.bytes,user_buf). Review user pointer, NUL, bounds, error/return và concurrency. Viết test prefix chứa byte 0 và length>capacity.
- Muốn bốn device: cấp dải số, cdev riêng hoặc chung; state nào per-device, per-open? Device remove với fd sống xử lý ra sao?
- Muốn append: thiết kế policy đặt pos từ len dưới mutex; định nghĩa short/errors, capacity và đồng thời. Viết spec/test trước khi code. Đừng giả định O_APPEND regular file tự áp vào cdev.

Khi phỏng vấn, trình bày một đường đi cụ thể open/read, nêu contract rồi đưa phản ví dụ. Hỏi “vì sao copy_from_user?”, câu trả lời tốt gồm user address chưa tin, fault/sleep/context, return residual và cách update prefix. Thêm test boundary, không chỉ nói user/kernel khác nhau.

## 26 · Lộ trình 10 ngày và tiêu chí làm chủ

- Ngày 1: mục 1–5. Vẽ hệ thống và phân loại device.
- Ngày 2: mục 6–7. Đọc /proc/devices, ls -l /dev/null; hiểu dev_t/cdev/device model.
- Ngày 3: mục 8–10. Vẽ struct file/inode/fd/dup, đọc chrdev_open.
- Ngày 4: mục 11–13. Tính return/residual/offset/len, định nghĩa ABI.
- Ngày 5: mục 14–16. Đọc đầy đủ code, đánh dấu resource và error labels, chạy host model.
- Ngày 6: mục 17–19. Giải thích từng callback, build guest có headers.
- Ngày 7: mục 20. Nạp, quan sát sysfs/node, tee/cat, thu log và unload.
- Ngày 8: mục 21–22. Client test mới, failure injection, held fd, RCA.
- Ngày 9: mục 23–24. So mutex/spinlock, wait queue, IRQ, hot-unplug, hardware boundary.
- Ngày 10: challenge, quiz, flashcard; trình bày không nhìn tài liệu, ghi hai việc chưa kiểm chứng.

Tự kiểm: tự viết module và fops, nói rõ error path, bounds và lifetime; độc lập design một rule mới và test âm; đọc đúng source version, không suy luận timing từ mô hình. AI có thể viết code nhanh, vai trò kỹ sư là đặt đặc tả, review hợp đồng, kiểm chứng trong đúng môi trường và chịu trách nhiệm kết luận.

Tiếp theo T12 làm sâu read/write contract, T13 ioctl/UAPI, T14 wait queues và locking, T15 teardown. T09–10 vẫn cần học theo lộ trình, chương mẫu không thay toàn bộ kernel build và module lifecycle.
