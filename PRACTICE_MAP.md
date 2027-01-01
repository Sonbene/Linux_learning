# Ma trận thực hành và tiêu chí cho dự án

Tài liệu cho người biên soạn, tổng hợp từ lộ trình gốc. P1–P5 đã có hướng dẫn triển khai, milestone và mã kiểm chứng HOST tại trang Dự án thực chiến; tiêu chí GUEST/HW bên dưới chưa mặc định đạt. Xem PROJECT_GUIDE.md. Các mục dưới đây là mục tiêu để kiểm tra trong tương lai, chưa phải số liệu đã đạt. Dùng mã và tiêu chí của từng bài đã phát hành khi học. Mỗi cụm gồm tái hiện, thay đổi, tự viết, chẩn đoán và tích hợp. Thử phần cứng trên mô hình trước, chỉ ghi HW khi có đo thật.

## Năm dự án

### P1 · Trình thu frame từ thiết bị đo (T02–08)

Một thiết bị đo gửi khung qua đường byte stream. Trình thu phải nhận được dữ liệu bị chia nhỏ, báo frame dở khi mất kết nối và không treo khi nguồn im lặng.

**Kiến trúc** · Generator → pipe / PTY → read + poll → parser → text records và số đếm (host collector T08); gateway P5 bổ sung JSON

**Điều kiện dự kiến** · 10.000 frame hợp lệ seed cố định không mất/lặp, 8 ca biên trở lên đúng contract. Báo throughput, peak RSS và zero invalid access trên suite đã chạy. Có error code riêng khi input dở.

### P2 · Thiết bị RAM có ABI đã kiểm thử (T09–16)

Cung cấp /dev/labrec để hai ứng dụng lưu và đọc một bản ghi nhị phân cuối cùng, không lộ dữ liệu chưa khởi tạo và không rò reference khi ứng dụng đóng.

**Kiến trúc** · Client → VFS → cdev và fops → record + generation → snapshot mỗi reader

**Điều kiện dự kiến** · Các ca 0/1/64/65, đọc ngắn, EOF và ioctl lạ đều đúng. 1.000 lượt ghi/đọc cạnh tranh theo policy không rách record, không WARN liên quan. Nêu giới hạn test concurrency.

### P3 · Bàn thử nút nhấn và GPIO (T17–20, xác nhận HW ở T26)

Tạo công cụ kiểm tra đường nút nhấn cho kỹ thuật viên. Phân biệt cạnh điện, thay đổi logic, một lần nhấn hợp lệ, bounce và event đã mất.

**Kiến trúc** · Line request → edge + timestamp → debounce → event log → replay và so sánh

**Điều kiện dự kiến** · Offline 100/100 đúng, không thêm sự kiện ở pulse 19 ms, live 20 cạnh chậm không mất trong cấu hình báo cáo. Một ca bận và khôi phục. HW cần raw capture thực.

### P4 · Bộ báo nhiệt độ bằng ánh sáng (T21–36)

Giám sát bằng LED, không điều khiển thiết bị công suất. Mỗi giây đọc cảm biến qua driver upstream, báo ba trạng thái và phục hồi sau khi mẫu mất. Chứng minh cấu hình boot có thể tái tạo.

**Kiến trúc** · DTB → I²C + hwmon → policy và timestamp → LED PWM → đo và ghi log

**Điều kiện dự kiến** · 6 chuyển trạng thái đúng, 3 lần restart, soak 30 phút. T mục tiêu ±1%, duty ±2 điểm phần trăm trên HW. SIM chỉ ghi nhận state và request, còn nợ đo.

### P5 · Gateway giám sát có thể phục hồi (T41–48)

Đóng gói service giám sát cho phòng lab. Sau boot phải tự chạy, ghi số liệu có giới hạn, báo sức khỏe và trở về bản tốt nếu cấu hình thử không hợp lệ. Ưu tiên khả năng chẩn đoán từ xa qua bundle log đã loại dữ liệu riêng.

