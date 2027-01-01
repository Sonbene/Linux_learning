## 1. Bài toán kỹ thuật và đích đến

T39 đưa concurrency từ kiến thức T14 vào debugging. Data race trong C user space có thể là undefined behavior, không nên tạo chương trình racy thật để “xem lỗi đôi khi”. Thay vào đó mô hình interleaving xác định hai task đọc cùng counter rồi ghi, chứng minh lost update. Sau đó chạy pthread mutex đúng để kiểm 2000 increments; không cố tạo AB/BA deadlock làm treo máy. Trong kernel, memory model, atomic, lock, refcount, RCU và debug tooling có contract riêng. Mục tiêu chọn primitive dựa trên invariant/context/lifetime và giải thích báo cáo lockdep/KASAN/KCSAN, không chỉ thêm lock bừa.

Đầu ra của tuần: Hai báo cáo đã giải thích, sơ đồ thứ tự khóa và 1.000 vòng hữu hạn. Ghi tool nào thực sự chạy. Mục tiêu: Tìm lỗi đồng thời bằng lịch chạy và kiểm thử có chủ đích. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: KCSAN im lặng có loại trừ race không? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Phần model dùng giá trị tự tạo để luyện cách suy luận, không phải log, số đo hoặc driver thật.

### Hợp đồng đầu ra

- C data race vs kernel race, interleaving and invariants
- Mutex/spinlock/atomic/refcount/RCU selection
- Lock ordering, deadlock and priority inversion
- Lockdep, KASAN/KCSAN/UBSAN and capability limits
- Deterministic concurrent scenarios and stress
- RCA, minimal patch, test negative and rerun

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ Data race và lost update tới RCA và regression, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
Data race và lost update | Hai accesses xung đột không đồng bộ có thể vi phạm C memory model.
Invariants và critical section | Lock bảo vệ hợp đồng nhiều field, không chỉ một dòng code.
Atomic và refcount | Atomic operation không tự bảo vệ toàn bộ object invariant/lifetime.
RCU | RCU tối ưu read-mostly bằng grace period, không miễn mọi synchronization.
Lock ordering | Vòng AB/BA tạo deadlock possibility.
Lockdep | Dynamic dependency checker phát hiện nhiều lỗi locking trong paths đã thấy.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| Data race và lost update | Hai accesses xung đột không đồng bộ có thể vi phạm C memory model. | Dùng explicit schedule/barrier và invariant, không dựa probability. |
| Invariants và critical section | Lock bảo vệ hợp đồng nhiều field, không chỉ một dòng code. | Vẽ interleaving và lock scope, test both paths. |
| Atomic và refcount | Atomic operation không tự bảo vệ toàn bộ object invariant/lifetime. | Đọc atomic/refcount docs và lifetime protocol; check owner and ref acquisition. |
| RCU | RCU tối ưu read-mostly bằng grace period, không miễn mọi synchronization. | Tra RCU docs và dereference/access context, source caller. |
| Lock ordering | Vòng AB/BA tạo deadlock possibility. | Vẽ wait-for graph và document lock hierarchy, test finite schedule. |
| Lockdep | Dynamic dependency checker phát hiện nhiều lỗi locking trong paths đã thấy. | Đọc lockdep design, config, lock class và trace cả hai order. |
| KASAN, KCSAN, UBSAN | Tool tìm lớp lỗi khác nhau, coverage hữu hạn. | Tra docs đúng config/architecture, preserve report và rerun negative. |
| RCA và regression | Tái hiện schedule, thay tối thiểu và kiểm bất biến. | Ghi test scopes, counterexample, ownership/lock order và remaining paths. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. Data race và lost update

### Hiểu từ trực quan

Hai accesses xung đột không đồng bộ có thể vi phạm C memory model.

Trong C user space, conflicting non-atomic accesses từ threads, ít nhất một write không happens-before, tạo data race UB. Kernel LKMM có primitives và rules riêng; race logic có thể xảy ra dù dùng atomics từng thao tác. Model sequential mô phỏng schedule không thực hiện UB.

