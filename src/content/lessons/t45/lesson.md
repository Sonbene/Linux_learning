## 1. Bài toán kỹ thuật và đích đến

Một driver đúng trên source vẫn có thể không probe trên board do nguồn, pinmux, clock, DT sai hay image không đúng. Bring-up là quá trình biến từng lớp từ chưa biết thành có bằng chứng. Bài này không giả định bạn có một board cụ thể. Sử dụng capture tổng hợp địa chỉ TMP102 0x48 và ba boot fixture để tập phân tích; địa chỉ thực, supply, level, pad mux, peripheral controller phải xác nhận bằng schematic, board revision, datasheet, TRM và DT tương ứng. Không kết nối pin hoặc thử lệnh ghi register khi chưa đọc đúng tài liệu. Mục tiêu chuyên nghiệp là khoanh vùng lỗi mà không phá known-good, không tự coi QEMU là đo điện.

Đầu ra của tuần: Bộ evidence 5 lớp, 3 boot liên tiếp và sample thật nếu xếp HW. Thiếu board phải nêu rõ giới hạn. Mục tiêu: Đưa từng lớp lên board hoặc thực hiện diễn tập tương đương trên VM. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: Phép đo nào tách mất nguồn khỏi địa chỉ sai? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Fixture dùng dữ liệu tự tạo; chỉ các thao tác và số đo host thực sự thực hiện mới là kết quả host, không phải log hay driver của board.

### Hợp đồng đầu ra

- Board revision, power/serial setup and recovery image
- Bootloader, kernel, DTB, module and rootfs verification
- Pinmux, GPIO/I2C/SPI/UART enablement and driver binding
- Incremental bring-up with checkpoints and logs
- Target smoke test, QEMU fallback and hardware limitations
- Deployment checklist, rollback and evidence trace

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ Board identity và nguồn tới Rollback và evidence package, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
Board identity và nguồn | Cần biết đang thử chính xác board nào trước khi debug phần mềm.
Boot chain và artifact identity | Console có chữ không chứng minh kernel rootfs và DTB đúng bản thử.
Device Tree live và pin ownership | DT mô tả topology; enabled không nghĩa driver đã bind hay pin mux đúng.
I2C điện học và framing | I2C truyền bằng SDA/SCL, open-drain và pull-up; ACK không phải byte dữ liệu.
Adapter, client, driver và hwmon | Linux tách controller I2C, device client và driver chức năng.
UART/SPI/GPIO và kiểm theo lớp | Từng bus có contract khác nhau, không lấy dấu hiệu của I2C áp sang mọi giao tiếp.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| Board identity và nguồn | Cần biết đang thử chính xác board nào trước khi debug phần mềm. | Ghi ảnh/ID revision, sơ đồ đúng revision, nguồn/voltage requirement và console config đã xác nhận; giữ baseline khi chưa sửa. |
| Boot chain và artifact identity | Console có chữ không chứng minh kernel rootfs và DTB đúng bản thử. | Hash artifacts từ build, capture serial có run ID, uname, /proc/cmdline và /proc/sys/kernel/random/boot_id trên guest; manifest rootfs/app riêng. |
| Device Tree live và pin ownership | DT mô tả topology; enabled không nghĩa driver đã bind hay pin mux đúng. | So live compatible/reg/status, driver symlink, adapter/name, dmesg probe, pinctrl debug nếu được phép; không thay owner. |
| I2C điện học và framing | I2C truyền bằng SDA/SCL, open-drain và pull-up; ACK không phải byte dữ liệu. | Đối chiếu datasheet address strap, sample SDA tại SCL high, decode first byte/ACK, giữ timebase và capture ID; xác nhận layer physical thật riêng. |
| Adapter, client, driver và hwmon | Linux tách controller I2C, device client và driver chức năng. | So hwmon name + realpath device + driver symlink + adapter name, timestamp sample và datasheet; ghi error nếu file không tồn tại. |
| UART/SPI/GPIO và kiểm theo lớp | Từng bus có contract khác nhau, không lấy dấu hiệu của I2C áp sang mọi giao tiếp. | Lập bảng config/clock/frame/owner và một phép đo phân biệt; không drive output tự phát. |
| Incremental checkpoints và QEMU | Kiểm từng lớp bằng một change, VM dùng cho software không thay phần cứng. | Gắn tier, boot ID, build hash, UTC và monotonic timestamp; thu cùng run, chỉ nâng tier khi đã test thật. |
| Rollback và evidence package | Giữ đường về image đã biết tốt trước khi thay cấu hình. | So diff artifact và configuration, chạy smoke A/B/A, cô lập một thay đổi và ghi unresolved risks. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. Board identity và nguồn

