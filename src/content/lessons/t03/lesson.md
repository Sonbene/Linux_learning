## Cấu trúc dữ liệu trong một hệ nhúng

Khi ứng dụng nhận mẫu từ UART, nó thường không thể xử lý mỗi mẫu ngay lúc nhận. Một bộ nhớ trung gian cho phép tách thời điểm tạo dữ liệu khỏi thời điểm tiêu thụ. Cấu trúc dữ liệu là một cách bố trí và truy cập thông tin với hợp đồng rõ ràng. Chọn cấu trúc dựa trên thao tác bắt buộc, giới hạn RAM, độ trễ và chính sách mất dữ liệu.

- Array lưu phần tử liên tục, truy cập theo chỉ số O(1), dễ tính kích thước và tận dụng cache. Chèn vào giữa có thể phải dịch nhiều phần tử.
- Linked list dùng pointer nối từng node, thuận tiện khi cần nối/bỏ node đã biết; tốn metadata, allocation và có thể phân tán trong RAM.
- Stack dùng LIFO, phần vào sau ra trước, phù hợp undo hay mô hình call stack.
- Queue dùng FIFO, phần vào trước ra trước, phù hợp luồng dữ liệu theo thứ tự.
- Ring buffer dùng mảng hữu hạn và tái sử dụng slot theo vòng. Push/pop có thể O(1) mà không dịch cả mảng.

O(1) nói số bước theo kích thước dữ liệu có giới hạn cố định; không cam kết số nanosecond. Cache miss, contention, preemption và I/O vẫn tạo độ trễ biến đổi.

## Chọn cấu trúc dữ liệu từ yêu cầu phần cứng và workload

Không chọn linked list vì nghe nhanh O(1), hoặc array vì C dễ. Xác định operation thường xảy ra, số phần tử tối đa, deadline, ownership và locality. Driver nhận mẫu sensor thường phải ghi nhanh, xử lý sau, giữ thứ tự, tránh allocate ở đường thời gian nhạy cảm. Command ưu tiên lại có policy khác. Big-O mô tả tăng trưởng theo n, không đo latency thật trên cache/bus.

| Cấu trúc | Truy cập | Thêm/bớt | Chi phí |
|---|---|---|---|
| Array cố định | index O(1) | chèn giữa O(n) | contiguous, capacity biết trước |
| Linked list | tìm O(n) | O(1) nếu có đúng node/liên kết | pointer overhead, allocation/lifetime |
| Stack | lấy top O(1) | push/pop top O(1) tùy implementation | LIFO |
| Queue | FIFO | O(1) với ring hoặc linked queue | policy full/empty |
| Heap priority | peek O(1) | O(log n) điển hình | ưu tiên, không FIFO tổng quát |

Array 1000 record 16 byte = 16.000 byte payload cộng metadata, alignment. Linked node còn pointer next (prev nếu doubly linked), padding, allocator metadata. Contiguous dễ prefetch hơn pointer chase, nhưng không suy luận speed chưa đo. Kernel intrusive list lưu link trong struct owner, cần lifetime + synchronization. Queue fixed capacity tránh malloc mỗi mẫu, cần định nghĩa full.

### Lập ngân sách trước khi code

Yêu cầu giả định 1 kHz, 16 byte/record, service có thể ngừng 30 ms, producer vẫn chạy. Tối thiểu khoảng 30 record, cần margin phase và backlog cũ; 64 slot ×16=1024 byte plus metadata. Nếu consumer average 900/s, queue tăng 100/s khi hoạt động ổn định, dù cap64 cuối cùng đầy. Tăng buffer mua thời gian, không giải quyết mất cân bằng dài hạn. Phải giảm producer, tăng service, drop có policy hoặc đổi requirement.

```formula
Backlog sinh trong 30 ms :: 1000 × 0.030 = 30 :: Khoảng 30 record, chưa tính phase và backlog cũ.
Dung lượng payload của 64 slot :: 64 × 16 = 1024 :: Đơn vị byte; chưa tính metadata.
Tốc độ backlog tăng :: 1000 − 900 = 100 :: Record/giây khi cả hai chạy ở tốc độ trung bình giả định.
```

