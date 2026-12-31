## Nhìn từ sơ đồ khối board tới chương trình

Embedded Linux cần một CPU có thể thực thi mã, RAM cho code và dữ liệu đang dùng, bộ lưu trữ cho image, timer, interrupt controller, bus và ngoại vi. SoC gom nhiều khối đó vào chip. Board nối SoC với DRAM, flash, clock, PMIC, connector và linh kiện. Cảm biến hoặc LED nằm bên ngoài chip hoặc board. Schematic cho biết net nối thế nào; datasheet/Technical Reference Manual (TRM) mô tả cách mỗi khối hoạt động. Pinout và thanh ghi từ một revision không mặc định đúng với revision khác.

MCU thường tích hợp flash, SRAM, lõi CPU và ngoại vi để chạy firmware nhỏ. MPU/SoC ứng dụng thường hỗ trợ DRAM, MMU, cache và Linux đa tiến trình. Đây là đặc điểm điển hình, không phải ranh giới tuyệt đối. Linux có cấu hình no-MMU và nhiều MCU có memory protection unit. Điều quan trọng là xác định tài nguyên và khả năng cụ thể của target.

## CPU thực sự chạy điều gì?

CPU thực thi instruction của một ISA như ARMv8-A, RISC-V hay x86-64. Compiler chuyển phép tính C thành instruction theo ISA và ABI. Các thanh ghi CPU giữ dữ liệu, địa chỉ, trạng thái và program counter. Mô hình fetch → decode → execute → writeback giúp hiểu chức năng, dù CPU thực có pipeline, song song và thực thi ngoài thứ tự.

Khi gọi hàm, ABI quy định tham số và giá trị trả về nằm ở thanh ghi hoặc stack như thế nào. Một syscall dùng quy ước khác với lời gọi hàm thường; CPU chuyển mức đặc quyền để kernel xử lý. Interrupt đến từ bên ngoài luồng instruction, exception thường phát sinh do thực thi (ví dụ page fault); cách đặt tên và entry phụ thuộc kiến trúc.

```bash
uname -m
lscpu
printf 'int add(int a,int b){return a+b;}\n' > add.c
cc -O2 -S add.c -o add.s
cat add.s
```

Trên x86-64 bạn có thể thấy lea hoặc add; AArch64 có thể thấy add w0,w0,w1. Không cố lấy đúng một listing làm quy luật. Hãy nhận diện tham số, phép tính và return. Compiler có thể chọn instruction khác nhưng vẫn giữ nghĩa.

## Hệ thống bộ nhớ và lý do cần MMU

Register rất nhanh nhưng ít. Cache L1/L2/L3 giữ bản sao block dữ liệu gần CPU, DRAM có dung lượng lớn hơn, flash lưu dữ liệu khi mất điện. Cache miss có thể khiến CPU chờ; các con số độ trễ phụ thuộc SoC. Một phép gán C có thể chỉ cập nhật register, cache hoặc dẫn tới access memory tùy compiler và hệ thống. CPU cache và Linux page cache là hai cơ chế khác nhau: page cache lưu dữ liệu file trong RAM, CPU cache lưu cache line phục vụ truy cập CPU.

MMU dịch địa chỉ ảo của tiến trình sang địa chỉ vật lý và kiểm tra quyền như read/write/execute. Nhờ thế mỗi ứng dụng có không gian địa chỉ riêng, kernel có thể quản lý mapping linh hoạt, chia sẻ thư viện và cô lập lỗi. MMU không biến mọi địa chỉ C thành vùng hợp lệ.

### Dịch địa chỉ bằng ví dụ trang 4 KiB

Giả sử thiết kế minh họa dùng trang 4096 byte (0x1000). VA 0x12345678 có page offset 0x678 và virtual page number 0x12345. Nếu page table ánh xạ page 0x12345 tới frame vật lý 0x9abcd, PA là 0x9abcd678. Offset trong trang giữ nguyên. Đây là ví dụ số giả định, không phải địa chỉ bạn được phép truy cập.

Linux có cấu trúc page table nhiều cấp, số cấp và page size tùy kiến trúc/cấu hình. TLB cache bản dịch. Khi thiếu TLB entry, hardware hoặc software tìm mapping phù hợp. Page fault có thể là một cơ chế bình thường của lazy allocation hoặc demand paging; kernel xem VMA, quyền và trạng thái trang để quyết định xử lý hay báo signal. Không đồng nhất TLB miss với page fault, hoặc page fault với crash.