### Hiểu từ trực quan

Cần biết đang thử chính xác board nào trước khi debug phần mềm.

Revision quyết định pin routing, regulator, strap, oscillator và peripheral population; SoC TRM không thay schematic board. Khi tắt nguồn, kiểm tên connector, GND, polarity, level và direction. USB serial adapter phải đúng electrical standard: UART TTL logic không phải RS-232 điện áp hai cực; level mismatch có thể gây hỏng, không nối VCC tùy ý. I2C pull-up vào rail tương thích, không mặc định 3.3 V hay 5 V. Datasheet và schematic xác định max ratings; kiểm nguồn và cable theo procedure an toàn của nhà sản xuất.

### Ví dụ và cơ chế thực thi

Board revA pin có thể khác revB dù silkscreen gần giống. Lập checklist board/revision, supply, console adapter, baud/parity/stop bits, source image hash; nếu thiếu sơ đồ chỉ làm offline. Không đoán pin từ board khác.

### Ngộ nhận cần bác bỏ

Nhìn thấy tên model giống nhau là có thể dùng mọi sơ đồ online.

### Dấu vết cần kiểm

Ghi ảnh/ID revision, sơ đồ đúng revision, nguồn/voltage requirement và console config đã xác nhận; giữ baseline khi chưa sửa.

## 4. Boot chain và artifact identity

### Hiểu từ trực quan

Console có chữ không chứng minh kernel rootfs và DTB đúng bản thử.

ROM/xPL khởi tạo theo SoC, U-Boot proper chọn image, kernel decompress/init, DT handoff, rootfs mount, PID1 start. Mỗi lớp có identity riêng: bootloader version, kernel uname/build ID/config, DTB chosen/compatible, rootfs release manifest và app commit. Live DT có fixup hoặc overlay, không bằng byte-for-byte artifact DTB; log chỉ thuộc boot ID/run đã thu. Boot failure trước console có thể do power, clock, init hoặc console config.

### Ví dụ và cơ chế thực thi

Thu toàn bộ serial log từ boot known-good, không thay nhiều biến. Khi image mới không đến login, so last shared marker, bootargs root=, console=, rootfs partition mapping, kernel version. Không chọn kernel sai ABI với modules khác.

### Ngộ nhận cần bác bỏ

Uname -r đúng là chứng minh toàn bộ image chính xác.

### Dấu vết cần kiểm

Hash artifacts từ build, capture serial có run ID, uname, /proc/cmdline và /proc/sys/kernel/random/boot_id trên guest; manifest rootfs/app riêng.

## 5. Device Tree live và pin ownership

### Hiểu từ trực quan

DT mô tả topology; enabled không nghĩa driver đã bind hay pin mux đúng.

Kernel unflatten FDT thành device tree; bus tạo device theo binding, compatible match driver, probe gọi resource acquisition; status absent hoặc okay thường available, disabled bị bỏ. Pinctrl provider và named state quyết định function và pad config, GPIO line có owner; resource bị claim hoặc regulator deferred có thể làm probe fail/defer. Alias có thể ảnh hưởng numbering nhưng adapter number runtime không được giả định từ tên controller. /sys/firmware/devicetree/base chứa property binary, đọc string bằng tr -d '\0', cells cần big-endian decode.

### Ví dụ và cơ chế thực thi

DTS có sensor@48 nhưng live tree thiếu vì bootloader nạp DTB cũ. Hoặc status okay nhưng missing compatible/clock/regulator làm driver không bind. Nếu pinmux I2C không đúng, software có thể thấy adapter mà bus không hoạt động. Không dùng GPIO export hoặc i2cset khi driver sở hữu.

### Ngộ nhận cần bác bỏ

DT status okay đồng nghĩa có giao dịch bus thành công.

### Dấu vết cần kiểm

So live compatible/reg/status, driver symlink, adapter/name, dmesg probe, pinctrl debug nếu được phép; không thay owner.

## 6. I2C điện học và framing

### Hiểu từ trực quan

I2C truyền bằng SDA/SCL, open-drain và pull-up; ACK không phải byte dữ liệu.