Đo arrival rate, burst length, worst-case scheduling, record size, tolerated loss. Sensor chỉ cần trạng thái gần nhất có thể drop-oldest; frame command không idempotent drop/reorder có hậu quả khác. Không ghi đè silent. Thống kê dropped count, high water, sequence gap và timestamp. Số trên là giả định, không đo hardware.

## Năng lực xử lý, buffer và backpressure

Giả sử thiết bị tạo 50 mẫu/giây, mỗi mẫu 16 byte. Dữ liệu thô là 800 byte/giây. Nếu writer dừng 100 ms, khoảng 5 mẫu đến trong khoảng đó (còn phụ thuộc pha). Nếu lúc đầu queue đã có 3 mẫu, phải tính phần tồn 3 cộng 5, burst và dự phòng. Capacity 8 chỉ vừa đủ trong mô hình; không đảm bảo với scheduler thực.

Nếu producer tạo 50 mẫu/giây mãi mà consumer chỉ xử lý 40, backlog tăng trung bình 10 mẫu mỗi giây. Queue lớn chỉ kéo dài thời điểm đầy. Cần giảm tốc producer, tăng tốc consumer, hoặc quy định drop và báo cáo để hệ thống không im lặng mất dữ liệu.

- Reject new: giữ dữ liệu cũ, báo thất bại với mẫu mới.
- Drop oldest: giữ cập nhật gần nhất, tăng bộ đếm mất mẫu.
- Block: producer chờ đến khi có slot; chỉ dùng khi context được phép ngủ và không tạo deadlock.
- Backpressure: điều chỉnh nguồn phát qua flow control hoặc cơ chế ứng dụng nếu thiết bị hỗ trợ.

Không áp dụng tùy ý chính sách block cho interrupt handler. Một sản phẩm đo chính xác có yêu cầu khác với màn hình hiển thị giá trị mới nhất.

## Từ producer/consumer đến trạng thái đầy, rỗng và kết thúc

Queue là interface finite, không tiêu thụ vô hạn. Full phải trả lỗi, chờ, drop-newest/oldest. Empty có thể chờ, trả EAGAIN-like, hoặc kết thúc nếu producer đóng và hết data. Empty và closed khác nhau như pipe T06. Chỉ count=0 kết luận EOF sẽ bỏ data producer chưa kịp ghi.

```flow
Producer | validate record, sequence, ownership; không giữ view của slot đã reuse.
Enqueue | Nếu còn capacity, ghi và cập nhật invariant; đầy áp policy.
Ring | Các slot cố định, order bắt đầu tail; head là vị trí ghi kế.
Dequeue | Nếu có record copy/transfer rồi trả slot. Empty và open thì wait/retry.
Consumer | Xử lý chậm ngoài lock; đo latency và sequence.
Close + drain | Producer báo done, consumer xử lý hết, cleanup sau join.
```

Reject/drop-newest giữ backlog, producer biết thất bại. Drop-oldest ưu tiên mới nhưng phải update tail/count và release owner của record bị bỏ. Blocking tạo backpressure cho producer có thể chờ; IRQ handler không được ngủ bằng mutex. Nếu hardware không dừng được, blocking có thể overrun FIFO hardware. Định policy trước code.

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

## Tính từng bước head, tail, count với capacity 4

Head slot ghi kế, tail slot đọc kế, count số phần tử valid, 0 <= count <= CAP, head=(tail+count)%CAP. Bắt đầu q={0}. Cửa sổ valid có thể cắt mép array; physical memory liên tục không đồng nghĩa logical order liên tục.

```formula
Bất biến count :: 0 ≤ count ≤ CAP :: CAP là tổng số slot; cả CAP slot đều dùng được.
Head ghi, tail đọc (quy ước T03) :: head = (tail + count) mod CAP :: Không nhầm với quy ước tên head/tail ngược lại ở T14.
```