**Kiến trúc** · Boot và image → adapter → queue và policy → storage có giới hạn → health + evidence

**Điều kiện dự kiến** · 10/10 boot có health trong ngân sách tự chốt ở T41. Từ nhận mẫu đến quyết định p99 ≤100 ms dưới tải đã ghi. Bản ghi không mất âm thầm, queue ≤64, log theo trần, 5/5 ca phục hồi theo contract. Nêu rõ mốc durability.

## 19 nhóm, 95 bài thực hành dự kiến

### M01 · Kernel, CPU và các miền địa chỉ

Tuần 4, 9, 10 · Kernel điều phối CPU, quản lý mapping và phân quyền truy cập thiết bị. Linux liên kết nhiều subsystem trong cùng miền đặc quyền. Một con trỏ sai trong driver có thể ảnh hưởng cả hệ thống.

1. Vẽ lại bank LED trên giấy, không truy cập địa chỉ. Chứng minh ba địa chỉ tương đối theo bảng TRM, ghi đơn vị.
2. Đổi bit 0 thành 31 trong model unsigned. Kiểm hai mask và không đổi 31 bit còn lại.
3. Tự viết bank SET và CLEAR bằng mảng local. Đạt 8 vector gồm bit ngoài miền bị từ chối.
4. Tìm lý do model ghi lệch 4 lần. So địa chỉ dự kiến/thực ở hai offset, sửa có regression.
5. Gắn model vào lệnh labinfo của P5. Chạy 3 lệnh, xuất trạng thái và từ chối index sai, không I/O thật.

### M02 · User space, kernel space và tiến trình

Tuần 1, 4, 5 · Process có không gian địa chỉ ảo và tài nguyên. Một thread có thể đi vào kernel để yêu cầu dịch vụ rồi quay lại. Chuyển privilege không đòi hỏi switch sang process khác.

1. Tái hiện sơ đồ process image của B11. Ghép 4 vùng vào /proc/PID/maps và ELF với lý do, không đòi địa chỉ cố định.
2. Thêm static zero và cấp phát lớn. Chạy hai lần, ghi vùng nào thay đổi, giải thích giới hạn suy luận.
3. Viết chương trình copy payload có ownership rõ. Ba ca rỗng, đúng cỡ, thiếu bộ nhớ được mô phỏng, cleanup đủ.
4. Phân tích crash do context hết hạn trong fixture. Dựng timeline và chứng minh sửa bằng 2 test có sanitizer.
5. Tách parser của P1 khỏi adapter P2. Replay cùng payload qua 2 adapter, dữ liệu giống nhau ở 10 vector.

### M03 · System call, VFS và offset

Tuần 1, 6, 7, 12 · VFS cho ứng dụng cùng cách mở và đọc nhiều loại đối tượng. fd là chỉ số trong bảng của tiến trình. Open file description thường tương ứng struct file, mang flags, f_pos và bảng operations.

1. Chạy D01 và ghi ba vị trí. So dự đoán với make observe và n, phân biệt 0 và -1.
2. Thử hai fd cùng file qua dup rồi open riêng trên file thử có tên. Vẽ đúng vị trí sau hai chuỗi đọc 1 byte.
3. Viết vòng đọc đúng N hoặc báo thiếu rõ. Gửi 4 byte theo 1+3, 2+2, 3+EOF, ba kết quả đúng.
4. Chẩn đoán chương trình quay CPU khi input đóng. Giới hạn run, trace cho thấy chuỗi kết thúc, fix thoát trong 1 s.
5. Dùng client cho P1 và P2. Đọc byte 0 trong dữ liệu qua hai nguồn, không cắt chuỗi, lưu log.

### M04 · Module, kbuild và vòng đời

Tuần 9, 10, 16 · Module là object được kernel liên kết khi nạp. Nó cho phép thêm chức năng mà không rebuild toàn image cho mỗi thử nghiệm, nhưng chạy cùng đặc quyền và rủi ro với phần còn lại.

