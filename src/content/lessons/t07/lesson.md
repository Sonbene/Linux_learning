## 01 · P1: từ byte đến bản ghi đáng tin cậy

Máy thu dữ liệu trong bài này không phải là một hàm read rồi printf. Hãy hình dung một thiết bị đo gửi kết quả cho gateway Linux. Thiết bị biết thời điểm lấy mẫu; Linux biết thời điểm nhận byte. Hai thời điểm có thể cách nhau vì controller, interrupt, buffer, scheduler và đường truyền. Một lần read có thể chứa nửa thông điệp hoặc ba thông điệp ghép lại. Mục tiêu của P1 là biến dòng byte không có ranh giới do hệ điều hành cung cấp thành bản ghi có định dạng, thứ tự và trạng thái lỗi giải thích được. Bài trước đã phân biệt fd, open file description, pipe và EOF; bài này dùng chúng để thiết kế một chương trình độc lập.

Trong thực tế, giá trị cảm biến đi qua nhiều lớp. Nếu nhiệt độ nhảy từ 25 lên 900, vấn đề có thể là cảm biến, endian, byte mất hoặc lỗi parser. Nếu gateway treo, vấn đề có thể là writer chưa đóng, queue đầy, output chậm hoặc deadline bị đặt lại sai. Muốn phân biệt phải thiết kế hợp đồng trước. Khi phần cứng chưa có, một pipe và encoder độc lập là dụng cụ đo phần mềm. Khi chạy đúng pipe, ta chưa chứng minh UART thật đúng; nhưng có thể loại trừ một số lớp. P1 giữ nguyên encoder/decoder khi đổi nguồn byte, không viết lại logic chỉ vì đổi board.

Video không bắt buộc cho tuần này. Các thí nghiệm là nội dung bổ sung tự biên soạn, không phải transcript của lớp Tech HD.

```flow
Producer | Tạo bản ghi có sequence, payload và wire encoding đã thỏa thuận.
Transport | File, pipe hoặc UART đưa từng nhóm byte; không cung cấp ranh giới frame cho app.
Parser | Máy trạng thái kiểm tra length và checksum, giữ state giữa các lần nhận.
Queue | Chỉ chứa bản sao frame đã hợp lệ; giới hạn dung lượng và chính sách đầy.
Sink | Xuất thứ tự, payload dạng hex và thống kê; không gộp lỗi vào data.
Oracle | So từng bản ghi và exit status với dữ liệu do fixture độc lập sinh ra.
```

## 02 · Bản ghi logic, frame và stream là ba đối tượng khác nhau

### Mental model

Một record là giá trị mà nghiệp vụ quan tâm, chẳng hạn sample thứ 42 gồm 3 byte. Frame là cách serialize record đó thành một dãy octet có đầu, độ dài, sequence, payload và phần kiểm tra. Stream chỉ là chuỗi octet nối tiếp. Nếu lấy frame A dài 8 byte và B dài 5 byte, ghi cả hai vào pipe, reader có thể nhận 2, 6, 1, 4 byte qua bốn syscall. Việc chia nhóm không làm thay đổi stream và không được thay đổi hai record cuối cùng. Đây là tính chất segmentation invariance mà test cần chứng minh.

Phần header/application protocol cũng không đồng nghĩa frame vật lý UART. Một frame UART 8N1 chứa một start bit, tám bit dữ liệu và một stop bit; nó chỉ chuyển một octet. Frame P1 có thể chứa nhiều octet như vậy. Tương tự một USB URB hoặc một TCP segment không phải message của application. Nếu chương trình dựa trên packet boundary của bus hoặc thời gian read thì sẽ sai khi driver thay đổi chế độ buffering.

Hãy vẽ mảng bytes trên giấy và đặt vạch ngăn tại nơi protocol yêu cầu. Sau đó lấy kéo cắt tại các vị trí khác. Mỗi phần cắt là một lần read, không có quyền đổi vị trí vạch. Parser phải nhận lại vạch từ header và hợp đồng, không dựa vào dấu xuống dòng. Payload được phép chứa newline, NUL hoặc magic. Học cách phân biệt semantic data với transport là bước đầu để sau này thiết kế driver character device đúng.

## 03 · Đặc tả wire format: quy định từng byte

Ta chọn định dạng nhỏ cho bài học. Đây là protocol P1 mới, không phải định dạng mặc định của UART hoặc bản sao T02. Ở T02 gói chỉ minh họa length và lifetime; ở đây thêm sequence và checksum. Mọi bên phải thống nhất version bên ngoài phiên học. Không truyền trực tiếp struct C.

| Offset | Độ rộng | Ý nghĩa | Giá trị |
|---|---:|---|---|
| 0 | 1 | Magic | 0xA5 |
| 1 | 1 | Payload length | 0–32, tính bằng byte |
| 2 | 1 | Sequence low | 8 bit thấp |
| 3 | 1 | Sequence high | 8 bit cao |
| 4 đến 4+L−1 | L | Payload | Tùy ý, kể cả NUL |
| 4+L | 1 | Checksum | Âm của tổng header trừ magic và payload, modulo 256 |

Tổng độ dài là L+5, nhỏ nhất 5 và lớn nhất 37 octet. Length bằng 0 là heartbeat hợp lệ, sequence vẫn tăng. Phiên bắt đầu sequence 0 và tăng modulo 65536. Receiver không tự đoán sequence đầu, vì vậy bắt đầu thu giữa phiên sẽ báo sai thứ tự. Nếu có reconnect, cần handshake xác định phiên mới; P1 chọn dừng và bắt đầu lại thay vì âm thầm bỏ mất dữ liệu. Đây là quyết định thiết kế, không phải tính chất tự động của checksum.

```formula
Tổng thể frame :: frame_bytes = L + 5 :: 0 ≤ L ≤ 32, vì vậy tổng nằm trong [5, 37] octet.
Sequence kế tiếp :: next = (seq + 1) mod 65536 :: Wrap của counter 16 bit theo wire protocol.
```

Ví dụ sequence 0x1234, payload 41 00 42: header sau magic là 03 34 12, tổng hex 03+34+12+41+00+42 = CC. Byte cuối 34 làm tổng 100 hex, 8 bit thấp bằng 0. Frame là A5 03 34 12 41 00 42 34. Nếu đây là frame đầu thì parser chấp nhận checksum nhưng consumer từ chối sequence, vì expected là 0. Hai kiểm tra độc lập: một cái hỏi dữ liệu có đúng codeword, cái kia hỏi thứ tự phiên.

```formula
Tổng trước checksum :: 0x03 + 0x34 + 0x12 + 0x41 + 0x00 + 0x42 = 0xCC :: Cộng length, hai byte sequence và payload; không cộng magic.
Byte checksum :: (−0xCC) mod 256 = 0x34 :: Chọn byte để tổng thấp 8 bit bằng 0.
Kiểm tổng :: (0xCC + 0x34) mod 256 = 0 :: Checksum đúng không chứng minh sequence đúng.
```