| Operation | H | T | Count | FIFO |
|---|---:|---:|---:|---|
| init | 0 | 0 | 0 | rỗng |
| push A | 1 | 0 | 1 | A |
| push B,C,D | 0 | 0 | 4 | A B C D |
| push E reject | 0 | 0 | 4 | không đổi |
| pop | 0 | 1 | 3 | B C D |
| pop | 0 | 2 | 2 | C D |
| push E | 1 | 2 | 3 | C D E |
| push F | 2 | 2 | 4 | C D E F |
| pop x4 | 2 | 2 | 0 | rỗng |

Count 0 và 4 đều H=T. Nếu chỉ so H=T nhầm full/empty. Ba design: thêm count (đủ CAP, đồng bộ shared count); để trống một slot (usable CAP-1); monotonically increasing counters với quy tắc wrap được chứng minh. Không trộn công thức.

Với CAP power-of-two, unsigned index modulo CAP tương đương & (CAP-1). CAP6 mask5, 2&5=0 nhưng 2%6=2. Tối ưu chỉ đúng khi chứng minh CAP power-of-two và kiểu/biên phù hợp. Compiler thường tối ưu modulo constant; đo trước sửa. Nếu mask, static assertion CAP>0 và (CAP & (CAP-1))==0. Lab dùng modulo, test CAP khác bằng oracle.

## Mã nguồn queue.h, queue.c và main.c đầy đủ

Header định API, state, cap. push/pop nhận q đã init, out của pop ghi được và tách state. Trả 1 success, 0 full/empty state unchanged. Queue int đơn luồng, không NULL check, không allocate, không thread-safe. Caller giữ contract.

```c
#ifndef QUEUE_H
#define QUEUE_H
#include <stddef.h>
#define CAP 4
struct queue { size_t head, tail, count; int a[CAP]; };
int push(struct queue *q, int x);
int pop(struct queue *q, int *out);
#endif
```

```c
#include "queue.h"
int push(struct queue *q, int x) {
    if (q->count == CAP) return 0;
    q->a[q->head] = x;
    q->head = (q->head + 1) % CAP;
    q->count++;
    return 1;
}
int pop(struct queue *q, int *out) {
    if (!q->count) return 0;
    *out = q->a[q->tail];
    q->tail = (q->tail + 1) % CAP;
    q->count--;
    return 1;
}
```

```c
#include "queue.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
int main(void) {
    struct queue q={0};
    int ref[CAP]={0},out=0;
    size_t n=0, wraps=0;
    uint32_t seed=42;
    for (int i=0;i<1000;i++) {
        seed=1664525U*seed+1013904223U;
        if (seed >> 31) {
            int ok=push(&q,i);
            assert(ok == (n<CAP));
            if(ok){ref[n++]=i;if(!q.head)wraps++;}
        } else {
            int ok=pop(&q,&out);
            assert(ok == (n!=0));
            if(ok){assert(out==ref[0]);n--;memmove(ref,ref+1,n*sizeof *ref);}
        }
        assert(n==q.count && q.head<CAP && q.tail<CAP);
        assert(q.head==(q.tail+n)%CAP);
    }
    printf("1000 OK, wraps=%zu, capacity=%d\n",wraps,CAP);
    return 0;
}
```

### Chứng minh invariant và test

push kiểm count==CAP trước ghi; tại head có slot trống nhờ invariant. Gán x, advance modulo, count++ giữ head=(tail+count)%CAP. pop empty trả unchanged; có data đọc tail, advance tail, count--, tổng tail+count giữ modulo. Không clear slot vừa pop vì logical validity do count; secret/owner pointer cần policy cleanup. CAP>0 giữ index trong [0,CAP).

Oracle dùng array dịch content để mô hình FIFO độc lập. Cùng op áp queue và reference; assert accept/reject, value, count, invariant. Không dùng implementation ring cùng algorithm làm oracle duy nhất. LCG uint32_t seed42 tạo 1000 op, overflow modulo chủ ý. Fixture báo 1000 OK, wraps=103, capacity=4. Wraps đếm push qua head=0, không thời gian. NDEBUG tắt assert; build test không NDEBUG, production test có explicit return. Thêm sequence full→reject→drain→wrap cố định.

## Cạnh tranh dữ liệu và bộ nhớ