1. Build/nạp/gỡ hello trong guest. Có 2 marker đúng thứ tự mỗi vòng, không WARN liên quan.
2. Thêm parameter chỉ đọc cho ID. Hai lần nạp khác ID cho log tương ứng.
3. Viết module hai bước có cleanup ngược. Ba đường thành công/lỗi A/lỗi B đều cân tài nguyên.
4. Chẩn đoán file KO từ bộ build khác bằng metadata. Chỉ ra 2 bằng chứng lệch, rebuild đúng, không ép nạp.
5. Đóng gói P2 vào guest P5 dạng test tùy chọn. Khởi động 3 lần đúng module khi bật, production bỏ module thử.

### M05 · Character device và hợp đồng dữ liệu

Tuần 11, 12, 13, 15 · Device number định tuyến tới cdev, trong khi bảng file_operations định nghĩa ý nghĩa của open, read, write và ioctl. Node /dev chỉ là điểm vào. Class hỗ trợ mô hình và discovery.

1. Mở node và nhận log open/release. Mapping major:minor khớp sysfs, đúng 3 lần.
2. Thay chuỗi bằng 4 byte có NUL. Đọc 2+2 rồi EOF, so binary.
3. Viết thiết bị record 64 byte từ đầu. 0,1,64,65 đúng contract, 65 không đổi record cũ.
4. Lần lỗi cat không dừng trong VM. Đọc hữu hạn bằng client, thấy offset giữ nguyên, regression kết thúc.
5. Gắn GET_STATS vào P2. Hai client có số liệu giải thích được, lệnh lạ báo ENOTTY.

### M06 · Device model và quyền sở hữu

Tuần 11, 19, 23, 26 · Kernel cần biết thiết bị nào tồn tại, ai quản lý, quan hệ nguồn, bus và lifetime. struct device đại diện một instance, device_driver mô tả khả năng điều khiển. Class là góc nhìn theo chức năng.

1. Lần link từ class tới device lab. Ghi đúng parent, bus và driver hoặc lý do vô chủ.
2. So sánh thiết bị thứ hai khác bus. Bảng hai hàng nêu nguồn tạo và quy tắc match.
3. Tạo sơ đồ điều tra tự động chỉ đọc. In tối thiểu 3 thiết bị, xử lý link thiếu mà không crash.
4. Tìm case module có nhưng chưa bind. Hai giả thuyết, loại một bằng modalias hoặc node live.
5. Đưa inventory vào báo cáo P5. So hai boot, nhận cùng cảm biến dù index đổi.

### M07 · GPIO trong kernel

Tuần 17, 18, 26 · GPIO là line logic vào/ra do controller quản lý. Một consumer nên mô tả chức năng như reset hoặc enable, để firmware mapping chọn chân cho từng board.

1. Vẽ lại request, direction, value và release của B03. Dịch 4 bước sang descriptor, chỉ rõ chỗ direction có thể ghép vào get.
2. Đảo active-low ở mô hình. Bảng 4 tổ hợp logical × polarity, dự đoán đúng.
3. Viết consumer thử cho node lab hoặc backend giả. Thiếu mapping bắt buộc phải báo lỗi, nhánh hợp lệ khởi tạo đúng.
4. Chẩn đoán output luôn ngược trong log. So requested, raw và mức điện hoặc mô hình, loại đảo hai lần.
5. Dùng LED class cho P4 thay điều khiển line riêng. Một owner duy nhất qua 3 boot, bảng state đúng.

### M08 · GPIO user API và thuộc tính sysfs

Tuần 17, 18, 19, 20 · Có ba việc khác nhau. Sysfs GPIO export cũ quản lý chân theo số. Chardev GPIO mới trao quyền trên một tập line. Sysfs tổng quát tiếp tục mô tả thuộc tính của object kernel.