Idle cả hai high khi kéo lên; START là SDA high→low trong khi SCL high, STOP ngược lại. Trong transfer thông thường SDA ổn định khi SCL high, MSB trước, mỗi byte 8 bit + bit thứ chín ACK (receiver kéo SDA low) hoặc NACK (high). 7-bit address được shift 1 và ghép R/W; một giao dịch register read thường write register pointer rồi repeated START và read data; host NACK byte cuối trước STOP tùy protocol. Clock stretch và arbitration cần controller/target support. Fixture chỉ có 9 sampled bits, không đo rise-time hoặc START/STOP.

### Ví dụ và cơ chế thực thi

Address 0x48 write=0x90, read=0x91; 0x49 write=0x92. Capture 1 0 0 1 0 0 0 0 0 nghĩa 0x48/write/ACK. Capture 0x92 và bit9 high là NACK ở address phase; không chứng minh thiết bị vắng hay sai power, có thể wrong address/bus/reset/level.

### Ngộ nhận cần bác bỏ

0x90 là địa chỉ 7-bit cần cấu hình DT.

### Dấu vết cần kiểm

Đối chiếu datasheet address strap, sample SDA tại SCL high, decode first byte/ACK, giữ timebase và capture ID; xác nhận layer physical thật riêng.

## 7. Adapter, client, driver và hwmon

### Hiểu từ trực quan

Linux tách controller I2C, device client và driver chức năng.

Controller driver register adapter; child nodes có reg address và compatible tạo i2c_client. Driver bind matching ID/OF table; probe xác minh giao tiếp, register hwmon class device. tmp102.c dùng regmap/I2C và conversion signed temperature; hwmon sysfs temp*_input theo milli-degree Celsius (driver ABI cụ thể). /sys/class/hwmon/hwmonN numbering có thể đổi qua reboot, tìm name và symlink device. Dữ liệu đọc có thể cache hoặc update interval; read success không đồng nghĩa fresh mỗi lần.

### Ví dụ và cơ chế thực thi

