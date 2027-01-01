## 1. Từ cảm biến đến dữ liệu có thể tin cậy

### Bài toán của một Embedded Gateway

Hãy tưởng tượng bạn đang làm gateway Linux thu nhiệt độ của thiết bị đo. Cảm biến hoặc MCU gửi dữ liệu qua bus, application nhận, chuyển thành đơn vị thống nhất, đưa vào hàng đợi rồi ghi cho hệ thống giám sát. Một ngày bình thường chương trình chạy tốt. Nhưng lúc đĩa chậm, kết nối chập chờn hoặc mất nguồn, chương trình vẫn in "received" dù một số record chưa từng được ghi bền. Khi kỹ sư vận hành hỏi mất bao nhiêu mẫu, không ai trả lời được. Đây là điểm khác biệt giữa demo và service có hợp đồng.

Thu dữ liệu tưởng như chỉ cần read và write. Thực tế phải trả lời ba câu hỏi riêng: nguồn đã cung cấp dữ liệu gì, service đã chấp nhận record nào, record nào đã hoàn tất mốc lưu trữ? T41 chọn kiến trúc gateway, T42 đóng gói image; T43 hiện thực data path cốt lõi. T44 tiếp tục chính sách lỗi, timeout và restart bền vững. T43 cần T07 parser, T35 hwmon, T41 FIFO và T42 build.

### Đầu ra cần đạt

- Thiết kế adapter UART, I²C, SPI và replay; giải thích sự khác nhau giữa các giao diện.
- Chuyển chunk byte thành record hợp lệ, có sequence, timestamp, scale, kiểm phạm vi.
- Dùng bounded ring với policy drop newest, không che loss. Giới hạn queue 64 mẫu, batch 16, giữ 3 segment đã commit.
- Viết file xử lý ghi ngắn, EINTR, lỗi ghi và mốc durability. Phân biệt đọc lại được với sống sau mất điện.
- Đối soát 10.000 record, đo thời gian host, test âm, giải thích giới hạn phần cứng.

Đây là bài tự soạn, không gán nội dung cho video chưa kiểm. Lab dùng file system và pipe Linux thật, nguồn mẫu xác định bằng công thức, lỗi được bơm vào wrapper. Không giả lập board thành phần cứng thật. Tất cả file sinh ra trong thư mục tạm riêng, không cần root hoặc thiết bị.

## 2. Kiến trúc và hợp đồng giữa các lớp

```flow
Physical source | Cảm biến conversion hoặc MCU truyền byte; driver và bus có timing riêng.
Adapter | Chuyển giao diện hwmon, UART, SPI hoặc replay thành đầu vào thống nhất và báo lỗi riêng.
Parser + validation | Gom byte thành frame, kiểm version/checksum/range/sequence rồi phát sample.
Bounded queue | Producer copy record; chưa pop trước khi writer commit. Ghi peak, drop và invalid.
Segment writer | Ghi file tạm, fsync file, close, rename, fsync directory; ack sau mốc quy định.
Health + evidence | Snapshot counters, last sequence, freshness, storage status và kết quả đọc lại.
```

Ta tách data plane khỏi control plane. Control plane chọn cấu hình thiết bị, identity, sampling interval, batch size và chính sách storage. Data plane vận chuyển mẫu. Quan sát không được tạo vòng phụ thuộc khiến health chỉ cập nhật khi storage hoạt động. Nếu ghi lỗi vào cùng đĩa đã đầy thì phần quan sát cũng lỗi; counter có thể giữ trong RAM và xuất qua health endpoint nhẹ, với giới hạn rõ về durability.

| Ranh giới | Dữ liệu qua | Hợp đồng |
|---|---|---|
| Sensor → adapter | conversion hoặc byte | Giá trị, lỗi nguồn hoặc timeout; không biến lỗi thành 0 °C |
| Adapter → parser | byte và length | Thứ tự byte theo stream; chunk không đồng nghĩa frame |
| Parser → queue | sample có identity | Chỉ sample hợp lệ, thứ tự tăng trong một session |
| Queue → writer | batch đầu FIFO | Record giữ ownership trong queue tới ack |
| Writer → storage | segment đã kiểm | Commit theo file và name sync, không chỉ write |
| Storage → health | counter và seq | Phân biệt cumulative persisted với số còn retention |

Fixture T43 chọn một nguồn duy nhất, một process, không có producer chạy đồng thời, sequence uint32 tăng trong run, timestamp monotonic ms không giảm. Phạm vi này có chủ ý: dễ tạo oracle độc lập và đọc code. Nhiều nguồn cần khóa identity theo source_id, session_id; counter không tự bền sau restart. Format fixture mới khác giao thức P1 của T07, không dùng chung tên ABI khiến thiết bị thật đọc sai.

## 3. Sensor abstraction: không để bus tràn vào business logic

### Cách nhìn trực quan

Trong hệ thống nhúng, Board A dùng TMP102 trên I²C, board B có MCU gửi packet qua UART, board C dùng ADC SPI. Nếu mọi hàm quản lý queue đều gọi ioctl I²C, khi đổi sang SPI phải viết lại queue, storage và test. Abstraction không phải làm tất cả nguồn giống hệt; nó thống nhất điều tầng trên cần, giữ thông tin mất mát và lỗi.

Adapter có thể công bố interface dưới đây, contract DATA là record mới hợp lệ ở mức giao vận, AGAIN chưa có dữ liệu trong deadline hiện tại, SOURCE_ERR lỗi nguồn, END chỉ áp dụng nguồn hữu hạn. Transport, invalid sample, clock và retry không nên lẫn trong một int nhiệt độ.

```c
enum source_result { DATA, AGAIN, END, SOURCE_ERR };
struct sample_view {
    uint32_t source_id, session_id, seq;
    uint64_t acquired_mono_ms;
    int32_t temp_milli;
    bool valid;
};
/* Contract illustration only, not an implementation. */
enum source_result read_sample(void *ctx, struct sample_view *out);
```

Adapter phải định nghĩa ownership: struct nhỏ copy theo value; buffer lớn cần quy định ai allocate, ai free, lúc nào được tái sử dụng. Nếu tầng dưới trả pointer tới mảng static rồi gọi tiếp, writer async có thể đọc giá trị mới thay record cũ. Không đưa FD vào record như identity sensor vì fd là số có thể tái sử dụng. Không đưa pointer tới stack producer vào queue.

Với hwmon, đọc attribute temp1_input của device đã xác định theo name, parent device, mapping board. ABI thường có đơn vị millidegree Celsius, có ngoại lệ do cảm biến đặc thù. Đọc ngắn, whitespace, kiểm conversion bằng strtol với end pointer và errno; read trả bytes không có nghĩa số hợp lệ. Nếu sensor chưa có driver, đối chiếu datasheet và chọn driver upstream phù hợp hoặc adapter chuyên biệt trong lab. Không đọc register trực tiếp xen cùng kernel driver đang quản lý thiết bị. Khi dùng replay, nguồn chỉ trả frame đã tạo, không đại diện bus thật. Tách fake adapter khỏi production config và tránh ghi log giả dưới nhãn hardware measurement.

## 4. UART, I²C và SPI: mỗi nguồn có bản chất khác nhau

### UART: byte stream, không có ranh giới record tự động

UART truyền byte với start/stop bit, parity tùy cấu hình. Driver tty đưa bytes lên user space. Một lần read nhận nửa frame, một frame hoặc nhiều frame: FIFO phần cứng, IRQ/DMA, line discipline và lịch CPU ảnh hưởng chunk. Trong raw mode cấu hình baud, parity, stop bits, flow control và timeout theo thiết bị. Baud 115200 không cam kết 115200 byte/s. Với 8N1, mỗi byte mang 8 data bit nhưng chiếm 10 bit trên đường dây, chưa gồm khoảng nghỉ.

```formula
Lý thuyết 8N1 :: frac(115200 bit/s;10 bit/byte) = 11520 byte/s :: Bỏ qua idle time và overhead.
Frame fixture :: 24 × 10 = 240 bit :: Record 24 byte.
Tần số lý tưởng :: frac(115200;240) = 480 record/s :: Không phải tốc độ thực của driver hoặc storage.
```

Sai baud tạo garbage bytes, lỗi framing hoặc timeout. Nếu một byte rơi, parser fixed 24 byte mất alignment. Checksum phát hiện nhiều lỗi nhưng không khôi phục tự động. Protocol thực nên có magic, bounded length, version, checksum, escaping hoặc length và resync có giới hạn. T07 đã học parser FSM, không tìm magic mù quáng bên trong dữ liệu thiếu xác nhận.

### I²C: transaction với address và ACK/NACK

Theo T35, nếu Linux expose hwmon, application ưu tiên ABI driver. Với I²C dev interface, register-read trên thiết bị phù hợp có thể cần combined transaction: write register offset rồi repeated START để read. Linux cung cấp I2C_RDWR khi adapter hỗ trợ functionality tương ứng. Không suy từ read/write riêng rằng repeated START xảy ra. NACK có thể do địa chỉ, nguồn, connection hoặc bận; errno tùy adapter, không dịch mọi lỗi thành sensor removed. Transaction thành công không xác nhận sample mới nếu conversion register vẫn cũ. Bus frequency không bằng conversion frequency; đọc quá nhanh có thể lặp kết quả.

