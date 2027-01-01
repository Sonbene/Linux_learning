## 1. Từ reset đến một hệ điều hành: vấn đề cần giải quyết

Hãy hình dung một board mới được cấp nguồn. Không có terminal Linux, không có PID, không có filesystem để gọi open, thậm chí RAM ngoài chip có thể chưa dùng được. CPU vẫn là một bộ xử lý có thể lấy lệnh từ vị trí mà kiến trúc và thiết kế SoC quy định khi thoát reset. Vậy ai tạo ra môi trường cho kernel? Đây là câu hỏi của T31. Boot không chỉ đơn giản là đọc một file Linux từ thẻ nhớ rồi chạy. Nó là chuỗi chuyển giao quyền điều khiển giữa nhiều chương trình, mỗi chương trình tạo điều kiện cần thiết cho chương trình sau.

Sau T04 đã hiểu địa chỉ và MMU, T25 đã biết artifact và release, T26–T30 đã hiểu driver và phần cứng. Bây giờ đảo góc nhìn: trước khi driver probe thì các điều kiện nào phải tồn tại? Mục tiêu là giải thích được reset, Boot ROM, SRAM, DDR, SPL/TPL, U-Boot proper, firmware, định dạng image, console và chiến lược tìm tầng cuối cùng đã quan sát. Chương này không yêu cầu cho rằng mọi SoC sử dụng một thứ tự giống nhau. Đọc tag U-Boot v2025.01 làm mốc source; các chi tiết ROM và DDR phải lấy từ đúng TRM và revision board nếu có.

## 2. Mental model: bàn giao công việc giữa các chương trình

### Hợp đồng thay vì một danh sách từ khóa

Hãy nghĩ về nhà máy: một người mở điện và kiểm tra dụng cụ; người thứ hai dựng bàn làm việc; người thứ ba dùng bàn đó để chuẩn bị sản phẩm. Người thứ ba không thể bắt đầu nếu bàn chưa tồn tại. Trong boot, bàn là RAM và các điều kiện hoạt động của CPU; sản phẩm là môi trường chạy kernel. Từng giai đoạn nhận đầu vào, thực hiện phần khởi tạo, xác minh kết quả và chuyển điều khiển qua một giao diện. Một binary có thể hoàn thành nhiều vai trò hoặc một hệ thống chia vai trò ra nhiều firmware.

```flow
Reset | CPU bắt đầu ở đường thực thi do kiến trúc/SoC xác định
Boot ROM | Chọn nguồn, đọc hoặc xác thực stage tiếp theo theo thiết kế
xPL | Khởi tạo tối thiểu, DRAM khi cần, tải chương trình lớn hơn
Firmware và U-Boot proper | Hoàn thiện môi trường, lựa chọn image, chuẩn bị tham số
Handoff | Chuyển điều khiển theo boot protocol của kiến trúc
Linux | Khởi tạo kernel và user space; học ở T32
```

Đây là mô hình thường gặp, không phải sơ đồ boot chuẩn cho tất cả hệ thống. Board có thể boot từ ROM vào firmware riêng không dùng U-Boot; hệ thống UEFI có cách khác; TPL, VPL, SPL có thể thiếu hoặc xuất hiện theo pipeline của nền tảng. Không đồng nhất "stage" với tên file. Khi phân tích một log, vẽ mũi tên theo dòng dữ liệu và quyền điều khiển, không chỉ theo tên.

## 3. Reset, nguồn và những điều kiện vô hình

Khi phần cứng reset, điện áp, oscillator, reset controller, straps, trạng thái bảo mật và các domain nguồn có thể quyết định chương trình đầu tiên thực thi. CPU reset vector là địa chỉ hoặc cơ chế bắt đầu được kiến trúc/SoC xác định. Không được áp địa chỉ từ một chip vào chip khác. ROM nội bộ thường đã có sẵn mã do nhà sản xuất cung cấp; nó không phải thư mục trên SD. Trước khi có log, chương trình có thể đã thực thi rất nhiều lệnh. Điều ngược lại cũng đúng: thấy một LED sáng hoặc nguồn ổn không chứng minh CPU đã tới ROM.

Phân biệt cold boot (tắt rồi cấp nguồn lại) và warm reset. Một số thanh ghi chỉ reset ở cold boot, trạng thái peripheral và dữ liệu RAM lúc warm reset có thể khác, tùy chip. Do đó lỗi chỉ xuất hiện ở cold boot có thể liên quan đến sequence khởi tạo nguồn, clock, DDR training, strap hoặc state retention. Không thể kết luận DDR hỏng chỉ vì warm reset qua nhưng cold boot fail. Lập hai bộ điều kiện thử giống nhau ngoại trừ loại reset; giữ revision, nhiệt độ, phiên bản image và adapter log cố định. Không tháo nguồn khi hệ thống đang ghi storage; thí nghiệm board thật chỉ trên môi trường được phép.

## 4. Boot ROM và việc tìm boot source

Boot ROM thường chạy từ bộ nhớ nội chip lúc reset. Nếu boot từ eMMC, SD, SPI NOR, NAND, USB hoặc một cơ chế download, ROM phải hiểu một mức tối thiểu của giao thức đó. Từng SoC có quy tắc khác nhau: đọc vị trí cố định, nhận container đặc thù, tìm header, kiểm checksum hoặc chữ ký, chuyển sang nguồn fallback nếu phù hợp. Một thiết bị bị bỏ qua có thể là boot order, định dạng không hợp, lỗi giao tiếp hay chính sách bảo mật. Boot ROM không có nghĩa vụ hiểu ext4, partition table hay U-Boot environment.