Một CPU thread ghi data và head trong khi thread khác đọc head và data. Nếu không đồng bộ, xung đột non-atomic trong C tạo data race với UB. Giả sử compiler/CPU làm cho head mới quan sát được trước khi consumer thấy data mới: consumer tưởng có mẫu và lấy nội dung cũ. Chỉ dùng volatile không tạo quan hệ publish.

Giải pháp dễ review đầu tiên ở user space là mutex bảo vệ toàn bộ queue và condition variable cho trạng thái có dữ liệu/còn chỗ. Luồng chờ lặp kiểm tra predicate dưới lock vì có thể bị đánh thức dù điều kiện chưa đúng. Với SPSC lock-free, cần kiểm chứng một producer, một consumer, kiểu atomic và quy tắc release/acquire; thiết kế tách head/tail thích hợp và đọc tài liệu kernel nếu ở kernel. Với DMA/IRQ, context và ordering khác, phải dùng primitives của subsystem. Bài này chỉ test FIFO tuần tự để cô lập logic.

## Data race: từ một phép push đến hai CPU

Producer và consumer truy cập q.count; ++/-- gồm load, arithmetic, store không transaction. Giả sử count=1, P load1, C load1, P ghi2, C ghi0; count sai dù thực còn 1. Đây là mental model lost update; C11 non-atomic concurrent accesses có write không synchronization là UB, không chỉ hai interleaving dự đoán. Compiler tối ưu dựa không data race.

Mutex bảo vệ critical section: thread lock mới truy cập H/T/count/data. Unlock và lock sau đó tạo synchronization theo API. Đừng bảo vệ count bỏ data. Push trước unlock publish record; pop trong lock lấy ổn định. Copy ra local rồi unlock trước xử lý chậm. Mutex owner có thể bị deschedule, không đảm bảo deadline. Trong kernel mutex context có thể ngủ; IRQ không tùy ý lock. Spinlock, disable IRQ, worker tùy context.

### Vì sao condition variable luôn dùng while?

Thread nắm mutex => kiểm predicate => pthread_cond_wait atomically release mutex và đợi => khi return reacquire => kiểm predicate lại. Có spurious wakeup, hoặc thread khác lấy record trước khi ta schedule. Signal không phải byte message tích lũy; predicate state là nguồn sự thật. Cập nhật state dưới lock và signal theo protocol.

```flow
Consumer lock | Đọc count và closed dưới cùng mutex.
Predicate false | count=0 && !closed thì cond_wait nhả lock và ngủ.
Producer lock + push | Ghi record, tăng count; signal not_empty rồi unlock.
Consumer wake + reacquire | Thức giả hoặc record đã bị lấy; recheck while.
Pop hoặc done | count>0 pop; count=0 && closed thoát.
```

Không dùng if thay while, sleep thay synchronization. API pthread user space khác kernel mutex/waitqueue. C11 atomics có ordering, lock-free SPSC có thể dùng writer-own-head, reader-own-tail, release publish và acquire observe; xét ordering cả hai hướng reuse slot, wrap, đúng một writer/reader, lifetime. Linux circular-buffers mô tả power-of-two và barriers; không bê kernel macro/memory model sang user space. Không thay volatile vào queue: sai.

## Lab đa luồng: queue có backpressure và close/drain

thread_queue.c dùng queue.h/queue.c. Producer 10.000 int theo thứ tự, block full. Consumer chờ empty và open, pop rồi check sequence ngoài lock. Producer closed sau enqueue cuối, consumer drain tới count0. Không phụ thuộc sleep, CPU count, timing. Pthread error fatal cho process lab; không framework recovery.