1. Mô tả export cũ trên fixture. Tái tạo một attribute lab riêng. Ghi bằng echo và printf, đọc lại cùng giá trị, có newline cuối.
2. Đổi file rời thành nhóm threshold và enabled. Tạo/gỡ đủ 2 file trong 10 vòng, không lộ giá trị rác.
3. Làm client sự kiện libgpiod v2 từ đầu. 20 cạnh chậm có seqno liên tục trong mô hình sạch, kết thúc đúng hạn.
4. Điều tra EBUSY và parser nhận 7x. Một thử nghiệm cho mỗi lỗi, input sai không đổi state, xin lại sau release.
5. Đưa log cạnh vào P3 và mô tả ABI config độc lập. Replay 100 cụm đúng oracle. Chứng minh không trùng owner.

### M09 · Device Tree và binding

Tuần 21, 22, 24, 25 · DT là cây dữ liệu mô tả phần cứng. Binding mô tả hợp đồng giữa node và phần mềm. Nhiều board dùng cùng SoC nên chia phần chung trong DTSI và phần khác ở DTS.

1. Lần DTS board đến include và node LED. Nêu đúng node cuối và nguồn 3 property, không suy từ tên file.
2. Đổi status của node lab trong DTB nháp. Diff semantic chỉ đổi property mong muốn.
3. Viết node sensor từ binding, dùng đúng cell. Schema của binding liên quan sạch cảnh báo mới, chứng minh reg theo parent.
4. Tìm DTB cũ khi driver không thấy ID mới. So source, DTB staging, live. Chỉ ra đúng điểm sai đầu tiên.
5. Đưa bước kiểm DTB vào P5. Hai image đúng được chấp nhận, một image trộn bị từ chối.

### M10 · Platform driver và tài nguyên

Tuần 23, 24, 25, 26 · Platform bus ghép device và driver cho phần cứng được mô tả sẵn. Probe là thời điểm nhận tài nguyên của một instance, không phải phần thay thế hoàn toàn việc đăng ký driver.

1. Tái hiện match và thông báo probe ID. Một boot có node và một boot không có, kết quả đúng.
2. Thêm instance thứ hai. Mỗi instance giữ ID riêng, thay một không đổi instance kia.
3. Viết probe từ đầu đọc số bắt buộc và mapping tùy chọn. Ba ca hợp lệ, thiếu số, ngoài miền đi đúng nhánh.
4. Phân tích fixture supplier chưa lên. Nêu bằng chứng defer, kiểm lại khi provider sẵn, không retry vô hạn.
5. Gắn inventory probe vào boot test P5. 3 boot có marker và link driver đúng. Thiếu bind làm smoke test fail.

### M11 · Pinctrl, mux và cấu hình điện

Tuần 27, 28 · Pad vật lý thường có thể nối tới nhiều khối bên trong. Pinmux chọn chức năng, pinconf cấu hình điện như bias và drive khi SoC hỗ trợ. Hướng GPIO và mux là hai quyết định khác nhau.

1. Tra một pad như buổi pincontrol. Có bảng connector, pad, function, mode và nguồn tra.
2. So hai mode của cùng pad trên giấy. Dự đoán đúng block nào nhận tín hiệu ở từng mode.
3. Soạn pinctrl state cho pad nhàn rỗi hoặc DTS offline. Build sạch, không trùng owner theo bảng soát.
4. Điều tra fixture có clock nhưng pin đứng. Tìm mismatch giữa state và pinmux-pins, kiểm sau sửa ở mock hoặc HW.
5. Thêm checklist trước và sau boot vào P4. Tối thiểu 3 lần, nêu rõ đo được lúc nào và đoạn chưa đo.

### M12 · PWM từ clock đến dạng sóng

Tuần 29, 30, 36 · PWM điều khiển tỷ lệ thời gian active trong chu kỳ. Counter đếm tick từ clock qua prescaler. Comparator thay đổi mức tại ngưỡng. Dùng peripheral để cạnh xung không phụ thuộc vòng sleep của ứng dụng.