### SPI: clock do controller phát, không có ACK mặc định

SPI full duplex gửi và nhận bit đồng thời. Device có thể cần giữ CS qua nhiều transfer, mode CPOL/CPHA, bits per word, clock và sequence đúng datasheet. Linux spidev có SPI_IOC_MESSAGE cho các transfer kết hợp nếu interface được cấp phù hợp; read/write riêng không đảm bảo giữ CS. Dữ liệu all-ones hoặc all-zero có thể là bus nổi hoặc giá trị thật, không nhất thiết kernel báo lỗi. Kiểm identity, data-ready và conversion theo datasheet; không tự dò/ghi bus đang hoạt động. Adapter cần giữ source error, không coi mỗi read hoàn tất là sample valid. 

## 5. Timestamp, sequence và scaling

### Một giá trị chưa phải một mẫu

Hai mẫu đều 25 °C nhưng cách nhau 3 giây. Nếu record chỉ temperature, downstream không phân biệt dữ liệu cũ với conversion mới. Sequence xác định thứ tự logic trong session; timestamp acquisition xác định mốc quan sát. Nếu sensor có timestamp riêng, cần xác định clock thiết bị, drift, wrap và chuyển sang clock host. Timestamp đọc file là mốc app quan sát, không chứng minh thời điểm conversion. Lưu riêng ingest, commit và publish nếu đo latency.

Trên Linux, CLOCK_MONOTONIC không nhảy do đổi thời gian lịch nhưng không đếm thời gian suspend; CLOCK_BOOTTIME đếm cả suspend. Hai timestamp từ clock hoặc boot khác nhau không thể lấy hiệu trực tiếp. CLOCK_REALTIME hữu ích hiển thị lịch, có thể đổi do chỉnh đồng hồ, không phù hợp làm deadline chỉ bằng subtraction. Dùng clock_gettime, kiểm return, cùng clock domain. Fixture sử dụng seq × 100 ms giả lập; chỉ đo elapsed host bằng CLOCK_MONOTONIC. Không gọi đây là sensor latency.

### Đơn vị integer

Raw code chuyển thành physical unit. Temp_milli là signed integer với đơn vị 0,001 °C. −40 °C = −40000 milli-degree. Validation tách dải dự kiến, sentinel invalid và checksum. Dải −40..125 °C là policy fixture không phải độ chính xác sensor. Scaling phải xét overflow: raw * scale có thể vượt int32 ngay khi kết quả cuối nhỏ nếu chia sau; dùng int64 và kiểm range trước cast. Đừng dùng float rồi so equality không có rounding policy.

```formula
Mẫu đầu :: seq = 0; t = 0 ms :: Clock replay, không phải wall time.
Mẫu 123 :: 123 × 100 ms = 12300 ms :: Nhiệt độ fixture = 25123 milli-degree.
Chuyển đơn vị :: frac(25123;1000) = 25.123 °C :: Record lưu integer.
Khoảng trống :: 81 − 79 − 1 = 1 :: Một seq thiếu giữa hai mẫu hợp lệ, không tự đồng nhất queue drop.
```

Sequence 32-bit tại 10 Hz wrap sau khoảng 13,6 năm nếu không reset. Nhưng reboot thường sớm hơn, nhiều nguồn restart độc lập. Fixture từ chối seq thấp hơn hoặc bằng last hợp lệ trước queue; drop vẫn cập nhật last seen để đo source gap khác queue drops. Production cần epoch/run/source ID, policy modulo hoặc mở session mới; seq không global ID xuyên boot.

## 6. Wire format khác layout struct trong RAM

Mỗi compiler và ABI có alignment/padding riêng. Nếu ghi sizeof(struct sample) trực tiếp, field offset, endian, padding chưa khởi tạo và độ dài có thể thay đổi khi build target khác. Packed không tự giải quyết endian hoặc conversion signed. Fixture định nghĩa 24 byte chính xác, little endian từng numeric field. Header giữ magic, version, valid; checksum 32-bit FNV-1a trên byte 0..19. Đây là checksum giáo dục, không phải cryptographic authentication hay bảo đảm chống mọi corruption; cân nhắc CRC chuẩn, versioning và threat model.

| Offset | Bytes | Field | Ý nghĩa |
|---|---:|---|---|
| 0 | 2 | Magic | ASCII EL |
| 2 | 1 | Version | 1; khác bị từ chối |
| 3 | 1 | Valid | 1 |
| 4 | 4 | Sequence | uint32 little endian |
| 8 | 8 | Timestamp | uint64 little endian, ms trong session |
| 16 | 4 | Temperature | signed 32 bit, milli-degree, two's complement |
| 20 | 4 | Checksum | FNV-1a modulo 2³², byte 0..19 |

Seq 0x01020304 serialize thành 04 03 02 01, không phụ thuộc native endian. Negative −40000 có biểu diễn modulo 2³² là 4294927296, hex FFFF63C0, wire C0 63 FF FF. Decode unsigned, nếu > INT32_MAX thì trừ 4294967296 bằng int64; kiểm range trước cast. Tránh giả định unsigned quá lớn cast sang signed luôn như mong muốn. Compiler target phải chạy golden vector giống nhau.

```formula
Độ dài wire :: 2 + 1 + 1 + 4 + 8 + 4 + 4 = 24 byte :: Không dùng sizeof(struct sample) làm protocol.
Signed âm :: 4294967296 − 40000 = 4294927296 :: 0xFFFF63C0.
RAM payload :: 64 × sizeof(sample) :: Đo trên ABI cụ thể; wire và RAM không giống nhau.
```

FNV-1a khởi tạo 2166136261, XOR byte rồi multiply 16777619, arithmetic unsigned 32-bit modulo. Golden vector độc lập sinh từ Python struct.pack format <2sBBIQi, tính checksum byte đầu. Test known-good bytes quan trọng hơn chỉ encode rồi decode vì cùng lỗi có thể triệt tiêu nhau. Header version khác dù checksum đúng vẫn phải reject.

## 7. Parser incremental và giới hạn resynchronization

Parser byte stream giữ số byte đã gom, buffer giới hạn WIRE và trạng thái. Không được truy cập byte23 trước đủ 24 byte. Khi read trả 31 byte, có frame hoàn chỉnh và 7 byte đầu frame tiếp. Feed lấy min(remaining, input_len), copy vào parser.bytes, tiến vị trí input và số còn lại; khi đủ thì decode, reset used=0 rồi tiếp tục. Không giữ pointer chunk lâu hơn lifetime; đã copy byte cần thiết. Nếu input gồm nhiều frame, while xử lý từng frame. Replay 10.000 record chia ở mọi vị trí nội bộ 1..23. Pipe test đọc 31 byte, minh họa coalesced/incomplete tail.

```flow
used = 0 | Chưa có partial frame.
read(chunk) | read trả n > 0, có thể nhỏ hoặc lớn hơn WIRE.
copy min | used tăng tới tối đa 24; pointer và count tiến cùng lúc.
used = WIRE | Decode đúng một record; reset parser dù invalid.
Remaining | Xử lý phần chưa tiêu thụ, không đọc trùng.
EOF | used > 0 thì invalid thêm một incomplete record; không tự sinh byte.
```

EOF phải phân biệt hết stream sạch và record dở. Nếu 7 byte còn lại, padding zero không tạo record hợp lệ; không báo thành công chỉ vì read=0. Fixed alignment fixture bỏ đúng 24 byte invalid, không quét byte để resync. Nếu insertion/deletion làm lệch stream, cần reconnect hoặc parser resync với scan bounded, magic, length, checksum. Nguồn AGAIN không phải EOF; không finish parser do tạm thời chưa có byte. Nếu thêm protocol length, validate length trước arithmetic/allocate; không copy length không tin cậy.

## 8. Validation theo thứ tự và taxonomy lỗi

Validation trước mọi side effect. Check magic/version/header, checksum, decode unsigned field, semantic range, sau đó sequence và timestamp. Checksum đúng nhưng nhiệt độ ngoài dải vẫn reject. Frame đúng nhưng duplicate không được tính produced mới. Source gap có thể do malformed frame hoặc transport; không khẳng định tất cả gap do bus làm rơi. Drop RAM full là counter riêng sau validation.

| Input | Kết quả parser | Counter |
|---|---|---|
| Checksum sai | reject frame | invalid +1 |
| seq lặp hoặc giảm | reject | invalid +1 |
| Timestamp giảm trong session | reject | invalid +1 |
| Source seq79 →81 | accept seq81 | gaps +1, produced +1 |
| Queue full, frame valid | reject enqueue | produced +1, dropped +1 |
| EOF 7 byte | partial không thành sample | invalid +1 |