| Câu hỏi | Cần tra bằng chứng nào |
|---|---|
| ROM đã chọn nguồn nào? | Boot strap, TRM, firmware status hoặc log được tài liệu hóa |
| Artifact nào được ROM nhận? | Format, kích thước, vị trí và header đúng tài liệu chip |
| ROM có xác thực không? | Chính sách thiết bị, trạng thái secure boot, tài liệu vendor |
| ROM có log không? | Tài liệu debug/UART, không suy từ thiếu dòng log |
| Nguồn boot thứ hai có được thử? | Boot order thực tế và điều kiện fallback |

MLO là tên artifact thường gặp ở một số TI SoC và board, không phải tên bắt buộc cho mọi SPL. Không giả định MLO là Linux kernel. Nếu chỉ thấy file tên MLO, cần đối chiếu build recipe và yêu cầu ROM; đổi đuôi hoặc tên file không tự biến binary thành định dạng được ROM chấp nhận. Header, alignment và chữ ký là đặc tính cấu trúc nội dung. Cần giữ lại bản known-good trước mỗi thay đổi và ghi lại hash.

## 5. SRAM khác DDR ra sao?

SRAM nội chip có thể được sử dụng khi các điều kiện tối thiểu của SoC được đáp ứng, không cần quy trình cấu hình giao tiếp DRAM ngoài phức tạp như DDR. Nó thường nhỏ, nên stage đầu phải tối ưu code, data, stack và các buffer. DRAM ngoài chip cung cấp dung lượng lớn, nhưng controller, clock, power, mode registers, timing, thông số topology và đôi khi PHY training cần được thiết lập đúng. CPU không mặc nhiên có thể truy cập DDR chỉ vì board có chip DDR.

### Thí nghiệm tính ngân sách vùng nhớ

Giả sử một mô hình offline dành SRAM 128 KiB, vùng dành ROM/firmware 16 KiB, stack 12 KiB, buffer 8 KiB, code và data SPL 90 KiB. Các số này chỉ để học, không phải thông số một board. Mọi khoảng cần căn chỉnh và có chỗ dự phòng; bản đồ thực tế phải tính cả BSS, Global Data, stack worst-case, vùng DMA nếu có, metadata, protected regions. Không dùng kích thước file nhị phân làm toàn bộ footprint runtime.

```formula
Dung lượng SRAM mô hình :: 128 × 1024 = 131072 :: byte
Chi phí ngoài code/data :: (16 + 12 + 8) × 1024 = 36864 :: byte
Ngân sách còn cho code/data :: 131072 − 36864 = 94208 :: byte
Footprint đã chọn :: 90 × 1024 = 92160 :: byte
Dự phòng còn lại :: 94208 − 92160 = 2048 :: byte trước yêu cầu alignment khác
```

Tăng code thêm 3 KiB làm vượt ngân sách mô hình 1 KiB. Compiler vẫn có thể tạo file, linker nếu có memory region đúng mới bắt được một số tràn. Stack động vẫn cần kiểm riêng. Bởi vậy build thành công không đủ chứng minh đoạn code chạy tốt. Kích thước SRAM phải lấy từ tài liệu đúng silicon và quản lý vùng đã dành cho chương trình khác.

## 6. Linker script, VMA, LMA và startup

Một executable có section, symbol và entry point. Linker đặt section vào vùng địa chỉ theo linker script; VMA (Virtual Memory Address) là địa chỉ sử dụng khi thực thi theo mô hình linker, LMA (Load Memory Address) là địa chỉ lưu/nạp của section. Trong môi trường không dùng MMU, cách gọi VMA của linker không bắt buộc tương ứng với virtual translation của Linux. Nếu dữ liệu init nằm ở flash nhưng cần truy cập ghi ở SRAM, startup code có thể copy nó sang RAM; BSS được zero khi thời điểm khởi tạo cho phép. Stack phải trỏ tới vùng RAM hợp lệ trước khi gọi hàm C cần stack.

```bash
# Đọc artifact ELF của một build riêng, không chạy trên board
file u-boot-spl
readelf -h u-boot-spl
readelf -l u-boot-spl
readelf -S u-boot-spl
size u-boot-spl
```

Tên và đường dẫn thực tế tùy build, SPL ELF thường nằm dưới spl. Dùng toolchain có thể đọc đúng architecture, không mặc định host có mọi tool. Từ kết quả, phân biệt địa chỉ entry, program header, sections, dung lượng file và memory sizes. Một section NOBITS có thể chiếm RAM mà không chiếm tương ứng trong binary. Dữ liệu chưa được zero thì đọc biến global phụ thuộc ordering; xem code startup và map file để không suy diễn.

Điều quan trọng với fresher: nếu thay một tùy chọn build khiến SPL lớn hơn, tìm section tăng nào. Không tối ưu mù bằng xóa diagnostic cần thiết. Xem map và feature dependency; một hàm tưởng nhỏ có thể kéo thư viện và relocation khác. Tính ngân sách với source compile flags thật. So sánh hai build dùng cùng compiler và linker script; ghi kích thước file và footprint riêng.

## 7. SPL, TPL và VPL: vì sao phải chia loader?

U-Boot proper có nhiều driver, command, network, filesystem, device model, parser và logic chọn OS. Nếu ROM chỉ có thể nạp một stage nhỏ vào SRAM, một binary đầy đủ có thể vượt giới hạn. SPL (Secondary Program Loader) là phiên bản tối thiểu được build cho nhiệm vụ nạp stage kế tiếp; có thể khởi tạo DRAM, truy cập storage và đọc image. TPL (Tertiary Program Loader) là stage tùy chọn rất nhỏ để chuẩn bị cho SPL trên một số nền tảng; tài liệu xPL còn mô tả VPL là bước xác minh tùy chọn. Không xếp cứng thứ tự bằng cách đếm chữ secondary/tertiary. U-Boot docs mô tả các trường hợp ngoại lệ; nền tảng chính thức quyết định pipeline.