Trong guest đã có sensor hợp lệ, liệt kê /sys/class/hwmon/*/name, sau đó đọc temp1_input của đúng device nếu file tồn tại. 22000 nghĩa 22 °C theo hwmon ABI. 0x48 NACK là transaction-layer symptom, đo wrong adapter trước khi gán lỗi driver. Không probe bằng scan khi không biết targets.

### Ngộ nhận cần bác bỏ

Có hwmon0 là có TMP102 đúng bus.

### Dấu vết cần kiểm

So hwmon name + realpath device + driver symlink + adapter name, timestamp sample và datasheet; ghi error nếu file không tồn tại.

## 8. UART/SPI/GPIO và kiểm theo lớp

### Hiểu từ trực quan

Từng bus có contract khác nhau, không lấy dấu hiệu của I2C áp sang mọi giao tiếp.

UART async cần baud, parity, data/stop bits và voltage levels, không có clock line. SPI cần CPOL/CPHA, CS polarity/select, bit order và timing; không có standard ACK như I2C. GPIO direction/active-low logical vs physical, pin multiplexing và owner phải kiểm. Controller clock/reset, regulator và DMA/IRQ có thể tạo lỗi giống protocol. Logic analyzer digital chỉ thể hiện threshold/time; oscilloscope dùng kiểm analog swing/rise/noise bởi người được đào tạo.

### Ví dụ và cơ chế thực thi

UART gibberish có thể mismatched baud/clock; SPI read all FF có thể idle MISO hoặc sai CS, không đủ kết luận device mất nguồn. GPIO LED không sáng có thể active-low hoặc path provider; không thử toggle khi pin chức năng khác. Tách expected protocol theo từng transaction.

### Ngộ nhận cần bác bỏ

Các bus đều có ACK và scan được như I2C.

### Dấu vết cần kiểm

Lập bảng config/clock/frame/owner và một phép đo phân biệt; không drive output tự phát.

## 9. Incremental checkpoints và QEMU

### Hiểu từ trực quan

Kiểm từng lớp bằng một change, VM dùng cho software không thay phần cứng.

Baseline: power/console → image boot → live DT → driver binding → sensor sample. Một checkpoint thất bại dừng thao tác tầng cao, thu evidence và rollback. QEMU emulates board/device tùy machine; guest có kernel/rootfs và virtual hardware nhưng không xác nhận pin, rail, signal timing của board vật lý. Synthetic fixture còn thấp hơn QEMU. Không trộn boot logs từ nhiều run làm bộ evidence giả.

### Ví dụ và cơ chế thực thi

Ba synthetic boot IDs model có đủ năm trường, nhưng tier SIM không thể qualify HW. Thử sửa image identity hoặc bỏ sample, validator fail. Khi có QEMU đúng machine, thay tier thành guest chỉ với actual guest logs, không gọi HW.

### Ngộ nhận cần bác bỏ

QEMU boot ba lần chứng minh thiết bị board hoạt động ba lần.

### Dấu vết cần kiểm

Gắn tier, boot ID, build hash, UTC và monotonic timestamp; thu cùng run, chỉ nâng tier khi đã test thật.

## 10. Rollback và evidence package

### Hiểu từ trực quan

Giữ đường về image đã biết tốt trước khi thay cấu hình.

Handoff cần known-good kernel/DTB/rootfs, exact image identity và phương thức recovery chính thức cho board. Không overwrite bootloader hoặc storage tùy tiện; thử trên VM snapshot hoặc device lab được phép và backup. Nếu failure sau change, so known-good trên cùng board/config, giữ log trước rollback, tránh reboot làm mất volatile evidence. Evidence 5 lớp gồm identity/power, console, live DT, bind, sample. Three boots là ba lần thực, không phải ba lần cat một log.

### Ví dụ và cơ chế thực thi

Test A known-good, B candidate với một DT overlay thay đổi, rollback A trong lab theo procedure nhà sản xuất. Ghi time tới readiness, lỗi và evidence; nếu không có board, giữ SIM demo và checklist pending, không cung cấp claim deploy.

### Ngộ nhận cần bác bỏ

Quay lại image cũ thành công chứng minh lỗi nằm chính xác ở driver.

### Dấu vết cần kiểm

So diff artifact và configuration, chạy smoke A/B/A, cô lập một thay đổi và ghi unresolved risks.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Address byte :: byte = 2 addr + R/W :: 0x48 * 2 = 0x90; đọc = 0x91.
Decode :: addr = floor(byte / 2) :: 0x92 >> 1 = 0x49.
```



```formula
ACK :: ACK iff SDA_bit9 = 0 :: High ở bit 9 = NACK; context address/data khác nhau.
Clock interval :: T = frac(1;f) :: Ví dụ nominal 100kHz -> 10us; fixture không có timebase.
Temperature :: C = frac(temp_milli;1000) :: 22000 -> 22°C; hwmon ABI.
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| Board revision chưa rõ | Dừng wiring và xác nhận tài liệu | Nối theo sơ đồ board tương tự. |
| Boot log mới nhưng DT cũ | Chưa pass identity | Uname khớp là đủ. |
| Node enabled, không bind | Investigate match/resources/defer | Viết register thử cho nhanh. |
| Byte 0x92, ACK high | NACK cho address 0x49 write | NACK chứng minh chip hỏng. |
| hwmon numbering đổi | Resolve name và device | Cố định hwmon0 xuyên boot. |
| SPI read FF | Chưa đủ root cause | I2C scan tìm SPI device. |
| Ba log cùng boot ID | Không đủ ba boot | Ba bản copy log thay ba boot. |
| Fixture đủ trường nhưng gắn HW | Không qualify HW | Rename SIM thành HW là đạt. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: Board revision chưa rõ

### Prediction

Giả sử chỉ có điều kiện này: Board revision chưa rõ. Kết quả dự kiến: Dừng wiring và xác nhận tài liệu. Để giải thích phải truy lại khái niệm Board identity và nguồn, không chỉ nhớ đáp án. Điện áp và pin route không suy từ tên SoC.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Nối theo sơ đồ board tương tự.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Xác nhận schematic, revision và adapter level trước khi bật nguồn.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Xác nhận schematic, revision và adapter level trước khi bật nguồn.

## 14. Tình huống 2: Boot log mới nhưng DT cũ

### Prediction

Giả sử chỉ có điều kiện này: Boot log mới nhưng DT cũ. Kết quả dự kiến: Chưa pass identity. Để giải thích phải truy lại khái niệm Boot chain và artifact identity, không chỉ nhớ đáp án. Bootloader có thể load DTB khác kernel artifact; live chosen khác file dự kiến.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Uname khớp là đủ.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So manifest, serial, live compatible và node.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So manifest, serial, live compatible và node.

## 15. Tình huống 3: Node enabled, không bind

### Prediction

Giả sử chỉ có điều kiện này: Node enabled, không bind. Kết quả dự kiến: Investigate match/resources/defer. Để giải thích phải truy lại khái niệm Device Tree live và pin ownership, không chỉ nhớ đáp án. Probe có thể fail dù device đã tạo.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Viết register thử cho nhanh.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Driver symlink, probe log và pin ownership trước.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Driver symlink, probe log và pin ownership trước.

## 16. Tình huống 4: Byte 0x92, ACK high

### Prediction

Giả sử chỉ có điều kiện này: Byte 0x92, ACK high. Kết quả dự kiến: NACK cho address 0x49 write. Để giải thích phải truy lại khái niệm I2C điện học và framing, không chỉ nhớ đáp án. Address byte = (addr << 1) + R/W; bit thứ chín high.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: NACK chứng minh chip hỏng.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Decode bit fixture, đối chiếu strap/controller; board measurement riêng.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Decode bit fixture, đối chiếu strap/controller; board measurement riêng.

## 17. Tình huống 5: hwmon numbering đổi

### Prediction

Giả sử chỉ có điều kiện này: hwmon numbering đổi. Kết quả dự kiến: Resolve name và device. Để giải thích phải truy lại khái niệm Adapter, client, driver và hwmon, không chỉ nhớ đáp án. Enumeration runtime không ổn định, link tới client mới là identity.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Cố định hwmon0 xuyên boot.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So name và realpath, đọc sample chỉ khi đúng driver.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So name và realpath, đọc sample chỉ khi đúng driver.

## 18. Tình huống 6: SPI read FF

### Prediction

Giả sử chỉ có điều kiện này: SPI read FF. Kết quả dự kiến: Chưa đủ root cause. Để giải thích phải truy lại khái niệm UART/SPI/GPIO và kiểm theo lớp, không chỉ nhớ đáp án. Không có ACK standard, idle/pin/CS/mode có thể cùng symptom.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: I2C scan tìm SPI device.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So protocol expected, physical evidence khi có quyền.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So protocol expected, physical evidence khi có quyền.

## 19. Tình huống 7: Ba log cùng boot ID

### Prediction

Giả sử chỉ có điều kiện này: Ba log cùng boot ID. Kết quả dự kiến: Không đủ ba boot. Để giải thích phải truy lại khái niệm Incremental checkpoints và QEMU, không chỉ nhớ đáp án. Run identity phải độc lập; validator reject duplicate.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Ba bản copy log thay ba boot.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Check unique boot ID và timestamp.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Check unique boot ID và timestamp.

## 20. Tình huống 8: Fixture đủ trường nhưng gắn HW

### Prediction

Giả sử chỉ có điều kiện này: Fixture đủ trường nhưng gắn HW. Kết quả dự kiến: Không qualify HW. Để giải thích phải truy lại khái niệm Rollback và evidence package, không chỉ nhớ đáp án. Shape validation không đo nguồn hay tín hiệu.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Rename SIM thành HW là đạt.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Validator reject, yêu cầu actual physical capture, log và người review.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Validator reject, yêu cầu actual physical capture, log và người review.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
/* Digital capture fixture: one address byte, then ACK/NACK. */
struct address { unsigned addr; bool read, ack; };
static bool decode(const unsigned bits[9], struct address *out)
{
    unsigned byte = 0;
    for (unsigned i = 0; i < 9; i++) if (bits[i] > 1) return false;
    for (unsigned i = 0; i < 8; i++) byte = (byte << 1) | bits[i];
    *out = (struct address){ byte >> 1, (byte & 1) != 0, bits[8] == 0 };
    return true;
}
int main(void)
{
    unsigned write_ok[9] = {1,0,0,1,0,0,0,0,0};
    unsigned read_ok[9]  = {1,0,0,1,0,0,0,1,0};
    unsigned wrong[9]    = {1,0,0,1,0,0,1,0,1};
    struct address a;
    assert(decode(write_ok, &a) && a.addr == 0x48 && !a.read && a.ack);
    assert(decode(read_ok, &a) && a.addr == 0x48 && a.read && a.ack);
    assert(decode(wrong, &a) && a.addr == 0x49 && !a.read && !a.ack);
    wrong[8] = 2; assert(!decode(wrong, &a));
    puts("PASS: 0x90 write, 0x91 read, 0x92 NACK fixture; invalid level rejected");
}
```

### evidence.py


```python
"""Validate run identity and evidence *shape*, never certify a board."""
from copy import deepcopy