Produced trong bài là số frame qua toàn bộ validation kể cả khi queue full, không phải tổng physical conversions, không đếm invalid. Muốn báo tỉ lệ invalid, denominator cần biết complete frame attempts và incomplete từ transport. Một event có thể liên quan gap và invalid nhưng không cộng tất cả thành số mất vì có overlap. Source mất trước adapter không luôn có bằng chứng nếu device thiếu seq. Counter 64-bit chỉ đủ cho phạm vi run; production cần overflow policy và snapshot nhất quán. Assertion kết thúc test khi invariant hỏng; application production trả trạng thái cụ thể, giảm chức năng, báo health và supervisor xử lý theo contract.

## 9. Ring buffer: từ CAP đến thứ tự FIFO

Queue gồm mảng struct sample kích thước CAP, head trỏ index phần tử cũ nhất, used đếm số chờ. Khi enqueue, tail=(head+used)%CAP chỉ hợp lệ để ghi khi used<CAP. Nếu used=0, head không nhất thiết 0. Nếu used=CAP, tail=head nhưng không phải slot rỗng; không phân biệt full/empty chỉ bằng hai pointer trùng nhau. Pop batch n tăng head modulo CAP và giảm used; T43 peek trước, pop sau commit. Peak theo dõi occupancy tối đa.

Ví dụ CAP8 để tính tay; chương trình dùng 64. Head6, used4, queue chứa seq10..13 ở slot6,7,0,1. Writer reserve 3 record, giữ head khi write. Nếu write hai record rồi lỗi, chưa ack, không record nào mất khỏi queue. Commit đủ 3 thì head đi tới1, used1 còn seq13. Enqueue seq14 tại slot2. FIFO giữ dù địa chỉ vật lý vòng tròn.

```formula
Ban đầu :: head = 6; used = 4; tail = (6 + 4) mod 8 = 2 :: seq10,11,12,13 ở slot6,7,0,1.
Reserve :: n = 3; head = 6; used = 4 :: Writer peek, không pop.
Commit :: head = (6 + 3) mod 8 = 1; used = 4 − 3 = 1 :: seq13 đứng đầu.
Enqueue :: tail = (1 + 1) mod 8 = 2 :: seq14; used tăng thành 2.
```

Copy record value làm ownership rõ. Nếu record có pointer, assignment struct chỉ shallow copy; caller free gây use-after-free. Chọn fixed-size fields hoặc ownership chuyển giao, reference count, cleanup. Với producer/consumer thật, publish used cần synchronization; không biến code tuần tự thành multi-thread chỉ bằng thêm pthread_create. Không coi head/tail arithmetic đúng là concurrency đúng.

## 10. Bất biến dữ liệu: định nghĩa chính xác "mất"

Mọi record hợp lệ produced nằm một trong ba loại: ack persisted, queued (kể cả in-flight chưa ack), hoặc drop full. Retention xóa segment đã persisted sau commit mới; khác drop, không giảm persisted. Số retained = persisted − retired nếu không có lỗi retention chưa đối soát. In-flight không cộng riêng vì vẫn ở queue. Invalid ngoài produced.

```formula
Conservation :: P = C + Q + D :: produced, cumulative committed, queue, dropped cùng session.
Giới hạn :: 0 ≤ Q ≤ 64; 0 ≤ retired ≤ C :: Queue không vượt trần.
Retention :: R = C − retired :: Record còn trong segment sau prune thành công.
Fault run :: 81 = 65 + 0 + 16 :: 81 produced, 16 drop, 3 invalid riêng.
```

Một reader có thể thấy produced mới nhưng q.used cũ nếu snapshot không đồng bộ. T43 tuần tự assert mỗi enqueue/ack. Fault run: sau 16 mẫu đầu, storage fail khi ghi 11 byte part; cleanup xong không pop. Source tiếp tục tới seq79, cap64 nhận seq0..63, drop64..79. Sau drain C64, Q0, D16, P80. Frame hỏng seq80, duplicate79, valid81 và EOF dở82: P81, C65, D16, invalid3, source gaps1 (79→81). Retention xóa 32 record cũ, còn 33 = seq32..63 và seq81. Không nói mất 48 vì 32 retired theo policy đã từng commit.

Nếu storage uncertain sau rename, model giữ record chờ nếu chưa ack, có thể file đã hiện diện. Invariant logic chỉ nói chưa ack không khẳng định disk thiếu record. Restart reconciliation cần kiểm identity trước retry; T44 đưa recovering. Không retry blind để tuyên bố exactly-once.

## 11. Thiết kế backpressure theo năng lực thực tế

Queue hữu hạn không hấp thụ outage vô hạn. Sampling 10Hz và writer chậm 5s, 50 mẫu mới nếu source đều. Từ queue rỗng CAP64 đủ chứa lý tưởng. Nếu used32 chỉ còn 32 slot, khoảng 18 mẫu drop tùy phase. Khi storage hồi phục, drain throughput cần lớn hơn arrival thì backlog mới giảm.

```formula
Trống :: 64 − 32 = 32 record :: Bắt đầu với used32.
Outage 5 s :: 10 × 5 = 50 record :: Nguồn đều, giả định phase.
Drop gần đúng :: max(0, 50 − 32) = 18 record :: Không consumer trong outage.
Drain net :: 60 − 10 = 50 record/s :: Backlog64 hết sau ≈1.28s nếu tốc độ đều.
```

Drop newest giữ record accepted/history cũ nhưng monitor real-time có thể backlog stale. Drop oldest ưu tiên freshness, phá guarantee accepted history. Blocking upstream có ích nếu producer hiểu flow control, nhưng MCU UART có thể vẫn gửi đến tty buffer overflow. Throttle/lower sampling nếu sensor điều khiển được. Bounded queue giới hạn một vùng RAM; kernel buffers, page cache, stack, allocation, logging và metadata có budget riêng. Target phải đo RSS, VmHWM hoặc memory accounting, không suy sizeof(queue) là RAM process.

Batch lớn giảm số fsync trên mỗi record nhưng tăng thời gian chờ và số uncommitted lúc power loss. Batch nhỏ tăng overhead và write amplification. Chọn batch count + max age. Replay đủ 16 thì commit, không timer. Tại 10Hz, sample đầu t0 tới sample15 t1.5s; deadline durability500ms không đạt nếu chỉ count. T43 phân biệt throughput replay với real-time deadline.

## 12. Concurrency: tách acquisition khỏi disk I/O

Fixture tuần tự dễ kiểm, trên board fsync có thể blocking dài do filesystem, flash controller, GC, writeback, thermal hoặc busy. Nếu sampling thread chờ sync mỗi lần sẽ trễ deadline, khó đọc driver buffer. Architecture tách acquisition worker và writer worker, bounded FIFO. Writer reserve một batch đầu hoặc copy snapshot trong lock rồi unlock làm I/O. Producer chỉ append khi policy cho phép, không overwrite batch reserve. Writer commit xong lock lại, kiểm token/generation/head, ack n. Một consumer đơn giản hóa ordering; nhiều writer commit out-of-order cần protocol chứ không chỉ mutex.

SPSC ring có thể dùng atomics acquire/release đúng contract; code T43 dùng shared head/used không thread-safe. Volatile không mutual exclusion hay synchronization. Condition variable phải loop kiểm predicate trong mutex do spurious wakeup/state change. Producer signal empty→nonempty; writer wait timeout tới flush deadline; shutdown đánh thức cả hai. Không giữ queue lock trong fsync vì producer bị block. Nếu chưa chứng minh lock-free, mutex dễ review hơn.

Sensor IRQ đẩy dữ liệu qua driver FIFO, application schedule đọc; backlog có mỗi tầng. DMA buffer ownership/coherency là driver xử lý. App không giả định MMIO trực tiếp nhanh và an toàn. Latency measure cần acquisition, queued, writer start, commit done (T40). Nếu deadline miss, xem scheduler, source buffers và disk latency riêng, không sửa queue size mà thiếu bằng chứng.

## 13. write(), short write và error propagation

Write(fd, buf, len) yêu cầu tối đa len byte. Return dương là số byte nhận lần đó, có thể ít hơn len. −1 lỗi, errno mới có ý nghĩa. Interrupt trước ghi byte có thể EINTR; nếu đã ghi, có thể return số byte. Không replay cả buffer sau short write, append lặp prefix làm hỏng frame. Tăng pointer khi n>0, giảm remaining; 0 với len>0 xử lý không-progress tránh loop. EINTR retry phần còn lại. EAGAIN với fd nonblocking chờ readiness/deadline; ENOSPC/EIO/EDQUOT báo fail, không loop retry mãi. Fixture regular file và kiểm EINTR, short write, mock ENOSPC.

```formula
Yêu cầu :: remaining = 24; offset = 0 :: Một wire record.
EINTR :: remaining = 24; offset = 0 :: Không tiến pointer.
Ghi 7 :: remaining = 17; offset = 7 :: Prefix 7 byte.
Ghi 4 :: remaining = 13; offset = 11 :: Mock đạt ngưỡng.
ENOSPC :: return failure; queue unchanged :: Part dở, không phải một record persisted.
```

