## 1. Kernel handoff: tại sao thấy U-Boot vẫn chưa đủ?

T31 đã dạy cách đi từ reset đến U-Boot proper. Bạn thấy banner, prompt và đọc được storage. Vậy Linux có chắc chắn chạy? Không. Chuỗi boot còn phải chọn đúng image format, đặt dữ liệu vào vùng nhớ hợp lệ, chuyển CPU state và thông tin phần cứng theo giao thức, để kernel khởi tạo driver, mount root filesystem rồi thực thi chương trình đầu tiên ở user space. Linux không đọc tên file kernel trên storage để tự đoán entry point. Loader và kernel phải hiểu cùng hợp đồng.

Bài này giải thích kernel handoff theo Linux 6.12 ARM/AArch64, các command U-Boot v2025.01, initramfs, root device, rootwait, console và PID 1. Mục tiêu cuối là phân biệt lỗi "Starting kernel..." nhưng im lặng, thấy panic mount root, thấy root mounted nhưng không có init và service fail. Học từ mô hình offline, kiểm tra source và guest QEMU tương thích. Không ghi lên storage thật hoặc thử địa chỉ board từ ví dụ. Số liệu vùng RAM của lab là fixture C; không phải memory map QEMU hay board vật lý.

## 2. Mental model: một cây sản phẩm thay vì một file kernel

Một hệ Linux embedded thường được build thành nhiều artifact: firmware/bootloader, kernel, DTB, kernel modules, rootfs và có thể initramfs. Mỗi loại có consumer khác nhau. U-Boot đọc kernel image và kiểm metadata; kernel đọc device tree nếu protocol dùng DT; initramfs được unpack vào rootfs; kernel hoặc init trong ramfs mount root filesystem thật; driver cần modules khớp version/config. Chép một kernel được build thành công vào bộ cũ không bảo đảm rootfs tương thích, DTB đúng hoặc module ABI khớp.

```flow
Bootloader | Chọn kernel, DTB, initramfs và boot arguments
CPU handoff | Entry address, registers và machine state
Kernel entry | Head/setup, memory, scheduler, drivers
Root selection | Initramfs /init hoặc kernel mount block root
PID 1 | Exec init, thiết lập user space
Services | Thiết lập thiết bị và ứng dụng sản phẩm
```

Ví dụ một board dùng cùng SoC nhưng khác wiring và memory, cần DTB đúng. Nếu kernel log chỉ ra missing interrupt controller, chưa nên debug service. Nếu thấy /sbin/init được thực hiện nhưng app lỗi, không cần thay loader trước. Định nghĩa "boot thành công" theo sản phẩm: tới PID 1, service healthy hay thiết bị vận hành đúng? Mỗi layer có acceptance condition. Tách thuật ngữ "kernel started" và "product ready".

## 3. Kernel image format: ELF, zImage, Image, uImage và FIT

Khi build kernel, vmlinux thường là ELF chứa thông tin symbol, section và program header, hữu ích để debug. Kernel boot artifacts được tạo bằng bước build architecture-specific. ARM32 zImage có startup/decompressor tự giải nén trong trường hợp thông thường. ARM64 Image là binary theo boot protocol arm64, có header ở đầu; với Image nén, loader có thể phải giải nén trước khi vào entry vì kernel boot protocol AArch64 không mô tả một zImage decompressor tương đương ARM32. Đừng đổi tên Image.gz thành zImage rồi mong boot thành công.

| Artifact | Ý nghĩa thường gặp | Điểm xác minh |
|---|---|---|
| vmlinux | ELF debug/link output | Architecture, symbol, build identity |
| ARM32 zImage | Boot image có wrapper giải nén | Hỗ trợ bootz, machine protocol |
| ARM64 Image | Flat boot image theo arm64 protocol | Header, feature/size, boot address requirements |
| Legacy uImage | Legacy header + payload | Type, load/entry, checksum |
| FIT | Container/configuration tham chiếu image | Configuration, hash/chữ ký và policy |
| DTB | Flattened Device Tree | Model, compatible, reservation và /chosen |

Các tên file không phải chứng cứ duy nhất. Dùng file, readelf cho ELF, công cụ image thích hợp từ U-Boot, hash và manifest. Một FIT có thể chứa kernel type khác; đọc config thực sự được chọn. Legacy uImage không áp dụng chung cho mọi architecture. Module kernel không phải boot image: .ko chứa object dùng module loader sau khi kernel chạy. Giữ vmlinux và artifact boot cùng release để debug địa chỉ.

## 4. Boot command của U-Boot và hợp đồng đối số

Bootz được thiết kế cho zImage; booti dành Image flat hoặc compression được build hỗ trợ; bootm hỗ trợ legacy image và FIT tùy config, có cú pháp chọn configuration. Theo tài liệu command, với bootz hoặc booti, nếu có DTB nhưng không có initrd, dùng dấu gạch ngang ở vị trí initrd. Nếu initramfs ngoài được truyền như raw blob, có thể cần size tương ứng. Kiểm help từ chính binary đang chạy và cấu hình được build. Không dùng lệnh giống nhau cho mọi board.

```bash
# Chỉ đọc trợ giúp trong U-Boot console của QEMU/guest đã được phép
help bootz
help booti
help bootm
help fdt
bdinfo
printenv bootargs kernel_addr_r fdt_addr_r ramdisk_addr_r
```

Một số command không có trong build sẽ báo unknown; đó là thông tin config, không tự động là bug. Các biến địa chỉ trong environment không bảo đảm hợp lệ cho artifact mới: image có thể lớn hơn hoặc U-Boot có reservation mới. T32 chỉ phân tích cú pháp và memory map, không đưa sequence ghi flash. Khi đọc docs, ghi ba cột "format", "command hỗ trợ", "additional arguments". Xác định size thật của file, kích thước sau giải nén và vùng workspace. Chọn đúng kernel architecture, tránh lấy một rootfs arm64 chạy với kernel ARM32 không tương thích.