## 04 · Serialization, endian và kiểm soát giới hạn

### Vì sao không dùng cast struct?

Trên một ABI, struct frame trong bộ nhớ có thể có padding và alignment; vị trí len có thể không giống wire. Một compiler khác có thể thêm byte cuối để mỗi phần tử mảng có alignment phù hợp. Nếu lấy pointer tới buf+1 rồi cast sang uint16_t*, còn có vấn đề alignment, effective type và endianness như T02. Serialize từng byte cho phép xác định invariant bất kể host và target. Đo bằng hexdump, không lấy sizeof(struct) làm độ dài wire.

```c
#include <stdint.h>
uint16_t decode_sequence(uint8_t lo, uint8_t hi)
{
    return (uint16_t)((uint16_t)lo | ((uint16_t)hi << 8));
}
```

Trên Linux 32/64 bit thông thường, hi được nâng lên integer đủ rộng trước shift. Với format chỉ 16 bit, giá trị lớn nhất 65535. Dùng unsigned exact-width type để nhìn rõ ý định. Nếu sau này thêm length 32 bit, kiểm tra overflow trước khi cộng header và checksum, dùng phép trừ giới hạn như length > capacity - header khi header đã được xác minh. Không làm malloc theo length chưa kiểm.

Tại length=33, sample loại frame ngay. Không chờ thêm 33 byte, không index payload[32]. Điều kiện <=32 là hợp đồng của thiết bị, không phải giới hạn read. Kích thước buf dùng cho syscall có thể là 64, parser capacity là 32, tổng frame max 37, queue cap 8 record. Đây là bốn đại lượng khác nhau. Tự đặt tên đúng để tránh nhầm dimension khi review một patch AI tạo.

## 05 · Checksum và tính toàn vẹn dữ liệu

Checksum cộng modulo 256 làm ví dụ toán học nhỏ, cho phép kiểm trên giấy. Nếu byte bị thay đổi mà tổng thay đổi khác 0 modulo 256 thì phát hiện. Ví dụ payload 41 42 bị đổi thành 40 43, tổng vẫn như cũ; hoán vị hai byte cũng giữ tổng. Nó không phát hiện mọi burst error, không xác thực nguồn, không chống sửa có chủ ý. CRC đa thức thường mạnh hơn với loại lỗi truyền thông xác định; chọn polynomial, initial value, reflection, final XOR và phạm vi byte đồng nhất giữa hai đầu. Không gọi checksum này là CRC-8.

### Cách đo đúng

1. Tạo fixture bằng encoder, không gọi lại feed của decoder để sinh expected.
2. Sửa một byte cụ thể ở cuối checksum, giữ những byte khác.
3. Đo exit status khác 0 và số frame chấp nhận.
4. Sửa hai byte theo tổng không đổi để thấy giới hạn của thuật toán. Đây là phản ví dụ cho lời khẳng định checksum bảo đảm toàn vẹn tuyệt đối.

Nếu dữ liệu dùng cho quyết định an toàn hoặc bảo mật, thiết kế protocol cần yêu cầu xác minh riêng, threat model, counter và kiểm thử nhiễu thật. P1 chỉ minh họa error detection trong lab, không dùng cho điều khiển thiết bị nguy hiểm. Dữ liệu hợp checksum vẫn có thể vô lý về vật lý; tầng nghiệp vụ cần range, timestamp, calibration và trạng thái cảm biến. Không trộn validation vật lý vào state machine byte nếu chưa xác định trách nhiệm.

## 06 · Finite state machine: trạng thái giữ qua read

Parser có các state SYNC, LENGTH, SEQ_LO, SEQ_HI, PAYLOAD, CHECK. Mỗi lần feed nhận chính xác một byte và chuyển state. Return 0 nghĩa là chưa có frame hoặc byte nhiễu được bỏ khi đợi magic; 1 nghĩa là frame đã qua checksum; −1 nghĩa là lỗi protocol. Điều này không giống return của read. Ta phân biệt ssize_t của I/O với enum ý nghĩa parser.

```flow
SYNC | Bỏ byte khác A5; gặp A5 thì khởi tạo frame và chuyển LENGTH.
LENGTH | Kiểm L<=32, lưu len và khởi tạo checksum; sai thì reject.
SEQ_LO / SEQ_HI | Ghép hai octet little-endian; cộng checksum; L=0 chuyển CHECK.
PAYLOAD | Ghi byte tại pos khi pos<len, tăng pos, đủ L thì chuyển CHECK.
CHECK | Cộng checksum cuối, trả complete hoặc reject; quay SYNC.
```

Invariant tại PAYLOAD là 0 <= pos < len <= 32 trước khi ghi, không đọc bytes ngoài len. p.f được zero mỗi khi magic mới xuất hiện nên phần ngoài len không lộ dữ liệu từ record cũ, mặc dù không đưa lên wire. Trong CHECK, không cần ghi payload nữa. Trước parse lần đầu, struct parser = {0} nghĩa state bằng SYNC do enum đầu tiên bằng 0. Nếu sửa thứ tự enum, cần init rõ state; đây là một assumption nhỏ được ghi nhận để reviewer không vô tình phá.

State machine không phụ thuộc read size. Nếu đoạn đầu cuối ở SEQ_LO thì lần sau SEQ_HI tiếp tục cùng seq. Nếu đầu vào chứa nhiều record, CHECK trả complete và byte kế tiếp vào SYNC. Consumer phải copy frame trước lần feed tiếp theo vì p.f là vùng nhớ tái sử dụng. Lưu pointer tới p.f vào queue sẽ gây alias, nhiều record có thể tất cả thành nội dung cuối cùng. Kết hợp kiến thức lifetime T02 với queue T03.

## 07 · Walkthrough: một frame bị chia ở ba nơi

Xét frame sequence 0 payload A NUL B. Header 03 00 00, payload 41 00 42, tổng 86 hex, checksum 7A. Producer gửi lần một A5 03, lần hai 00 00 41, lần ba 00 42 7A. Từng bước:

| Sau byte | State kế | pos | sum hex | Giải thích |
|---|---|---:|---|---|
| A5 | LENGTH | 0 | chưa dùng | Mở frame mới |
| 03 | SEQ_LO | 0 | 03 | length hợp lệ |
| 00 | SEQ_HI | 0 | 03 | low=0 |
| 00 | PAYLOAD | 0 | 03 | high=0 |
| 41 | PAYLOAD | 1 | 44 | byte A |
| 00 | PAYLOAD | 2 | 44 | payload NUL không kết thúc chuỗi |
| 42 | CHECK | 3 | 86 | đã đủ length |
| 7A | SYNC | 3 | 86 | tổng thấp 0, accepted frame |