### Ví dụ và cơ chế thực thi

a=x,b=x cùng đọc 10; a ghi11,b ghi11; expected12 nhưng actual11.

### Ngộ nhận cần bác bỏ

Nếu chạy đủ nhiều và hiếm fail thì code đúng.

### Dấu vết cần kiểm

Dùng explicit schedule/barrier và invariant, không dựa probability.

## 4. Invariants và critical section

### Hiểu từ trực quan

Lock bảo vệ hợp đồng nhiều field, không chỉ một dòng code.

Nếu head/used/buffer hoặc count state phải nhất quán, lock scope bao cả read-modify-write và validation. Split read/check/write qua unlock có TOCTOU. T14 FIFO từng minh họa. Mutex dùng context ngủ được, spinlock cho context phù hợp và section ngắn.

### Ví dụ và cơ chế thực thi

Lock từng read và write riêng vẫn lost update nếu invariant cần toàn operation.

### Ngộ nhận cần bác bỏ

Thêm lock quanh assignment cuối là đủ.

### Dấu vết cần kiểm

Vẽ interleaving và lock scope, test both paths.

## 5. Atomic và refcount

### Hiểu từ trực quan

Atomic operation không tự bảo vệ toàn bộ object invariant/lifetime.

atomic increment xử lý counter operation; ordering phụ thuộc API; nhiều field cần lock hoặc protocol. refcount_t chuyên reference lifetime, khác counter statistics; acquire object trước use và release theo path; tránh resurrect/free races.

### Ví dụ và cơ chế thực thi

Đọc pointer rồi increment ref sau khi object có thể free là lỗi lifetime.

### Ngộ nhận cần bác bỏ

atomic counter nghĩa mọi field protected.

### Dấu vết cần kiểm

Đọc atomic/refcount docs và lifetime protocol; check owner and ref acquisition.

## 6. RCU

### Hiểu từ trực quan

RCU tối ưu read-mostly bằng grace period, không miễn mọi synchronization.

Reader dùng read-side critical section và pointer access API phù hợp; writer publish replacement, defer free tới grace period; concurrent writer cần serialize theo data structure. Không mặc định reader có thể sleep trong mọi RCU flavor.

### Ví dụ và cơ chế thực thi

Xóa node khỏi list không nghĩa free ngay nếu reader cũ còn thấy.

### Ngộ nhận cần bác bỏ

RCU là mutex nhanh hơn thay được mọi lock.

### Dấu vết cần kiểm

Tra RCU docs và dereference/access context, source caller.

## 7. Lock ordering

### Hiểu từ trực quan

Vòng AB/BA tạo deadlock possibility.

Nếu task1 giữ A rồi đợi B, task2 giữ B rồi đợi A, có cycle. Quy định rank A<B cho mọi path; không gọi callback ẩn lấy lock đảo order. Priority inversion khác deadlock: high-priority chờ resource held by lower-priority task.

### Ví dụ và cơ chế thực thi

order_ok(0,1) true, (1,0) false trong fixture. Không acquire actual locks theo order sai.

### Ngộ nhận cần bác bỏ

Thêm timeout là giải pháp duy nhất cho deadlock.

### Dấu vết cần kiểm

Vẽ wait-for graph và document lock hierarchy, test finite schedule.

## 8. Lockdep

### Hiểu từ trực quan

Dynamic dependency checker phát hiện nhiều lỗi locking trong paths đã thấy.

Lockdep xây dependency graph lock classes, context and order, có thể báo potential deadlock không cần actual hang. Phụ thuộc CONFIG_LOCKDEP/PROVE_LOCKING và path coverage; không chứng minh no deadlock toàn hệ.

### Ví dụ và cơ chế thực thi

AB/BA báo cycle khi paths được quan sát; fix order rồi regression.

### Ngộ nhận cần bác bỏ

Không warning lockdep nghĩa tất cả locks đúng.

### Dấu vết cần kiểm

Đọc lockdep design, config, lock class và trace cả hai order.