## 5. ARM32 và AArch64: điều kiện chuyển quyền

Trong ARM Linux boot protocol, bootloader chuẩn bị RAM, dữ liệu boot (thường DTB hoặc ATAG theo trường hợp) và truyền physical pointer của dữ liệu boot qua register r2; r0 theo protocol bằng 0, r1 dùng machine type theo cách protocol quy định. DT-only nền tảng có convention riêng, nên đọc tài liệu ARM booting. Không tự tạo register value khi chưa biết kernel config, CPU state, mode, caches và thiết kế platform.

AArch64 booting protocol yêu cầu bootloader thiết lập RAM, DTB khi dùng DT, giải nén kernel image nếu cần và gọi kernel. Entry yêu cầu x0 trỏ physical address DTB, x1–x3 dành riêng và zero theo giao thức DT thông thường, các điều kiện exception level, MMU/cache, interrupts và system registers phải được thỏa mãn. Một số nền tảng boot EFI hoặc dùng giao diện khác; đây là boot protocol Linux truyền thống, không phải toàn bộ khả năng. Linux 6.12 boot protocol arm64 nêu ràng buộc về DTB, image placement, memory và initrd; đối chiếu đúng version thay vì lấy ràng buộc phiên bản cũ.

```flow
Bootloader data | Image, DTB và initramfs nếu có
Machine state | Architecture, exception level, MMU/cache, interrupt state
Entry registers | Trỏ tới boot data theo protocol
Kernel head code | Đọc header và khởi tạo CPU/memory theo kiến trúc
Kernel C code | start_kernel và subsystem init
```

Sai register hoặc entry có thể khiến kernel không thể in log. Trước khi thay code kernel, phân tích handoff từ source command tới architecture-specific boot routine, xác định boot data và cache maintenance. QEMU direct boot thiết lập môi trường thay loader; nó hữu ích để thu hẹp kernel/rootfs issue nhưng không chứng minh U-Boot thực sự chuyển CPU state đúng.

## 6. Device Tree handoff: từ DTB file đến cây live

Device Tree là blob dữ liệu mô tả hardware và một số boot information, không phải danh sách kernel module tự thực thi. Loader có thể chỉnh DTB trước handoff: /chosen chứa bootargs, thông tin console hoặc initrd start/end tùy protocol; memory nodes và reserved-memory có thể được bổ sung theo thiết kế. Vì có fixup, DTB trên disk và DTB kernel nhận có thể khác. Cần phân biệt artifact hash trước nạp, blob sau fixup và cây live. Không giả định copy file rồi compare raw bytes chắc chắn bằng.

Nếu compatible sai, driver có thể không match; nếu clock, interrupt, memory range hoặc phandle sai, kernel có thể fail sớm hoặc một peripheral probe lỗi. T21–T23 đã dạy binding và platform device. Ở đây liên hệ tới boot: blob phải nằm vùng RAM an toàn, không bị decompressor ghi đè. Dung lượng file DTB cũng chưa bao gồm khoảng trống loader cần cho fixup; U-Boot FDT relocation có logic/config riêng. Không lấy địa chỉ DTB trong ví dụ để dùng với QEMU khác hay board.

```bash
# Host: kiểm artifact được tạo cho guest, không dùng sudo
file Image board.dtb
sha256sum Image board.dtb
# Nếu device-tree-compiler đã cài
fdtget board.dtb / compatible
dtc -I dtb -O dts -o decoded.dts board.dtb
```

Decoded DTS là kết quả từ blob, không chứa toàn bộ source includes/comments ban đầu. Nếu dùng QEMU virt tự sinh DTB, không gắn tùy ý DTB của board thật. Khi guest boot được, có thể so /proc/device-tree hoặc /sys/firmware/devicetree/base nếu support/config có. Đọc /chosen/bootargs theo dữ liệu NUL terminated, không suy từ file gốc. Tách DT static validation và runtime enumeration.

## 7. Memory layout: phân biệt địa chỉ nạp, entry và kích thước runtime

Khi loader đặt một image ở address A, chương trình có thể chạy ở đó, hoặc giải nén/copy sang vùng B, hoặc relocate thêm. File size là số byte trong artifact; size vùng giải nén/runtime có thể lớn hơn. DTB, initramfs, stack, heap, page table, firmware resident và vùng reserved-memory cần không bị ghi đè sai. U-Boot proper cũng đang dùng RAM. Không chỉ kiểm các file tải nằm rời nhau; còn cần xem workspace decompressor và bản đồ reservation theo thời điểm.

Giả sử RAM fixture bắt đầu 0x10000000, dung lượng 128 MiB. Một compressed image 4 MiB nạp tại 0x11000000; output 16 MiB tại 0x12000000. DTB fixture 64 KiB tại 0x13000000; initramfs 8 MiB tại 0x14000000. Reservation cuối 1 MiB tại 0x17f00000. Đây là data cho chương trình kiểm C, không phải đề xuất địa chỉ thật.

| Vùng | Bắt đầu | End exclusive | Kích thước |
|---|---|---|---|
| RAM mô hình | 0x10000000 | 0x18000000 | 128 MiB |
| Compressed | 0x11000000 | 0x11400000 | 4 MiB |
| Output | 0x12000000 | 0x13000000 | 16 MiB |
| DTB | 0x13000000 | 0x13010000 | 64 KiB |
| Initramfs | 0x14000000 | 0x14800000 | 8 MiB |
| Reserved | 0x17f00000 | 0x18000000 | 1 MiB |

Output chạm ngay đầu DTB, không overlap theo mô hình half-open. Tuy nhiên actual loader có thể có additional guard, relocation, alignment, expansion hoặc yêu cầu riêng. Model chỉ kiểm intervals, không chứng minh bootable. Nếu output cần 1 byte nhiều hơn, conflict với DTB. Đó là ví dụ giá trị của kiểm range trước execution.