Consumer in 0 3 410042 rồi newline. Nếu producer đóng trước 7A thì chỉ nhận trạng thái CHECK dở dang và exit 3. Không in record đó. Nếu producer đóng sau 7A nhưng trước reader thức, poll có thể trả POLLIN|POLLHUP cùng lúc. Dữ liệu vẫn đang trong pipe. Chỉ sau khi read đã lấy hết data và trả 0, ta biết EOF. Thứ tự logic là xử lý đủ bytes trước, sau đó đánh giá state tại EOF.

Hãy thử cho payload chứa A5. Parser không tìm magic trong PAYLOAD mà ghi như một byte bất kỳ; nếu dùng strstr hoặc loop scan magic liên tục, record hợp lệ sẽ bị cắt sai. Dấu đồng bộ chỉ có ý nghĩa trong SYNC. Đó là lý do đọc hex dump và trace state có giá trị hơn việc đoán protocol qua text.

## 08 · Đồng bộ lại sau mất byte và chính sách lỗi

Một thiết bị truyền qua môi trường thật có thể mất hoặc lặp byte. Nếu length bị hỏng thành giá trị trong giới hạn, parser có thể tiêu thụ một phần frame kế trước khi checksum fail. Magic đơn lẻ không cung cấp bảo đảm resync hoàn hảo vì magic được phép xuất hiện trong payload. Khi tìm A5 mới từ vị trí lỗi, có thể trúng false positive. Cách nhảy tới frame kế phải được đặc tả, không tùy tiện bỏ checksum để thấy chương trình "hoạt động".

P1 bỏ byte nhiễu trước magic nhưng fail-fast khi đã nhận magic mà length/checksum sai, hoặc sequence không khớp. Nó giữ prefix đã hợp lệ, dừng phiên và trả 3. Điều đó có lợi cho kiểm toán và đơn giản hóa oracle. Nhược điểm: một lỗi làm gián đoạn cả phiên, cần orchestration khởi động lại. Một logger liên tục có thể chọn resync có giới hạn, đếm rejected frame và yêu cầu hai hoặc nhiều frame liên tiếp hợp lệ trước khi tin rằng đồng bộ đã phục hồi. Nếu chọn escaping như COBS hoặc SLIP, định dạng payload và overhead cũng thay đổi; hai đầu phải cùng hỗ trợ.

### Phân biệt lỗi, nhiễu, timeout

Byte khác magic ở SYNC không được tính là accepted; P1 hiện không đếm riêng số byte nhiễu. Một stream chỉ toàn nhiễu rồi EOF sạch sẽ status 0, accepted=0. Đó là giới hạn đã chọn, không chứng minh thiết bị đã gửi đủ. Nếu hệ thống yêu cầu ít nhất một frame mỗi phiên thì orchestration phải kiểm accepted hoặc cải tiến tiêu chí. Idle timeout tính theo byte chứ không phải valid frame; nhiễu liên tục có thể giữ phiên sống. Muốn chống điều này thêm deadline valid-frame khác. Hai bộ đếm thời gian không thay thế nhau.

## 09 · Reader, producer, consumer và queue ownership

Trong chương trình, producer là process bên ngoài, parser trong collector đọc stdin. Ring chứa struct frame theo giá trị; push copy record hợp lệ vào tail, pop copy ra head. Cả hai chạy trong cùng thread nên không cần mutex. Invariant count <= QCAP, head/tail nằm trong 0..QCAP-1. Khi count==0, pop trả 0; khi đầy, push trả −1. Không dùng head==tail một mình vì hai trạng thái đầy/rỗng có thể cùng điều kiện đó.

Ở T03 đã học queue đa luồng có mutex và condition variable. Tại đây dùng queue nhỏ để minh họa tách parsing khỏi sink, không giới thiệu thread khi chưa cần. Khi buffer read có nhiều frame, nếu queue đầy thì drain trước khi push. Cuối mỗi nhóm read, drain tất cả prefix. Nếu lỗi sau các record hợp lệ trong nhóm, drain vẫn chạy. Sequence được kiểm tra tại sink trước emit. Frame sai sequence không được in, expected không tăng. Lỗi làm dừng session.

Hãy tính dung lượng giả sử payload 32 byte, rate 1000 frame/s, sink bị chặn 20 ms. Khoảng 20 frame chờ, queue 8 không thể giữ tất cả nếu tách producer/consumer thật sự. Ở single thread, sink block sẽ khiến collector ngừng đọc; kernel pipe buffer có thể đỡ tạm, rồi producer block. Với UART không có flow control, sender có thể tiếp tục, data rơi tại FIFO/UART/TTY. Do đó giới hạn queue phải dựa trên traffic burst và latency chấp nhận, không chỉ vì số 8 dễ modulo. Nếu chọn drop oldest, sequence gap và drop count phải báo; nếu drop newest, freshness giảm; nếu block, phải kiểm bên gửi có khả năng chờ.

## 10 · Sequence number không phải timestamp

Sequence 16 bit tăng modulo 65536. 65535 nối 0 hợp lệ, phép cộng được chuyển về uint16_t. Không dùng so sánh seq > expected để kết luận mất, vì wrap. P1 chỉ kiểm equality và fail tại mismatch. Nếu muốn chấp nhận out-of-order cần cửa sổ, replay handling và giới hạn khoảng cách modulo; khi cửa sổ đủ lớn thì không phân biệt được record mới hay cũ. Kết nối lại cần session ID.

Sequence phát hiện duplicate hoặc gap khi sender thực sự tăng đúng với mẫu gửi. Nếu thiết bị tự bỏ một mẫu trước khi gán sequence, receiver không phát hiện được. Nếu producer gán sequence sau khi đo, mỗi mẫu có ID kể cả không gửi, gap có ý nghĩa khác. Ghi rõ sequence scope trong đặc tả. Nó không cho biết số mili giây giữa hai mẫu; reader arrival time không phải hardware sample time. Dữ liệu thời gian cần timestamp bên thiết bị hoặc clock alignment và đơn vị.

Trên board công ty, log theo phase gồm count, drop ở UART driver (nếu expose), parser rejects, queue high-watermark và sink failures. So các chỉ số từ hai đầu với cùng session ID sẽ giúp tìm lớp mất trước. Không gửi payload thật hoặc serial number của sản phẩm vào dịch vụ AI không được phép.

## 11 · poll, readiness và đường chờ trong kernel

poll nhận mảng pollfd: fd, events là yêu cầu; revents là bitmask kết quả. Return dương là số phần tử có sự kiện, không phải số byte. Return 0 là hết interval chờ. Return −1 với errno cần phân loại, EINTR có thể retry sau khi tính lại deadline. POLLERR/HUP/NVAL có thể xuất hiện dù không yêu cầu. Không dùng revents == POLLIN vì nhiều bit có thể cùng bật.