## 9. KASAN, KCSAN, UBSAN

### Hiểu từ trực quan

Tool tìm lớp lỗi khác nhau, coverage hữu hạn.

KASAN kiểm nhiều lỗi memory safety như out-of-bounds/use-after-free tùy mode; báo allocation/free/use stack. KCSAN sampling data races theo kernel instrumentation và watchpoints; không phát hiện mọi race. UBSAN bắt một số undefined behavior. Debug builds ảnh hưởng timing, footprint.

### Ví dụ và cơ chế thực thi

KASAN UAF: xác định allocated object, freeing path, access after free; không sửa bằng thêm arbitrary delay.

### Ngộ nhận cần bác bỏ

Một sanitizer thay thế tất cả test, không warning là chứng minh an toàn.

### Dấu vết cần kiểm

Tra docs đúng config/architecture, preserve report và rerun negative.

## 10. RCA và regression

### Hiểu từ trực quan

Tái hiện schedule, thay tối thiểu và kiểm bất biến.

Deterministic model tách logic khỏi scheduler probability; pthread mutex test chạy thực nhưng không thể bao hết interleavings. Stress, sanitizer, source review và negative oracle bổ sung nhau. Không cố tạo real kernel deadlock hoặc crash trên host.

### Ví dụ và cơ chế thực thi

1000 sequential Vector x; racy_schedule returns x+1; serialized x+2; actual safe_threads total2000.

### Ngộ nhận cần bác bỏ

Chạy 1000 vòng là proof mọi concurrency bugs đã hết.

### Dấu vết cần kiểm

Ghi test scopes, counterexample, ownership/lock order và remaining paths.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Racy reads :: a = b = 10 :: snapshot trước write
First write :: x = 10 + 1 = 11 :: task A
```

```formula
Second write :: x = 10 + 1 = 11 :: task B ghi đè
Serialized :: 10 + 1 + 1 = 12 :: invariant đúng
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| Hai task đọc x=10 trước write | Final11 thay vì12 | Hai increments luôn atomically 12. |
| Serialized increments x=10 | Final12 | Lock chỉ quanh write đủ. |
| Atomic counter nhưng pointer lifetime mất | Cần protocol lifetime | atomic_inc sau đọc pointer luôn safe. |
| RCU remove node | Defer free đến grace period | Free ngay sau unlink. |
| A rank0 rồi B rank1 | Cho phép | Lock đảo order tùy code path. |
| Lockdep không báo | Chưa chứng minh no deadlock | Lockdep PASS tuyệt đối. |
| KASAN report UAF | Tìm alloc/free/access và ownership | Đổi pointer thành NULL ở một caller đủ chắc. |
| 1000 model schedules + pthread mutex | Claim bounded tests, không kernel sanitizer | Kernel race chắc chắn hết. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: Hai task đọc x=10 trước write

### Prediction

Giả sử chỉ có điều kiện này: Hai task đọc x=10 trước write. Kết quả dự kiến: Final11 thay vì12. Để giải thích phải truy lại khái niệm Data race và lost update, không chỉ nhớ đáp án. Cả hai snapshot10, lost update.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Hai increments luôn atomically 12.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Tính state từng bước, model không UB.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Tính state từng bước, model không UB.

## 14. Tình huống 2: Serialized increments x=10

### Prediction

Giả sử chỉ có điều kiện này: Serialized increments x=10. Kết quả dự kiến: Final12. Để giải thích phải truy lại khái niệm Invariants và critical section, không chỉ nhớ đáp án. Mỗi task đọc giá trị đã cập nhật của trước.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Lock chỉ quanh write đủ.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So critical section.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So critical section.

## 15. Tình huống 3: Atomic counter nhưng pointer lifetime mất

### Prediction

Giả sử chỉ có điều kiện này: Atomic counter nhưng pointer lifetime mất. Kết quả dự kiến: Cần protocol lifetime. Để giải thích phải truy lại khái niệm Atomic và refcount, không chỉ nhớ đáp án. Atomic không bảo vệ object đã free.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: atomic_inc sau đọc pointer luôn safe.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Review reference acquisition và unpublish/free.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Review reference acquisition và unpublish/free.