Lỗi sau partial write nghĩa destination đã thay đổi. Không giả định false return rollback. Append trực tiếp vào active file, prefix cuối ở đó; retry append toàn record tạo stream sai. Có thể dùng length/checksum, recovery scan boundary cuối, truncate chỉ với ownership/policy rõ. Fixture part riêng per batch, fail trước rename cleanup đúng known temp và fsync dir. Queue giữ nguyên; retry tạo part mới cùng ID trong run độc quyền. Close có thể báo lỗi; trên Linux không retry close(fd) khi lỗi vì số fd có thể giải phóng và tái sử dụng. Fixture set fd=-1 nếu close fail. Fsync lỗi không ack; cleanup lỗi namespace thì stop/reconcile. Production bounded retry/backoff.

## 14. Internal mechanism: VFS, page cache và block I/O

Nhớ T11: user gọi write, libc chuyển syscall; kernel tìm struct file theo fd, kiểm mode, length, offset, dispatch operation. Đọc Linux v6.12 fs/read_write.c: ksys_write, vfs_write và new_sync_write/write_iter tùy filesystem. Nhiều regular file buffered đi qua page cache: kernel copy từ user buffer vào cache, đánh dirty, FS cập nhật mapping/metadata rồi writeback sau. Direct I/O, DAX, NFS, pseudo file khác; không phải mọi write vào page cache. Read sau write có thể lấy cache, không chứng minh block device đã flush. VFS không hiểu temperature record; app định nghĩa byte stream.

```flow
Userspace buffer | write syscall: fd, pointer, length.
VFS | Kiểm file và dispatch operations; có thể partial hoặc lỗi.
Filesystem | Buffered I/O thường cập nhật page cache dirty và metadata.
Writeback | Map block/extent, submit I/O theo FS/block stack.
Device | Controller/cache/media, flush semantics phụ thuộc hệ thống.
fsync | Filesystem-specific sync; kiểm status và namespace riêng.
```

Trong fs/sync.c, vfs_fsync_range chuyển file_operations fsync; filesystem quyết định dữ liệu, metadata/journal và writeback. Source đúng tag/config, không áp ext4 cho XFS hoặc raw flash. Journaling bảo vệ cấu trúc filesystem theo mode, không làm record application transactional. File extent đầy đủ nhưng nội dung dở vẫn cần app nhận ra. Block layer có flush/FUA tùy device; flash có FTL, wear-leveling, volatile caches. Mất điện đột ngột, thiết bị không tôn trọng flush phá giả định. Fsync không bảo đảm tuyệt đối mọi power loss; test target storage stack và phương pháp power-loss được phép.

## 15. fsync, fdatasync và namespace durability

### Ba mốc khác nhau

A: write trả đủ bytes. B: fsync(file_fd) thành công, theo hợp đồng FS/device chuyển dirty data và metadata xuống storage, trả lỗi phát hiện. C: tên file/namespace có durability riêng. File mới hoặc rename, chỉ fsync file không đủ đảm bảo directory entry survive crash. Fsync(directory_fd) trên filesystem hỗ trợ đồng bộ directory. Fdatasync có thể bỏ metadata không cần đọc dữ liệu nhưng vẫn cần file size/metadata liên quan. FS không support dir fsync hoặc tmpfs có contract khác, không lờ lỗi. Lab temp host có thể overlay/tmpfs; PASS là syscall trả thành công trong môi trường đó, không đo survive mất điện.

| Operation | Kết luận được | Không được suy |
|---|---|---|
| write đủ n | Kernel nhận n bytes theo FD | Durable sau mất điện |
| read lại đúng | Nội dung hiện tại đọc được | Dữ liệu rời cache |
| fsync(file) OK | Mốc file sync theo FS/device | Tên mới chắc chắn survive |
| rename OK | Namespace atomic cùng FS | Transaction app hoặc durable |
| fsync(dir) OK | Mốc namespace theo FS hỗ trợ | Exactly-once, mọi hardware tin cậy |

Mất nguồn khi 64 record queue chưa ack: 64 là số admitted chưa ack tối đa trong RAM, không phải bound total physical samples lost: còn parser partial, source FIFO, upstream drop, retire, storage lỗi và event chưa nhận. Khi khỏe và flush count/time bounded, chứng minh bằng timing thật, đầy policy/failure domain. Fsync không bounded, không cam kết deadline chỉ batch size. Counter RAM mất reboot; durable metadata/event identity riêng nếu cần cumulative drops xuyên reboot.

## 16. Segment commit protocol: pop sau ack

Immutable segment batch16 hoặc ít hơn khi shutdown. Tên seg-%08u.part, seg-%08u.bin. Mở directory tạm riêng, openat O_EXCL để không append part cũ, quyền0600, O_CLOEXEC tránh fd thừa hưởng exec. Không user-supplied pathname, một writer, không dùng lại identity xuyên restart. File sync trước publish, close kiểm lỗi, rename cùng directory, dir sync rồi ack.

```flow
Peek n records | Queue giữ nguyên, in-flight thuộc Q.
Create .part | Cùng directory với tên đích; O_EXCL, file mới.
write_all + fsync | Encode mỗi record, kiểm mọi write, sync file, close.
rename .part → .bin | Tên publish atomic namespace, chưa ack.
fsync directory | Thành công mới committed.
Ack + prune | Pop n, persisted += n, retention, lỗi sau publish reconcile.
```

Write fail ENOSPC sau11 byte: close, unlink đúng part, sync dir, trả lỗi ban đầu nếu cleanup thành công. Queue không đổi. Dir fsync lỗi sau rename ambiguous: tên có thể hiện hoặc không survive crash. Không gọi lại commit cùng sequence vô điều kiện; bin có thể chứa batch. Stop/reconcile, đọc manifest/segment ID/checksum, recovery idempotent. Fixture -2 và uncertain, chưa boot recovery; drain assertion bắt test fail. Rename fail trên local FS cleanup part; network FS có thể ambiguous hơn, fixture không hỗ trợ arbitrary NFS/multiple writer.

Renameat thường thay target đã tồn tại. Unique monotonic name trong directory mới là invariant quan trọng. Hệ thống thật không dựa counter reset; dùng run ID, persistent allocator, no-clobber (Linux renameat2 RENAME_NOREPLACE nếu hỗ trợ) hoặc transaction store. Atomic namespace không transaction nhiều file; index riêng và segment riêng phải reconcile. Không tuyên bố exactly-once từ rename và fsync.

## 17. Storage format, rotation và disk limits

Segment n ×24 byte, tối đa16×24=384 byte payload. Production có header format version, count, first/last seq, source ID, checksum tổng/footer để nhận biết missing full record, reorder. Lab chỉ per-record checksum và oracle count, không biết nguyên record bị mất nếu thiếu manifest. File size không chia hết24 là torn tail; chia hết chưa chắc record valid. Binary nhỏ; NDJSON dễ debug nhưng variable length, escaping, partial newline và versioning cần contract. SQLite phù hợp query/transactions nếu profile chấp nhận; không luôn tốt hơn.

Rotation giữ KEEP3 segment, xóa oldest sau batch mới ack. Lúc commit thứ tư có 4 committed trước prune; khi ghi part có 3+1. Prune fail model stop, không tạo file thứ năm. Bound payload; FS block allocation, journal, metadata, reserved blocks ảnh hưởng usage. Disk budget thực cần statvfs, quota, headroom, ENOSPC/EDQUOT; không fill disk thật để thử.

```formula
Một batch :: 16 × 24 = 384 B :: Payload tối đa một segment.
Steady retention :: 3 × 384 = 1152 B :: Tối đa 48 full records.
Transient :: 4 × 384 = 1536 B :: 3 committed + part hoặc 4 committed.
Replay :: frac(10000;16) = 625 segment :: 622 retired, 3 còn.
Retired :: 622 × 16 = 9952 record :: Cumulative persisted10000, retained48.
```

Rotation theo kích thước đổi thời lượng lưu nếu rate đổi. Muốn giữ24h tính rate, overhead, time partition, max file size, cap bytes, expiry, endurance. Xóa file đang mở không nhất thiết giải phóng block ngay vì inode còn reference; scanner close trước prune. Log khác không capped cũng gây đầy. Commit trước prune giữ history cũ nếu write mới fail nhưng cần headroom. Prune trước commit có thể giải phóng chỗ nhưng intentional retention giảm nếu commit fail. ADR ghi trade-off.

## 18. Phát hiện record cuối dở và crash-consistency

Scanner đọc đủ WIRE byte bằng loop, EINTR, EOF. EOF used0 CLEAN (file rỗng caller quyết định hợp lệ); EOF used>0 TORN. Decode fail hoặc seq không tăng INVALID. Read lỗi IO_ERROR. File55 byte: 2 record24 và7 tail. Scanner đọc record0,1, checksum đúng, EOF7 → TORN count2,last1. Byte trong record1 lỗi, scanner dừng INVALID count1; không quét qua tuyên bố valid sau lỗi. Phân biệt torn tail và corruption giữa file. Scanner chỉ kiểm seq tăng trong segment, không cross-session identity/timestamp khi readback. Replay dùng oracle batch first/last/count kiểm đủ sequence (seq tăng nghiêm ngặt, count khớp toàn dải liên tục); kiểm checksum/range nhưng không so sánh riêng timestamp và temperature của từng mẫu với nguồn độc lập.

