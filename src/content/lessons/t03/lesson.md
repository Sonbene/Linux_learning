## Cấu trúc dữ liệu trong một hệ nhúng

Khi ứng dụng nhận mẫu từ UART, nó thường không thể xử lý mỗi mẫu ngay lúc nhận. Một bộ nhớ trung gian cho phép tách thời điểm tạo dữ liệu khỏi thời điểm tiêu thụ. Cấu trúc dữ liệu là một cách bố trí và truy cập thông tin với hợp đồng rõ ràng. Chọn cấu trúc dựa trên thao tác bắt buộc, giới hạn RAM, độ trễ và chính sách mất dữ liệu.

- Array lưu phần tử liên tục, truy cập theo chỉ số O(1), dễ tính kích thước và tận dụng cache. Chèn vào giữa có thể phải dịch nhiều phần tử.
- Linked list dùng pointer nối từng node, thuận tiện khi cần nối/bỏ node đã biết; tốn metadata, allocation và có thể phân tán trong RAM.
- Stack dùng LIFO, phần vào sau ra trước, phù hợp undo hay mô hình call stack.
- Queue dùng FIFO, phần vào trước ra trước, phù hợp luồng dữ liệu theo thứ tự.
- Ring buffer dùng mảng hữu hạn và tái sử dụng slot theo vòng. Push/pop có thể O(1) mà không dịch cả mảng.

O(1) nói số bước theo kích thước dữ liệu có giới hạn cố định; không cam kết số nanosecond. Cache miss, contention, preemption và I/O vẫn tạo độ trễ biến đổi.

## Năng lực xử lý, buffer và backpressure

Giả sử thiết bị tạo 50 mẫu/giây, mỗi mẫu 16 byte. Dữ liệu thô là 800 byte/giây. Nếu writer dừng 100 ms, khoảng 5 mẫu đến trong khoảng đó (còn phụ thuộc pha). Nếu lúc đầu queue đã có 3 mẫu, phải tính phần tồn 3 cộng 5, burst và dự phòng. Capacity 8 chỉ vừa đủ trong mô hình; không đảm bảo với scheduler thực.

Nếu producer tạo 50 mẫu/giây mãi mà consumer chỉ xử lý 40, backlog tăng trung bình 10 mẫu mỗi giây. Queue lớn chỉ kéo dài thời điểm đầy. Cần giảm tốc producer, tăng tốc consumer, hoặc quy định drop và báo cáo để hệ thống không im lặng mất dữ liệu.

- Reject new: giữ dữ liệu cũ, báo thất bại với mẫu mới.
- Drop oldest: giữ cập nhật gần nhất, tăng bộ đếm mất mẫu.
- Block: producer chờ đến khi có slot; chỉ dùng khi context được phép ngủ và không tạo deadlock.
- Backpressure: điều chỉnh nguồn phát qua flow control hoặc cơ chế ứng dụng nếu thiết bị hỗ trợ.

Không áp dụng tùy ý chính sách block cho interrupt handler. Một sản phẩm đo chính xác có yêu cầu khác với màn hình hiển thị giá trị mới nhất.

## Ring buffer: mô hình trạng thái và thao tác

Với capacity N, dùng array N phần tử; head là slot ghi tiếp; tail là slot đọc tiếp; count là số phần tử còn chờ. Trạng thái khởi đầu head=tail=count=0. Push kiểm tra count<N, ghi vào head, tăng head modulo N, tăng count. Pop kiểm tra count>0, lấy tail, tăng tail modulo N, giảm count.

### Tính trên giấy trước khi code

Với N=4, push A, B, C tạo head=3 tail=0 count=3. Pop lấy A, tail=1 count=2. Push D dùng slot 3 và head quay về 0; push E dùng slot 0, head=1 count=4, queue logic B,C,D,E. Head bằng tail nhưng queue đầy. Nếu push tiếp F theo reject new, cả trạng thái và nội dung không đổi. Pop bốn lần trả B,C,D,E; head=tail=1 count=0. Mảng vật lý có thể vẫn chứa giá trị cũ. count và tail xác định các phần tử có nghĩa; không dùng byte 0 làm dấu rỗng vì 0 là dữ liệu hợp lệ.