```flow
App poll | Cần đọc khi có byte, đóng hoặc lỗi; truyền timeout còn lại.
VFS và f_op | Kernel hỏi readiness qua poll callback của đối tượng fd.
Wait queue | Nếu chưa ready, cơ chế poll đăng ký chờ wakeup; trạng thái được đánh giá lại.
Producer / close | Pipe được ghi hoặc writer cuối đóng, readiness thay đổi, task có thể tỉnh.
App read | Lấy số byte thực; quyết định EOF, transient lỗi hay protocol state.
```

Ở phiên bản Linux 6.12 có thể đọc fs/select.c và fs/pipe.c để thấy đường do_poll và pipe_poll. Đây là mô hình chức năng, các callback và race chi tiết thay đổi theo nhánh. Ready không hứa rằng đủ một frame. Một reader khác có thể lấy data trước; nonblocking read sẽ trả EAGAIN thay vì block đột ngột. P1 chỉ một reader nhưng vẫn xử lý EAGAIN để contract rõ. Regular file thường báo ready ngay cả ở EOF hoặc có I/O chậm; poll không biến disk read thành asynchronous I/O. Khi đọc fd loại khác cần kiểm semantic cụ thể.

## 12 · EOF, HUP và xử lý lỗi I/O

### Bảng quyết định

| Quan sát | Ý nghĩa với pipe đầu vào riêng | Hành động |
|---|---|---|
| n>0 | Có n byte mới lấy được | feed n byte, reset idle clock |
| n=0 | Hết bytes và writer đã đóng | SYNC là clean EOF, state khác là truncated |
| n<0 EINTR | Bị ngắt trước khi có byte | kiểm deadline và retry |
| n<0 EAGAIN/EWOULDBLOCK | Tạm chưa sẵn sàng | quay poll, không kết thúc frame |
| HUP cùng IN | Writer đóng nhưng còn data | read, không bỏ phần cuối |
| NVAL hoặc lỗi thật | fd không hợp lệ hoặc đường truyền lỗi | log và exit khác 0 |

POLLERR có thể đi kèm trạng thái khác; sample vẫn thử read để giữ phần đến được và xử lý lỗi do read trả. EAGAIN với ERR bị xem là I/O failure. Scope của sample là pipe/file, không đưa chính logic n=0 này sang mọi TTY. Đọc 0 với request 0 không nói gì về EOF. Sample request 64 dương. Regular file rỗng trả 0 ngay. Pipe rỗng nhưng writer còn sống thì nonblocking trả EAGAIN; đó là tình trạng chưa có, không phải đóng. Nếu còn bản sao write end do fork hoặc dup, EOF không đến dù process producer chính đã exit. T06 có bài độc lập chứng minh cơ chế này.

Output cũng có error. printf có thể buffer; fflush tại cuối giúp thấy failure trễ. Nếu pipe output đóng, SIGPIPE mặc định có thể chấm dứt program trước status custom; P1 chưa đổi signal policy. Phần exit code ở đây áp dụng khi chương trình xử lý theo đường return. Khi production cần phân loại SIGPIPE và kiểm partial writes ở tầng sink. Đừng nhận định record đã bền trên disk chỉ vì printf thành công; cần định nghĩa durability như ở T06.

## 13 · Deadline đơn điệu và timeout

Đồng hồ wall clock CLOCK_REALTIME có thể nhảy khi cập nhật giờ. Dùng CLOCK_MONOTONIC cho khoảng tương đối: điểm gốc không cần biết, chỉ hiệu giữa hai lần lấy. Nó không lùi do điều chỉnh wall clock đột ngột; Linux vẫn có tinh chỉnh frequency và không tính thời gian suspend. CLOCK_BOOTTIME tính cả suspend nếu cần. Giới hạn timeout của sample 1–60000 ms, tránh input âm thành chờ vô hạn và tránh overflow khi cast timeout thành int.

Ví dụ last=1000, idle=200, now=1070 ms thì left=130. Nếu poll bị EINTR sau 60 ms, now=1130, left=70. Nếu retry với timeout 200 mới, tổng chờ có thể dài tùy số signal. Khi có byte tại 1160, last=1160 và deadline mới 1360. Nếu byte đó chỉ là magic thì parser LENGTH chờ tiếp theo idle. Timeout giữa frame trả 4 thay vì 3; EOF giữa frame trả 3. Cả hai không in partial record, nhưng nguyên nhân khác.

```c
int remaining_ms(int64_t last, int64_t now, int idle)
{
    int64_t left = idle - (now - last);
    return left > 0 ? (int)left : 0;
}
```

Với input đã kiểm và clock không lùi, left không vượt idle. Conversion nano thành milli làm mất phần lẻ dưới 1 ms; timeout không phải hardware timer tuyệt đối. Scheduler có thể thức muộn, poll return sau deadline do granularity và scheduling; sample kiểm lại ở đầu vòng nhưng không xử lý chính xác cutoff realtime trong từng byte. Nếu readiness đến sát deadline, quyết định biên phụ thuộc quan sát. Đây là idle timeout best-effort cho lab, không phải guarantee worst-case. Sink stdout nếu block có thể giữ thread vô hạn; deadline chỉ điều phối input, không bao gồm output blocking. Muốn tổng session deadline cần quản cả output nonblocking và giới hạn queue.

## 14 · UART từ dây đến user space

UART là peripheral bất đồng bộ. Hai bên phải thống nhất tốc độ, số data bits, parity, stop bits, flow control. Thường có đường TX, RX và ground tham chiếu; mức TTL/CMOS và RS-232 không giống nhau, không nối thẳng khi không kiểm datasheet/level shifting. Không chọn pin chỉ theo chữ TX trên board khác. Không dùng voltage hoặc baud chưa xác định từ hardware. Trong lab dùng PTY, không truy cập /dev/ttyS* thật.

Nếu giả sử 115200 baud và 8N1 không overhead khác, mỗi octet cần 10 bit transmission, tốc độ tối đa lý thuyết 11520 byte/s. Frame max 37 byte tốn ít nhất khoảng 3.21 ms trên dây; thực tế có idle gap, flow control, FIFO, IRQ và USB adapter. Frame payload 32 byte chiếm 32/37 dung lượng app protocol, còn UART thêm start/stop. Tính này là mô hình, không phải benchmark board. Nếu tốc độ sample yêu cầu 1000 frame/s với max frame, đường dây 115200 8N1 không đáp ứng. Tăng buffer không làm throughput trung bình vượt đường truyền.

```flow
Sensor MCU | Serialize ứng dụng, UART shift register phát từng bit.
Physical link | Dây, level shifter, clock tolerance và nhiễu ảnh hưởng signal.
UART controller | RX shift register/FIFO, status parity/framing/overrun, interrupt hoặc DMA.
Kernel serial/TTY | Driver đưa octet vào TTY layer; line discipline có thể biến đổi.
User app | termios cấu hình, poll/read lấy nhóm byte, parser khôi phục frame.
```