## 8. Công thức overlap và chống tràn số

Interval half-open [lo, hi) chứa lo và không chứa hi. Kích thước bằng hi trừ lo. Hai vùng A và B rời nhau nếu A.end không lớn hơn B.start hoặc B.end không lớn hơn A.start. Adjacent được chấp nhận khi end bằng start. Ngược lại overlap. Cần reject size=0 theo policy model và check overflow trước phép cộng. Không tính bằng unsigned rồi so nếu đã wrap.

```formula
End exclusive :: hi = lo + size :: chỉ sau kiểm size hợp lệ
Điều kiện cộng an toàn :: size ≤ UINT64_MAX − lo :: với lo trong uint64
Hai vùng liền kề :: endA = startB :: không overlap
Giao vùng :: max(startA;startB) < min(endA;endB) :: nếu cả hai hợp lệ
Vùng output :: 0x12000000 + 0x01000000 = 0x13000000 :: địa chỉ cuối exclusive
```

Nếu DTB sai đặt tại 0x12fff000, size 0x10000, nó bắt đầu trước output end 0x13000000. Overlap là 0x1000 byte, giả sử cả hai interval đúng. Cần reject trước khi dùng. Một vùng ở 0x17ffffff, size 2 byte vượt RAM một byte, dù start trong RAM. Một vùng bắt đầu UINT64_MAX−3 với size 8 làm end không biểu diễn được bằng uint64. Chính sách chọn reject cả khi có thể mô tả mathematically end ở 2^64: struct code chỉ có kiểu uint64, cần hợp đồng representation khác nếu thật sự có yêu cầu.

```formula
Overlap length :: 0x13000000 − 0x12fff000 = 4096 :: byte chồng ở cuối output
RAM size :: 128 × 1024 × 1024 = 134217728 :: byte
DTB size :: 64 × 1024 = 65536 :: byte
```

Kiểm arithmetic này giống T04 và T21: phân biệt representation, đơn vị, overflow. Trong C signed overflow là undefined behavior; unsigned wrap được định nghĩa nhưng không phải kết quả mong muốn ở range check. Dùng uint64_t và check subtraction trước cộng. Code lab không nhúng pointer thật và không truy cập địa chỉ nào.

## 9. Kernel entry, decompression và start_kernel

Sau handoff, architecture entry code xử lý điều kiện máy cần thiết. ARM32 zImage có startup/decompressor trước kernel proper; ARM64 flat Image được nạp theo protocol; nếu nén phải được loader/boot environment xử lý phù hợp. Code đầu không lập tức chạy subsystem driver, nó chuẩn bị điều kiện memory translation, CPU registers và chuyển tới code C. Linux common code start_kernel trong init/main.c thực hiện nhiều init sequencing, thiết lập logging, memory management, interrupts, scheduler và các subsystem. Thứ tự chính xác phụ thuộc architecture, config và version.

Sự khác nhau giữa "kernel entry" và "console online" quan trọng. Nếu có banner Linux version, kernel đã đi tới điểm log đó, không chứng minh tất cả driver. Nếu không có banner thì có thể chưa entry, fault sớm, console chưa tạo hoặc output đến nơi khác. Không coi độ im lặng là proof. Nếu có symbolized backtrace của panic, ghi exact vmlinux, build ID, command line, log, config. Đổi kernel và rootfs cùng lúc làm mất khả năng khoanh vùng; giữ một baseline chạy được rồi đổi đúng một variable. Tránh cố gắng debug guest không tương thích bằng cách thay random bootargs.

## 10. Console, earlycon và stdout-path

Console là nơi kernel gửi log/console output, không trùng khái niệm UART physical port tuyệt đối. Kernel command line console= chọn console theo loại driver và device name; có thể có nhiều console với rule riêng. earlycon cung cấp early console cho thiết bị phù hợp và được cấu hình, có thể dùng thông tin stdout-path của DT hoặc tham số cụ thể theo driver/kiến trúc. Nó giúp thấy log trước regular console, không giải quyết mọi lỗi. Nếu pinmux, clock hoặc đường physical sai, earlycon cũng không bảo đảm output. Trên QEMU virt ARM/ARM64, PL011 UART thường tương ứng ttyAMA0 với kernel driver phù hợp. Không áp tên ttyAMA0 cho tất cả board.

| Triệu chứng | Giả thuyết ưu tiên | Evidence cần thêm |
|---|---|---|
| U-Boot Starting kernel rồi im | Handoff, early fault, console mismatch | Kiểm image/DT/protocol, console baseline |
| Log đầu có, sau mất | Regular console switch, hang, reset | Last marker, timestamps, config |
| Kernel log có, không login | PID 1/getty/service/config | /proc/1, init logs |
| Dòng chữ méo | UART params, clock, adapter | Correct console capture |
| Console sai nhưng kernel chạy | Output ở port khác hoặc no console | Kênh observation độc lập |

Serial console dùng để quan sát. Login prompt do user space, không phải kernel tự cung cấp prompt shell. Kernel command line có thể in rõ trong log; /proc/cmdline chỉ đọc được sau guest chạy. Nếu log bị redact hoặc không có file, ghi unknown. Không cắm board khi chưa kiểm mức điện.

## 11. Boot arguments và /chosen

Kernel parameters được phân phối cho kernel core, subsystems hoặc init/user space theo cơ chế parsing của kernel. root= định danh root device trong trường hợp kernel mount root, rootfstype= chỉ filesystem type nếu cần, rootflags= thêm flags, ro/rw yêu cầu mode mount ban đầu, rootwait chờ root device. console= chọn console. init= yêu cầu init thay mặc định cho đường root thật; rdinit= là chương trình initramfs thay /init. Semantics cụ thể tra kernel 6.12 admin-guide/kernel-parameters và init/main.c. Built-in command line hoặc architecture config có thể ảnh hưởng command line cuối.