## 16. Tình huống 4: RCU remove node

### Prediction

Giả sử chỉ có điều kiện này: RCU remove node. Kết quả dự kiến: Defer free đến grace period. Để giải thích phải truy lại khái niệm RCU, không chỉ nhớ đáp án. Reader cũ có thể đang giữ pointer.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Free ngay sau unlink.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Trace read-side API và synchronize/callback.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Trace read-side API và synchronize/callback.

## 17. Tình huống 5: A rank0 rồi B rank1

### Prediction

Giả sử chỉ có điều kiện này: A rank0 rồi B rank1. Kết quả dự kiến: Cho phép. Để giải thích phải truy lại khái niệm Lock ordering, không chỉ nhớ đáp án. Thứ tự tăng tránh cycle trong policy.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Lock đảo order tùy code path.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. order_ok test cả AB/BA/AA.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. order_ok test cả AB/BA/AA.

## 18. Tình huống 6: Lockdep không báo

### Prediction

Giả sử chỉ có điều kiện này: Lockdep không báo. Kết quả dự kiến: Chưa chứng minh no deadlock. Để giải thích phải truy lại khái niệm Lockdep, không chỉ nhớ đáp án. Chỉ quan sát paths/config; coverage hữu hạn.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Lockdep PASS tuyệt đối.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Kiểm config, path coverage và hierarchy.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Kiểm config, path coverage và hierarchy.

## 19. Tình huống 7: KASAN report UAF

### Prediction

Giả sử chỉ có điều kiện này: KASAN report UAF. Kết quả dự kiến: Tìm alloc/free/access và ownership. Để giải thích phải truy lại khái niệm KASAN, KCSAN, UBSAN, không chỉ nhớ đáp án. Symptom ở access nhưng root cause lifetime trước đó.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Đổi pointer thành NULL ở một caller đủ chắc.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Source review và negative reproduction an toàn.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Source review và negative reproduction an toàn.

## 20. Tình huống 8: 1000 model schedules + pthread mutex

### Prediction

Giả sử chỉ có điều kiện này: 1000 model schedules + pthread mutex. Kết quả dự kiến: Claim bounded tests, không kernel sanitizer. Để giải thích phải truy lại khái niệm RCA và regression, không chỉ nhớ đáp án. Deterministic logic và real synchronized threads riêng.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Kernel race chắc chắn hết.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Chạy guest debug config nếu có, ghi limitations.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Chạy guest debug config nếu có, ghi limitations.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
/* Deterministic lost-update model; no real undefined C data race. */
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>

static unsigned racy_schedule(unsigned x)
{
    unsigned a=x,b=x; /* both read before either writes */
    x=a+1; x=b+1;
    return x;
}
static unsigned serialized(unsigned x)
{
    x=x+1; x=x+1;
    return x;
}
/* Two resources ordered by immutable rank. */
static bool order_ok(unsigned first,unsigned second)
{
    return first<second;
}
int main(void)
{
    for (unsigned i=0;i<1000;++i) {
        assert(racy_schedule(i)==i+1); /* oracle demonstrates lost update */
        assert(serialized(i)==i+2);
        assert(order_ok(0,1) && !order_ok(1,0) && !order_ok(0,0));
    }
    puts("PASS: 1000 schedules, lost update explained, AB/BA rejected");
}
```

### safe_threads.c


```c
#include <assert.h>
#include <pthread.h>
#include <stdio.h>