Từ phía receiver, FIFO nhỏ giảm số IRQ nếu driver batch; DMA dùng bộ nhớ và completion. Không cần driver riêng chỉ để đọc từ chuẩn TTY nếu subsystem đã hỗ trợ. Một byte lỗi framing có thể được marker/zero/bỏ tùy cấu hình TTY; raw mode không chữa lỗi điện. Nếu muốn đếm overrun, tra driver và ioctl hỗ trợ, không suy từ checksum fail rằng dây hỏng. Một adapter USB serial có latency riêng, khác UART tích hợp SoC.

## 15 · TTY, line discipline và termios

Terminal cổ điển thiết kế cho người gõ dòng ký tự. Canonical mode đợi delimiter, có erase/backspace và signal characters. Binary protocol cần octet nguyên vẹn; ICRNL đổi CR thành NL, ISTRIP có thể bỏ bit cao, IXON xử lý XON/XOFF, ECHO có thể gửi dữ liệu trở lại, ISIG nhận Ctrl-C thành signal. Các flag chia thành input, output, control, local và special chars. cfmakeraw trên Linux/glibc thiết lập một nhóm flag cho xử lý gần raw; vẫn phải đặt baud, parity, stop và flow control theo đặc tả thiết bị thực. VMIN/VTIME là tham số read noncanonical, không phải poll deadline ứng dụng.

### Bốn kiểu VMIN/VTIME

- VMIN>0, VTIME=0: blocking read đợi số byte tối thiểu (với request đủ lớn theo interface).
- VMIN=0, VTIME>0: timer bắt đầu khi read, có thể return 0 nếu chưa có byte khi hết timer.
- VMIN>0, VTIME>0: interbyte timer bắt đầu sau byte đầu tiên; byte đầu có thể chờ vô hạn.
- VMIN=0, VTIME=0: read trả ngay với bytes sẵn có hoặc 0.

O_NONBLOCK có thể làm quy tắc chờ này khác đi; POSIX không thống nhất ưu tiên giữa nonblocking và VMIN/VTIME, nên trên Linux hãy test đúng cấu hình và phân biệt 0 tùy loại fd. Dùng dedicated fd, open thêm O_NOCTTY khi thích hợp để không giành controlling terminal, save termios bằng tcgetattr, tcsetattr đúng thời điểm và restore nếu chia sẻ môi trường. tcflush có thể bỏ bytes chưa đọc, không dùng như mẹo "chữa" data loss.

T07 collector nhận pipe/file riêng. Để tích hợp UART thật, tạo adapter chuyên trách TTY semantics, nonblocking, status/disconnect, flow control và restore; không pipe trực tiếp một device thật vào collector rồi xem mọi 0 là EOF. PTY lab chỉ minh họa line discipline và bảo toàn binary. PTY không có tín hiệu điện, baud và FIFO vật lý. Khác biệt này là ranh giới quan trọng.

## 16 · PTY: phòng thí nghiệm không cần board

Pseudo-terminal gồm master và slave, driver tty xử lý slave qua line discipline. Ghi master giống input tới terminal, đọc slave giống application đọc terminal. Dùng openpty để cấp cặp private, không động /dev/tty của terminal thật. Byte 00, 0D, 11, 7F, A5 làm fixture vì có ký tự NUL, CR, XON, erase và bit cao. Raw mode cho phép so memcmp toàn bộ 5 byte. Script chạy dưới timeout để nếu setup lỗi không treo vô hạn. Đọc trong loop vì ngay cả PTY cũng có thể trả short read.

```c
#define _DEFAULT_SOURCE
#include <assert.h>
#include <pty.h>
#include <stdio.h>
#include <string.h>
#include <termios.h>
#include <unistd.h>
int main(void)
{
    int master, slave;
    struct termios original, raw;
    unsigned char sent[] = {0x00, 0x0d, 0x11, 0x7f, 0xa5};
    unsigned char got[sizeof sent];
    if (openpty(&master, &slave, NULL, NULL, NULL) < 0) return 1;
    if (tcgetattr(slave, &original) < 0) goto fail;
    raw = original;
    cfmakeraw(&raw);
    raw.c_cc[VMIN] = 1;
    raw.c_cc[VTIME] = 0;
    if (tcsetattr(slave, TCSANOW, &raw) < 0) goto fail;
    if (write(master, sent, sizeof sent) != (ssize_t)sizeof sent) goto fail;
    size_t used = 0;
    while (used < sizeof got) {
        ssize_t n = read(slave, got + used, sizeof got - used);
        if (n <= 0) goto fail;
        used += (size_t)n;
    }
    if (memcmp(sent, got, sizeof got) || tcsetattr(slave, TCSANOW, &original) < 0)
        goto fail;
    close(slave);
    close(master);
    puts("PASS: PTY raw preserves 5 bytes");
    return 0;
fail:
    close(slave);
    close(master);
    return 1;
}
```

Không dùng strlen trên sent vì byte đầu 0. Việc lấy termios original và restore có giá trị nếu fd còn được dùng chung; ở đây slave riêng đóng cả hai end ở đường lỗi. openpty thuộc libutil trên nhiều distro; distro glibc mới có thể cung cấp trong libc, -lutil vẫn phù hợp môi trường Linux thông dụng. Nếu /dev/pts hoặc quyền sandbox không cho tạo PTY, test bỏ nợ có ghi rõ, không thay bằng terminal simulator. Thử trên VM nếu máy container thiếu devpts.

## 17 · Chương trình collector hoàn chỉnh

Toàn bộ file sau là labs/t07/collector.c trong gói mã. Include POSIX, kiểu int, unsigned, fcntl, poll và clock. Hãy đọc từ contract rồi mới chạy, tự tìm nơi mỗi invariant được kiểm. Không có server chạy command. Chạy trong Linux riêng, truyền stdin từ fixture. Không dùng với hardware production.