```c
#define _POSIX_C_SOURCE 200809L
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "queue.h"

enum { RECORDS = 10000 };
static struct queue q;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t not_empty = PTHREAD_COND_INITIALIZER;
static pthread_cond_t not_full = PTHREAD_COND_INITIALIZER;
static int closed;

static void must(int error, const char *what)
{
    if (error) { fprintf(stderr, "%s: %s\n", what, strerror(error)); exit(1); }
}
static void *producer(void *arg)
{
    (void)arg;
    for (int i = 0; i < RECORDS; ++i) {
        must(pthread_mutex_lock(&lock), "lock");
        while (q.count == CAP)
            must(pthread_cond_wait(&not_full, &lock), "wait full");
        if (!push(&q, i)) exit(1);
        must(pthread_cond_signal(&not_empty), "signal empty");
        must(pthread_mutex_unlock(&lock), "unlock");
    }
    must(pthread_mutex_lock(&lock), "lock");
    closed = 1;
    must(pthread_cond_broadcast(&not_empty), "close");
    must(pthread_mutex_unlock(&lock), "unlock");
    return NULL;
}
static void *consumer(void *arg)
{
    (void)arg;
    int received = 0;
    for (;;) {
        int value;
        must(pthread_mutex_lock(&lock), "lock");
        while (q.count == 0 && !closed)
            must(pthread_cond_wait(&not_empty, &lock), "wait empty");
        if (q.count == 0 && closed) {
            must(pthread_mutex_unlock(&lock), "unlock");
            break;
        }
        if (!pop(&q, &value)) exit(1);
        must(pthread_cond_signal(&not_full), "signal full");
        must(pthread_mutex_unlock(&lock), "unlock");
        if (value != received++) exit(1);
    }
    if (received != RECORDS) exit(1);
    printf("FIFO: %d records, closed and drained\n", received);
    return NULL;
}
int main(void)
{
    pthread_t p, c;
    must(pthread_create(&c, NULL, consumer, NULL), "consumer");
    must(pthread_create(&p, NULL, producer, NULL), "producer");
    must(pthread_join(p, NULL), "join producer");
    must(pthread_join(c, NULL), "join consumer");
    int rc = !(q.count == 0 && closed && q.head == q.tail);
    must(pthread_cond_destroy(&not_empty), "destroy empty");
    must(pthread_cond_destroy(&not_full), "destroy full");
    must(pthread_mutex_destroy(&lock), "destroy mutex");
    return rc;
}
```

### Phân tích code và điều kiện kết thúc

q/closed init static. Mutex giữ toàn state, không đọc count ngoài lock trong khi thread chạy. Producer lock, while full chờ not_full. push kiểm success, signal not_empty. Consumer lock và while empty && !closed. Empty + closed unlock và break; closed nhưng còn data tiếp tục pop. Sau pop signal not_full, unlock rồi kiểm expected sequence. Main tạo consumer trước (có thể chờ), producer, join cả hai. Sau join không concurrent accesses, check q.count=0, closed=1, H=T. Destroy condition/mutex. Pthread API trả error number trực tiếp, must dùng strerror(return), khác syscall -1/errno. Nếu create/join/lock lỗi, process demo exit nonzero; production cần lifecycle/cancellation/timeout.

```bash
cd labs/t03
cc -std=c11 -Wall -Wextra -Werror -pthread queue.c thread_queue.c -o thread_queue
./thread_queue
```

Expected FIFO: 10000 records, closed and drained. Số lần block/signal/scheduling/thời gian không cố định. Chạy nhiều lần kiểm return. TSan nếu host hỗ trợ là bổ sung: cc -g -O1 -fsanitize=thread -pthread queue.c thread_queue.c -o race_check. Build riêng với ASan, không phải proof.

### Bài độc lập

Thêm max_count dưới lock; không assert exact. Giảm CAP1, build cả hai file với header mới, count design còn đúng. CAP6 giữ modulo, oracle xanh. RECORDS=0, consumer thoát dù không có data. Không bỏ mutex để xem crash trên hệ thống thật; nếu muốn test race dùng fixture nhỏ VM/TSan.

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

## Mở từng artifact build để thấy compiler làm gì

gcc/cc điều phối preprocess, compiler, assembler, linker. include không link library; đưa declaration/macro vào translation unit. TU khác theo define. Compiler kiểm type/tạo instruction; assembler tạo relocatable object. Linker ghép symbol definition/reference, relocation, ELF executable hoặc shared object. Dynamic loader resolve dependency runtime.