Đừng hiểu root= như đường dẫn file ELF kernel hoặc path thư mục host. Nếu boot initramfs có /init chạy, script đó có thể tự chọn root dựa bootargs hoặc logic riêng, root= có thể không do kernel mount trực tiếp. Có lúc loader pass tham số đúng, nhưng initramfs bỏ qua hoặc sửa lựa chọn. Bằng chứng cuối phải lấy từ guest: /proc/cmdline, /proc/self/mountinfo, mount output và PID1. Trên QEMU, -append khi direct kernel là cách emulator truyền command line; không phải mọi loader hiểu -append.

Ví dụ có QEMU virt ARM64, driver virtio-blk, filesystem ext4 built-in, rootfs image chứa ext4 trực tiếp trên virtual disk. root=/dev/vda có thể phù hợp; nếu image chứa GPT partition, root có thể là /dev/vda1 hoặc PARTUUID. /dev/vda không chắc tồn tại nếu dùng bus khác. Không copy mặc định vào thiết bị thật. Mục tiêu thí nghiệm là đọc setup cụ thể và chọn đúng argument.

## 12. Rootfs, root filesystem thật, initrd và initramfs

Linux có rootfs nội bộ, thường ramfs/tmpfs tùy config. Initramfs là archive cpio được kernel unpack vào rootfs. Nó có thể built-in trong kernel hoặc được truyền ngoài bởi bootloader; nén tùy hỗ trợ. Nếu có /init hợp lệ trong rootfs, kernel có thể thực thi nó thành PID 1 để chuẩn bị hệ thống. Không phải initramfs là một block filesystem được mount từ device; initrd kiểu cũ có cơ chế khác. Một số tài liệu dùng "initrd" như tên chung cho vùng boot data truyền ramdisk, nên phân biệt implementation. Initramfs có thể là root duy nhất cho hệ nhỏ hoặc early user space để mount root thật rồi chuyển sang.

```flow
Kernel rootfs | Môi trường filesystem ban đầu
Unpack archive | Tạo file, thư mục, mode và symlink
/init có trong initramfs | Kernel thử exec nó làm PID 1
Early user space | Chuẩn bị storage, driver, decrypt hoặc root selection khi phù hợp
Switch root | Chuyển sang hệ file root thật và exec init đích
```

Nếu /init không tồn tại, kernel có thể theo đường mount root truyền thống và thử init mặc định. Nếu /init có nhưng interpreter thiếu hoặc permission sai, behavior phụ thuộc đường init code; không kết luận mọi case sẽ tự fallback đúng. Đọc init/main.c và init/do_mounts.c ở tag v6.12. Cấu hình hỗ trợ archive compression, devtmpfs và filesystem cũng cần đúng. Initramfs làm tăng size và có thể giữ RAM tạm; mục tiêu thiết kế cân bằng bring-up/recovery với footprint.

## 13. Root device, driver built-in và nghịch lý module

Để mount ext4 trên block disk, kernel cần nhận diện device và có filesystem driver. Nếu driver storage hoặc filesystem chỉ là module đặt trong root filesystem mà kernel chưa mount được, tồn tại vòng phụ thuộc: muốn mở module cần mount root, muốn mount root lại cần module. Giải pháp là build các thành phần cần thiết vào kernel hoặc để module cần thiết nằm trong initramfs và được nạp ở early userspace trước khi mount root. Cần include dependency, firmware và đúng module ABI. Ví dụ root on virtio block trên QEMU virt: check transport, block driver, filesystem và architecture config, không chỉ CONFIG_EXT4_FS.

Đọc config: y là built-in, m là module nếu option hỗ trợ, not set là không build. Một option phụ thuộc bus và platform. Kernel build chạy không bảo đảm đúng config. Nếu device chưa xuất hiện, rootwait (bare form) có thể chờ; không tự tạo driver bị thiếu. rootdelay tạo delay theo semantics param, không phải phép sửa mọi lỗi. Nếu chọn nhầm device mà vẫn rootwait, có thể chờ vô hạn. Thí nghiệm QEMU dùng timeout host và no-reboot để thu log, không để process chạy bất tận.

```bash
# Đọc file config của build đã chuẩn bị
grep -E '^(CONFIG_VIRTIO|CONFIG_VIRTIO_MMIO|CONFIG_VIRTIO_BLK|CONFIG_EXT4_FS|CONFIG_DEVTMPFS|CONFIG_BLK_DEV_INITRD)=' .config
```

Giá trị output cụ thể phụ thuộc build; nếu mất dòng, tra Kconfig. Root device có thể dùng partition identifier để tránh tên enumeration thay đổi, nhưng hỗ trợ ở boot context đúng cần kiểm. Nếu không có block filesystem vì root on initramfs, tập dependency khác. Không coi ext4 luôn bắt buộc.

## 14. Root mount: phân biệt phát hiện thiết bị và nhận dạng filesystem

Kernel mount root ở đường truyền thống phải tìm device từ root=, chờ nếu configured, mở block device, probe filesystem phù hợp. Các function ở init/do_mounts.c, block subsystem và filesystem thực hiện phần việc. Khi báo "Unable to mount root fs on unknown-block(...)" trên một log kernel thực, đó là clue cho layer root selection/mount, không đủ ngay để biết root= sai hay driver thiếu. Major/minor, danh sách block devices, lỗi filesystem preceding log, partition structure, rootfstype, command line đều hữu ích.