static pthread_mutex_t lock=PTHREAD_MUTEX_INITIALIZER;
static unsigned total;
static void *run(void *unused)
{
    (void)unused;
    for (unsigned i=0;i<1000;++i) {
        assert(pthread_mutex_lock(&lock)==0);
        ++total;
        assert(pthread_mutex_unlock(&lock)==0);
    }
    return NULL;
}
int main(void)
{
    pthread_t a,b;
    assert(pthread_create(&a,NULL,run,NULL)==0);
    assert(pthread_create(&b,NULL,run,NULL)==0);
    assert(pthread_join(a,NULL)==0);
    assert(pthread_join(b,NULL)==0);
    assert(total==2000);
    assert(pthread_mutex_destroy(&lock)==0);
    puts("PASS: synchronized 2000 increments");
}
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
clean:
	rm -f model
.PHONY: threads-check
threads: safe_threads.c
	$(CC) $(CFLAGS) -pthread $< -o $@
threads-check: threads
	./threads
```





```bash
cd labs/t39
make check
```

Kết quả theo oracle: PASS: 1000 schedules, lost update explained, AB/BA rejected; synchronized 2000 increments. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

racy_schedule không dùng pthread, chỉ giải thích hai local snapshots rồi hai assignments; không có C data race thực. serialized dùng hai increment liền nhau. order_ok là rank comparison, không giữ lock thật; main lặp 1000 inputs. safe_threads.c chạy 2 threads, mỗi thread 1000 increments trong mutex, kiểm pthread return và join trước đọc total. Không compile với NDEBUG vì assert dùng cho test. Đây không là Linux spinlock/RCU implementation. Đọc source lockdep/KASAN/KCSAN docs và kiểm context.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Đổi serialized thành two snapshots hoặc order_ok cho phép BA trong bản copy; assertion phải fail. Khôi phục và test pthread mutex.



```flow
Contract | Hai accesses xung đột không đồng bộ có thể vi phạm C memory model.
Implementation | Atomic operation không tự bảo vệ toàn bộ object invariant/lifetime.
State | RCU tối ưu read-mostly bằng grace period, không miễn mọi synchronization.
Verification | Dynamic dependency checker phát hiện nhiều lỗi locking trong paths đã thấy.
Regression | Negative test trong bản copy, chạy lại oracle độc lập
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| Hai task đọc x=10 trước write | Final11 thay vì12 | Tính state từng bước, model không UB. |
| Serialized increments x=10 | Final12 | So critical section. |
| Atomic counter nhưng pointer lifetime mất | Cần protocol lifetime | Review reference acquisition và unpublish/free. |
| RCU remove node | Defer free đến grace period | Trace read-side API và synchronize/callback. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Trong copy labs/t39 chạy make check và make threads-check. Vẽ wait-for AB/BA, không chạy lock inversion thực. Đọc Linux 6.12 lockdep, KASAN, KCSAN, refcount và RCU; lấy báo cáo mẫu chính thức, phân loại stack/cause hypothesis. Nếu có VM snapshot và debug kernel build, kiểm config và review báo cáo có sẵn; không gây kernel crash trên host. Ghi tool nào thực sự chạy, không claim sanitizer nếu chỉ source review.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Đọc báo cáo KASAN mẫu, phân biệt alloc, free và use. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Tạo lịch xen kẽ hai tác vụ trên giấy và test bằng barrier. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Phân tích vòng AB/BA mà không khóa treo máy. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Tự sửa thứ tự khóa trong mô hình, chạy 1.000 vòng. Ghi artifact, predicted/actual và giới hạn quan sát.
5. So một bản debug hỗ trợ trên guest với log fixture còn lại. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Nhận diện giới hạn của một run không có cảnh báo. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: 1000 model schedules + pthread mutex. Một đồng nghiệp đưa ra lời giải nhanh: Kernel race chắc chắn hết.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Deterministic logic và real synchronized threads riêng.