Hãy vẽ hai tiến trình A và B cùng in p=0x12345678. Chúng có thể dùng frame khác nhau do page tables khác. File mapping shared có thể cố ý tham chiếu cùng dữ liệu. Quyền truy cập tùy mapping.

## Không gian địa chỉ và bố trí ELF lúc chạy

Khi kernel xử lý exec, binary ELF xác định program headers để tạo mapping; dynamic loader xử lý thư viện và relocation nếu cần. Các đoạn thường thấy gồm code RX, constant data R, data/BSS RW, stack, heap hoặc anonymous mapping và shared libraries. NX hỗ trợ ngăn instruction chạy trên vùng không có quyền execute. ASLR có thể thay vị trí mapping qua mỗi lần chạy.

Section dùng ở compiler/linker; segment dùng khi load; VMA mô tả vùng địa chỉ ảo được kernel quản lý. Không phải mỗi section tạo một mapping riêng. Biến local tối ưu có thể không nằm stack; malloc không đảm bảo nằm trong vùng /proc/pid/maps có nhãn [heap]. T04 lab bên dưới cho phép đối chiếu ELF và VMA.

## Bus, peripheral và memory-mapped I/O

CPU cần giao tiếp với ngoại vi thông qua interconnect, chẳng hạn bus nội bộ SoC và cầu tới controller. Memory-mapped I/O (MMIO) đặt thanh ghi thiết bị vào các vùng địa chỉ dành cho thiết bị. Đọc/ghi có thể tạo tác dụng phụ: đọc FIFO lấy một phần tử, ghi control khởi động hoạt động, ghi status xử lý cờ. RAM thông thường không có hợp đồng này.

Tài liệu TRM thường cung cấp register base, byte offset, access width, field bit, reset value và quyền RO/RW/WO. Ví dụ giả định có base P, DATA offset 0x10, bit 3 chọn một chức năng; địa chỉ register là P+0x10, mask là 1<<3. Base, offset và bit là ba đại lượng riêng. Chỉ dùng số thật sau khi xác định chính xác revision và quyền sở hữu thiết bị.

### Quy tắc truy cập thanh ghi

- RW: đọc/ghi theo mô tả; read-modify-write có thể cần lock nếu nhiều context dùng cùng register.
- RO: chỉ đọc, một số field vẫn có side effect.
- WO: chỉ ghi lệnh, đọc có thể vô nghĩa.
- W1C: ghi 1 để xóa đúng cờ được chỉ định, ghi 0 giữ nguyên theo hợp đồng. Nếu status có hai bit đang 1 và muốn xóa một, ghi lại toàn bộ status có thể xóa cả hai.
- SET/CLEAR register: thường nhận mask đặt/xóa bit mà không phải đọc toàn bộ giá trị.

Không thử /dev/mem hoặc ghi trực tiếp vào địa chỉ đoán. Trong Linux driver cần yêu cầu tài nguyên, map vùng I/O và dùng accessor chính thức như readl/writel theo thiết bị. Token __iomem không phải pointer RAM dùng với memcpy tùy ý. Memory type và ordering có thể khác cacheable RAM.

## DMA, ordering và quyền sở hữu buffer

DMA controller/thiết bị có thể trao đổi dữ liệu với bộ nhớ mà CPU không copy từng byte. CPU chuẩn bị descriptor, driver map buffer với DMA API và chuyển ownership, thiết bị làm việc, rồi báo hoàn thành theo cơ chế của nó. Địa chỉ DMA có thể khác cả VA và PA CPU vì IOMMU và địa chỉ bus.

Cache coherency nói về khả năng các agent nhìn thấy dữ liệu nhất quán. Ordering nói về thứ tự quan sát access. Với streaming DMA, driver phải tuân theo map/unmap hoặc sync API theo hướng truyền và ownership; với coherent allocation, vẫn có thể cần barrier để công bố descriptor trước cờ valid. Một volatile pointer không sinh đủ những điều kiện này. Bài T02 về lifetime và T03 về queue rất quan trọng: không tái sử dụng buffer khi thiết bị vẫn đang sở hữu.

## Từ bit đến điện áp