| Nhóm lỗi | Kiểm chứng | Hướng sửa trong môi trường lab |
|---|---|---|
| Device không xuất hiện | Dòng probe storage và config/bus | Kiểm driver built-in hoặc initramfs |
| Sai partition/device | So topology và metadata image | Đổi root= theo artifact thực |
| Filesystem không hỗ trợ | Config + image type | Bổ sung driver hoặc dùng image phù hợp |
| Filesystem hỏng | Audit bản copy read-only | Dùng known-good artifact |
| Mount OK nhưng init lỗi | ELF, permission, interpreter, files | Kiểm root content và ABI |

Trong lab guest, rootfs read-only để tránh thay đổi image gốc. Nếu muốn kiểm sửa filesystem, copy riêng và dùng công cụ phù hợp, không làm trên gốc hoặc device đang mounted. Đừng thêm rootwait rồi tưởng mounting đúng; hãy tìm evidence device appearance và mount completion. Một kernel log nói mounted root là evidence stage, không bảo đảm /sbin/init chạy.

## 15. PID 1: từ kernel process đến user-space init

Linux khởi động các kernel threads và tiến tới kernel_init; nó cố gắng thực thi init được cấu hình hoặc chương trình mặc định theo source đúng version. Khi exec thành công, PID vẫn là 1 nhưng executable/address space được chuyển sang chương trình user space. PID 1 có vai trò đặc biệt trong signal handling và nhận/thu dọn orphaned children; init system có trách nhiệm quản lý dịch vụ, mount cần thiết, thiết lập device manager hoặc policy tùy sản phẩm. BusyBox init, systemd hoặc init custom đều là lựa chọn, không phải mọi rootfs embedded dùng systemd. Một initramfs /init script có thể kết thúc bằng exec switch_root hoặc init đích, giữ PID 1 qua exec.

### Vì sao file tồn tại mà exec thất bại?

Nếu /sbin/init symlink tới binary thiếu, exec thất bại. Nếu ELF đúng CPU nhưng dynamic interpreter path không có trong rootfs, execve có thể trả ENOENT dù chính file init tồn tại. Thiếu execute permission, file architecture sai hoặc binary corrupt tạo lỗi khác. Script #! cần interpreter tồn tại, line ending/mode đúng. T08 đã dạy sysroot và ELF interpreter, dùng lại ở đây. Để phân biệt, đọc file và readelf -l trên bản rootfs đã extract; không chạy ELF target trên host để suy boot. Cần kiểm libraries cùng ABI và kernel feature. Nếu PID 1 thoát, kernel có thể panic; do đó viết một init test không được đơn giản return sau khi in "hello" rồi coi hoàn thành.

```bash
# Host: đọc artifact đã extract; thay path bằng rootfs copy của bạn
file rootfs/sbin/init
readelf -l rootfs/bin/busybox
ls -l rootfs/sbin/init rootfs/bin/sh
```

Không phải rootfs nào dùng BusyBox, lệnh cuối minh họa configuration. Nếu dùng rootfs static, interpreter có thể không có; đó là expected với static binary. So actual ELF kèm manifest.

## 16. Bằng chứng boot theo tầng và timeline

Dùng marker có nội dung đáng tin và location source thật. Bootloader "Starting kernel" thường trước nhảy; Linux version log ở kernel; mounted root log ở kernel hoặc early userspace; init marker trong chính init script; service ready do chương trình service ghi. Không suy ngược tất cả stage từ một dòng, vì có thể boot direct, capture bắt đầu muộn, service log lẫn từ run khác hoặc artifact mismatch. T31 model đã lưu run identity; T32 classifier giả định một danh sách marker thuộc một run đã tách. Dùng mental model trước khi parse.

```flow
Handoff message | Loader tới điểm chuẩn bị chuyển quyền
KERNEL evidence | Kernel code đã chạy tới marker đã xác minh
ROOT_MOUNT evidence | Root filesystem phù hợp đã được mount
EXEC_INIT evidence | Chuẩn bị hoặc thực hiện exec theo marker contract
PID1 evidence | Init thực sự chạy, nguồn từ user space
READY evidence | Service/product đạt acceptance criterion riêng
```

Phân biệt exec attempted với done; trong model EXEC_INIT là marker ở bước yêu cầu exec, PID1 mới xác nhận init hoạt động. Khi root is initramfs, marker ROOT_MOUNT có semantics khác; source model minh họa đường block root linear. Nếu thiết kế parser đa đường, cần graph có các branch. Đừng ghép log timestamp từ host và guest như cùng clock nếu chưa đồng bộ. Log là bằng chứng, không phải phép đo mọi state.

## 17. Lab 1: bộ kiểm tra interval offline

Chương trình C sau nhận các span synthetic: tên, lo, size. Hàm end reject zero size và overflow trước cộng. Hàm disjoint audit hai interval hợp lệ; contained kiểm inner nằm trong outer; audit kiểm từng span nằm trong RAM và mỗi cặp không overlap. Complexity O(n²) phù hợp số ít analog layout; nếu hàng nghìn spans, sort theo start rồi kiểm adjacent, nhưng phải giữ label và check invalid ranges. Cả arithmetic lẫn tên interval chỉ dùng số nguyên, không dereference địa chỉ. Scope model cố ý cấm overlap toàn bộ spans, trong thực tế một số vùng có lifetimes rời nhau và được phép reuse theo hợp đồng; cần phân tích temporal ownership riêng. Đây là conservative audit.

Test: baseline có năm vùng hợp lệ; output end tiếp giáp DTB start; wrong DTB chồng output; outside vượt RAM; wrap UINT64 và empty rejected. Nếu model báo PASS, chỉ chứng minh các arithmetic checks theo giả định. Không xác nhận ARM64 alignment, loader workspace, actual compression size, reservation memory, stack hay boot entry; bổ sung board-specific constraints từ protocol và source. Dùng compiler host không cần QEMU.

## 18. Mã nguồn C: range audit có kiểm biên