```formula
Kích thước :: 2 × 24 + 7 = 55 B :: Fixture tail.
Valid prefix :: 2 × 24 = 48 B :: Nếu hai record qua decode/thứ tự.
Tail dở :: 55 − 48 = 7 B :: TORN, không tự biến thành valid.
```

Recovery thật enumerate đúng directory và known file names, không follow symlink tùy tiện; validate header/manifest/version/source/run/checksum/count, phân loại part orphan, bin chưa ack, quarantine hoặc recover theo policy và audit. Dùng copy trước sửa. Append active log có thể truncate tới good boundary sau khi xác minh toàn prefix và quyền exclusive; không truncate file thật theo phỏng đoán. Fixture chỉ phát hiện, không reboot/dedup hoặc tự sửa. T44 startup scan, restart identity, retry và recovering.

## 19. Event loop, IPC và poll

Readiness không completion. Poll(fd, events, timeout) trả event/lỗi/timeout. POLLIN nghĩa có thể đọc, nonblocking/concurrency có thể đổi trước read; xử lý EAGAIN. POLLHUP có thể đồng thời POLLIN: pipe writer đóng, bytes pending; đọc còn rồi read0 mới EOF. Break khi HUP mất dữ liệu cuối. POLLERR/POLLNVAL lỗi khác, kiểm theo loại device. UART read0 không luôn EOF (termios MIN/TIME có thể timeout), adapter định nghĩa. Stream socket/pipe read0 EOF theo semantics. Poll timeout không chính xác tuyệt đối do scheduler/clock granularity. Regular file thường ready, không dùng POLLOUT chứng minh fsync không block.

Fixture viết 2 frame +7 byte vào pipe nhỏ55 trước đóng writer, poll-read chunk31 tới EOF. Input nhỏ không block producer; write-before-read workload lớn có thể deadlock do pipe capacity. Read 31 → record0 +7 byte record1; 24 tiếp → hoàn thành record1 +7 partial record2 (chunk thực có thể khác). Test 2 persisted, 1 invalid. IPC thật, không actual UART. Adapter dùng file replay, PTY T07, pipe, serial raw thích hợp; không truy cập thiết bị người khác.

Service thực event loop source fd, timerfd/timeout tới flush deadline, shutdown fd (signalfd/self-pipe), health snapshot. Writer riêng wakeup condition variable hoặc eventfd; eventfd counter không truyền sample, data vẫn queue. Poll dùng absolute monotonic deadline tính remaining mỗi retry tránh EINTR kéo deadline. Source ID/timestamp xác nhận trước queue.

## 20. Shutdown, lifecycle và workload

### Dừng có kế hoạch khác crash

SIGTERM báo dừng. Handler không gọi printf, malloc hoặc khóa mutex tùy tiện vì không async-signal-safe. Dù fsync nằm trong danh sách async-signal-safe POSIX, nó có thể blocking và không phải nơi phù hợp để điều phối lifecycle. Chọn handler tối giản. Thiết kế thread sigwait/signalfd với block signal trước tạo threads, hoặc cờ sig_atomic_t/self-pipe phù hợp. Event loop transition STOPPING. Stop source, đóng input theo contract, drain complete records đã nhận, partial invalid, flush queue tới deadline, sync/close. Disk lỗi, không retry mãi; báo queued chưa ack, exit theo supervisor. Deadline không tự hủy syscall fsync blocked; worker/process isolation và supervisor timeout phù hợp. Abrupt kill/mất nguồn không đảm bảo RAM.

Fixture không signal handler, không daemon. Finish tại EOF hữu hạn, drain cuối, cleanup directory riêng. Assert output, không SIGTERM/reboot/power cut. Test plan cho T44. Environment Linux libc, compiler và temp filesystem hỗ trợ openat/renameat/fsync; không skip durability rồi báo PASS.

### Đo workload

Throughput = số record processed chia elapsed. Replay10.000 nhanh nhất (không sleep synthetic timestamp), gồm encode/feed, 625 commit/readback và rotation. Clock MONOTONIC đo quanh replay, elapsed đổi theo FS/device/CPU/cache. Peak assert ≤64. Payload sizeof(queue.items) in thực tế, có thể1536 byte khi struct size24; ABI target khác. Nếu có /usr/bin/time -v đo peak RSS cùng environment; Linux /proc/PID/status VmHWM trên run dài. RSS không là mọi kernel page cache. Không lấy host làm SLA board.

Throughput không nói p99 acquisition→commit (T40). Cần timestamp thực từng sample, percentile và count missing/censored. Tốc độ fixture100ms synthetic. Target10Hz cần adapter thật/replay rate-controlled, workload disk/scheduler được phép, log event, kiểm drops/deadline. Không tạo pressure production.


## 21. Source C hoàn chỉnh và Makefile

Chương trình tự chứa để học, không phải daemon production. Chạy trong bản sao thư mục labs/t43 từ gói lab. Code tạo thư mục tạm riêng, không nhận đường dẫn thiết bị. Chỉ cleanup file do chương trình đặt tên. Khi assertion fail, thư mục tạm có thể còn để phân tích. Không build NDEBUG: một số thao tác nằm trong assert và compiler guard từ chối build. Production không đặt side effect vào assert; kiểm return và xử lý error riêng.

### gateway.c