Digital output controller điều khiển pad thông qua pinmux và pin configuration. GPIO mode chọn chức năng GPIO, direction chọn input/output, pull-up/down quy định xu hướng lúc nguồn lái yếu, drive strength có tác động khả năng lái. Logic 0/1 không phải lúc nào cũng bằng đúng 0 V hoặc một điện áp cố định; datasheet cung cấp ngưỡng VIH/VIL, mức VOH/VOL và giới hạn dòng.

Output push-pull có thể lái cả hai mức. Open-drain thường chỉ kéo thấp, mức cao cần pull-up phù hợp, chẳng hạn bus I2C. Input floating có thể cho giá trị không ổn định. Active-low diễn tả ý nghĩa kích hoạt ở mức thấp. Một LED nối về VCC qua điện trở có thể bật khi GPIO kéo thấp; nối kiểu khác có thể active-high. Khi đo, cần biết GND tham chiếu, miền điện áp, pinmux, hướng, cực tính và mức cho phép. Không dùng tùy tiện chân 5 V với logic 1.8 V/3.3 V hoặc nối mạch chưa xác minh.

Bài này chưa cần board. Hãy vẽ sơ đồ logic CPU → bus → controller → pad → mạch. Các ví dụ tiếp theo so sánh bằng chứng từ ELF, RAM register model và sơ đồ điện. T17 trở đi mới thực hành API GPIO trên môi trường phù hợp.

## Đèn không sáng dù test đã xanh

Giả sử phần mềm đặt bit 15, đọc biến trạng thái thấy `0x00008000`, nhưng đèn trên bo vẫn tối. Bạn sẽ xem lại phép dịch bit hay xin sơ đồ mạch? Trước tiên, hỏi **con số ấy đến từ đâu**. Một biến trong RAM, một thanh ghi giữ lệnh xuất và một mẫu đo điện áp ở pad trả lời ba câu hỏi khác nhau.

Vẽ hai hệ thống. Với MCU đơn giản, CPU, SRAM, flash và ngoại vi có thể cùng nằm trên một chip, firmware dùng bản đồ địa chỉ nhà sản xuất công bố. Với MPU chạy Linux có MMU, vẽ thêm DRAM, đường liên kết tới ngoại vi, kernel và hai tiến trình. Đây là hai cấu hình điển hình. Tên MCU hay MPU tự nó không xác định mọi tính năng. MPU ở ví dụ này là microprocessor unit, có tài liệu khác dùng cùng chữ cho memory protection unit.

## Theo một lần CPU đọc bộ nhớ

Trong chương trình Linux của bài, con trỏ hợp lệ trỏ tới một đối tượng tại **địa chỉ ảo** trong tiến trình. Khi CPU thực hiện tải dữ liệu, MMU tra bản dịch cùng quyền truy cập. TLB lưu các bản dịch đã dùng. Nếu không tìm thấy trong TLB, hệ thống có thể lấy bản dịch từ bảng trang mà không cần báo lỗi cho ứng dụng.

Nếu trang chưa hiện diện, kernel có thể xử lý page fault, chẳng hạn cấp trang cho vùng hợp lệ rồi tiếp tục lệnh. Nếu vùng không hợp lệ hoặc truy cập trái quyền, tiến trình có thể nhận SIGSEGV. Hai tiến trình có thể dùng cùng con số địa chỉ ảo cho hai trang vật lý khác nhau. Hai vùng ảo cũng có thể chia sẻ dữ liệu.

Trên SoC, cần hỏi cả **ai phát giao dịch**. Địa chỉ thiết bị dùng khi DMA có thể được IOMMU dịch, hoặc đi qua cửa sổ bus. Không suy ra địa chỉ DMA từ giá trị in bằng `%p`. Trong driver, dùng DMA API với đúng thiết bị và kiểm tra kết quả mapping.

## Ba cách nhìn cùng một biến

Trong `maps.c`, dự đoán nơi ở của biến có giá trị đầu, biến tĩnh khởi tạo ngầm bằng 0, chuỗi hằng, biến tự động lấy địa chỉ và buffer được cấp phát.

```bash
cc -std=c11 -Wall -Wextra -g -fPIE -pie maps.c -o maps
readelf -SW maps
readelf -lW maps
./maps
./maps
```

**Section** giúp tổ chức dữ liệu khi biên dịch và liên kết. Thường gặp `.data`, `.bss`, `.rodata`. Section kiểu NOBITS như .bss có thể cần chỗ lúc chạy dù phần dữ liệu tương ứng không chiếm từng ấy byte trong file.