```c
/* Offline range audit: synthetic physical ranges, not board addresses. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <inttypes.h>
#include <stdio.h>
#include <limits.h>

struct span {
    const char *name;
    uint64_t lo;
    uint64_t size;
};

static bool end(struct span s, uint64_t *hi)
{
    if (s.size == 0 || s.size > UINT64_MAX - s.lo)
        return false;
    *hi = s.lo + s.size;
    return true;
}

/* Half-open intervals. Invalid intervals are rejected before comparison. */
static bool disjoint(struct span a, struct span b)
{
    uint64_t ae, be;
    return end(a, &ae) && end(b, &be) &&
           (ae <= b.lo || be <= a.lo);
}

static bool contained(struct span outer, struct span inner)
{
    uint64_t oe, ie;
    return end(outer, &oe) && end(inner, &ie) &&
           inner.lo >= outer.lo && ie <= oe;
}

static bool audit(struct span ram, const struct span *a, size_t n)
{
    for (size_t i = 0; i < n; ++i) {
        if (!contained(ram, a[i])) return false;
        for (size_t j = 0; j < i; ++j)
            if (!disjoint(a[i], a[j])) return false;
    }
    return true;
}

int main(void)
{
    const struct span ram = {"RAM", 0x10000000, 0x08000000};
    const struct span pass[] = {
        {"compressed", 0x11000000, 0x00400000},
        {"output",     0x12000000, 0x01000000},
        {"dtb",        0x13000000, 0x00010000},
        {"initramfs",  0x14000000, 0x00800000},
        {"reserved",   0x17f00000, 0x00100000},
    };
    assert(audit(ram, pass, sizeof(pass) / sizeof(pass[0])));
    assert(disjoint(pass[1], pass[2])); /* touch, not overlap */

    struct span overwrite = {"bad-dtb", 0x12fff000, 0x10000};
    assert(!disjoint(pass[1], overwrite));
    struct span outside = {"outside", 0x17ffffff, 2};
    assert(!contained(ram, outside));
    struct span wrap = {"wrap", UINT64_MAX - 3, 8};
    uint64_t hi;
    assert(!end(wrap, &hi));
    struct span empty = {"empty", 0x13000000, 0};
    assert(!end(empty, &hi));

    for (size_t i = 0; i < sizeof(pass) / sizeof(pass[0]); ++i) {
        assert(end(pass[i], &hi));
        printf("%-12s [0x%08" PRIx64 ", 0x%08" PRIx64 ")\n",
               pass[i].name, pass[i].lo, hi);
    }
    puts("PASS: adjacency, overlap, bounds, wrap, empty spans");
    return 0;
}
```

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 diagnose.py
clean:
	rm -f model
```

## 19. Walkthrough và kết quả C

Khi audit RAM, với compressed lo=0x11000000, size=0x400000, end=0x11400000 nằm trong [0x10000000, 0x18000000). Output end=0x13000000; DTB lo bằng chính end, disjoint true vì output end <= DTB lo. Nếu thay <= thành <, adjacent bị reject, assert bắt được. Wrong DTB lo=0x12fff000 nằm trong output trước end; cả hai interval giao nhau; reject. Outside có end=0x18000001 lớn hơn RAM end. Wrap test không thực hiện phép cộng nếu size vượt ngưỡng. Để debug, in lo/end/size theo PRIx64, đừng dùng %x cho uint64_t.

```bash
cd labs/t32
make check
```

Expected output: năm range với đúng start/end như bảng; dòng PASS adjacency, overlap, bounds, wrap, empty spans. Python test tiếp theo chạy tám synthetic cases. Đây không phải log guest. Tự dự đoán test mới: span size=1 ở 0x17ffffff hợp lệ nếu không đè reservation; contained true, audit full set false do reserved. Sự khác nhau giữa contained và nonoverlap là điều cần giải thích. Nếu dùng integer 32-bit cho địa chỉ high, range có thể truncate; dùng type rõ ràng và reject trước cast. Trên AArch64, memory address thật chịu giới hạn PA bits và platform; uint64 chỉ kiểu chứa số, không phải bảo đảm physical address hợp lệ.

## 20. Lab 2: classifier root/init evidence có test

Classifier Python dưới đây chỉ nhận marker synthetic HANDOFF, KERNEL, ROOT_MOUNT, EXEC_INIT, PID1 và ba lỗi tagged. Không dùng regex phỏng đoán từ log thật. Thiết kế này giảm false positive từ string "starting kernel someday", giữ last marker và error riêng. Marker out of order reject; thiếu marker đầu được chấp nhận như capture muộn. Issue ROOT_ERROR mô tả một marker lỗi giả định đã được xác minh, không kết luận root cause cụ thể. Nếu guest log chỉ có root_error, last có thể UNKNOWN. Test list có tám ca được định nghĩa độc lập với implementation.

```python
"""Synthetic log classifier. Tagged fixtures, not arbitrary real kernel logs."""
from dataclasses import dataclass

@dataclass(frozen=True)
class Result:
    last: str
    issue: str

def classify(lines):
    accepted = ("HANDOFF", "KERNEL", "ROOT_MOUNT", "EXEC_INIT", "PID1")
    rank = {name: i for i, name in enumerate(accepted)}
    last = "UNKNOWN"
    issue = "NO_MARKER"
    for raw in lines:
        line = raw.strip()
        if line in accepted:
            if last != "UNKNOWN" and rank[line] < rank[last]:
                return Result(last, "OUT_OF_ORDER")
            last = line
            issue = "NONE"
        elif line == "ROOT_ERROR":
            return Result(last, "ROOT_ERROR")
        elif line == "INIT_EXEC_ERROR":
            return Result(last, "INIT_EXEC_ERROR")
        elif line == "CONSOLE_UNKNOWN":
            return Result(last, "CONSOLE_UNKNOWN")
        elif line:
            return Result(last, "UNRECOGNIZED")
    return Result(last, issue)