```flow
SRAM giới hạn | Không đủ chỗ cho bootloader đầy đủ
Build xPL | Chọn feature và driver tối thiểu
DRAM setup | Controller/PHY được cấu hình đúng
Image load | Kiểm header, range và policy
Jump | Chuyển quyền sang next stage
```

Có board dùng SPL nạp kernel trực tiếp theo cấu hình, không vào prompt U-Boot proper. Có board có nhiều firmware xen giữa và một stage chuyên dành security. Chỉ nhìn một banner "SPL" không chứng minh nó đã nạp image sau thành công. Cần marker sau thao tác và từ stage đích. Trước khi thêm tính năng vào SPL, xác định yêu cầu nào bắt buộc thực hiện trước DDR và yêu cầu nào đẩy sang proper. Tài nguyên hạn chế là lý do thiết kế, không chỉ convention.

## 8. DDR initialization và lỗi chỉ chạy lúc ấm

DDR controller chuyển tải request từ CPU/interconnect sang giao thức DRAM; PHY xử lý signaling và timing ở lớp điện. Firmware ban đầu cần thông số chip, topology, clocks, timing và các bước training phù hợp với thiết kế. Nếu cấu hình sai, lỗi có thể không xuất hiện ngay: đọc vài byte được nhưng block lớn sai, một bank lỗi, hoặc sau thay đổi nhiệt độ mới thất bại. Không suy từ một thông báo "DRAM: 512 MiB" rằng mọi byte đã được kiểm.

Một lỗi thực tế có dấu hiệu SPL banner rồi đứng. Giả thuyết đầu tiên: DDR chưa init; thứ hai: image stage sau không đọc được; thứ ba: console đổi hoặc mất output; thứ tư: fault khi jump, watchdog reset. Để phân biệt, đặt marker ở các ranh giới khi được phép build firmware test, kiểm return/error cụ thể, so log biết tốt và kiểm artifact. Không đưa một lệnh raw memory từ internet vào board. Kiểm DDR vật lý cần phương pháp vendor, vùng thử riêng, không được ghi lên code hay dữ liệu đang chạy.

### Failure checklist

Nếu lỗi chỉ cold boot, ghi timing reset và nguồn nếu được phép đo, hash SPL và đúng revision. Nếu lỗi theo một artifact lớn, audit memory map. Nếu log hiển thị dung lượng RAM khác kỳ vọng, so cấu hình board và source hàm báo dung lượng, tránh coi đó là phép đo. Nếu chỉ khi chạy tốc độ clock cao thì fail, kiểm thiết kế timing và chính sách vendor thay vì tự thay giá trị thanh ghi. Huấn luyện việc đặt giả thuyết có thể bị bác bỏ.

## 9. Firmware ARM64 và exception level

ARM64 có exception levels; EL0 thường cho user space, EL1 cho OS, EL2 cho hypervisor khi sử dụng và EL3 dành cho secure monitor trên kiến trúc hỗ trợ. Các lựa chọn này phụ thuộc nền tảng. Firmware như Trusted Firmware-A (TF-A) có thể tham gia chuỗi boot, cung cấp secure monitor runtime và khởi tạo phía secure world. BL31 là một thành phần thường gặp trong mô hình TF-A; U-Boot proper có thể được dùng làm non-secure payload (BL33). Tên file và stage cho BL2, BL31, BL32, BL33 chỉ hiểu đúng theo configuration thực tế. Không giả định ROM của mọi SoC chạy cùng sơ đồ TF-A.

```flow
ROM hoặc firmware đầu | Mô hình nền tảng quyết định entry
SPL và firmware | Chuẩn bị DRAM, nạp thành phần nếu cần
Secure monitor | Ví dụ TF-A BL31 ở một số ARM64
Non-secure payload | U-Boot proper hoặc OS tùy thiết kế
Linux | Nhận CPU state theo protocol kiến trúc
```

PSCI là giao diện firmware được dùng trên nhiều hệ ARM cho các thao tác CPU/power, không phải điều kiện của mọi boot path. Khi thiếu firmware phù hợp có thể có lỗi secondary CPU hoặc suspend dù CPU đầu boot được. Không tự chọn exception level chỉ từ chữ "ARM64". Đọc boot protocol Linux, firmware integration source, platform docs; kiểm yêu cầu caches, MMU, exception level, interrupt mask ở handoff. T32 đi sâu vào protocol kernel. Trên QEMU direct boot, emulator thiết lập nhiều điều kiện thay loader; không chứng minh secure chain hay ROM thật.

## 10. U-Boot proper và khởi tạo hai giai đoạn

Đọc tài liệu Board Initialisation Flow của U-Boot v2025.01. Mã start.S phụ thuộc kiến trúc; lowlevel_init nếu có thực hiện khởi tạo cần thiết tối thiểu. board_init_f thường chuẩn bị trạng thái trước relocation, gồm cơ sở để có stack, global data, console hoặc bộ nhớ theo config. board_init_r chạy ở môi trường sau khi đã chuẩn bị RAM phù hợp. Các biến global và BSS không phải lúc nào cũng truy cập an toàn trước khi zero; tài liệu khuyến cáo hạn chế dùng global/static trong giai đoạn sớm. Đường xPL có thể khác proper; hàm và flags phụ thuộc config.

Trong many architectures proper được relocate để đặt code/data tại vùng RAM phù hợp sau khi tính reservation. Relocation không giống việc file tự copy tùy ý hoặc Linux mmap. Entry đang chạy cần có địa chỉ hiệu chỉnh đúng; relocation table hoặc logic architecture xử lý chênh offset. Một số target không relocate theo cách thông thường; đọc map và source của board cụ thể.

### Source reading