```c
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <poll.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

enum { CAP = 32, QCAP = 8, MAGIC = 0xa5 };
enum { SYNC, LENGTH, SEQ_LO, SEQ_HI, PAYLOAD, CHECK };
struct frame { uint16_t seq; uint8_t len, bytes[CAP]; };
struct parser { int state; unsigned pos; uint8_t sum; struct frame f; };
struct queue { struct frame data[QCAP]; unsigned head, tail, count; };

static int push(struct queue *q, const struct frame *f)
{
    if (q->count == QCAP) return -1;
    q->data[q->tail] = *f;
    q->tail = (q->tail + 1) % QCAP;
    ++q->count;
    return 0;
}
static int pop(struct queue *q, struct frame *f)
{
    if (!q->count) return 0;
    *f = q->data[q->head];
    q->head = (q->head + 1) % QCAP;
    --q->count;
    return 1;
}
/* 1: complete frame, 0: need more, -1: reject frame. */
static int feed(struct parser *p, uint8_t b)
{
    switch (p->state) {
    case SYNC:
        if (b == MAGIC) {
            memset(&p->f, 0, sizeof p->f);
            p->pos = 0;
            p->state = LENGTH;
        }
        return 0;
    case LENGTH:
        if (b > CAP) { p->state = SYNC; return -1; }
        p->f.len = b;
        p->sum = b;
        p->state = SEQ_LO;
        return 0;
    case SEQ_LO:
        p->f.seq = b;
        p->sum = (uint8_t)(p->sum + b);
        p->state = SEQ_HI;
        return 0;
    case SEQ_HI:
        p->f.seq |= (uint16_t)((uint16_t)b << 8);
        p->sum = (uint8_t)(p->sum + b);
        p->state = p->f.len ? PAYLOAD : CHECK;
        return 0;
    case PAYLOAD:
        p->f.bytes[p->pos++] = b;
        p->sum = (uint8_t)(p->sum + b);
        if (p->pos == p->f.len) p->state = CHECK;
        return 0;
    case CHECK:
        p->state = SYNC;
        return (uint8_t)(p->sum + b) == 0 ? 1 : -1;
    default:
        return -1;
    }
}
static int64_t now_ms(void)
{
    struct timespec t;
    if (clock_gettime(CLOCK_MONOTONIC, &t) < 0) return -1;
    return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}
static int emit(const struct frame *f)
{
    if (printf("%u %u ", (unsigned)f->seq, (unsigned)f->len) < 0) return -1;
    for (unsigned i = 0; i < f->len; ++i)
        if (printf("%02x", (unsigned)f->bytes[i]) < 0) return -1;
    return putchar('\n') == EOF ? -1 : 0;
}
static int drain(struct queue *q, uint16_t *next, unsigned long *ok)
{
    struct frame f;
    while (pop(q, &f)) {
        if (f.seq != *next) {
            fprintf(stderr, "sequence expected=%u got=%u\n",
                    (unsigned)*next, (unsigned)f.seq);
            return 3;
        }
        if (emit(&f) < 0) return 5;
        *next = (uint16_t)(*next + 1u);
        ++*ok;
    }
    return 0;
}
/* Input is a private pipe or regular file, not a TTY. */
int main(int argc, char **argv)
{
    char *end;
    if (argc != 2) { fprintf(stderr, "usage: collector idle-ms\n"); return 2; }
    errno = 0;
    long idle = strtol(argv[1], &end, 10);
    if (errno || end == argv[1] || *end || idle < 1 || idle > 60000) return 2;
    int flags = fcntl(STDIN_FILENO, F_GETFL);
    if (flags < 0 || fcntl(STDIN_FILENO, F_SETFL, flags | O_NONBLOCK) < 0) {
        perror("fcntl"); return 5;
    }
    struct parser p = {0};
    struct queue q = {0};
    uint16_t next = 0;
    unsigned long ok = 0;
    int rc = 0;
    int64_t last = now_ms();
    if (last < 0) rc = 5;
    while (!rc) {
        int64_t now = now_ms();
        if (now < 0) { rc = 5; break; }
        int64_t left = idle - (now - last);
        if (left <= 0) { rc = 4; break; }
        struct pollfd fd = { .fd = STDIN_FILENO, .events = POLLIN };
        int ready = poll(&fd, 1, (int)left);
        if (ready < 0 && errno == EINTR) continue;
        if (ready < 0 || (fd.revents & POLLNVAL)) { rc = 5; break; }
        if (ready == 0) continue;
        if (fd.revents & (POLLIN | POLLHUP | POLLERR)) {
            uint8_t buf[64];
            ssize_t n = read(fd.fd, buf, sizeof buf);
            if (n < 0 && errno == EINTR) continue;
            if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
                if (fd.revents & POLLERR) rc = 5;
                continue;
            }
            if (n < 0) { perror("read"); rc = 5; break; }
            if (!n) { if (p.state != SYNC) rc = 3; break; }
            last = now_ms();
            if (last < 0) { rc = 5; break; }
            for (ssize_t i = 0; i < n; ++i) {
                int result = feed(&p, buf[i]);
                if (result < 0) { rc = 3; break; }
                if (result == 1) {
                    if (q.count == QCAP) rc = drain(&q, &next, &ok);
                    if (rc || push(&q, &p.f) < 0) { if (!rc) rc = 5; break; }
                }
            }
            /* Keep accepted prefix even when a later frame is malformed. */
            int flushed = drain(&q, &next, &ok);
            if (!rc) rc = flushed;
        }
    }
    if (fcntl(STDIN_FILENO, F_SETFL, flags) < 0 && !rc) rc = 5;
    if (fflush(stdout) == EOF && !rc) rc = 5;
    fprintf(stderr, "accepted=%lu status=%d\n", ok, rc);
    return rc;
}
```

### Walkthrough code

Struct parser giữ state, byte count và sum giữa các lần read; reset khi thấy magic. Sum được cast về uint8_t tại mỗi bước nên thực hiện modulo 256. Khi gặp CHECK đúng, return 1 và frame còn nguyên cho push. Queue không giữ pointer đến parser f; bản sao tồn tại tới pop. Drain kiểm sequence trước emit, sau khi thành công tăng next. Với frame zero payload, printf vẫn in seq, len và khoảng trắng trước newline; oracle tạo đúng định dạng, không trim vì dữ liệu byte-level.

Trong main, strtol dùng errno và end để từ chối chuỗi không trọn số. fcntl GETFL giữ các flags cũ, SETFL thêm O_NONBLOCK trên open file description. Fd phải là input riêng vì flags này được chia sẻ với fd dup/fork; restore trước return thông thường. Nếu bị signal terminate, không bảo đảm restore. Trong dự án sau, mở file riêng hoặc tư liệu hóa side effect. Clock lấy last khi start và sau khi có n>0, không reset lúc EINTR. poll dùng left. Khi HUP, thử read. EOF kết thúc dù không timeout. Mỗi nhóm có thể tạo >QCAP frame nhỏ, drain lúc đầy và cuối nhóm. Prefix giữ nếu protocol fail nhưng output error có thể ngăn xuất hết, nên accepted là số emit logic thành công, không phải số record đã ghi bền vững.

Program phân loại: 0 clean EOF; 2 tham số; 3 protocol hoặc truncation/sequence; 4 idle; 5 lỗi I/O/setup (ngoài tín hiệu terminate). Ghi stdout data, stderr diagnostic. Nhờ tách, pipeline khác có thể parse data sạch; người vận hành xem log. Không dùng exit 0 cho lỗi vì runner sẽ tưởng release thành công.