def issues(runs, tier):
    failures = []
    if tier not in ("SIM", "HW") or len(runs) != 3:
        return ["required tier and three runs"]
    ids = set()
    for r in runs:
        if r["boot"] in ids:
            failures.append("duplicate boot")
        ids.add(r["boot"])
        if r["tier"] != tier or r["board"] != "fixture-revA" or r["image"] != "fixture-v1":
            failures.append("identity mismatch")
        if not all(r.get(k) for k in ("power", "console", "live_dt", "binding", "sample")):
            failures.append("missing layer")
        if tier == "HW" and not r.get("actual_capture"):
            failures.append("no physical capture")
    return failures

def main():
    runs = [dict(boot=f"synthetic-{i}", tier="SIM", board="fixture-revA",
                 image="fixture-v1", power="model only", console="fixture",
                 live_dt="fixture", binding="fixture", sample="synthetic") for i in range(3)]
    assert not issues(runs, "SIM")
    assert issues(runs, "HW")
    wrong = deepcopy(runs)
    wrong[1]["image"] = "other"
    assert "identity mismatch" in issues(wrong, "SIM")
    wrong = deepcopy(runs)
    wrong[2]["boot"] = wrong[0]["boot"]
    assert "duplicate boot" in issues(wrong, "SIM")
    del wrong[0]["sample"]
    assert "missing layer" in issues(wrong, "SIM")
    print("PASS: three synthetic runs; missing layer, identity and duplicate rejected; HW not qualified")