```c
#define _POSIX_C_SOURCE 200809L
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <poll.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#ifdef NDEBUG
#error "This teaching fixture requires assertions"
#endif

enum { WIRE = 24, CAP = 64, BATCH = 16, KEEP = 3 };
struct sample { uint32_t seq; uint64_t ms; int32_t milli; };
struct queue { struct sample items[CAP]; size_t head, used, peak; };
struct counters { uint64_t produced, persisted, dropped, invalid, retired; };
struct parser {
    unsigned char bytes[WIRE];
    size_t used;
    bool have_last;
    uint32_t last;
    uint64_t last_ms, gaps;
};
struct gateway {
    struct queue q;
    struct counters c;
    struct parser p;
    int dir;
    unsigned next, oldest;
    size_t retained[KEEP + 1];
    bool uncertain;
};
struct fault { unsigned calls; size_t sent; bool short_io, enospc; };

static void put_le(unsigned char *p, uint64_t v, size_t n)
{
    for (size_t i = 0; i < n; ++i) p[i] = (unsigned char)(v >> (8*i));
}
static uint64_t get_le(const unsigned char *p, size_t n)
{
    uint64_t v = 0;
    for (size_t i = 0; i < n; ++i) v |= (uint64_t)p[i] << (8*i);
    return v;
}
static uint32_t checksum(const unsigned char *p, size_t n)
{
    uint32_t h = UINT32_C(2166136261);
    for (size_t i = 0; i < n; ++i) h = (h ^ p[i]) * UINT32_C(16777619);
    return h;
}
static void encode(unsigned char b[WIRE], struct sample s)
{
    b[0] = 'E'; b[1] = 'L'; b[2] = 1; b[3] = 1;
    put_le(b + 4, s.seq, 4);
    put_le(b + 8, s.ms, 8);
    put_le(b + 16, (uint32_t)s.milli, 4);
    put_le(b + 20, checksum(b, 20), 4);
}
static bool decode(const unsigned char b[WIRE], struct sample *s)
{
    if (b[0] != 'E' || b[1] != 'L' || b[2] != 1 || b[3] != 1 ||
        get_le(b + 20, 4) != checksum(b, 20)) return false;
    uint64_t raw = get_le(b + 16, 4);
    int64_t val = raw > INT32_MAX ? (int64_t)raw - INT64_C(4294967296)
                                 : (int64_t)raw;
    if (val < -40000 || val > 125000) return false;
    *s = (struct sample){ (uint32_t)get_le(b + 4, 4), get_le(b + 8, 8), (int32_t)val };
    return true;
}
static void invariant(const struct gateway *g)
{
    assert(g->q.used <= CAP && g->q.peak <= CAP);
    assert(g->c.produced == g->c.persisted + g->q.used + g->c.dropped);
    assert(g->c.retired <= g->c.persisted);
}
static void ingest(struct gateway *g, struct sample s)
{
    ++g->c.produced;
    if (g->q.used == CAP) ++g->c.dropped;
    else {
        size_t tail = (g->q.head + g->q.used) % CAP;
        g->q.items[tail] = s;
        ++g->q.used;
        if (g->q.used > g->q.peak) g->q.peak = g->q.used;
    }
    invariant(g);
}
static void feed(struct gateway *g, const unsigned char *p, size_t n)
{
    while (n) {
        size_t take = WIRE - g->p.used;
        if (take > n) take = n;
        memcpy(g->p.bytes + g->p.used, p, take);
        g->p.used += take; p += take; n -= take;
        if (g->p.used != WIRE) continue;
        struct sample s;
        bool ok = decode(g->p.bytes, &s);
        g->p.used = 0;
        if (!ok || (g->p.have_last && (s.seq <= g->p.last || s.ms < g->p.last_ms))) {
            ++g->c.invalid;
            continue;
        }
        if (g->p.have_last) g->p.gaps += (uint64_t)s.seq - g->p.last - 1;
        g->p.have_last = true; g->p.last = s.seq; g->p.last_ms = s.ms;
        ingest(g, s);
    }
}
static void finish(struct gateway *g)
{
    if (g->p.used) { ++g->c.invalid; g->p.used = 0; }
}
static struct sample fixture(uint32_t seq)
{
    return (struct sample){seq, (uint64_t)seq * 100, 25000 + (int32_t)(seq % 500)};
}

static ssize_t writer(int fd, const void *buf, size_t len, struct fault *f)
{
    if (!f) return write(fd, buf, len);
    ++f->calls;
    if (f->short_io && f->calls == 1) { errno = EINTR; return -1; }
    if (f->enospc && f->sent >= 11) { errno = ENOSPC; return -1; }
    if (f->short_io && len > 7) len = 7;
    if (f->enospc && len > 11 - f->sent) len = 11 - f->sent;
    ssize_t n = write(fd, buf, len);
    if (n > 0) f->sent += (size_t)n;
    return n;
}
static int write_all(int fd, const unsigned char *buf, size_t len, struct fault *f)
{
    while (len) {
        ssize_t n = writer(fd, buf, len, f);
        if (n > 0) { buf += (size_t)n; len -= (size_t)n; }
        else if (n < 0 && errno == EINTR) continue;
        else { if (n == 0) errno = EIO; return -1; }
    }
    return 0;
}
static void name(char out[32], unsigned i, const char *suffix)
{
    int n = snprintf(out, 32, "seg-%08u.%s", i, suffix);
    assert(n > 0 && n < 32);
}
/* 0: nothing to do or committed; -1: pre-rename failure; -2: stop/reconcile.
 * Single writer in a new private directory; no concurrent access or restart.
 */
static int commit(struct gateway *g, size_t n, struct fault *f)
{
    if (g->uncertain) { errno = EIO; return -2; }
    if (!n) return 0;
    assert(n <= BATCH && n <= g->q.used && g->next - g->oldest <= KEEP);
    char tmp[32], final[32];
    name(tmp, g->next, "part"); name(final, g->next, "bin");
    int fd = openat(g->dir, tmp, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0600);
    if (fd < 0) return -1;
    for (size_t i = 0; i < n; ++i) {
        unsigned char b[WIRE];
        encode(b, g->q.items[(g->q.head + i) % CAP]);
        if (write_all(fd, b, sizeof b, f) < 0) goto failed;
    }
    if (fsync(fd) < 0) goto failed;
    if (close(fd) < 0) { fd = -1; goto failed; }
    fd = -1;
    if (renameat(g->dir, tmp, g->dir, final) < 0) goto failed;
    /* Name may now exist, but commit evidence is not established until dir fsync. */
    if (fsync(g->dir) < 0) { g->uncertain = true; return -2; }
    g->retained[g->next % (KEEP + 1)] = n;
    ++g->next;
    g->q.head = (g->q.head + n) % CAP;
    g->q.used -= n;
    g->c.persisted += n;
    invariant(g);
    if (g->next - g->oldest > KEEP) {
        char old[32]; name(old, g->oldest, "bin");
        if (unlinkat(g->dir, old, 0) < 0 || fsync(g->dir) < 0) {
            g->uncertain = true;
            return -2;
        }
        g->c.retired += g->retained[g->oldest % (KEEP + 1)];
        ++g->oldest;
    }
    return 0;
failed: {
        int saved = errno;
        if (fd >= 0) (void)close(fd);
        if (unlinkat(g->dir, tmp, 0) < 0 || fsync(g->dir) < 0) {
            g->uncertain = true; return -2;
        }
        errno = saved;
        return -1;
    }
}
static void drain(struct gateway *g, struct fault *f)
{
    while (g->q.used) {
        size_t n = g->q.used < BATCH ? g->q.used : BATCH;
        assert(commit(g, n, f) == 0);
    }
}
enum scan_state { CLEAN, TORN, INVALID, IO_ERROR };
/* Read exact records without casting a byte array to a struct. No repair. */
static enum scan_state scan(int fd, uint32_t *first, uint32_t *last, size_t *count)
{
    unsigned char b[WIRE];
    size_t used = 0; *count = 0;
    for (;;) {
        ssize_t n = read(fd, b + used, sizeof b - used);
        if (n == 0) return used ? TORN : CLEAN;
        if (n < 0) { if (errno == EINTR) continue; return IO_ERROR; }
        used += (size_t)n;
        if (used != sizeof b) continue;
        struct sample s;
        if (!decode(b, &s) || (*count && s.seq <= *last)) return INVALID;
        if (!*count) *first = s.seq;
        *last = s.seq; ++*count; used = 0;
    }
}
static void verify_retained(struct gateway *g, uint32_t expected_first, uint32_t expected_last)
{
    uint32_t prev = 0;
    bool have = false;
    size_t total = 0;
    for (unsigned i = g->oldest; i < g->next; ++i) {
        char file[32]; name(file, i, "bin");
        int fd = openat(g->dir, file, O_RDONLY | O_CLOEXEC);
        assert(fd >= 0);
        uint32_t first, last; size_t count;
        assert(scan(fd, &first, &last, &count) == CLEAN && count > 0);
        assert(close(fd) == 0);
        if (!have) assert(first == expected_first);
        else assert(first > prev);
        prev = last; have = true; total += count;
    }
    assert(have && prev == expected_last);
    assert(total == g->c.persisted - g->c.retired);
}
static void feed_fixture(struct gateway *g, uint32_t i)
{
    unsigned char b[WIRE]; encode(b, fixture(i));
    /* Deterministic split, cycling every possible internal boundary. */
    size_t split = 1 + i % (WIRE - 1);
    feed(g, b, split); feed(g, b + split, WIRE - split);
}
static void report(const char *label, const struct gateway *g)
{
    printf("%s produced=%" PRIu64 " persisted=%" PRIu64 " queued=%zu dropped=%" PRIu64
           " invalid=%" PRIu64 " retired=%" PRIu64 " peak=%zu segments=%u\n",
           label, g->c.produced, g->c.persisted, g->q.used, g->c.dropped,
           g->c.invalid, g->c.retired, g->q.peak, g->next - g->oldest);
}
static void verify_batch(const struct gateway *g, uint32_t last_seq)
{
    char file[32]; name(file, g->next - 1, "bin");
    int fd = openat(g->dir, file, O_RDONLY | O_CLOEXEC);
    assert(fd >= 0);
    uint32_t first, last; size_t count;
    assert(scan(fd, &first, &last, &count) == CLEAN);
    assert(count == BATCH && first == last_seq - BATCH + 1 && last == last_seq);
    assert(close(fd) == 0);
}
static void replay(struct gateway *g)
{
    struct timespec a, b;
    assert(clock_gettime(CLOCK_MONOTONIC, &a) == 0);
    for (uint32_t i = 0; i < 10000; ++i) {
        feed_fixture(g, i);
        if (g->q.used == BATCH) {
            assert(commit(g, BATCH, NULL) == 0);
            verify_batch(g, i);
        }
    }
    finish(g); drain(g, NULL); invariant(g);
    assert(g->c.produced == 10000 && g->c.persisted == 10000 &&
           g->c.dropped == 0 && g->c.invalid == 0 && g->q.peak == BATCH);
    assert(g->p.gaps == 0 && g->next == 625 && g->next - g->oldest == KEEP);
    assert(g->c.retired == 9952);
    verify_retained(g, 9952, 9999);
    assert(clock_gettime(CLOCK_MONOTONIC, &b) == 0);
    double seconds = (double)(b.tv_sec - a.tv_sec) + (double)(b.tv_nsec - a.tv_nsec) / 1e9;
    report("REPLAY", g);
    printf("elapsed=%.6f s, queue_payload=%zu B, wire=%d B, optional RSS via /usr/bin/time\n",
           seconds, sizeof g->q.items, WIRE);
}
static void faults(struct gateway *g)
{
    for (uint32_t i = 0; i < BATCH; ++i) feed_fixture(g, i);
    struct fault f = {.short_io=true, .enospc=true};
    assert(commit(g, BATCH, &f) == -1 && errno == ENOSPC);
    assert(g->q.used == BATCH && g->c.persisted == 0 && !g->uncertain);
    assert(f.sent == 11);
    char file[32]; name(file, 0, "part");
    assert(faccessat(g->dir, file, F_OK, 0) == -1 && errno == ENOENT);
    for (uint32_t i = BATCH; i < 80; ++i) feed_fixture(g, i);
    assert(g->q.used == CAP && g->c.dropped == 16);
    struct fault recover = {.short_io=true};
    drain(g, &recover);
    assert(g->c.persisted == 64 && g->c.retired == 16 && recover.calls > 1);
    verify_retained(g, 16, 63);
    /* Invalid checksum, duplicate, and missing tail count separately. */
    unsigned char b[WIRE]; encode(b, fixture(80)); b[9] ^= 1;
    feed(g, b, WIRE); feed_fixture(g, 79); feed_fixture(g, 81);
    encode(b, fixture(82)); feed(g, b, 7); finish(g);
    drain(g, NULL);
    assert(g->c.invalid == 3 && g->p.gaps == 1 && g->c.persisted == 65 &&
           g->c.produced == 81 && g->c.retired == 32 && g->q.peak == 64);
    verify_retained(g, 32, 81);
    report("FAULT", g);
    puts("PASS: EINTR, short write, staged ENOSPC, FIFO, malformed/duplicate/EOF");
}
static void pipe_case(struct gateway *g)
{
    int p[2]; assert(pipe(p) == 0);
    unsigned char bytes[2 * WIRE + 7];
    encode(bytes, fixture(0)); encode(bytes + WIRE, fixture(1));
    unsigned char b[WIRE]; encode(b, fixture(2)); memcpy(bytes + 2*WIRE, b, 7);
    assert(write_all(p[1], bytes, sizeof bytes, NULL) == 0);
    assert(close(p[1]) == 0);
    for (;;) {
        struct pollfd x = {.fd=p[0], .events=POLLIN};
        int r = poll(&x, 1, 1000);
        if (r < 0 && errno == EINTR) continue;
        assert(r > 0 && !(x.revents & (POLLERR | POLLNVAL)));
        if (x.revents & (POLLIN | POLLHUP)) {
            unsigned char chunk[31];
            ssize_t n = read(p[0], chunk, sizeof chunk);
            if (n < 0 && errno == EINTR) continue;
            assert(n >= 0);
            if (n == 0) break;
            feed(g, chunk, (size_t)n);
        }
    }
    assert(close(p[0]) == 0);
    finish(g); drain(g, NULL);
    assert(g->c.produced == 2 && g->c.persisted == 2 && g->c.invalid == 1);
    verify_retained(g, 0, 1); report("PIPE", g);
    puts("PASS: drain readable bytes even on POLLHUP; EOF detects incomplete record");
}
static void codec_case(void)
{
    /* Independent golden vector: Python struct.pack("<2sBBIQi", ...), FNV-1a. */
    const unsigned char golden[WIRE] = {
        0x45, 0x4c, 0x01, 0x01, 0x04, 0x03, 0x02, 0x01,
        0x08, 0x07, 0x06, 0x05, 0x04, 0x03, 0x02, 0x01,
        0xc0, 0x63, 0xff, 0xff, 0x49, 0x42, 0x7e, 0x44
    };
    unsigned char b[WIRE];
    struct sample s = {UINT32_C(0x01020304), UINT64_C(0x0102030405060708), -40000};
    encode(b, s);
    assert(memcmp(b, golden, WIRE) == 0);
    struct sample decoded;
    assert(decode(golden, &decoded) && decoded.seq == s.seq &&
           decoded.ms == s.ms && decoded.milli == s.milli);
    s.milli = 125000; encode(b, s); assert(decode(b, &decoded) && decoded.milli == 125000);
    s.milli = -40001; encode(b, s); assert(!decode(b, &decoded));
    s.milli = 125001; encode(b, s); assert(!decode(b, &decoded));
    memcpy(b, golden, WIRE); b[2] = 2; put_le(b + 20, checksum(b, 20), 4);
    assert(!decode(b, &decoded));
    puts("PASS: independent wire golden vector, signed scaling, bounds, version");
}
static void tail_case(struct gateway *g)
{
    int fd = openat(g->dir, "tail.fixture", O_RDWR | O_CREAT | O_EXCL | O_CLOEXEC, 0600);
    assert(fd >= 0);
    unsigned char b[WIRE];
    for (uint32_t i = 0; i < 3; ++i) {
        encode(b, fixture(i));
        assert(write_all(fd, b, i == 2 ? 7 : WIRE, NULL) == 0);
    }
    assert(lseek(fd, 0, SEEK_SET) == 0);
    uint32_t first, last; size_t count;
    assert(scan(fd, &first, &last, &count) == TORN && count == 2 && first == 0 && last == 1);
    /* Corrupt second complete record, verify scanner fails, not silent repair. */
    assert(lseek(fd, WIRE + 8, SEEK_SET) == WIRE + 8);
    unsigned char bad = 0xff; assert(write_all(fd, &bad, 1, NULL) == 0);
    assert(lseek(fd, 0, SEEK_SET) == 0);
    assert(scan(fd, &first, &last, &count) == INVALID && count == 1);
    assert(close(fd) == 0 && unlinkat(g->dir, "tail.fixture", 0) == 0);
    puts("PASS: 2 complete + 7-byte torn tail; checksum fault stops after first record");
}
int main(int argc, char **argv)
{
    if (argc != 2 || (strcmp(argv[1],"replay") && strcmp(argv[1],"fault") &&
        strcmp(argv[1],"pipe") && strcmp(argv[1],"tail") && strcmp(argv[1],"codec"))) {
        fprintf(stderr, "usage: %s replay|fault|pipe|tail|codec\n", argv[0]); return 2;
    }
    if (!strcmp(argv[1],"codec")) { codec_case(); return 0; }
    char dir[] = "/tmp/elm-t43-XXXXXX";
    assert(mkdtemp(dir));
    struct gateway g = {0};
    g.dir = open(dir, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    assert(g.dir >= 0);
    if (!strcmp(argv[1],"replay")) replay(&g);
    else if (!strcmp(argv[1],"fault")) faults(&g);
    else if (!strcmp(argv[1],"pipe")) pipe_case(&g);
    else tail_case(&g);
    invariant(&g);
    for (unsigned i = g.oldest; i < g.next; ++i) {
        char file[32]; name(file, i, "bin"); assert(unlinkat(g.dir, file, 0) == 0);
    }
    assert(close(g.dir) == 0 && rmdir(dir) == 0);
    return 0;
}
```