```bash
# Trong checkout U-Boot do bạn chuẩn bị với tag đúng
git describe --tags --always
git grep -n 'board_init_f(' -- common/spl common/board_f.c
git grep -n 'board_init_r(' -- common/spl common/board_r.c
git grep -n 'board_boot_order' -- common/spl
```

Search là điểm bắt đầu, không đảm bảo mọi board dùng caller tìm được đầu tiên. Lần theo compilation config, arch entry, init sequence và failure path. Đọc một hàm cần xác định context: chạy trước hay sau DRAM, có console, heap, clock hoặc access storage chưa. Tránh áp lời giải user-space C vào giai đoạn startup.

## 11. Bootloader environment và cơ chế chọn image

U-Boot environment là tập name/value được dùng bởi command và logic boot; một phần là default compile-time hoặc generated environment; tùy board, backend cho phép tải/lưu persistent environment. Environment hiện trong RAM có thể khác persistent copy. Biến bootcmd có thể chỉ định logic autoboot; bootdelay điều khiển hành vi chờ theo cấu hình. Các biến kernel_addr_r, fdt_addr_r, ramdisk_addr_r thường là convention cho địa chỉ nạp nhưng giá trị đúng phụ thuộc board, boot method, RAM và reservation. Không dùng địa chỉ sample làm cấu hình board thật.

| Khái niệm | Vai trò | Không đồng nghĩa |
|---|---|---|
| Environment trong RAM | Cấu hình phiên đang chạy | Persisted storage |
| Default environment | Giá trị do build cung cấp | Nội dung tất cả board giống nhau |
| Boot target | Nguồn hoặc phương thức thử | Kernel chắc chắn chạy |
| Boot command | Logic lựa chọn và chuyển giao | ROM boot order |
| Boot menu/console | Tương tác chẩn đoán nếu có | Quyền sửa dữ liệu production |

Bài này chỉ dùng lệnh đọc trong sandbox/guest được phép: version, help, bdinfo, printenv với danh sách biến cần thiết. Không sử dụng lệnh lưu environment hoặc ghi flash. Nếu output chứa serial number, địa chỉ mạng, private boot URL, token hoặc thông tin nội bộ, giữ log local, chỉ chia sẻ đoạn đã loại dữ liệu nhận diện. Không cần quyền admin hoặc phần cứng thật để chứng minh model.

## 12. Storage, partition và filesystem khác nhau thế nào?

Tầng storage là thiết bị cung cấp vùng lưu dữ liệu với khả năng đọc/ghi theo cơ chế riêng. Partition chia vùng trên thiết bị theo quy ước cấu trúc metadata. Filesystem định nghĩa tên file, thư mục và allocation bên trong một vùng. Boot ROM có thể tải artifact từ vị trí raw hoặc format khác, còn U-Boot proper có driver block/filesystem để tìm file theo path. Không kết luận "thẻ nhớ có file u-boot.bin nên ROM sẽ boot" nếu ROM cần header, vị trí khác hoặc signed container.

### Ví dụ phép tính offset trên giấy

Giả sử một file image offline có logical block 512 byte, offset partition mô hình tại block 2048, kích thước 8192 blocks. Tương ứng range file là [1 MiB, 5 MiB), chưa khẳng định partition thật. Khi kiểm bounds, phải tính cả size image và overflow số học. Một số thiết bị có sector khác, và NAND có yêu cầu erase block, page, ECC và bad-block khác.

```formula
Bắt đầu :: 2048 × 512 = 1048576 :: byte trong file mô hình
Kích thước :: 8192 × 512 = 4194304 :: byte
End exclusive :: 1048576 + 4194304 = 5242880 :: byte
```

Vì đây là end exclusive, byte cuối của vùng là 5242879. Không chuyển trực tiếp số offset này thành lệnh ghi storage. Viết audit read-only kiểm file size và range, dùng fixture. T32 dùng khoảng half-open để audit vùng RAM. Quy tắc giống nhau nhưng đơn vị và tài nguyên khác: offset file không phải địa chỉ RAM, block không phải byte, partition name không phải filesystem path.

## 13. Boot targets, standard boot và lựa chọn có thứ tự

U-Boot standard boot (bootstd) hỗ trợ tìm bootflow qua bootdev/bootmeth theo cấu hình. Bootdev thể hiện thiết bị boot; bootmeth là cách tìm/diễn giải boot information; bootflow là kết quả một candidate có dữ liệu để boot. Một số board cũ dùng script môi trường và distro boot, một số dùng bootstd, EFI hoặc board-specific flow. Cần đọc config và help của đúng binary. Một target bị thử rồi chuyển tiếp có thể hợp lý nếu không có artifact phù hợp; boot target không phải quyết định immutable của ROM.

Hãy tưởng tượng có hai nguồn candidate A và B, A được ưu tiên. Đọc partition metadata thành công nhưng file cần thiết thiếu, A không đủ; B có file và header parse OK. Nếu B được chọn, chỉ chứng minh lựa chọn ở tầng loader; kernel còn có thể fail root. Một candidate có header hợp lệ nhưng sai board, hoặc bị từ chối verification. Cần phân biệt các mã lỗi, không coi mọi fallback là "SD chết". Khi debug, ghi candidate order và lý do reject, không chỉ quan sát cuối cùng.

Một lỗi release phổ biến là environment trỏ tên image cũ dù artifact mới đã được build. So hash file thực sự đọc và manifest, kiểm path, slot, boot source. Nếu có nhiều image trùng tên, version banner có thể thiếu chi tiết để định danh. Phần mềm phải lưu build identity rõ ràng; T25 đã dạy A/B rollback và manifest. Tại đây kiểm tra deployment chain từ nơi lưu tới stage thực thi.

## 14. Image header, FIT và verified boot