## 18 · Build, fixture và oracle độc lập

Ở thư mục labs/t07 có Makefile, test_collector.py và hai C files. Python dùng random seed cố định, payload độ dài i%33, gồm trường hợp 0 và 32. Encoder tạo từng frame theo đặc tả; oracle lấy các record gốc, không parse lại wire bằng cùng code nên có thể bắt parser lẫn format. Mọi byte output so trực tiếp. Việc dùng subprocess writer gửi nhiều chunk không bảo đảm kernel read đúng chunk đó; pipe có thể gộp. Đây kiểm thử integration dưới nhiều lịch gửi, không exhaustively test mọi boundary. Test độc lập nên thêm exhaustive split ở mức feed với cùng oracle, hoặc gửi từng phần có đồng bộ riêng. Cấu trúc feed đã nhận từng byte nên segmentation independence được bảo vệ ở mức logic, nhưng driver I/O cũng cần test.

```makefile
CC ?= cc
CFLAGS ?= -O2 -g
WARN = -std=c11 -Wall -Wextra -Wpedantic -Werror
.PHONY: all check clean
all: collector pty_demo
collector: collector.c
	$(CC) $(CPPFLAGS) $(CFLAGS) $(WARN) $(LDFLAGS) $< $(LDLIBS) -o $@
pty_demo: pty_demo.c
	$(CC) $(CPPFLAGS) $(CFLAGS) $(WARN) $(LDFLAGS) $< $(LDLIBS) -lutil -o $@
check: all
	python3 test_collector.py ./collector 100
	timeout 5s ./pty_demo
clean:
	rm -f collector pty_demo
```

```bash
cd labs/t07
make check
printf '\245\003\000\000A\000B\172' | ./collector 1000
printf '\245\003\000' | ./collector 1000
echo "$?"
od -An -tx1 < /dev/null
```

Dự kiến dòng dữ liệu đầu 0 3 410042 và log accepted=1 status=0, dòng truncated không xuất record, log accepted=0 status=3, echo in 3. Không dùng echo -e để sinh fixture binary vì behavior khác shell. printf với octal xác định rõ byte; không đặt NUL vào biến shell. Môi trường stdin riêng. Khi chạy make check, script so 100 records cho mỗi chunk 1, 7, 64; dùng regular file lưu stdout/stderr trong temporary file để pipe output không đầy khiến test đối tượng tự deadlock. Test timeout và PTY. Số thời gian có thể dao động, đừng coi nó là performance.

## 19 · Test biên, fuzz và kiểm toán

```python
#!/usr/bin/env python3
"""Independent fixture encoder and byte-for-byte oracle, not a timing benchmark."""
import os
import random
import subprocess
import sys
import tempfile

exe = sys.argv[1:2] or ["./collector"]
count = int(sys.argv[2]) if len(sys.argv) > 2 else 100
# Optional QEMU runner as args following count (e.g. qemu-arm -L /sysroot).
cmd = sys.argv[3:] + exe + ["5000"]
random.seed(2026)

def frame(seq, payload):
    header = bytes([len(payload), seq & 255, (seq >> 8) & 255])
    return b"\xa5" + header + payload + bytes([(-sum(header + payload)) & 255])

payloads = [bytes(random.randrange(256) for _ in range(i % 33)) for i in range(count)]
wire = b"".join(frame(i % 65536, p) for i, p in enumerate(payloads))
oracle = b"".join(f"{i % 65536} {len(p)} {p.hex()}\n".encode()
                  for i, p in enumerate(payloads))

for chunk in (1, 7, 64):
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=out, stderr=err) as p:
            for i in range(0, len(wire), chunk):
                p.stdin.write(wire[i:i + chunk])
                p.stdin.flush()
            p.stdin.close()
            assert p.wait(timeout=60) == 0
            out.seek(0)
            err.seek(0)
            assert out.read() == oracle
            assert err.read() == f"accepted={count} status=0\n".encode()
    print(f"PASS: {count} frames, producer chunk={chunk}")

def case(data, status, accepted):
    result = subprocess.run(cmd, input=data, capture_output=True, timeout=10)
    assert result.returncode == status, (data, result.returncode, result.stderr)
    assert f"accepted={accepted} status={status}\n".encode() in result.stderr

assert count > 0
first = frame(0, b"A")
case(b"", 0, 0)
case(first, 0, 1)
for n in range(1, len(first)):
    case(first[:n], 3, 0)
case(b"\xa5\x21", 3, 0)
case(first[:-1] + bytes([first[-1] ^ 1]), 3, 0)
case(first + frame(2, b"B"), 3, 1)
case(b"\xff\x00" + first, 0, 1)
for _ in range(50):
    # Noise explicitly excludes magic; independently choose one valid suffix.
    noise = bytes(random.choice([0, 1, 127, 255]) for _ in range(random.randrange(40)))
    case(noise + first, 0, 1)
with subprocess.Popen(sys.argv[3:] + exe + ["100"], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, stderr=subprocess.PIPE) as p:
    assert p.wait(timeout=10) == 4
    assert b"status=4" in p.stderr.read()
print("PASS: EOF, truncation, malformed, sequence, seeded noise and idle timeout")
```

Test truncate từng prefix khác rỗng của một frame. Prefix rỗng là clean EOF, prefix hoàn chỉnh là accepted. Test overlength trước payload, checksum bị flip một bit, sequence gap sau record 0 và nhiễu không chứa magic. Random noise có seed để tái hiện. Đây là fuzz có cấu trúc hẹp, không gọi là coverage-guided fuzzer. Muốn thêm libFuzzer hoặc AFL, tách feed thành API chịu buffer arbitrary, đặt invariant và sanitizers; corpus chứa magic, length 0, 32, 33, all bytes, many frames và sequence wrap. Review mọi return, kiểm undefined behavior và không timeout/hang. Fuzz không chứng minh absence of bugs.

Khi benchmark chunk, dùng time đo cả fixture và app thì kết quả bao gồm Python, nhiều write syscall, scheduling và output. Muốn đo collector riêng, chuẩn bị file, redirect stdout file hoặc /dev/null, ghi input size, CPU, compiler flags và số lần lặp. Nếu chuyển /dev/null, thay đổi sink cost, không so với ghi flash. Mỗi lần chỉ thay chunk size ở producer, ghi elapsed distribution (median và range) chứ không bịa số speedup. Mục tiêu tuần này là đúng dữ liệu trước performance.

## 20 · Ca debug: mất đúng record cuối khi sender đóng