if __name__ == "__main__":
    main()
```

### Makefile


```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 evidence.py
clean:
	rm -f model
```





```bash
cd labs/t45
make check
```

Kết quả theo oracle: PASS: 0x90 write, 0x91 read, 0x92 NACK fixture; invalid level rejected; PASS: three synthetic runs; missing layer, identity and duplicate rejected; HW not qualified. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

decode() validate mọi bit 0/1, shift 8 bit MSB trước, bit 0 là read, bit 9 low ACK. C fixture không có điện áp hay clock; không decode transaction nhiều byte. evidence.py kiểm ba run và boot IDs duy nhất, board/image identity, năm layer fields, tier và actual_capture nếu HW. Nó chỉ validate shape và không đọc log; không thể chứng thực board bằng một string. Test missing sample, image mismatch, duplicate. Trong thực tế identity fields phải được thu và liên kết hash file theo T42; reviewer phải kiểm source evidence. fixture-v1 và fixture-revA không phải board thật.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Đổi byte >> 1 thành byte, test address fail; đảo ack polarity fail. Bỏ duplicate boot check trong evidence.py, test duplicate phải fail; dừng nếu oracle không bắt.



```flow
Adapter, client, driver và hwmon | So hwmon name + realpath device + driver symlink + adapter name, timestamp sample và datasheet; ghi error nếu file không tồn tại.
UART/SPI/GPIO và kiểm theo lớp | Lập bảng config/clock/frame/owner và một phép đo phân biệt; không drive output tự phát.
Incremental checkpoints và QEMU | Gắn tier, boot ID, build hash, UTC và monotonic timestamp; thu cùng run, chỉ nâng tier khi đã test thật.
Rollback và evidence package | So diff artifact và configuration, chạy smoke A/B/A, cô lập một thay đổi và ghi unresolved risks.
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| Board revision chưa rõ | Dừng wiring và xác nhận tài liệu | Xác nhận schematic, revision và adapter level trước khi bật nguồn. |
| Boot log mới nhưng DT cũ | Chưa pass identity | So manifest, serial, live compatible và node. |
| Node enabled, không bind | Investigate match/resources/defer | Driver symlink, probe log và pin ownership trước. |
| Byte 0x92, ACK high | NACK cho address 0x49 write | Decode bit fixture, đối chiếu strap/controller; board measurement riêng. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Lab 2: đọc Linux I2C protocol, fault codes, source drivers/hwmon/tmp102.c v6.12, binding và datasheet vendor nếu có board. Tự vẽ START, address write, ACK, pointer, repeated START, address read, ACK, data, NACK, STOP; tính 0x48. Custody: không chạy i2cdetect/i2cset hay thay pinmux trên hệ thống chưa xác định. Lab 3: trên guest/board lab được phép và đã có known-good, dùng uname -r; cat /proc/cmdline; cat /proc/sys/kernel/random/boot_id; ls -l /sys/bus/i2c/devices; ls -l /sys/class/hwmon; đọc name và temp*_input chỉ khi đã xác minh đúng device qua symlink. Nếu /sys/firmware/devicetree/base có, đọc compatible bằng tr -d '\0' < /sys/firmware/devicetree/base/compatible. Thu dmesg nếu user có quyền. Không thay hardware hoặc boot image khi chưa có procedure và backup. Với board thật chỉ ghi physical measurements theo datasheet/an toàn, ghi HW NOT RUN nếu thiếu. Ba boot thực do bạn chuẩn bị và lặp trên guest/board riêng, không reboot host.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Kiểm tra nguồn, mức logic, mass và sơ đồ khi tắt điện. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Thu boot log gốc, không thay cấu hình để tạo baseline. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Xác nhận DT live, owner, driver và đọc sensor. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Tự lập bảng thời gian một giao dịch I²C trên capture. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Đối chiếu địa chỉ sai trong fixture với NACK hoặc adapter sai. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Thử lại với ảnh đã biết tốt, ghi điểm khác biệt. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: Fixture đủ trường nhưng gắn HW. Một đồng nghiệp đưa ra lời giải nhanh: Rename SIM thành HW là đạt.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Shape validation không đo nguồn hay tín hiệu.