### Đặc tả API

```c
#define CAP 4
struct queue {
    int a[CAP];
    unsigned head, tail, count;
};
int push(struct queue *q, int value) {
    if (q->count == CAP) return 0;
    q->a[q->head] = value;
    q->head = (q->head + 1) % CAP;
    q->count++;
    return 1;
}
```

Mô hình một luồng, q hợp lệ đã zero-init. Quy ước 1 thành công, 0 vì đầy. Hàm pop tương ứng bên dưới kiểm tra rỗng trước khi đọc. API không cho bên ngoài tự thay các chỉ số. Trong chương trình thực, giấu representation qua header nếu cần bảo vệ invariants. Khi lưu pointer hãy định nghĩa lifetime, quyền sửa, và ai trả slot sau cùng; nếu không dễ gặp lỗi T02.

## Cạnh tranh dữ liệu và bộ nhớ

Một CPU thread ghi data và head trong khi thread khác đọc head và data. Nếu không đồng bộ, xung đột non-atomic trong C tạo data race với UB. Giả sử compiler/CPU làm cho head mới quan sát được trước khi consumer thấy data mới: consumer tưởng có mẫu và lấy nội dung cũ. Chỉ dùng volatile không tạo quan hệ publish.

Giải pháp dễ review đầu tiên ở user space là mutex bảo vệ toàn bộ queue và condition variable cho trạng thái có dữ liệu/còn chỗ. Luồng chờ lặp kiểm tra predicate dưới lock vì có thể bị đánh thức dù điều kiện chưa đúng. Với SPSC lock-free, cần kiểm chứng một producer, một consumer, kiểu atomic và quy tắc release/acquire; thiết kế tách head/tail thích hợp và đọc tài liệu kernel nếu ở kernel. Với DMA/IRQ, context và ordering khác, phải dùng primitives của subsystem. Bài này chỉ test FIFO tuần tự để cô lập logic.

## Toolchain: bốn giai đoạn từ C đến ELF

Một chương trình gồm main.c, queue.c và queue.h. Header thường khai báo API và type chung; source định nghĩa hàm. Header guard tránh include lặp trong một translation unit. Mỗi source được xử lý và dịch riêng. Ví dụ ở thư mục t03:

```bash
cc -E main.c -o main.i
cc -S -O0 main.c -o main.s
cc -c main.c -o main.o
cc -c queue.c -o queue.o
nm main.o
nm queue.o
cc main.o queue.o -o queue_demo
file queue_demo
readelf -h queue_demo
```

-E chỉ preprocess, -S tạo assembly, -c tạo object relocatable, lệnh cuối link. Với external symbol, nm thường in U khi chưa có định nghĩa trong object và T khi có symbol code. Linker giải quyết tham chiếu và relocation. Header sai hoặc thiếu có thể gây compile error; không link queue.o có thể tạo undefined reference; định nghĩa cùng external symbol hai nơi có thể gây multiple definition. Link thành công không đảm bảo hai file hiểu cùng layout hoặc chương trình chạy đúng.

ELF header chứa class, endianness, machine, entry point và loại file. Dynamic executable cần interpreter và thư viện phù hợp. Static link thường lớn hơn nhưng không tự bảo đảm chạy ở kiến trúc khác, không loại mọi phụ thuộc hệ thống. Dùng readelf -l để xem interpreter, readelf -d để xem NEEDED mà không chạy binary không tin cậy.

## GNU Make và đồ thị phụ thuộc

Make xây target từ prerequisites và recipe. Nó thường quyết định rebuild dựa vào sự tồn tại và timestamp. Nếu queue.o phụ thuộc queue.c nhưng không khai báo queue.h, sửa layout header có thể để lại .o cũ. Từ đó lỗi chỉ xuất hiện ở incremental build. Dùng dependency tự sinh do compiler để phản ánh các header thực sự được include.