1. Nhận diện đúng controller, export kênh thử trong mock hoặc kênh trống. Mapping parent, channel và enable được giải thích, không chiếm kênh khác.
2. Thay duty 10, 50, 90 phần trăm ở 1 kHz. Tính 3 high-time ở polarity normal, đo 100 chu kỳ mỗi điểm nếu HW.
3. Tự viết validator period/duty và chuyển đổi. Loại T bằng 0, D quá 100 và overflow, nhận 0 và 100 hợp lệ theo contract.
4. Điều tra sai tần số 1.000 lần hoặc mất xung. Tách sai đơn vị với mux bằng hai bằng chứng độc lập.
5. Đưa vào báo hiệu P4. Sai số mục tiêu T ≤1%, D ≤2 điểm phần trăm hoặc phân tích giới hạn trước khi đổi spec. SIM chỉ chấm toán.

### M13 · U-Boot và điểm chuyển quyền

Tuần 31, 32, 33, 34 · Sau reset, code phải chạy trước khi DDR và storage đầy đủ. Boot ROM chọn nguồn, tầng nạp nhỏ có thể dùng SRAM để chuẩn bị DDR và nạp tầng lớn hơn. U-Boot proper có thể tự relocate, chọn image và DTB rồi bàn giao.

1. Chú thích boot log thành từng giai đoạn như B09. Nêu bằng chứng cuối mỗi tầng, đánh dấu tầng không hiện.
2. Đổi marker bootargs vô hại trong guest. Đọc lại /proc/cmdline và quay về bản cũ sau restart.
3. Tự làm lệnh labinfo của B10 trong sandbox. 5 ca argv kể cả lỗi đúng, help đủ, không ghi storage.
4. Lỗi root= trong VM với block rootfs trực tiếp. Log cho thấy kernel chạy nhưng root fail, phục hồi bằng một thay đổi.
5. Thêm boot smoke test vào P5. 10 lần boot VM sạch tới health, log và thời gian, không tính thành boot board.

### M14 · GDB, core và call stack

Tuần 5, 37 · GDB dừng tiến trình ở một sự kiện để đọc trạng thái và phục dựng call stack. Symbols và thông tin debug nối địa chỉ máy tới file, dòng và kiểu.

1. Đặt break tại decoder và thử step/next. Chụp 2 điểm dừng khác nhau và giải thích frame.
2. Thêm một tham số cấu trúc vào hàm. Dự đoán và xác nhận length tại 3 lần gọi.
3. Tự dựng phiên GDB không xem video. Từ input lỗi tìm được caller, đối số và invariant sai trong 20 phút.
4. So hai ELF khi phân tích một backtrace lab. Phát hiện symbol mismatch bằng build ID, dùng đúng file.
5. Bổ sung recipe debug cho P1. Chạy lại từ README khi chưa mở IDE, dừng đúng decoder, không chia sẻ core.

### M15 · Valgrind và đời sống bộ nhớ

Tuần 2, 5, 7 · Memcheck theo dõi khả năng truy cập và mức khởi tạo dữ liệu của tiến trình bằng instrumentation. Việc vẫn còn tham chiếu tới một vùng nhớ khác với mất hẳn đường truy cập vào vùng đó.

1. Đọc báo cáo leak của ứng dụng mẫu tự viết có nhánh quên cleanup. Xác định được allocation site và nhánh bỏ qua free.
2. Tăng số lần gọi từ 1 lên 100. Dự đoán quan hệ số block và số lần, so log.
3. Tự viết parser có allocator giả thất bại ở lần thứ k. Mọi vị trí lỗi hữu hạn đều cleanup cân, chạy Memcheck nếu có.
4. Phân biệt triệu chứng uninitialized với leak. Dùng origins hoặc fixture có nguồn, một test riêng cho từng loại.
5. Gắn kiểm tra vào P1 CI. Ghi exit status, 0 invalid access và 0 definitely lost do mã lab trên suite.

### M16 · strace và ranh giới syscall