```flow
queue.c + queue.h | Preprocess textual includes, conditional macros.
queue.i | Compiler parse type, optimize, tạo assembly target.
queue.s | Assembler tạo queue.o, section/symbol/relocation.
queue.o + main.o | Linker resolve push/pop, runtime objects/libc.
ELF run | Kernel load ELF; interpreter nếu dynamic; CPU chạy entry/runtime/main.
```

```bash
cd labs/t03
cc -std=c11 -E queue.c -o queue.i
cc -std=c11 -S -O0 queue.i -o queue.s
cc -c queue.s -o inspect.o
readelf -h inspect.o
readelf -SW inspect.o
nm inspect.o
cc -std=c11 -c main.c -o inspect-main.o
nm -u inspect-main.o
cc inspect-main.o inspect.o -o inspect-run
readelf -h inspect-run
./inspect-run
```

queue.o định push/pop (nm thường T), main.o U references. Linker thấy symbol, không kiểm toàn chữ ký C liên TU. Prototype sai có thể link mà ABI mismatch; dùng header chung/warnings. .text instruction, .data init, .bss zero-init thường, .rodata constant tùy compiler. ELF relocatable ET_REL; PIE executable ET_DYN, không phải shared lib chỉ vì DYN. readelf -h machine/type, -l program headers, -r relocations, nm, objdump -dr.

### Compile, link và loader error

Thiếu ; hoặc type mismatch → compile. main.c -c thành công dù thiếu queue.o; link main.o đơn báo undefined reference push/pop. Hai definition non-static trùng tên multiple definition. static chỉ private khi đúng design; không thêm để che missing API. Dynamic loader không thấy library báo trước main; sai machine Exec format error. Điều tra artifact/stage, không sửa queue khi linker thiếu symbol.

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

## Makefile là đồ thị dependency, không phải shell script

```makefile
CFLAGS := -std=c11 -Wall -Wextra -Wpedantic -g -MMD -MP
obj := main.o queue.o
check: run
	./run
run: $(obj)
	$(CC) $(LDFLAGS) $^ -o $@
-include $(obj:.o=.d)
.PHONY: check clean
clean:
	rm -f run main.o queue.o main.d queue.d
```

run phụ thuộc main.o queue.o; recipe dùng automatic variable $^ prerequisites không lặp, $@ target. CFLAGS compile implicit .c→.o, LDFLAGS link. Recipe dòng thường shell riêng, tab đầu dòng. .PHONY check/clean tránh file trùng tên. Default goal check, build run nếu cần, sau ./run. -MMD tạo .d user-header dependencies; -MP phony targets header giúp khi header đổi tên/xóa; -include đọc .d nếu có.

```flow
make check | Goal run cần tồn tại/mới.
Dependency files | main.d, queue.d nội dung object phụ thuộc source/header.
Check mtimes | Header/source mới hơn object hoặc object thiếu, compile.
Link | Object mới hơn run thì relink, không thì skip link.
Recipe check | Phony, chạy ./run mỗi lần.
```

Nếu struct queue đổi CAP/layout, main.o cũ allocate size/offset cũ; queue.o mới truy cập theo offset mới. Linker chỉ symbol giống, không biết hai TU thống nhất layout. UB/memory corruption. Dependency + clean đối chứng. Build lớn dùng out-of-tree cho arch/config. CFLAGS thay không tự làm timestamp hết hạn; clean hoặc graph theo config. Make -j cần dependency đủ, không dựa thứ tự dòng.

```bash
make clean check
make -n check
touch queue.h
make -n check
make check
cat main.d queue.d
```

Expected -n sau touch hiển thị compile main.c và queue.c, relink rồi check; format tùy Make/CC. Kiểm stat nếu timestamp coarse. Không always clean che incremental bug; test clean, header change, no-change.

## Host, target và cross-compilation