**Program header** mô tả các segment. Với PT_LOAD, so FileSiz và MemSiz. Phần tăng thêm được khởi tạo bằng 0. Một segment có thể chứa nhiều section. Loader còn phải tôn trọng căn trang và quyền bảo vệ.

**Mapping** trong `/proc/self/maps` là khoảng địa chỉ ảo hiện tại. Lab dự kiến in năm dòng bắt đầu bằng init, zero, ro, local, alloc. Dùng `lo ≤ địa chỉ < hi` để kiểm tra. Ký tự p trong rw-p biểu thị private, không có nghĩa physical. PIE cùng ASLR có thể làm địa chỉ đổi giữa các lần chạy. Không buộc malloc phải hiện dưới nhãn [heap]. Đọc maps trong chính chương trình giúp tránh nhìn nhầm bản đồ của lệnh cat.

## Địa chỉ thanh ghi và số thứ tự bit

Mô hình RAM của `bank.c` quy ước SET ở byte offset 0x10, CLEAR ở 0x14, mỗi lệnh nhận một mask 32 bit. Offset là khoảng cách đến thanh ghi. Bit chọn chức năng bên trong giá trị ghi. Với mảng uint32_t trên Linux dùng byte 8 bit, offset 0x10 ứng với chỉ số 4.

```c
if (!state || bit >= 32 || (off != SET && off != CLEAR))
    return -1;
uint32_t mask = UINT32_C(1) << bit;
if (off == SET) *state |= mask;
else *state &= ~mask;
```

Ở đây state là biến thường của mô hình một luồng. Dịch 1 không dấu sau khi kiểm tra biên giúp tạo cả bit 31 trên host có int 32 bit. Thử thay bit 15 bằng 14 trong bản sao rồi dự đoán test đầu tiên thất bại. Đổi thứ tự byte khi truyền không làm thay đổi ý nghĩa bit 0 của giá trị số.

## Vì sao driver cần API riêng?

Thanh ghi SET có thể quy định ghi 1 để đặt bit, ghi 0 để giữ nguyên, và không hỗ trợ đọc. Khi ấy driver ghi đúng mask theo tài liệu thiết bị. Không bê phép đọc, OR, ghi của biến state sang địa chỉ lệnh. Với thanh ghi trạng thái kiểu write-one-to-clear, ghi lại các bit 1 vừa đọc còn có thể xóa nhiều sự kiện ngoài ý muốn.

Ở Linux 6.12, mở arch/arm/mm/ioremap.c và tìm các nhánh kiểm tra loại vùng nhớ và thiết lập ánh xạ. Đọc thêm tài liệu device I/O. Driver có quyền quản lý tài nguyên nhận token `__iomem` qua API phù hợp, rồi chọn accessor như `readl` hoặc `writel` theo bề rộng, thứ tự byte và yêu cầu của thiết bị. Một số bus có posted write. Chỉ dùng phép đọc xác nhận ở thanh ghi được tài liệu cho phép. `volatile` không cấp mapping, khóa, hay bảo đảm thiết bị đã hoàn tất giao dịch.

## Điều tra đường từ controller ra LED

Trên giấy, vẽ đường nguồn qua điện trở và LED về pad giả định có thể kéo xuống thấp. Nếu có dòng theo chiều thuận khi kéo thấp, đèn là active-low. Trạng thái logic bật khi đó ứng với mức vật lý thấp. Kiểm tra lớp API đã áp dụng đảo mức chưa trước khi thêm phép đảo vào ứng dụng.

Phân tách hai giả thuyết. Nếu bảng bit sai ở bit 31 nhưng đúng ở bit 0, xem kiểu toán hạng và giới hạn dịch. Nếu mô hình đúng, chưa có căn cứ kết luận về pad. Lần theo tên net, pinmux, hướng, nguồn bank, GND, cực tính và giới hạn dòng trong schematic, TRM và datasheet đúng revision. Header có thể chứa chân nguồn và tín hiệu ở nhiều miền điện áp. Tuần này chỉ kiểm tra trên giấy và RAM.

## Chốt tháng đầu

Nộp sơ đồ có phân biệt VA, địa chỉ vật lý và địa chỉ DMA, ba phép thử mask và bảng điện ghi rõ dữ kiện còn thiếu. Thử tự vẽ lại từ đầu sau một ngày. Khi sang T05, bạn sẽ dùng địa chỉ, symbol và vòng đời của từng đối tượng để tìm lý do một chương trình trả sai dù không crash.