Tuần 1, 6, 7, 40 · strace quan sát syscall, đối số, kết quả và signal. Nó cho biết kernel trả gì cho tiến trình, không tự chỉ ra nguyên nhân sâu trong driver hay trạng thái chân vật lý.

1. Trace D01 hoặc dùng log vị trí khi thiếu ptrace. Rút còn 4 thao tác liên quan file, ghi loại evidence thật.
2. So buffered stdio với write trực tiếp. Giải thích khác số syscall trong hai chế độ flush.
3. Tự viết tóm tắt result theo fd từ fixture. Đếm đúng 10 sự kiện có fd được dùng lại.
4. Phân tích read 0 và read lỗi trên hai input. Phân loại đúng EOF, count 0 và errno. Có test phân biệt.
5. Tạo evidence trễ P5. So chạy có và không trace, báo số lần gọi và thay đổi thời gian, không kết luận real-time.

### M17 · Kernel debugging theo bằng chứng

Tuần 16, 37, 39, 40 · Kernel log phản ánh các sự kiện được chọn. Oops chứa ngữ cảnh CPU và stack tại lúc phát hiện. Tracepoint ghi các mốc trên đường thực thi, hữu ích khi printk làm lệch timing.

1. Tái hiện load/unload và log B01, thêm dump_stack một lần trong guest lab. Chỉ ra module, caller và bối cảnh, lưu build ID.
2. Chỉ bật log cho module thử nếu có hỗ trợ. So số dòng baseline và debug, đưa về cấu hình ban đầu.
3. Tự symbolicate một offset thu từ lab. Tìm file và hàm, đối chiếu disassembly, ghi giới hạn tối ưu.
4. Phân loại 3 báo cáo mẫu. Ghép đúng KASAN, KCSAN, lockdep với giả thuyết và bước kiểm.
5. Đưa bộ thu log vào P5. Lỗi test luôn kèm manifest, marker cuối, phase và bước tái hiện. Hai run cùng phân loại.

### M18 · IRQ, workqueue và đồng bộ

Tuần 14, 15, 38, 39 · IRQ báo có công việc thay vì buộc CPU liên tục thăm dò. Điều khó là chia sẻ state giữa producer, worker và user, kể cả khi thiết bị sắp bị gỡ.

1. Dựng polling theo B03 với pulse ngắn hơn chu kỳ thăm dò. Hai phase cho kết quả khác nhau được dự đoán và đo trong mô hình.
2. Thay polling bằng event queue. 100 event, đối soát cả drop, không busy-loop.
3. Viết producer/consumer có stop từ đầu. Thoát đúng khi rỗng, đầy và bị yêu cầu dừng, có timeout.
4. Phân tích vòng khóa giả lập AB/BA. Vẽ cycle, loại một cạnh, 1.000 lịch test hữu hạn. Không gây deadlock máy.
5. Gắn counter vào P3 hoặc P5. Nêu được độ trễ, event gộp và drop ở 2 mức tải. Nguồn timer ghi nhãn riêng.

### M19 · I²C, driver chuẩn và lỗi tích hợp

Tuần 35, 36, 45 · I²C là bus nối tiếp thường dùng đường SDA, SCL kiểu open drain kèm pull-up. Adapter điều khiển bus, client đại diện chip ở địa chỉ cụ thể. Driver chuẩn hóa dữ liệu cho ứng dụng.

1. Lần node tới driver và hwmon trên dump hoặc board. Bảng 4 mắt xích, nêu rõ mốc bị thiếu.
2. Đổi hwmon index trong fixture. Tìm đúng sensor dù đổi vị trí, từ chối khi trùng không phân giải được.
3. Viết adapter có valid và timestamp. 10 input gồm âm, lỗi định dạng và thiếu file đều đúng.
4. Phân biệt no client và NACK qua log mẫu. Nêu một phép đo cho từng giả thuyết, không suy từ errno duy nhất.
5. Ghép vào P5 với recovery. Mất mẫu được báo theo deadline, đủ số mẫu mới mới phục hồi. HW cần trace bus.