### Makefile

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
gateway: gateway.c
	$(CC) $(CFLAGS) $< -o $@
check: gateway
	./gateway codec
	./gateway replay
	./gateway fault
	./gateway pipe
	./gateway tail
clean:
	rm -f gateway
```

## 22. Walkthrough source: xem state thay vì chỉ chạy make

### Encode/decode và oracle

put_le dịch unsigned theo offset, từ low byte tới high byte. get_le OR byte đã chuyển uint64 trước shift; tránh shift kiểu int quá width. Checksum uint32 cho modulo. Decode reject trước khi ghi output. Check signed thông qua int64 trước cast. codec_case lưu golden vector sinh độc lập Python, memcmp toàn bộ24 byte, kiểm negative −40000, positive125000 và hai biên ngoài. Version2, checksum mới đúng vẫn reject. Che golden vector, tính seq bytes/temp bytes trước chạy.

### Feed, ingest và queue

Parser giữ used, copy min rồi đầy gọi decode. Điều kiện short-circuit quan trọng: s chưa khởi tạo nếu decode false; !ok true nên C không evaluate vế sau OR. Check seq tăng và ms không giảm. Sau accept, gaps += delta−1 nếu có last, cập nhật p rồi ingest. Ingest tăng produced, mutate mảng nếu còn chỗ, else dropped++. Vẽ head/tail và invariant. Writer peek theo index head+i modulo CAP, không pop khi write. Không dùng sizeof struct cho file ABI.

### Commit và boundary

commit nhận n ≤16 và ≤used. Openat part theo next, encode từng record vào stack buffer. write_all có nhiều syscall vì fault wrapper. Fsync file, close, rename, fsync dir rồi ack. Next tăng chỉ sau sync. Retained array kích thước4 dùng modulo segment index lưu count; oldest chưa overwrite do invariant tối đa4. Unlink + fsync dir xong mới retired. Nếu prune fail, ack mới đã diễn ra nhưng retention uncertain, không quay lại queue. Production cần kiểm counter wrap, headroom và persistent ID.

### Replay và scanner

Replay mỗi 16 accepted commit; verify_batch đọc lại segment mới, scan checksum/range/seq và independent expected first,last,count. Với seq tăng nghiêm ngặt, count16 và first/last cách15 chứng minh không thiếu/trùng trong batch. Sau 625 batch, verify_retained kiểm 3 file còn và 48 record, seq9952..9999. Elapsed đo quanh replay; không phải sensor latency. Fault hỏng checksum, duplicate và partial EOF sau seq81; tail_case độc lập tạo file 2 record +7 byte, scanner thấy torn, sửa một byte trong file tạm thấy invalid ở record thứ hai.

### Giới hạn

Codec oracle byte independent, replay kiểm seq và decode/range hợp lệ, chưa cross-check từng giá trị với source độc lập. Fault wrapper tạo part với prefix11 và cleanup, không làm disk đầy. Fsync syscall thật, không test power cut. Không thread thật, không chứng minh race-free hoặc deadline khi fsync block. SIGTERM, durable restart, reconcile là T44. Không đổi oracle theo PASS.

## 23. Ba lab hướng dẫn và cách thực hiện

### Lab 1 — ABI, parser và IPC

Linux/WSL2/VM, GCC/Clang, Make; không cần device. Tải gói lab, giải nén bản copy. Dự đoán golden seq 0x01020304 và −40°C, tính offset. Đọc codec_case và pipe_case; trả lời vì sao một read không tương ứng frame và HUP chưa EOF.

```bash
cd labs/t43
make gateway
./gateway codec
./gateway pipe
```

```text
PASS: independent wire golden vector, signed scaling, bounds, version
PIPE produced=2 persisted=2 queued=0 dropped=0 invalid=1 retired=0 peak=2 segments=1
PASS: drain readable bytes even on POLLHUP; EOF detects incomplete record
```

Negative test trong copy: sửa encode seq thành big endian; codec phải fail golden. Khôi phục. Break khi POLLHUP trước đọc; pipe test phải không đạt produced2. Ghi predicted/actual, không sửa assertion để pass. File binary không tự readable bằng cat, dùng golden bytes/decoder và tool hexdump nếu có.

### Lab 2 — Replay 10.000 record, rotation và memory

Trước chạy tính 10000/16, retire, payload cap, peak. Chạy:

```bash
./gateway replay
# Optional: only when GNU time is installed
/usr/bin/time -v ./gateway replay
```

```text
REPLAY produced=10000 persisted=10000 queued=0 dropped=0 invalid=0 retired=9952 peak=16 segments=3
elapsed=<varies> s, queue_payload=<ABI-dependent> B, wire=24 B, optional RSS via /usr/bin/time
```

Ở host biên soạn, đối soát 10.000 sequence bằng verify_batch và 48 record còn. Elapsed thay đổi, ghi output mình. Nếu BATCH8, tính 1250 commit và retained24; cập nhật oracle liên quan, không chỉ đổi test để pass. Đánh giá chi phí sync và RAM; GNU time thiếu thì NOT RUN, không bịa RSS.

### Lab 3 — Fault, tail scanner và source

```bash
./gateway fault
./gateway tail
make check
```

```text
FAULT produced=81 persisted=65 queued=0 dropped=16 invalid=3 retired=32 peak=64 segments=3
PASS: EINTR, short write, staged ENOSPC, FIFO, malformed/duplicate/EOF
PASS: 2 complete + 7-byte torn tail; checksum fault stops after first record
```

Trace writer wrapper: call1 EINTR, ghi7, ghi4, rồi ENOSPC. Commit −1, q.used16, part không còn. Thêm64 mẫu, cap64, drop16. Drain bằng short writer EINTR. Sửa commit trong copy pop trước write hoàn tất, fail invariant/Q16. Tail_case corrupt giữa file và partial tail. Đọc Linux v6.12 fs/read_write.c, fs/sync.c ở Resources; tra write(2), fsync(2), rename(2), poll(2), close(2). Tìm VFS dispatch, ghi local buffered pathway và FS khác. Nếu có strace trong guest riêng:

```bash
strace -f -e trace=write,read,openat,fsync,renameat,unlinkat,poll,close ./gateway fault
```

Trace thấy write thật7/4 và fsync/rename. ENOSPC/EINTR do wrapper user-space đặt errno, không phải kernel write trả lỗi, strace không cần thấy lỗi đó. Phân biệt injection layer. Không trace production hoặc thu dữ liệu cá nhân.

## 24. Debugging scenario: received 10.000 nhưng chỉ còn 48 record

Đồng nghiệp thấy folder 48 record, kết luận gateway mất9952. Không đủ bằng chứng. Xem P,C,Q,D,retired cùng session. Nếu P10000,C10000,Q0,D0,retired9952 ⇒ retained48 theo policy. Nếu C65,Q0,D16,P81,retired32 ⇒ retained33. Hai loại mất history: retention intentional và sample không persisted do full. Nếu folder thực còn30 trong run2, điều tra count, manifest/prune/corruption trước đổ ring.

| Giả thuyết | Dấu hiệu | Phép phân biệt |
|---|---|---|
| Invalid source | invalid/gaps | Golden/checksum/partial EOF, seq nguồn |
| Overflow | dropped, peak=CAP | Inject slow writer, đếm queue |
| Write lỗi trước ack | error phase, queued | ENOSPC, part cleanup và invariant |
| Uncertain sau rename | thiếu commit marker | Stop/reconcile identity, không blind retry |
| Retention | retired + retained = C | Count, segment first/last |
| Corruption | TORN/INVALID hoặc missing | Readback/manifest độc lập |

RCA ghi input sequence, session, config, timing, errno/phase, expected state, actual và test bác giả thuyết. Ví dụ mock ENOSPC sau11 bytes, P16,C0,Q16,D0, cleanup OK. Sau slowdown và recovery P81,C65,Q0,D16. Drop do full khi writer unavailable, không checksum/rotation. Hardware thật cần log nguồn, IRQ/driver timing, storage health, không suy từ fixture.

## 25. Engineering Mindset – Tư duy kỹ sư

### Independent Mode

Thiết kế source_id/session_id và segment manifest count; ADR durability. Tính record chờ cap nhỏ khi writer delay5s. Nếu lỗi sau rename trước dir sync, record thuộc nhóm nào? Nếu chết giữa ack và counter snapshot, dữ liệu nào mất? Vì sao reset counter không chứng minh zero loss xuyên reboot?

Challenge: enqueue 0..47, commit16, enqueue48..79; queue đầy seq16..79, thêm80 drop. Drain không duplicate, kiểm từng segment trước retired bằng expected IDs. Thêm test timestamp giảm và checksum đúng nhưng temp ngoài dải. Viết expected trước code, không AI 25–40 phút. Không sửa source gốc.

### Guided Mode

Hint1: before/after head,used,tail,P,C,D,oldest,next. Hint2: validation → reserve → write/sync/rename → ack → prune; negative mỗi boundary có oracle. Hint3: counter invariant chưa chứng minh FIFO; duplicate một record và thiếu một khác vẫn có thể cân. Dùng expected IDs/count/checksum independent.

### AI-Assisted Mode

Copy prompt: "Review collector C theo contract single-writer, bounded queue, ack chỉ sau file và directory fsync. Chỉ hai counterexample với input, expected state, errno và cách test fixture. Phân biệt lỗi code, model limitation, filesystem assumption. Đừng đưa patch trước prediction. Đối chiếu source/man-pages."

Câu AI sai: "write(fd, &sample, sizeof sample) một lần, nếu return khác −1 rồi rename thì bền và pop ngay; volatile used đủ cho hai thread." Bác bằng short-write, golden wire, fsync/dir sync docs, concurrency contract. AI có thể compile đúng nhưng sai ABI/lifetime, overwrite part hoặc loop n=0. Kiểm independent.

## 26. Tổng kết, phỏng vấn và sáu buổi

### Phỏng vấn kỹ thuật

1. I²C combined read, SPI full-duplex và UART byte stream khác gì? Adapter giữ gì?
2. Monotonic timestamp, session ID và seq wrap: tại sao nhiệt độ không đủ freshness?
3. Head60, used8, CAP64, commit5, tail mới bao nhiêu? Full khi head=tail phân biệt sao?
4. Write trả7/24, tiếp EINTR, ghi tiếp ở đâu? Partial ENOSPC xử lý file/queue?
5. Fsync(file), rename và fsync(dir) có vai trò gì? Lỗi giữa làm gì?
6. Producer nhanh hơn writer: drop newest/oldest/blocking, batch count/time trade-off?
7. Chứng minh 10.000 record không lặp khi retention còn48 thế nào?
8. Vì sao host replay không chứng minh power-loss, p99, RAM target, restart exactly-once?

### Checklist

- Giải thích adapter, wire, endian, parser partial/coalesced, timestamp/gap.
- Tính wrap/cap/drop và invariant trước/sau commit.
- Đọc VFS, page cache, short write, sync/namespace, uncertainty.
- Tính retention steady/transient, phát hiện torn tail, nêu giới hạn.
- Chạy replay/fault/pipe/tail/codec, ghi elapsed/RSS nếu có.
- Thiết kế loop, shutdown bounded, fault regression; phân biệt readiness/commit.

Sáu buổi: (1) chọn adapter thật hoặc replay seq, đọc T35; (2) chốt queue/full/rotation và oracle; (3) writer short-write/error/shutdown, đọc VFS; (4) viết scanner tail trước đọc code; (5) bơm ENOSPC mock, đo drop; (6) replay10.000, evidence, challenge và quiz, ôn 1/3/7 ngày. Không cần board hoàn thành fixture.

Resources là tài liệu kỹ thuật chính thức, đọc Linux v6.12 và man-pages, phân biệt Linux/POSIX. T44 tiếp tục error taxonomy, backoff, state machine, watchdog, crash recovery/restart. T43 chứng minh contract một run, chưa hoàn thành P5 production: restart, integration image, hardware và release cần các tuần sau.