```flow
Symptom | 1000 model schedules + pthread mutex
Hypothesis | Kernel race chắc chắn hết.
Contract | Claim bounded tests, không kernel sanitizer
Discriminator | Chạy guest debug config nếu có, ghi limitations.
Regression | Đổi serialized thành two snapshots hoặc order_ok cho phép BA trong bản copy; assertion phải fail. Khôi phục và test pthread mutex.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Thêm schedule check-then-act và ref lifetime trên giấy, 1000 finite vectors, lock hierarchy và two negative tests; giải thích tool phù hợp và giới hạn.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Nếu chạy đủ nhiều và hiếm fail thì code đúng. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Dùng explicit schedule/barrier và invariant, không dựa probability.. Sau đó review thêm giả định cuối chương: Chạy 1000 vòng là proof mọi concurrency bugs đã hết. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích Data race và lost update bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Trong C user space, conflicting non-atomic accesses từ threads, ít nhất một write không happens-before, tạo data race UB. Kernel LKMM có primitives và rules riêng; race logic có thể xảy ra dù dùng atomics từng thao tác. Model sequential mô phỏng schedule không thực hiện UB.
2. Giải thích Invariants và critical section bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Nếu head/used/buffer hoặc count state phải nhất quán, lock scope bao cả read-modify-write và validation. Split read/check/write qua unlock có TOCTOU. T14 FIFO từng minh họa. Mutex dùng context ngủ được, spinlock cho context phù hợp và section ngắn.
3. Giải thích Atomic và refcount bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: atomic increment xử lý counter operation; ordering phụ thuộc API; nhiều field cần lock hoặc protocol. refcount_t chuyên reference lifetime, khác counter statistics; acquire object trước use và release theo path; tránh resurrect/free races.
4. Giải thích RCU bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Reader dùng read-side critical section và pointer access API phù hợp; writer publish replacement, defer free tới grace period; concurrent writer cần serialize theo data structure. Không mặc định reader có thể sleep trong mọi RCU flavor.
5. Giải thích Lock ordering bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Nếu task1 giữ A rồi đợi B, task2 giữ B rồi đợi A, có cycle. Quy định rank A<B cho mọi path; không gọi callback ẩn lấy lock đảo order. Priority inversion khác deadlock: high-priority chờ resource held by lower-priority task.
6. Giải thích Lockdep bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Lockdep xây dependency graph lock classes, context and order, có thể báo potential deadlock không cần actual hang. Phụ thuộc CONFIG_LOCKDEP/PROVE_LOCKING và path coverage; không chứng minh no deadlock toàn hệ.
7. Giải thích KASAN, KCSAN, UBSAN bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: KASAN kiểm nhiều lỗi memory safety như out-of-bounds/use-after-free tùy mode; báo allocation/free/use stack. KCSAN sampling data races theo kernel instrumentation và watchpoints; không phát hiện mọi race. UBSAN bắt một số undefined behavior. Debug builds ảnh hưởng timing, footprint.
8. Giải thích RCA và regression bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Deterministic model tách logic khỏi scheduler probability; pthread mutex test chạy thực nhưng không thể bao hết interleavings. Stress, sanitizer, source review và negative oracle bổ sung nhau. Không cố tạo real kernel deadlock hoặc crash trên host.

### Checklist kiến thức

- C data race vs kernel race, interleaving and invariants
- Mutex/spinlock/atomic/refcount/RCU selection
- Lock ordering, deadlock and priority inversion
- Lockdep, KASAN/KCSAN/UBSAN and capability limits
- Deterministic concurrent scenarios and stress
- RCA, minimal patch, test negative and rerun

### Tóm tắt

Data race và lost update: Hai accesses xung đột không đồng bộ có thể vi phạm C memory model.; Invariants và critical section: Lock bảo vệ hợp đồng nhiều field, không chỉ một dòng code.; Atomic và refcount: Atomic operation không tự bảo vệ toàn bộ object invariant/lifetime.; RCU: RCU tối ưu read-mostly bằng grace period, không miễn mọi synchronization.; Lock ordering: Vòng AB/BA tạo deadlock possibility.; Lockdep: Dynamic dependency checker phát hiện nhiều lỗi locking trong paths đã thấy.; KASAN, KCSAN, UBSAN: Tool tìm lớp lỗi khác nhau, coverage hữu hạn.; RCA và regression: Tái hiện schedule, thay tối thiểu và kiểm bất biến..

Bước tiếp theo: Timing và RCA hệ thống. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