Triệu chứng: 99/100 record, chỉ thiếu khi producer kết thúc nhanh. Giả thuyết A parser xử lý CHECK sai ở frame max, giả thuyết B event loop break khi POLLHUP trước read. Giữ wire cố định, chạy input regular file và pipe với writer đóng. Nếu regular file đủ nhưng pipe thiếu, xem revents, n, state, offset input. Inject lỗi có chủ đích vào bản sao: thêm if (fd.revents & POLLHUP) break; trước nhánh read, chạy case ghi frame rồi đóng. Test có thể phụ thuộc scheduling nếu writer đóng sau read; tạo một pipe preload và close write end trước khi launch reader để có phản ví dụ tất định. Không sửa source chính khi chưa lưu patch.

```bash
# Chỉ trong host/guest đã cài strace; fixture không nhạy cảm
printf '\245\000\000\000\000' > sample.bin
strace -o collector.trace -e trace=poll,read,fcntl,write ./collector 1000 < sample.bin
cat collector.trace
```

Regular file không chứng minh HUP. Tạo subprocess với pipe; dùng strace -f nếu muốn thấy producer, giữ đúng artifact. Log kernel có thể không hiển thị clock_gettime nếu libc dùng vDSO. Dấu hiệu đúng là read n>0 rồi EOF n=0, hoặc trên pipe HUP kèm data và sau đó read 0. Nếu code bị truncated, parser state khác SYNC. Nếu sequence sai, log expected vs got. Nếu toàn bộ prefix được xử lý nhưng output giảm, kiểm sink và fflush. Đây là phân loại bằng chứng, tránh đổ lỗi scheduler. Không cần strace nếu môi trường không cho ptrace; thêm instrument print state ở bản debug và ghi giới hạn.

## 21 · Đọc source và liên hệ với driver tương lai

Mở man poll, read, termios trước. Đọc phần Return Value, ERRORS, NOTES và điều kiện object. Sau đó vào Linux 6.12 fs/select.c, tìm do_sys_poll, do_poll, bước gọi vfs_poll. Mở fs/pipe.c và tìm pipe_poll, pipe_read. Không thuộc lòng dòng số vì tag thay đổi. Xác định object state nào quyết định ready: pipe occupancy, writer count và reader state. Vẽ giản lược các field, tìm wait queue và nơi wakeup khi writer ghi hoặc đóng. Mục tiêu chưa phải sửa kernel; hãy nối API user space với invariant của đối tượng.

Khi học T11, driver của em có read callback và có thể hỗ trợ poll. Driver stream tạm rỗng phải quyết định block/nonblock hoặc EOF theo ABI, không trả 0 tùy tiện. Khi unregister thì đánh dấu offline, wake waiter, giữ lifetime đúng. P1 sample chỉ user space nhưng là client test tương lai: nếu driver trả byte đứt, reader vẫn đúng; nếu driver vi phạm readiness, trace chỉ ra điểm không khớp. Tính đúng ở ranh giới giúp debugging kernel có phương pháp.

## 22 · Hai chiến lược thiết kế và các sai lầm thường gặp

Một parser fixed buffer như P1 có memory bound rõ, latency từng byte O(1), dễ unit-test và không cấp phát theo input. Nhược điểm là max length cố định, copy struct khi enqueue, fail-fast. Parser zero-copy có thể refer một vùng receive buffer và giữ offset/length; giảm copy khi payload lớn, nhưng owner/lifetime phức tạp, đặc biệt khi ring wrap và buffer tái sử dụng. Nếu chỉ nhận 32 byte ở baud thấp, optimization có thể không đáng. Viết benchmark trước khi thay bằng pointer ring. Với nhiều input, dùng poll mảng hoặc epoll khi số fd lớn, mỗi fd một parser, không chia state giữa connection. Queue đa luồng có mutex và close-drain T03, không dùng volatile để synchronization.

Những ngộ nhận dễ gặp: read 64 chắc trả 64; checksum là authentication; magic không xuất hiện trong payload; EOF sạch đồng nghĩa đủ record theo business; POLLHUP nghĩa không có gì để đọc; timeout tính bằng CLOCK_REALTIME là đủ; UART baud cao giải quyết overload sink; dùng strlen cho binary; tăng queue chữa được throughput mismatch; test 100 frame bằng một loop printf đủ chứng minh. Với mỗi câu, tự tạo phản ví dụ nhỏ. Kỹ sư giỏi định nghĩa điều đã chứng minh và điều còn nợ.

## 23 · Engineering Mindset – Tư duy kỹ sư

Trước khi hỏi AI, vẽ state transition có điều kiện length, bảng sequence và EOF. Dự đoán status của sáu prefix rồi thử. Nếu AI đưa code dùng struct packed và read(fd,&frame,sizeof frame), hỏi chính xác ở đâu đảm bảo full read và endian, alignment, CRC. Tạo pipe chia 1 byte và byte chứa NUL để phản biện. Nếu AI đề nghị resync đơn giản bằng scan magic mỗi byte, tạo payload có magic và length hợp. Đừng chỉ yêu cầu "fix bug", cung cấp đặc tả nhỏ public, expected/actual, compiler, input hex không chứa dữ liệu công ty, trace tối thiểu. Yêu cầu nó nêu ít nhất hai giả thuyết và test phân biệt; sau đó tự chạy. Không upload file thiết bị thật khi chưa có quyền.

Một senior sẽ hỏi câu hỏi về yêu cầu: mất frame có được phép không, timeout là idle theo byte hay valid sample, reconnect có reset sequence, sink có durable, buffer ở đâu, hardware flow control có được bật, clock source nào, ai sở hữu dữ liệu. Không có một parser tốt nhất độc lập yêu cầu. Khi trade-off fail-fast, ghi rõ retry policy và quan sát metric. Thiết kế review có artifact, không chỉ một screenshot PASS.

## 24 · Kế hoạch sáu buổi và bước tiếp

Buổi một: vẽ format với sequence 0 và 65535, length 0, 3, 32, sai 33; tính checksum bằng tay. Buổi hai: diễn giải FSM toàn bộ, ghi bảng state sau từng byte, thử prefix kết thúc. Buổi ba: đọc poll/read/termios và mô hình kernel, phân biệt readiness, EOF, deadline và tty. Buổi bốn: build collector, chạy test 100 frame với ba chunk, xem stdout/ stderr riêng. Buổi năm: PTY và ca debug HUP, thử malformed/timeout, tạo test mới có oracle. Buổi sáu: challenge độc lập và phỏng vấn, ghi README protocol và evidence.

Tự xác nhận có thể viết một encoder khác từ đặc tả không xem code, giải thích vì sao length checked trước store, frame copy thay vì pointer, queue fullness, sequence modulo, deadline reset và HUP drain. Phân biệt test PIPE, PTY và board. Chưa có phép đo baud/timing thật; dành T35 và các tuần hardware. T08 lấy nguyên collector này, không thay parser, để cross-build và chạy 10.000 frame, đối chiếu loader/sysroot và đóng gói P1. Nếu thấy output không khớp, quay lại đặc tả trước khi chuyển sang kernel.