Loader không chỉ cần bytes thực thi, mà còn cần biết loại image, kiến trúc, địa chỉ, size, compression và metadata. Raw binary ít metadata bên trong nên convention ngoài rất quan trọng. Legacy uImage thường có legacy header, phù hợp một số boot command/config. FIT (Flattened Image Tree) sử dụng cấu trúc device tree để mô tả image và cấu hình, có thể chứa kernel, FDT, ramdisk cùng hash và signature dùng trong quy trình xác thực. FIT không phải DTB phần cứng theo nghĩa mọi node đều là mô tả board. Một configuration có thể liên kết các image cụ thể; phải chọn đúng config, không chỉ đúng file.

### Integrity và authenticity

Checksum/hash không có khóa tin cậy chỉ phát hiện thay đổi so với giá trị reference đã được bảo vệ; kẻ thay cả nội dung và hash có thể đánh lừa một cơ chế chỉ kiểm hash không tin cậy. Chữ ký được kiểm theo public key/trust root được thiết kế có thể chứng minh integrity và authenticity theo chính sách. Verified boot còn phải bảo vệ chain, trust anchors và kiểm rollback nếu yêu cầu. Không tự coi mọi FIT đều signed hoặc mọi signature đều được enforce. Cần xác minh build config và enforcement path. Secure boot và verified boot có thể được dùng như thuật ngữ rộng, khác nhau theo vendor; ở lớp học phân biệt xác thực thành phần và policy toàn chuỗi.

Ví dụ A là image có hash trùng manifest tin cậy, B sai hash: reject B. Nếu manifest không được xác thực, hash trùng chỉ cho biết nội dung khớp manifest đó. Không dùng công cụ để vượt secure boot hay chỉnh khóa thiết bị. Lab chỉ đọc artifact tự tạo và mô hình hóa evidence.

## 15. UART console: quan sát có giới hạn vật lý

Log UART đi qua controller, clock, pinmux, pad, đường mạch và USB-to-UART adapter. UART TTL/CMOS không phải RS-232 về mức điện; phải dùng đúng chuẩn, điện áp, GND, direction theo schematic. Không đoán rằng chân 5 V an toàn với SoC 1,8 V hoặc 3,3 V. Khi chưa xác minh, chỉ quan sát bằng môi trường QEMU. Các thiết lập baud rate, data bits, parity, stop bits cần phù hợp. Serial log có thể bắt đầu sau khi firmware init UART; ROM có thể hoàn toàn im lặng. Một số system log ra debug port khác.

Dữ liệu nhận được phản ánh byte ở đầu quan sát, không phải toàn bộ quá trình boot. Lỗi garbled output có thể là baud mismatch, clock thay đổi, adapter hoặc wiring. Mất một phần đầu log có thể do collector bắt đầu muộn. Log cuối cùng mất có thể do flush, reset, hang, đổi console. Nếu chỉ có một dòng "Starting kernel", biết U-Boot đã tới điểm in trước transfer, chưa có bằng chứng kernel thực thi. Tách stage reached và stage completed. Thí nghiệm tốt thêm marker sau thao tác thay vì chỉ trước thao tác.

### Thiết kế capture

Ghi phiên bản artifact, điều kiện reset, console config và start capture time. Giữ raw log trước xử lý. Nếu log thiếu đầu, ghi explicitly "capture started late"; không tự bổ sung ROM marker. Khi dùng parser, định nghĩa marker từ source nào, ở trước hay sau event, trường hợp trùng tên được xử lý ra sao. Dữ liệu thật có noise, multiline và các lần reset; model phía sau dùng tag cố ý đơn giản để dạy cách suy luận.

## 16. Đọc log như chuỗi bằng chứng

Một firmware boot log có thể nhảy qua các tầng không in. Mỗi marker chỉ có ý nghĩa trong hợp đồng chính xác: nếu nó được in sau khi dữ liệu thật đã verify, chứng minh đi tới điểm đó; nếu in trước verify chỉ chứng minh thao tác sắp bắt đầu. Cần định danh run, thứ tự, artifact và capture scope. Không coi timestamp tăng đều là proof của causal order giữa nhiều CPU hoặc buffered output; trong model single stream, thứ tự dòng là giả định. Một watchdog reboot có thể làm marker ROM mới xuất hiện sau U-Boot của lần cũ. Không nối hai run thành một log hợp lệ.

| Observation trong fixture | Kết luận được phép | Điều chưa biết |
|---|---|---|
| ROM và SPL | Đã quan sát hai marker | DDR, U-Boot, handoff |
| UBOOT bắt đầu capture muộn | U-Boot marker xuất hiện | ROM/SPL có log hay không |
| HANDOFF | Đã tới điểm yêu cầu bàn giao | Kernel có chạy không |
| Không marker | Không đủ evidence | Không được tự quy ROM fail |
| Stage lùi trong cùng run | Fixture mâu thuẫn cần audit | Có reset hoặc ghép sai stream |

Ví dụ run=7 có ROM, SPL, dòng thông báo chung DDR failed, sau đó marker của run=8. Không báo last=UBOOT cho run=7. Có thể tách log run=8 nếu identity thực sự hợp lệ. Dòng "DDR failed" không phải marker hợp lệ trong mô hình; trên log thật cần xem source và ngữ cảnh, không bỏ thông báo lỗi chỉ vì không có tag. Model là fixture, không thay công cụ log thực tế.

## 17. Lab 1: hợp đồng phần mềm cho marker

Mô hình dùng C để kiểm capture evidence mỗi run. Struct evidence giữ run number, bitmask các stage quan sát, last stage và tổng số dòng bị reject. Enum ROM, SPL, DDR, UBOOT, HANDOFF định nghĩa thứ tự giả định. Một marker dạng ELM run=7 stage=ROM chỉ là dữ liệu synthetic do lab tự tạo, không phải format U-Boot. Trong model, stage không xuất hiện thì unobserved. Một marker lặp cùng stage được chấp nhận idempotent; marker lùi bị reject. Run khác không update state. Có thể có stage gap mà không coi fail.