def test():
    cases = [
        ([], ("UNKNOWN", "NO_MARKER")),
        (["HANDOFF", "CONSOLE_UNKNOWN"], ("HANDOFF", "CONSOLE_UNKNOWN")),
        (["HANDOFF", "KERNEL", "ROOT_ERROR"], ("KERNEL", "ROOT_ERROR")),
        (["KERNEL", "ROOT_MOUNT", "INIT_EXEC_ERROR"], ("ROOT_MOUNT", "INIT_EXEC_ERROR")),
        (["KERNEL", "ROOT_MOUNT", "EXEC_INIT", "PID1"], ("PID1", "NONE")),
        (["ROOT_MOUNT", "KERNEL"], ("ROOT_MOUNT", "OUT_OF_ORDER")),
        (["starting kernel someday"], ("UNKNOWN", "UNRECOGNIZED")),
        (["PID1"], ("PID1", "NONE")),
    ]
    for markers, expected in cases:
        actual = classify(markers)
        assert (actual.last, actual.issue) == expected, (markers, actual)
        print(f"{actual.last}: {actual.issue}")
    print("PASS: eight synthetic boot scenarios")

if __name__ == "__main__":
    test()
```

Chạy python3 diagnose.py hoặc make check; dự đoán từng case. HANDOFF + CONSOLE_UNKNOWN báo last HANDOFF, không phải kernel fail. KERNEL + ROOT_ERROR báo kernel evidence nhưng root problem; ROOT_MOUNT + INIT_EXEC_ERROR báo mount đã tới, init exec lỗi. PID1 late capture không suy root marker đã thấy. Test cố ý bỏ check rank hoặc biến unrecognized thành success, xem assertion fail. Không dùng classifier này trực tiếp cho log kernel thực; phải map marker theo source và version, bảo toàn raw log, handle reset và noise. Với nhiều run dùng parser T31 hoặc cơ chế framing tương ứng. Đây là cách học hợp đồng input trước khi tự động hóa chẩn đoán.

## 21. Lab 3: QEMU direct boot, kiểm một biến và khôi phục

Chuẩn bị Image AArch64 phù hợp virt machine với PL011 console, rootfs initramfs có /init và executable hợp lệ, cùng QEMU system aarch64. Nếu dùng block rootfs raw ext4 riêng, driver virtio-mmio/virtio-blk/ext4 cần built-in hoặc early userspace xử lý. Artifact có thể lấy từ SDK/Buildroot guest tự build đã kiểm. Không attach disk thật. Kiểm file, hash, kernel config và image type. Lệnh dưới là mẫu với đúng giả định, không hứa output từ môi trường chưa chạy.

```bash
# A: direct kernel + initramfs. Dùng artifact đúng kiến trúc và format.
sha256sum Image rootfs.cpio.gz
timeout 30s qemu-system-aarch64 -M virt -cpu cortex-a57 -m 512 \
  -display none -serial stdio -monitor none -no-reboot \
  -kernel Image -initrd rootfs.cpio.gz -append 'console=ttyAMA0 rdinit=/init'
```

Nếu có rootfs.ext4 dạng filesystem trực tiếp trên disk, không có partition; dùng guest kernel có đường mount block root và không có /init built-in giành quyền chọn root. Đây là thí nghiệm riêng, không dùng initramfs ở command:

```bash
# B: chỉ trong guest tùy biến đã có rootfs.ext4 và kernel thích hợp
sha256sum Image rootfs.ext4
timeout 30s qemu-system-aarch64 -M virt -cpu cortex-a57 -m 512 \
  -display none -serial stdio -monitor none -no-reboot \
  -kernel Image \
  -drive if=none,id=root,file=rootfs.ext4,format=raw,readonly=on \
  -device virtio-blk-device,drive=root \
  -append 'console=ttyAMA0 root=/dev/vda rootfstype=ext4 ro rootwait'