```makefile
CC ?= cc
CFLAGS += -Wall -Wextra -MMD -MP
obj := main.o queue.o
demo: $(obj)
	$(CC) $(LDFLAGS) -o $@ $^
.PHONY: clean
clean:
	rm -f demo $(obj) $(obj:.o=.d)
-include $(obj:.o=.d)
```

$@ là target, $^ là danh sách prerequisite, $< thường là prerequisite đầu trong rule thích hợp. Recipe bắt đầu bằng Tab. Make có implicit rule biên dịch .c. Không dùng .PHONY trên binary thật; dùng cho clean/check. make -n hiện recipe dự kiến, make -j thực thi độc lập song song dựa trên graph; lỗi dependency có thể xuất hiện rõ hơn. Cờ build thay đổi không tự làm timestamp source mới, cần cơ chế cấu hình hoặc clean build có kiểm soát.

## Host, target và cross-compilation

Host là nơi build, target là nơi binary chạy. Nếu host x86-64 và target AArch64, dùng compiler/toolchain AArch64 có sysroot (headers và libraries phù hợp target). Một toolchain có compiler, assembler, linker, headers, libc và utilities. CPU architecture, ABI, dynamic interpreter và phiên bản library đều phải phù hợp. Ví dụ nếu đã cài toolchain aarch64-linux-gnu, make CC=aarch64-linux-gnu-gcc sau clean; file và readelf xác nhận machine AArch64. Không chạy trực tiếp trên host x86-64 trừ khi có môi trường tương thích. Kinh nghiệm này chuẩn bị T08 và hệ build image.

## Kiểm chứng bằng oracle và test biên

Tách test logic khỏi build và hardware. Mô hình tham chiếu có thể dùng array dịch trái khi pop, chậm hơn nhưng dễ hiểu. Sau mỗi phép push/pop, so return status, giá trị trả về, count và invariant. Đừng chỉ so output cuối. Viết ca rỗng, đầy, một slot, giá trị 0, vòng nhiều lần, reject không thay đổi state và mixed sequence với seed lưu lại. Nếu test random fail, ghi seed và thao tác đầu tiên sai để tái hiện. Đo hiệu năng riêng sau khi correctness đã có bằng chứng.

Bây giờ dùng queue và Makefile trong lab để biến lý thuyết thành phép thử tái tạo.

## Vì sao cần một hàng đợi hữu hạn?

Cảm biến tạo mẫu đều, còn tác vụ ghi file thỉnh thoảng phải chờ. Một hàng đợi cho phép hai tốc độ khác nhau trong thời gian ngắn. Nếu tốc độ vào trung bình cao hơn tốc độ ra mãi, mọi dung lượng hữu hạn đều sẽ đầy. Trên MCU hoặc board ít RAM, cần biết chính xác lúc nào từ chối mẫu mới và ai ghi nhận việc mất mẫu.

Bài này dùng FIFO một luồng, lưu giá trị int và **từ chối phần tử mới khi đầy**. Từng hàm chạy trọn vẹn trước hàm kế. Thiết kế đó giúp kiểm tra logic trước khi bàn đến IRQ, thread và thứ tự bộ nhớ.

## Vẽ vòng, viết bất biến

Hãy vẽ 4 ô, ghi head ở chỗ sẽ ghi tiếp, tail ở chỗ sẽ lấy tiếp. Ban đầu cả hai bằng 0. Sau khi push A, B, C, D, head lại bằng 0. Nếu chỉ quan sát hai chỉ số, trạng thái này trông giống lúc rỗng.

Ta lưu thêm count. Trước và sau mỗi thao tác thành công, phải có `0 ≤ count ≤ CAP` và `head == (tail + count) % CAP` với CAP dương nhỏ như trong lab. Khi từ chối thao tác, giữ nguyên cả dữ liệu lẫn metadata. Một thiết kế phổ biến khác dành trống một ô để phân biệt đầy và rỗng, khi đó chỉ chứa N − 1 phần tử.

Thử pop A và B, rồi push E, F. Mảng vật lý là E F C D nhưng thứ tự logic bắt đầu tại tail là C D E F. Để gửi một block liên tục, có thể cần tách hai đoạn ở cuối mảng.