Parser kiểm prefix, decimal positive digit, strtoul và giới hạn unsigned, exact token, trailing data. Một số leading zero vẫn được chấp nhận do decimal conversion. Vì model nhận chuỗi NUL terminated trong process, không dùng cho stream tùy ý trước khi có length bounds, framing, encoding và lifetime. Tách parser khỏi nguồn dữ liệu để test dễ hơn. Không có I/O storage, quyền root, MMIO hoặc board thật. Thử bằng host C compiler trong thư mục copy. Dự đoán ba kết quả trước khi đọc code.

## 18. Mã nguồn đầy đủ của model C

```c
/* Synthetic evidence parser: deliberately NOT a ROM/U-Boot log parser. */
#include <assert.h>
#include <errno.h>
#include <limits.h>
#include <stdlib.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>

enum stage { ROM, SPL, DDR, UBOOT, HANDOFF, COUNT };
static const char *const names[] = {"ROM", "SPL", "DDR", "UBOOT", "HANDOFF"};
enum result { ACCEPT, MALFORMED, OTHER_RUN, REGRESSION };

struct evidence {
    unsigned run;
    unsigned seen;
    int last;
    unsigned rejected;
};

static struct evidence start(unsigned run)
{
    return (struct evidence){ .run = run, .last = -1 };
}

static enum result feed(struct evidence *e, const char *line)
{
    const char *prefix = "ELM run=";
    const char *tag = " stage=";
    char *tail;
    if (strncmp(line, prefix, strlen(prefix)) != 0 ||
        line[strlen(prefix)] < '0' || line[strlen(prefix)] > '9') {
        e->rejected++;
        return MALFORMED;
    }
    errno = 0;
    unsigned long run = strtoul(line + strlen(prefix), &tail, 10);
    if (errno == ERANGE || run > UINT_MAX ||
        strncmp(tail, tag, strlen(tag)) != 0) {
        e->rejected++;
        return MALFORMED;
    }
    const char *token = tail + strlen(tag);
    if (run != e->run) {
        e->rejected++;
        return OTHER_RUN;
    }
    int s = -1;
    for (int i = 0; i < COUNT; ++i)
        if (!strcmp(token, names[i])) s = i;
    if (s < 0) {
        e->rejected++;
        return MALFORMED;
    }
    if (s < e->last) {
        e->rejected++;
        return REGRESSION;
    }
    e->seen |= 1u << (unsigned)s;
    e->last = s;
    return ACCEPT;
}

static bool observed(const struct evidence *e, enum stage s)
{
    return (e->seen & (1u << (unsigned)s)) != 0;
}

static void report(const struct evidence *e)
{
    printf("run=%u last=%s rejected=%u\n", e->run,
           e->last < 0 ? "UNKNOWN" : names[e->last], e->rejected);
    for (int s = 0; s < COUNT; ++s)
        printf("  %s=%s\n", names[s],
               observed(e, (enum stage)s) ? "observed" : "unobserved");
}

int main(void)
{
    struct evidence a = start(7);
    assert(feed(&a, "ELM run=7 stage=ROM") == ACCEPT);
    assert(feed(&a, "ELM run=7 stage=SPL") == ACCEPT);
    assert(feed(&a, "DDR failed!") == MALFORMED);
    assert(a.last == SPL && !observed(&a, DDR));
    assert(feed(&a, "ELM run=8 stage=UBOOT") == OTHER_RUN);
    assert(feed(&a, "ELM run=7 stage=ROM") == REGRESSION);
    assert(feed(&a, "ELM run=7 stage=DDR junk") == MALFORMED);
    report(&a);

    struct evidence b = start(8);
    assert(feed(&b, "ELM run=8 stage=UBOOT") == ACCEPT);
    assert(feed(&b, "ELM run=8 stage=UBOOT") == ACCEPT);
    assert(feed(&b, "ELM run=8 stage=HANDOFF") == ACCEPT);
    assert(!observed(&b, ROM) && !observed(&b, SPL));
    assert(!observed(&b, DDR) && b.last == HANDOFF);
    report(&b);

    struct evidence c = start(9);
    assert(feed(&c, "ELM run=9 stage=KERNEL") == MALFORMED);
    assert(c.last == -1 && c.seen == 0);
    assert(feed(&c, "ELM run=-1 stage=ROM") == MALFORMED);
    assert(feed(&c, "ELM run=9999999999999999999999999999999 stage=ROM") == MALFORMED);
    report(&c);
    puts("PASS: capture gaps, run boundary and misleading marker rejection");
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
clean:
	rm -f model
```

## 19. Walkthrough từng bước và bất biến

Khởi tạo run=7, seen=0, last=-1. Dòng ROM parse thành stage index0. Set bit0, last=0; dòng SPL index1 set bit1. Dòng DDR failed không khớp prefix, reject và last không đổi. Run khác được phát hiện trước cập nhật; stage ROM sau SPL lùi nên reject. Dòng DDR junk không trùng enum. Cuối run=7 bitmask 3, last=SPL, rejected=4.

```formula
Khởi đầu :: seen = 0 :: không marker nào đã được chấp nhận
ROM :: seen = 1 :: bit 0 bật
SPL :: seen = 1 + 2 = 3 :: bit 1 bật, ROM còn nguyên
Run khác :: seen = 3 :: không đổi state của run 7
UBOOT run 8 :: seen = 8 :: một instance mới chỉ thấy bit 3
HANDOFF run 8 :: seen = 8 + 16 = 24 :: bit 4, không tự thêm bit trước
```