```flow
Symptom | Fixture đủ trường nhưng gắn HW
Hypothesis | Rename SIM thành HW là đạt.
Contract | Không qualify HW
Discriminator | Validator reject, yêu cầu actual physical capture, log và người review.
Regression | Đổi byte >> 1 thành byte, test address fail; đảo ack polarity fail. Bỏ duplicate boot check trong evidence.py, test duplicate phải fail; dừng nếu oracle không bắt.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Lập bring-up worksheet một board thật hoặc virtual machine cụ thể: board ID, image/DTB hash, console, live node, binding, sample, rollback. Thêm capture synthetic register read và test repeated START/missing ACK. Nếu thiếu board, ghi physical layer pending, không điền log fake.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Nhìn thấy tên model giống nhau là có thể dùng mọi sơ đồ online. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Ghi ảnh/ID revision, sơ đồ đúng revision, nguồn/voltage requirement và console config đã xác nhận; giữ baseline khi chưa sửa.. Sau đó review thêm giả định cuối chương: Quay lại image cũ thành công chứng minh lỗi nằm chính xác ở driver. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích Board identity và nguồn bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Revision quyết định pin routing, regulator, strap, oscillator và peripheral population; SoC TRM không thay schematic board. Khi tắt nguồn, kiểm tên connector, GND, polarity, level và direction. USB serial adapter phải đúng electrical standard: UART TTL logic không phải RS-232 điện áp hai cực; level mismatch có thể gây hỏng, không nối VCC tùy ý. I2C pull-up vào rail tương thích, không mặc định 3.3 V hay 5 V. Datasheet và schematic xác định max ratings; kiểm nguồn và cable theo procedure an toàn của nhà sản xuất.
2. Giải thích Boot chain và artifact identity bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: ROM/xPL khởi tạo theo SoC, U-Boot proper chọn image, kernel decompress/init, DT handoff, rootfs mount, PID1 start. Mỗi lớp có identity riêng: bootloader version, kernel uname/build ID/config, DTB chosen/compatible, rootfs release manifest và app commit. Live DT có fixup hoặc overlay, không bằng byte-for-byte artifact DTB; log chỉ thuộc boot ID/run đã thu. Boot failure trước console có thể do power, clock, init hoặc console config.
3. Giải thích Device Tree live và pin ownership bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Kernel unflatten FDT thành device tree; bus tạo device theo binding, compatible match driver, probe gọi resource acquisition; status absent hoặc okay thường available, disabled bị bỏ. Pinctrl provider và named state quyết định function và pad config, GPIO line có owner; resource bị claim hoặc regulator deferred có thể làm probe fail/defer. Alias có thể ảnh hưởng numbering nhưng adapter number runtime không được giả định từ tên controller. /sys/firmware/devicetree/base chứa property binary, đọc string bằng tr -d '\0', cells cần big-endian decode.
4. Giải thích I2C điện học và framing bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Idle cả hai high khi kéo lên; START là SDA high→low trong khi SCL high, STOP ngược lại. Trong transfer thông thường SDA ổn định khi SCL high, MSB trước, mỗi byte 8 bit + bit thứ chín ACK (receiver kéo SDA low) hoặc NACK (high). 7-bit address được shift 1 và ghép R/W; một giao dịch register read thường write register pointer rồi repeated START và read data; host NACK byte cuối trước STOP tùy protocol. Clock stretch và arbitration cần controller/target support. Fixture chỉ có 9 sampled bits, không đo rise-time hoặc START/STOP.
5. Giải thích Adapter, client, driver và hwmon bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Controller driver register adapter; child nodes có reg address và compatible tạo i2c_client. Driver bind matching ID/OF table; probe xác minh giao tiếp, register hwmon class device. tmp102.c dùng regmap/I2C và conversion signed temperature; hwmon sysfs temp*_input theo milli-degree Celsius (driver ABI cụ thể). /sys/class/hwmon/hwmonN numbering có thể đổi qua reboot, tìm name và symlink device. Dữ liệu đọc có thể cache hoặc update interval; read success không đồng nghĩa fresh mỗi lần.
6. Giải thích UART/SPI/GPIO và kiểm theo lớp bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: UART async cần baud, parity, data/stop bits và voltage levels, không có clock line. SPI cần CPOL/CPHA, CS polarity/select, bit order và timing; không có standard ACK như I2C. GPIO direction/active-low logical vs physical, pin multiplexing và owner phải kiểm. Controller clock/reset, regulator và DMA/IRQ có thể tạo lỗi giống protocol. Logic analyzer digital chỉ thể hiện threshold/time; oscilloscope dùng kiểm analog swing/rise/noise bởi người được đào tạo.
7. Giải thích Incremental checkpoints và QEMU bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Baseline: power/console → image boot → live DT → driver binding → sensor sample. Một checkpoint thất bại dừng thao tác tầng cao, thu evidence và rollback. QEMU emulates board/device tùy machine; guest có kernel/rootfs và virtual hardware nhưng không xác nhận pin, rail, signal timing của board vật lý. Synthetic fixture còn thấp hơn QEMU. Không trộn boot logs từ nhiều run làm bộ evidence giả.
8. Giải thích Rollback và evidence package bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Handoff cần known-good kernel/DTB/rootfs, exact image identity và phương thức recovery chính thức cho board. Không overwrite bootloader hoặc storage tùy tiện; thử trên VM snapshot hoặc device lab được phép và backup. Nếu failure sau change, so known-good trên cùng board/config, giữ log trước rollback, tránh reboot làm mất volatile evidence. Evidence 5 lớp gồm identity/power, console, live DT, bind, sample. Three boots là ba lần thực, không phải ba lần cat một log.

### Checklist kiến thức

- Board revision, power/serial setup and recovery image
- Bootloader, kernel, DTB, module and rootfs verification
- Pinmux, GPIO/I2C/SPI/UART enablement and driver binding
- Incremental bring-up with checkpoints and logs
- Target smoke test, QEMU fallback and hardware limitations
- Deployment checklist, rollback and evidence trace

### Tóm tắt

Board identity và nguồn: Cần biết đang thử chính xác board nào trước khi debug phần mềm.; Boot chain và artifact identity: Console có chữ không chứng minh kernel rootfs và DTB đúng bản thử.; Device Tree live và pin ownership: DT mô tả topology; enabled không nghĩa driver đã bind hay pin mux đúng.; I2C điện học và framing: I2C truyền bằng SDA/SCL, open-drain và pull-up; ACK không phải byte dữ liệu.; Adapter, client, driver và hwmon: Linux tách controller I2C, device client và driver chức năng.; UART/SPI/GPIO và kiểm theo lớp: Từng bus có contract khác nhau, không lấy dấu hiệu của I2C áp sang mọi giao tiếp.; Incremental checkpoints và QEMU: Kiểm từng lớp bằng một change, VM dùng cho software không thay phần cứng.; Rollback và evidence package: Giữ đường về image đã biết tốt trước khi thay cấu hình..

Bước tiếp theo: P5 • ngân sách hiệu năng. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