Host là nơi build, target là nơi binary chạy. Nếu host x86-64 và target AArch64, dùng compiler/toolchain AArch64 có sysroot (headers và libraries phù hợp target). Một toolchain có compiler, assembler, linker, headers, libc và utilities. CPU architecture, ABI, dynamic interpreter và phiên bản library đều phải phù hợp. Ví dụ nếu đã cài toolchain aarch64-linux-gnu, make CC=aarch64-linux-gnu-gcc sau clean; file và readelf xác nhận machine AArch64. Không chạy trực tiếp trên host x86-64 trừ khi có môi trường tương thích. Kinh nghiệm này chuẩn bị T08 và hệ build image.

## Host, target, sysroot, ABI và dynamic loader

Cross compiler chạy host nhưng emit target instruction. aarch64-linux-gnu-gcc tạo AArch64 Linux ELF; arm-linux-gnueabihf-gcc hướng ARM32 hard-float ABI. arm-none-eabi cho bare-metal khác Linux libc/runtime. Sysroot có headers/thư viện/loader target. Host headers hoặc lib gây mismatch; dùng SDK target. ABI còn libc glibc/musl, symbol version, float calling convention và kernel API.

```bash
cc -dumpmachine
cc -print-sysroot
file inspect-run
readelf -hW inspect-run
readelf -lW inspect-run
readelf -dW inspect-run
```

Nếu có SDK đã cài trong VM:

```bash
aarch64-linux-gnu-gcc -dumpmachine
aarch64-linux-gnu-gcc -std=c11 queue.c main.c -o run-aarch64
readelf -hW run-aarch64
readelf -lW run-aarch64 | grep -i interpreter
```

Không giả output target. Không chạy nếu host thiếu native/compatible loader. QEMU user-mode + sysroot phù hợp test C logic, không thay MMIO/controller. Board rootfs phải có interpreter path ELF yêu cầu. Static link giảm runtime deps không sửa ISA, licensing, kernel ABI/NSS. Không ldd ELF không tin; readelf inspect tĩnh. Manifest host, compiler version/dumpmachine, sysroot, hash, flags, artifact sha256; so log binary. Kernel module dùng Kbuild/headers/config target, không libc.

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

## Ca debug: mất mẫu và lỗi chỉ xuất hiện khi incremental build

Case1 sequence gaps khi producer nhanh. Workload cố định, log attempted/accepted/dropped/consumed, high water; khi drained accepted=consumed trong reject-newest, attempted=accepted+dropped. Nếu mất data khi count chưa full, kiểm record lifetime, lock, invariant. Oracle single-thread trước rồi thread_queue. Đo scheduling/latency target; không kết luận IRQ/cache từ host. Case2 clean tốt, sửa CAP8 rồi make, crash. Kiểm make -n, main.d/queue.d, nm/readelf trong bản sao lab. Nếu object cũ, sửa dependency và build incremental. Nếu cả hai compile, kiểm struct state và logic. Regression touch header, CAP non-power-of-two, thread empty/close. Không sleep hoặc always clean làm fix chính.

## Sáu buổi học để tự review

1. Chọn array/list/stack/queue theo workload, tính RAM/backlog.
2. Vẽ H/T/count, chạy queue/main, CAP6 bản sao và oracle.
3. Đọc Linux circular-buffers, phân biệt one-slot-empty/count, SPSC/shared state; không copy kernel barrier sang app.
4. Compile .i,.s,.o,ELF, nm/readelf, gây link error lành tính, sửa dependency.
5. Chạy thread_queue, drain, RECORDS0/CAP1, học predicate/mutex/error. Không ghi latency chưa đo.
6. Cross-compile nếu có SDK, verify ELF; quiz và review AI nói volatile đủ/mask modulo mọi CAP. Thiết kế oracle trước code.

Khi giải thích được producer qua ring tới consumer và source đến executable bằng sơ đồ của mình, chuyển T04 CPU/MMU/bus. Queue chưa ISR-safe là chủ đích tách cơ chế.

## Tóm tắt và bước tiếp theo

Độ đúng có hai phần. Vòng đệm phải giữ thứ tự FIFO sau nhiều vòng và binary phải phản ánh source hiện tại. Lưu log, seed, phiên bản compiler và diff. Bước sau là phân biệt địa chỉ ảo, RAM và thanh ghi ngoại vi trước khi theo dõi tín hiệu trên board.