Với run=8, parser accept UBOOT index3, lặp UBOOT không làm tăng bitmask, accept HANDOFF index4. Không có ROM/SPL/DDR marker. Không phải ROM/SPL thất bại; chỉ unobserved. Run=9 không có marker hợp lệ; token KERNEL, run âm và số tràn range bị reject. Report UNKNOWN là kết quả có ích. Bất biến last là stage lớn nhất đã chấp nhận của run trong model. Rejected tăng nhưng seen không thay, trừ event hợp lệ. Sắp xếp theo stage index phù hợp mô hình linear; nếu platform có nhánh hoặc stage loop, dùng graph và transition contract thay vì cố áp thứ tự này.

## 20. Chạy model, đọc output và làm thí nghiệm âm

```bash
cd labs/t31
make check
# Khi làm thí nghiệm, sao chép thư mục trước rồi sửa đúng một dòng.
```

Expected output trọng tâm là run=7 last=SPL rejected=4, run=8 last=HANDOFF rejected=0, ROM/SPL/DDR unobserved trong run=8; run=9 last=UNKNOWN rejected=3. Dòng cuối PASS. Đây là synthetic model và số đã được thiết kế cố định. Không phải output ROM thật. Thử trong bản copy bỏ kiểm run khác, chạy lại, assert sẽ bắt sai. Khôi phục rồi bỏ kiểm stage lùi: assert sẽ bắt sai. Không sửa assert để làm chương trình pass. Nếu test fail vì compiler hoặc env, đọc error trước; tránh suy logic sai khi compiler không có.

Điều học được: lỗi data provenance có thể khiến báo cáo sai dù thuật toán chạy nhanh. Log thiếu marker nên tạo uncertainty, không phải tự điền. Tạo test mới "capture window từ HANDOFF" và "số run ngoài UINT_MAX"; dự đoán rồi so. Cho thêm marker DDR giữa SPL và UBOOT trong một test mới, expected seen tăng đúng bit2. Code không dùng dynamic allocation, input kiểm trước mutation. Với production parser cần model restart, timeout, line length, CRLF và invalid encoding, nhưng đó là mở rộng, không claim đã hỗ trợ. Chọn kiểm thử độc lập bằng một bảng marker kỳ vọng để không dùng cùng parser làm oracle.

## 21. Lab 2: so sánh QEMU U-Boot với direct kernel

Mục tiêu quan sát xem emulator có thể đi vào U-Boot proper hoặc nạp Linux trực tiếp. Cả hai kịch bản không mô phỏng Boot ROM của một board thật, DDR training thật hay secure storage. Cần QEMU system aarch64, U-Boot v2025.01 build qemu_arm64_defconfig đúng toolchain, một Linux Image cho QEMU virt (T32), và rootfs phù hợp nếu muốn tới PID 1. Nếu chưa có artifact, đọc source và vẽ hai luồng, ghi "guest pending". Không tải image không rõ nguồn. Tự build từ nguồn đã tin cậy hoặc sử dụng artifact đã được duyệt, giữ hash.

```bash
# Trong checkout U-Boot v2025.01 đã chuẩn bị, toolchain AArch64
make O=out qemu_arm64_defconfig
make O=out CROSS_COMPILE=aarch64-linux-gnu- -j2
sha256sum out/u-boot.bin
# QEMU virt dùng firmware image compatible, không attach storage thật
timeout 30s qemu-system-aarch64 -M virt -cpu cortex-a57 -m 512 \
  -display none -serial stdio -monitor none -no-reboot -bios out/u-boot.bin
```

Dừng autoboot ở console guest nếu prompt xuất hiện; dùng help, version, bdinfo, printenv bootcmd bootdelay, không đổi persistent environment. Đường dẫn output và behavior phụ thuộc config; quan sát version thực tế. Timeout chỉ giới hạn tiến trình host, không chứng minh guest hỏng. Lệnh direct kernel ở T32 dùng artifact Image và initramfs, bỏ qua U-Boot stage này. Không dự đoán log literal, chỉ kỳ vọng marker U-Boot nếu build tương thích, hoặc kernel marker nếu direct path đủ điều kiện. Khi phiên prior không chạy do thiếu toolchain hoặc QEMU, ghi rõ.

## 22. Lab 3: lập bản đồ source và artifact

Đọc tài liệu U-Boot v2025.01 Board Initialisation Flow và SPL boot; tìm board_init_f, board_init_r, board_boot_order, và cấu hình board dùng xPL. Tìm điều kiện compilation thay vì chỉ grep. Dùng source đúng tag, ghi file/hàm/feature guard và caller. Vẽ từng bước bắt đầu trong vùng RAM nào, stack cần điều kiện nào, console được enable khi nào, bước nào load image. Nếu không có thông số SRAM/DDR board, để unknown thay vì tự gán từ một blog. Lập bảng image filename, format, source tree, size, hash, location và stage tiêu thụ. Đối chiếu manifest của T25 với output build. Nếu QEMU chỉ dùng proper, không ép sơ đồ phải có SPL.

Giải thích bằng lời: vì sao BSS không phải toàn bộ file, vì sao DDR phải init, U-Boot proper có nhiều chức năng hơn SPL, boot targets khác Boot ROM. Chọn một câu trong source khiến bạn thay đổi giả thuyết ban đầu. Cần dùng hai loại bằng chứng: docs nói contract và source build nói implementation. Khi không hiểu một macro, search definition trong đúng checkout, kiểm build flags. Không dùng bản dịch tự động để đoán behavior của tên hàm; tên có thể lịch sử, code mới là bằng chứng.

## 23. Debugging scenario: có dòng SPL nhưng không tới prompt