## Cài đặt và điều kiện biên

Ví dụ trích từ queue.c, caller cấp một struct đã zero-initialize và con trỏ out hợp lệ, tách biệt với queue. Giá trị trả về là trạng thái, nên có thể lưu cả mẫu bằng 0.

```c
int pop(struct queue *q, int *out) {
    if (!q->count) return 0;
    *out = q->a[q->tail];
    q->tail = (q->tail + 1) % CAP;
    q->count--;
    return 1;
}
```

Khi quấn vòng với CAP bằng 4, chỉ số 3 tiến về 0. Thay modulo bằng mask `& (CAP - 1)` chỉ tương đương với chỉ số không âm và CAP là lũy thừa của hai. Thử tính với CAP bằng 3 trước khi tối ưu. Compiler có thể tự chọn phép toán phù hợp.

## CPU, IRQ và tốc độ nhận mẫu

Nếu tốc độ 1.000 mẫu mỗi giây và consumer đứng tối đa 12 ms, trong mô hình đều sẽ đến khoảng 12 mẫu. Cần cộng lượng tồn ban đầu, burst, sai lệch lịch và biên an toàn. Nếu lưu con trỏ thay vì giá trị, tính thêm số buffer phải giữ đến khi consumer xong.

Một ISR và một thread cùng sửa count có thể làm mất một cập nhật vì thao tác đọc, sửa, ghi không nhất thiết nguyên tử. `volatile` không thiết lập quan hệ đồng bộ. Đọc tài liệu circular buffers của kernel để so sánh mô hình một producer, một consumer với biến head và tail được công bố theo thứ tự. Không đem thẳng code một luồng này vào driver.

## Từ header tới binary

Preprocessor đưa nội dung queue.h vào từng translation unit. Compiler tạo main.o và queue.o với layout nhìn thấy lúc dịch. Linker ghép symbol. Nó thường không kiểm tra hai object có cùng quan niệm về kích thước struct. Một object cũ có thể liên kết thành công với layout khác.

```makefile
CFLAGS := -std=c11 -Wall -Wextra -g -MMD -MP
obj := main.o queue.o
run: $(obj)
	$(CC) $(LDFLAGS) $^ -o $@
-include $(obj:.o=.d)
```

Recipe dùng Tab. Rule ngầm của GNU Make gọi compiler với CFLAGS để tạo .o từ .c. `-MMD` tạo dependency cho header ngoài hệ thống, `-MP` thêm target rỗng để giảm lỗi dependency cũ khi bỏ header. `-include` cho phép lần đầu chưa tồn tại .d. Đặt mục tiêu mặc định trước khi include.

## Bắt lỗi chỉ xảy ra khi build tăng dần

Tại t03, đọc main.c. Seed cố định tạo cùng chuỗi thao tác để so với mảng tham chiếu dịch trái khi pop. Trong bản này test kiểm tra cả trạng thái lẫn giá trị và invariant sau từng bước.

```bash
make clean check
cat main.d queue.d
touch queue.h
make -n check
make check
```

Dự kiến `1000 OK, wraps=103, capacity=4` trên bộ fixture gốc. Sau touch phải thấy lệnh biên dịch lại **cả hai** object. Nếu chỉ chạy binary, kiểm tra dependency thực tế và timestamp. Trên filesystem có độ phân giải thời gian thấp hãy đợi một giây trước touch.

Khi gặp tình huống clean build qua, incremental lỗi, lưu lại dry run và .d trước khi xóa dấu vết. Thay đổi CFLAGS cũng có thể cần rebuild, Make thường không tự theo dõi nội dung dòng lệnh. Không chạy binary cố tình trộn layout.

## Tóm tắt và bước tiếp theo

Độ đúng có hai phần. Vòng đệm phải giữ thứ tự FIFO sau nhiều vòng và binary phải phản ánh source hiện tại. Lưu log, seed, phiên bản compiler và diff. Bước sau là phân biệt địa chỉ ảo, RAM và thanh ghi ngoại vi trước khi theo dõi tín hiệu trên board.