```

Read-only storage tránh guest ghi image, nhưng init có thể yêu cầu writable root; chỉ dùng guest được thiết kế đọc-only, tmpfs cho runtime nếu cần. Nếu kernel thiếu đúng driver hay image là disk có partition, command không đủ. Khi baseline B tới marker, sửa duy nhất root=/dev/vda sang một tên chắc không có trong guest (ví dụ /dev/vdz), dùng timeout để bound rootwait, chụp log; quay về baseline và xác nhận marker. Không dùng root sai trên hệ thật. Timeout trả mã 124 là process dừng theo tool, không phải kernel exit status. Không khẳng định test đã chạy khi thiếu toolchain hoặc guest image. Trong trường hợp đó làm source/fixture tests và ghi GUEST_PENDING.

Trong guest thành công, đọc uname -a, cat /proc/cmdline, cat /proc/1/comm, cat /proc/self/mountinfo nếu được cung cấp. Nếu không có getty, dùng init marker được thiết kế cho lab. So hash trước và sau; với file read-only không thay đổi. Cần lưu baseline log, failure log và recovered log từ cùng artifact. QEMU -kernel bypass U-Boot, không dùng kết quả để claim ROM và DDR của board thật.

## 22. Debugging scenario: ba lần im lặng giống nhau nhưng nguyên nhân khác

Case A, log chỉ có Starting kernel, không có kernel banner. Chưa biết entry hay console. Kiểm artifact format, architecture, DTB, memory layout và console config. Nếu direct QEMU kernel + rootfs chạy nhưng U-Boot path không chạy, giảm giả thuyết kernel/rootfs chung và tăng giả thuyết handoff, nhưng hai môi trường không nhất thiết giống nhau; phải giữ same machine/config và hiểu khác biệt. Case B, thấy kernel log và mount root failure, không đổ lỗi UART; xem bus, block enumeration, root=, filesystem config và initramfs policy. Case C, root mounted nhưng init exec fail, xem binary architecture, symlink, interpreter, mode, dependencies. Nếu chỉ thiếu login prompt, có thể getty/service; cần kiểm PID1 evidence.

Cách điều tra chuyên nghiệp: định nghĩa symptom chính xác và last confirmed layer, tạo hai giả thuyết loại trừ được, chọn phép thử ít side effect, ghi expected observation cho từng giả thuyết. Ví dụ nếu root= sai, device đúng xuất hiện trong log nhưng tham số không match; nếu driver thiếu, device không appeared dù tên đổi. Nếu cả hai hypothesis còn có thể đúng, kiểm config và topology trước. Đừng sửa nhiều biến cùng lúc. Khi biết kernel có boot args override, kiểm final cmdline, không chỉ file env.

## 23. Source reading có mục tiêu

```bash
# Checkout Linux v6.12 đã chuẩn bị
git describe --tags --always
git grep -n 'start_kernel(' -- init arch/arm arch/arm64
git grep -n 'prepare_namespace' -- init
git grep -n 'run_init_process' -- init/main.c
git grep -n 'rootwait' -- init
# Checkout U-Boot v2025.01: đối chiếu command và config tương ứng
git grep -n 'U_BOOT_CMD' -- cmd/bootz.c cmd/booti.c cmd/bootm.c
```

Caller, config và boot protocol mới quyết định code được chạy. Một symbol có thể xuất hiện trong architecture/private implementation khác. Lần theo đường gọi và phân biệt built-in __init code (có thể được giải phóng sau init) và code runtime. Đọc init/main.c để thấy đường thử initramfs init, root mount và các init candidate; đừng lấy một snippet không đủ context. Đọc do_mounts.c để tìm root parsing và các error path. Khi source khác version, ghi version trước, không dùng line number của nhánh mới làm chứng cứ cho v6.12. Tra official docs Linux ARM/AArch64 booting, ramfs/rootfs/initramfs và kernel parameters, U-Boot booti/bootz/bootm.

## 24. Engineering Mindset – Tư duy kỹ sư

Tự giải thích trong 10 phút mà không AI: tại sao U-Boot prompt chưa chứng minh kernel chạy; DDR valid không đảm bảo DTB placement; tại sao root driver module ở root chưa mount không giúp; tại sao init file tồn tại vẫn exec lỗi. Sau đó viết bảng predicted last marker của ba failure. Đề nghị AI review memory range checker, yêu cầu nó tìm overflow, invalid empty intervals, adjacency bug và incorrect assumptions. AI có thể sinh đoạn "start + size" rồi mới check overflow, dùng <= sai cho case adjacent hoặc kết luận no console là kernel dead. Dùng bài test independent oracle để bác bỏ. Yêu cầu nguồn file/tag, xem context thực tế.

Challenge: thêm bốn test mới (touch, overlap 1 byte, vượt RAM, overflow) mà không sửa baseline, tạo mutation nhỏ của disjoint rồi chứng minh test fail. Tiếp theo viết mapping riêng cho hai đường boot initramfs và block root bằng diagram, chỉ rõ marker ROOT_MOUNT khác nhau. Nếu có QEMU, chạy baseline, root sai rồi phục hồi. Nếu không, classify synthetic log và ghi giới hạn. Đừng đánh giá năng lực theo số lệnh đã copy; đánh giá qua khả năng dự đoán và kiểm chứng.

## 25. Phỏng vấn kỹ thuật và checklist

Câu hỏi 1: Kernel Image khác vmlinux thế nào? Câu 2: đúng định dạng nhưng sai layout thì hậu quả gì? Câu 3: ARM32 r2 và ARM64 x0 có vai trò gì trong DT handoff? Câu 4: phân biệt initrd với initramfs. Câu 5: rootwait có tự load driver không? Câu 6: /sbin/init tồn tại nhưng ENOENT do đâu? Câu 7: sau Starting kernel không có log thì cần chứng cứ gì? Câu 8: vì sao PID1 ready chưa phải app ready? Với mỗi câu giải thích mechanism và đưa phản ví dụ chứ không đọc thuộc.

Checklist: tự vẽ chain kernel→mount→PID1; phân biệt raw image/FIT và chọn boot command thích hợp; kiểm layout với half-open intervals; hiểu bootargs và DT fixup; giải thích đường root initramfs/real root; chỉ ra config built-in cần thiết; chạy host lab, tạo negative test; phân biệt model, guest và hardware. Nếu chưa có guest artefacts, không đánh dấu guest test pass. Quiz và flashcards có giải thích cũng chỉ hỗ trợ ôn, không thay đọc code.

## 26. Tổng kết và bước tiếp theo

Kết thúc chặng này, bạn cần có khả năng đọc một boot log rồi nhận diện tầng đã tới, điều chưa biết và phép kiểm tiếp theo. U-Boot cung cấp environment và thực hiện handoff, kernel có contract cụ thể cho entry, memory, DTB, initrd. Rootfs là một khái niệm filesystem, initramfs là archive unpack, root device là storage logic; PID1 exec và service startup là các tầng riêng. Chọn artifact đúng version, kiểm range, driver config, root args và console. Dùng mô hình C/Python để luyện arithmetic và classification, không đánh đồng với chạy kernel thật.

T33 sẽ quay lại U-Boot sandbox để đọc command infrastructure, U_BOOT_CMD, argc/argv và validation, luyện một lệnh read-only trong sandbox; T34 sẽ học mô hình register và recovery. Hai bài T31–T32 thiết lập nền tảng giúp bạn biết vì sao bootloader command phải có giới hạn và evidence rõ. Giữ backup, hash, raw logs, source references và kết quả riêng. Học kỹ boot là lợi thế khi làm bring-up, production release và debug thiết bị Linux vì bạn có thể phân tầng lỗi thay vì thử ngẫu nhiên.