Nhóm kỹ sư A nói "SPL banner đã hiện, chắc chắn DDR chạy; lỗi ở U-Boot proper". Nhóm B nói "không thấy U-Boot banner, ROM chết". Cả hai kết luận vượt evidence. SPL banner xác nhận program đã tới điểm in, có thể trước DDR init. ROM đã làm ít nhất đủ để nhánh thực thi tới SPL trong pipeline đã xác minh; chính xác ROM đã làm gì cần source/vendor. Không thấy banner proper có nhiều giả thuyết: DDR setup lỗi, không tìm image, header sai, auth reject, jump sai, proper chạy nhưng console chưa sẵn sàng. Một dòng UART không đủ để phân biệt.

```flow
Baseline | Thu log known-good và hash cùng revision
Last marker | Xác định vị trí gọi log trong source
Hypotheses | DDR, image, verify, handoff, console hoặc reset
One variable | Thay đúng một điều kiện trong guest/fixture
Validation | Marker sau sự kiện và stage đích
Rollback | Quay lại artifact known-good, ghi giới hạn
```

Nếu marker DDR success ở bản debug có chứng cứ sau kiểm controller, ưu tiên điều tra image read và metadata hơn. Nếu hash image đúng mà verify reject, kiểm trust policy và config, không bypass. Nếu không có marker vì console, so clock/pinmux và raw capture trong môi trường an toàn. Lập bảng symptom, hypothesis, observation phân biệt, result, next step. Nếu cần board đo, hỏi người phụ trách phần cứng và dùng fixture riêng. Không tự sửa persistent settings nhằm "thử nhanh".

## 24. Engineering Mindset – Tư duy kỹ sư

Trước khi hỏi AI, viết từ trí nhớ boot chain, vùng nhớ nào tồn tại trước DDR, ai quyết định boot source, ai chọn kernel và root. Sau đó dùng docs để bác bỏ chính mình. AI có thể nhầm mọi ARM board có MLO, gọi Boot ROM là partition, giải thích U-Boot environment là strap, hoặc khẳng định QEMU chạy DDR training thật. Yêu cầu AI nêu version source, file/hàm, assumption về board, chỉ rõ marker trước hay sau event. Kiểm source thực tế, không tin citation mà chưa đọc. Yêu cầu nó đưa một phản ví dụ: board không SPL, direct boot hoặc console đổi. Nếu câu trả lời không phân biệt observed và inferred, sửa contract trước khi sửa code.

### Challenge độc lập

Mở rộng model bằng test cho một warm-reset log gồm hai run có sequence lồng, một run thiếu đầu, một dòng token sai và một duplicate. Trước khi chạy, lập bảng seen/last/rejected của từng run. Có thể phân luồng vào hai instance riêng; không tự sửa run identity chỉ để pass. Thêm test giới hạn token, số âm/tràn và branch malformed. Chạy baseline, tạo lỗi có chủ đích, chứng minh fail, sửa, chạy lại. Nộp bảng prediction, diff nhỏ, log thực và giới hạn fixture. Thách thức nâng cao: biểu diễn pipeline có nhánh bỏ SPL bằng adjacency graph; xác định vì sao missing marker vẫn không phải transition invalid.

## 25. Phỏng vấn kỹ thuật và checklist

Một câu mở đầu hay là "Vì sao sau reset không chạy Linux ngay?". Trình bày CPU entry, memory, initialization và image handoff; khi giả định board dùng U-Boot thì nêu rõ. Câu thứ hai: SPL cần nhỏ vì SRAM budget; tính footprint chứ không chỉ file size. Câu thứ ba: DDR init lỗi làm hệ thống đứng trước proper, nhưng cần chứng cứ nguồn. Câu thứ tư: FIT hash và signature khác nhau; hash khớp không tự chứng minh authenticity. Câu thứ năm: giải thích cold/warm khác nhau và experiment công bằng. Câu thứ sáu: U-Boot environment khác ROM strap; chỉ read-only lab. Câu thứ bảy: QEMU direct kernel không chạy ROM thật. Câu cuối: marker HANDOFF chưa chứng minh kernel nhận control.

Checklist kỹ năng: tự vẽ chain và chú thích các stage optional; tính SRAM budget và giải thích BSS; xác định artifact và source theo version; hiểu console limitation; chạy model, ghi negative result; lập hai đường boot và xác định stage emulator bỏ qua; nêu điều chưa kiểm. Quiz/flashcards nằm ngoài phần Markdown, được gắn riêng theo stable ID. Không tự đánh dấu hoàn thành nếu chưa làm thí nghiệm.

## 26. Tổng kết và bước kế tiếp

Boot là bài toán hợp đồng và bằng chứng: reset tạo điều kiện entry, Boot ROM chọn cách nạp, stage nhỏ dùng memory có sẵn, DRAM init mở rộng môi trường, firmware/U-Boot proper xác minh và chọn artifact, boot protocol chuyển quyền. Không đồng nhất các pipeline khác nhau. Đọc upstream U-Boot v2025.01 Board Initialisation Flow, Booting from TPL/SPL, Standard Boot, FIT signature; tài liệu ARM/ARM64 Linux cho hợp đồng handoff; TRM board chính xác khi có. Tài liệu reference trong module là điểm bắt đầu, source và firmware version quyết định chi tiết.

Điều quan trọng nhất là nhận diện tầng cuối đã có bằng chứng và dấu vết nào chưa quan sát được. Đừng nhảy từ log thiếu đến kết luận "kernel chết". T32 bắt đầu từ điểm U-Boot sắp chuyển điều khiển: kernel image format, register/DTB, memory range, console, rootfs, initramfs, mount và PID 1. Chuẩn bị artifact của guest riêng, hash trước mỗi lần thử và lưu baseline. Giữ bản học liệu offline; không bắt buộc phần cứng hoặc video. Đọc video tham khảo chỉ giúp hiểu ngữ cảnh; không xem một demo cụ thể là chứng cứ cho mọi board.
