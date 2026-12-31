## 1. Khi một driver phải phục vụ nhiều process

T12 cố ý chọn một record hữu hạn, reader đọc đến cuối là EOF. Nhưng một thiết bị thu mẫu liên tục không thể biết lúc nào mẫu tiếp theo tới. Nếu reader gọi read trước khi có dữ liệu, nó nên làm gì? Nếu hai reader cùng thức vì một sample, có phải cả hai lấy cùng record? Nếu hàng đợi đầy và writer muốn gửi tiếp, ta muốn bỏ dữ liệu, block, hay báo lỗi? Trước khi viết wait_event, cần trả lời các câu hỏi này để không vô tình tạo ra một device có hành vi ngẫu nhiên tùy scheduler.

Chương này thiết kế /dev/labfifo, một character device RAM stream gồm 8 slot, mỗi slot 4 byte. Hai reader cạnh tranh lấy record (không broadcast); mỗi record được dequeue bởi một read thành công. Writer có thể chờ khi đầy, reader chờ khi rỗng. O_NONBLOCK ảnh hưởng đường chờ, poll báo readiness, lệnh FINISH kết thúc producer và cho phép drain tới EOF. Đó là policy khác với /dev/labrec, không sửa contract T12. Đây không phải pipe chính thức của kernel hay driver UART; nó là lab nhỏ để có thể kiểm đếm mọi transition và thấy internal mechanism.

## 2. Mục tiêu, tiền đề và phạm vi

Kết thúc bài, bạn cần giải thích process context, atomic context, sleep, preemption; chọn mutex, spinlock và atomic/refcount theo invariant; mô tả scheduler và wait queue; vẽ lịch lost wakeup, recheck predicate, O_NONBLOCK, poll/HUP. Bạn sẽ đọc driver FIFO đầy đủ, chạy model pthread và thiết kế concurrent test 100 record. Bằng chứng không chỉ là tổng 100 mà mỗi ID xuất hiện đúng một lần và mọi thread kết thúc.

### Chuẩn bị

Ôn T03 circular queue và pthread, T04 CPU và memory mapping, T06 stream I/O và poll, T10 context/lifetime, T12 semantics read/write, T13 ABI ioctl. Model cần C11, GNU Make và pthread. Kernel module hướng tới Linux 6.12, chỉ load trên VM riêng có snapshot, headers đúng và node chính xác. Lab không cài interrupt thật, không dùng register, không cần cảm biến. Terminal web chỉ mô phỏng lệnh; mô hình pthread chạy Linux userspace, không khẳng định đã chạy wait queue kernel. Chương là bổ sung ngoài video, không gán mốc playlist không có.

## 3. Concurrency, parallelism và race condition

Concurrency nghĩa là nhiều hoạt động có thời gian sống chồng lên nhau, có thể interleave trên một CPU. Parallelism là thực sự thực thi đồng thời trên nhiều CPU core. Ngay cả single-core, thread A có thể bị preempt giữa đọc và ghi biến; interrupt cũng có thể thay đổi state trong context khác. Vì vậy "board chỉ có một core" không chứng minh code an toàn. Multi-core làm vấn đề dễ xuất hiện hơn, không tạo ra một loại logic race hoàn toàn mới.

Ví dụ hai thread thực hiện used++ không khóa: A load used=3, B load used=3, A store4, B store4. Đúng ra phải 5 nhưng mất update. Tuy nhiên ngay cả atomic_inc(&used) không đủ bảo vệ ring: phải chọn tail, copy data, tăng count theo một invariant chung. Nếu publish used trước khi payload sẵn sàng, reader có thể thấy slot chưa khởi tạo. Race condition là kết quả phụ thuộc lịch interleaving, còn data race là truy cập conflicting memory không có đồng bộ thích hợp. Một lỗi "đã kiểm trạng thái nhưng trạng thái đổi trước khi dùng" có thể xảy ra mặc dù từng truy cập đã lock.

## 4. Process context và atomic context

Khi app thực hiện read, thread chạy kernel code trong syscall context. Nó vẫn là một scheduled task; có thể bị preempt và có thể ngủ nếu không ở vùng cấm ngủ. mutex_lock_interruptible có thể block để đợi owner release. copy_from_user có thể page fault, cần chờ mapping; kmalloc(GFP_KERNEL) có thể reclaim. Không dùng các API có thể ngủ trong hard IRQ hay khi giữ raw spinlock. Không giữ spinlock rồi gọi wait_event vì chờ yêu cầu scheduler chuyển task.

Atomic context là cách nói về đoạn không được sleep, ví dụ hard interrupt hoặc critical section giữ spinlock trong kernel thường (non-PREEMPT_RT). Không đồng nghĩa một function sẽ chạy một CPU instruction hoặc không có race. Preemption disabled không tự đồng bộ CPU khác. PREEMPT_RT thay đổi semantics một số lock như spinlock_t, do đó không học thuộc quy tắc từ một config rồi áp cho mọi context; đọc locking docs theo config. Lab toàn bộ data path ở process context, dùng mutex; không quan trọng cách interrupt mask vì không có producer IRQ. Nếu chuyển sang thật, phải tách top half xử lý nhanh khỏi work/threaded IRQ có thể ngủ.

## 5. Mutex: một owner bảo vệ invariant

Mutex là sleeping lock, bình thường cho phép một task giữ, task khác chờ. Phần được bảo vệ không phải từng biến riêng lẻ mà cả quan hệ giữa ring, head, used và finished. Trong FIFO của bài, mọi push/pop và transition finish đều quyết định dưới lock. Không unlock giữa xác định tail và copy slot nếu thread khác có thể dùng tail đó. Không được unlock nếu chưa giữ lock thành công; mutex_lock_interruptible trả lỗi khi signal cắt chờ.

```flow
Task A | mutex_lock_interruptible thành công, trở thành owner; đọc và sửa queue.
Task B | Cố lock cùng mutex; nếu bận có thể block, nhường CPU.
A commit | Ghi payload, cập nhật chỉ số, giữ invariant.
A unlock | Xuất bản state theo lock semantics; đánh thức waiter của mutex phù hợp.
B lock | Sau khi được schedule và acquire, B phải đọc state hiện tại, không tin giá trị cũ.
```

Mutex không phải wait queue của dữ liệu. Khi queue rỗng, reader có thể lock ngay nhưng không có gì đọc. Nếu giữ mutex và ngủ chờ writer thêm data, writer sẽ không thể lấy mutex. Ta cần chờ predicate khi lock đã thả, rồi lấy lại mutex và kiểm tiếp.

## 6. Spinlock, atomic và refcount: công cụ khác mục đích

| Cơ chế | Dùng để | Nguy cơ khi dùng sai |
|---|---|---|
| mutex | critical section process context có thể ngủ | giữ xuyên thao tác chờ cần owner khác |
| spinlock | critical section ngắn ở context không sleep, theo config | copy user, chờ I/O hoặc giữ rất lâu |
| atomic_t | thao tác atomic trên một biến, ordering tùy API | nhầm một counter atomic đủ bảo vệ cả cấu trúc |
| refcount_t | bảo vệ reference lifetime theo quy tắc | lấy ref từ pointer đã chết, nhầm count tài nguyên |
| wait queue | chờ một predicate trở thành true | tưởng wakeup trữ record hoặc quyền dequeue |

Spinlock dùng phù hợp khi data chia sẻ giữa process và interrupt; có thể cần spin_lock_irqsave để tránh local interrupt tự chờ lock đang giữ trên chính core. Việc chọn primitive phụ thuộc ai truy cập, không chọn spinlock chỉ vì "nhanh". Phân biệt spinlock_t trên RT và raw_spinlock_t. refcount_t có semantics và kiểm overflow riêng, không dùng làm số slot ring. .owner module giữ module reference, không thay lock hay reference cho dynamic device state. T15 sẽ tiếp tục lifetime và shutdown/remove trong thiết bị thật.

## 7. Bộ nhớ, visibility và ordering

Compiler và CPU có thể reorder trong phạm vi memory model cho phép; store payload và store flag "ready" không tự tạo ordering mà reader có thể tin cậy. Trên x86 test thường chạy tốt dù code sai trên ARM weakly ordered. Mutex acquire/release cung cấp synchronization cho dữ liệu được truy cập trong critical section; khi reader acquire cùng lock, nó đọc queue state hợp lệ theo invariant. Không cần barrier thủ công quanh payload của lab vì chỉ đọc/ghi payload dưới mutex.

READ_ONCE và WRITE_ONCE sử dụng cho used và finished ở phần predicate/poll được đọc ngoài lock. Chúng giảm compiler merging/reload/tearing với scalar kích cỡ phù hợp, không tự tạo full memory barrier hay atomic multi-field snapshot. Giá trị ở poll có thể stale hoặc hai field không cùng thời điểm. Chỉ dùng để gợi ý readiness; sau wake phải lấy lock và đọc authoritative state. Kernel wait-event machinery kết hợp đăng ký waiter, state và wakeup; không tự thay nó bằng biến volatile hoặc spin loop. Nếu tối ưu waitqueue_active lockless cần tuân thủ barrier trong docs; bài này luôn gọi wake sau state update, không tự bỏ wake bằng speculative check.

## 8. Xây dựng mô hình producer/consumer

FIFO có capacity **8 slot** (`K = 8`). Trong bài này, `head` là slot đọc đầu tiên khi `used > 0`; `used` đếm record còn hợp lệ. `tail` là slot ghi tiếp khi queue chưa đầy. Khi enqueue, copy payload vào tail rồi tăng used. Khi dequeue, đọc slot head, tăng head modulo K rồi giảm used. Quy ước tên head/tail khác T03, nhưng invariant FIFO như nhau.

```formula
Miền chỉ số head :: 0 ≤ head < K :: head luôn là chỉ số vật lý trong array.
Miền số record :: 0 ≤ used ≤ K :: used là số record đang chờ.
Vị trí record thứ i :: slot(i) = (head + i) mod K :: Điều kiện 0 ≤ i < used. Trong C, với các số không âm ở đây dùng toán tử %.
Vị trí ghi tiếp :: tail = (head + used) mod K :: Chỉ enqueue khi used < K.
Head sau dequeue :: head_new = (head + 1) mod K :: Chỉ pop khi used > 0.
Số record sau dequeue :: used_new = used − 1 :: Cập nhật head và used dưới cùng lock.
```

Không dùng `head == tail` đơn độc để phân biệt empty và full; cả hai có thể bằng nhau.

### Ví dụ: vòng qua mép array 8 slot

Theo dõi queue qua ba thao tác. Mỗi dòng dưới đây biểu diễn trạng thái sau khi thao tác hoàn thành; thứ tự queue đọc từ trái sang phải, không phải thứ tự chỉ số vật lý.

```formula
1. Ban đầu — head = 6, used = 2 :: tail = (6 + 2) mod 8 = 0 :: FIFO: slot 6 → 7. Slot ghi tiếp là 0 (wrap-around).
2. Writer enqueue vào slot 0 :: used = 2 + 1 = 3 :: head vẫn là 6; FIFO: slot 6 → 7 → 0.
3. Reader pop slot 6 :: head = (6 + 1) mod 8 = 7 :: used giảm từ 3 xuống 2; FIFO còn lại: slot 7 → 0.
4. Tính slot cho writer tiếp theo :: tail = (7 + 2) mod 8 = 1 :: Nếu enqueue: used = 3, FIFO trở thành slot 7 → 0 → 1.
```

**Điều cần nhớ:** Chỉ số vật lý quay vòng nhưng thứ tự FIFO giữ nguyên. Nếu hai reader pop dưới cùng lock, reader đến sau nhìn head mới; không lấy cùng slot. Completion order của thread sau unlock có thể khác dequeue order; không dùng `printf` xen kẽ làm bằng chứng thứ tự FIFO. Để kiểm thứ tự cần sequence tại điểm dequeue hoặc một reader đơn.

## 9. Hợp đồng stream cho từng trạng thái

| Trạng thái | Read count >=4 | Write count=4 |
|---|---|---|
| used=0, đang chạy | chờ hoặc EAGAIN nonblock | enqueue |
| 0 < used < 8, đang chạy | dequeue 4 byte | enqueue |
| used=8, đang chạy | dequeue | chờ hoặc EAGAIN nonblock |
| finished, used>0 | drain 4 byte | EPIPE |
| finished, used=0 | EOF (0) | EPIPE |

Read count 0 hoặc write count 0 trả 0, không làm gì. Read count 1..3 lỗi EMSGSIZE; nếu count >4, mỗi call vẫn chỉ nhận một record 4 byte. Write count khác 4 (trừ 0) lỗi EMSGSIZE. Payload opaque bốn byte, test dùng uint32_t native endian giữa hai chương trình cùng máy; không tuyên bố wire endian portable. Không có seek, stream_open tắt vị trí và cho phép driver dùng semantics stream. Chỉ read thành công thì record được tiêu thụ; lỗi uaccess không dequeue, dù một phần user buffer có thể đã thay. Mỗi write thành công enqueue đúng một record; không có dropping policy. Finish là command explicit, không tự khi writer cuối đóng, để test xác định state. Module reload mới reset.

## 10. Wait queue là gì từ góc nhìn scheduler?

Wait queue là cấu trúc kernel chứa waiter entry của task hoặc callback poll. Nó không tự chứa các sample của device, không thay ring buffer. Khi predicate false, task có thể đăng ký chờ và đổi task state để scheduler không chạy nó liên tục. Khi producer làm predicate true, gọi wake_up_interruptible để đánh thức waiter dạng interruptible. Đánh thức nghĩa là task có khả năng trở lại runnable; scheduler quyết định khi nào thực sự chạy. Không có lời hứa chạy tức thì, ưu tiên hơn mọi task hay chính xác một reader.

wait_event_interruptible(queue, condition) là macro thực hiện pattern kiểm condition, chuẩn bị chờ, kiểm lại và schedule khi cần; dọn waiter khi thoát. Nếu condition đã true trước khi vào, có thể return ngay, không cần một wake event mới. Nếu signal pending và chờ bị ngắt, có thể trả -ERESTARTSYS; VFS/syscall layer quyết định restart hay EINTR theo tình huống. Đọc include/linux/wait.h và kernel/sched/wait.c tag 6.12. Condition phải không có side effect đáng kể (có thể đánh giá nhiều lần). Đừng dùng condition gọi pop hoặc tăng counter: mỗi lần đánh giá sẽ sửa state, có thể mất record.

## 11. Lost wakeup: vì sao phải kiểm predicate?

Hãy thử mô hình lỗi: consumer đọc used=0, unlock, sau đó gọi sleep độc lập. Producer chạy trong khoảng này, thêm record và gọi wake khi chưa có waiter. Consumer đăng ký chờ sau đó, không có wake mới, trong khi record đã nằm trong queue. Đây là lost wakeup. Không phải sửa bằng sleep thêm 1 ms, vì cửa sổ race vẫn tồn tại.

```flow
Reader | Lock, thấy queue rỗng, unlock.
Writer | Lock, publish slot và used=1, unlock, wake.
Reader vào wait_event | Macro kiểm predicate READ_ONCE(used)!=0; đã true thì không ngủ.
Reader trở lại vòng | Acquire mutex, recheck used và finished dưới lock.
Reader dequeue | Nếu vẫn có record thì copy và pop; nếu reader khác lấy trước, chờ tiếp.
```

Một dạng lịch khác: reader đã vào macro, chuẩn bị wait rồi producer wake; trình tự kiểm lại condition và wait ordering của kernel tránh mất notification theo pattern chuẩn. Điều quan trọng là producer cập nhật điều kiện trước wake, reader đánh giá điều kiện sau khi đăng ký chờ. Wake không phải message được xếp hàng tùy ý; điều kiện dữ liệu là nguồn sự thật. Nếu trạng thái có thể bị tiêu thụ trước khi reader chạy, đó không phải lost wakeup khi reader recheck và tiếp tục chờ. Record đã được một reader hợp lệ nhận.

## 12. Hai reader thức cùng lúc không có nghĩa hai record

Hãy vẽ lịch: used=0, R1/R2 chờ. W enqueue một record và wake. R1 và R2 runnable. R1 acquire lock trước, copy_to_user thành công, head tăng và used về 0. R2 sau đó acquire, thấy queue rỗng, finished=false, unlock và wait tiếp. Nếu R2 dùng if một lần trước wait rồi mặc nhiên đọc slot, nó có thể đọc lại payload cũ hoặc underflow used. Wait condition không thay critical section.

```flow
W enqueue | used chuyển 0→1; wake reader.
R1 acquire | thấy 1, copy 4 byte, dequeue: used=0.
R2 acquire | thấy 0, không đọc ring[head] vì chưa có record.
R2 re-wait | thả mutex, kiểm predicate và chờ nếu chưa finish.
W finish | đặt finished dưới lock, wake cả hai queue; R2 trả EOF khi rỗng.
```

FIFO của lab là competing consumers: tập hợp kết quả chung của hai reader phải nhận đúng N ID một lần, nhưng mỗi reader không nhất thiết thấy N/2. Nếu yêu cầu broadcast, mỗi reader cần cursor/queue riêng hoặc ring retention policy; trade-off memory, drop và slow reader. Không thêm semaphore chỉ để bảo đảm fairness tưởng tượng. Test không yêu cầu phân phối cân bằng; nếu fairness là requirement phải thiết kế scheduler/policy riêng.

## 13. Blocking, O_NONBLOCK, signal và timeout

Blocking read thường chờ đến khi có data hoặc terminal condition. Không có nghĩa CPU busy loop; waiter ngủ và nhường CPU. Nonblocking dùng O_NONBLOCK ở file status flags; cùng description qua dup chia sẻ flags, có thể đổi bởi fcntl. Driver kiểm flags trước khi chờ queue. Nó vẫn có thể phải acquire mutex hoặc page fault trong syscall: O_NONBLOCK ở đây là không đợi data/space, không promise real-time latency bằng 0. -EAGAIN nói hãy chờ readiness hoặc thử lại theo policy. Không trả EAGAIN khi queue đã finish và rỗng; EOF phải quan sát được.

Signal có thể đánh thức interruptible waiter, lock acquisition cũng có thể bị ngắt. Driver trả error trước mutate state. Ứng dụng C xử lý EINTR nếu syscall thật trả về, kiểm state trước lặp. Không dùng close ở thread khác như cách hủy mọi blocking syscall: file ref có thể vẫn được syscall giữ; fd number có thể tái sử dụng, lifetime phức tạp. Lab dùng explicit FINISH và timeout ngoài chương trình. Khi cần timeout bên kernel có wait_event_interruptible_timeout, return có phân biệt negative, zero timeout, positive remaining ticks. Không dùng jiffies như mili giây; dùng conversion helper. Bài driver không tự timeout; client poll 3000ms và command timeout hạn chế thí nghiệm.

## 14. poll, epoll, readiness và HUP

Ứng dụng có thể muốn chờ nhiều fd cùng lúc thay vì một thread cho mỗi read. poll nhận mảng pollfd và events, kernel gọi .poll callback để đăng ký wait queue và lấy bitmask hiện tại. poll_wait không nghĩa ngủ ngay tại callback; nó kết nối wait table khi kernel cần. Đăng ký cả can_read và can_write trước khi đọc state để không bỏ qua thay đổi giữa sampling và registration. Callback có thể được gọi lại với cách sampling chỉ để kiểm readiness. EPOLLIN/POLLIN báo có thể read, EPOLLOUT/POLLOUT báo có thể write, EPOLLHUP/POLLHUP khi stream finished. HUP có thể cùng IN nếu còn dữ liệu. Client phải drain before EOF.

```flow
poll(fd, events) | Kernel chuẩn bị poll table và gọi fifo_poll.
poll_wait | Đăng ký can_read và can_write.
Sample | READ_ONCE lấy used và finished; trả advisory mask.
Wake | Writer/reader/finish update state, wake đúng queue.
Re-evaluate | poll hoàn tất khi có event hoặc timeout/signal; app xử lý revents.
Read/write | App vẫn phải kiểm actual return; reader khác có thể đã lấy slot.
```

Readiness không là reservation. Một fd báo POLLIN nhưng reader khác consume trước khi app read; dùng O_NONBLOCK nếu muốn tránh block bất ngờ. epoll edge-triggered thường đòi drain tới EAGAIN, không chỉ đọc một record; nếu bỏ lại data không có edge mới có thể treo. Level-triggered báo khi điều kiện còn đúng. Bài chỉ client poll level, không khẳng định full epoll test. Poll mask không phải số byte và không xác định thứ tự giữa threads. Luôn kiểm revents, return 0 timeout, return -1/errno.

## 15. Quyết định ownership và fault khi dequeue

Write staging diễn ra trước lock và trước chờ. Từng caller giữ buffer local 4 byte; sau copy_from_user thành công, kernel có record độc lập với user. Nếu ring đầy, staged còn trên kernel stack của syscall trong lúc wait; sau write có thể bị signal và bỏ record chưa commit. Copy user ngoài spinlock và không cho user pointer ở ring.

Read khó hơn: nếu pop slot trước rồi copy_to_user lỗi, record mất dù app nhận error. Lab yêu cầu không consume khi residual khác 0. Giải pháp nhỏ: giữ mutex qua copy_to_user; sleep được trong process context, và record được protected. Chi phí là reader fault có thể giữ lock lâu, cản mọi writer và reader; nếu trang userfaultfd hoặc cơ chế xử lý fault phụ thuộc actor cần lock ấy thì có rủi ro deadlock. Đây là trade-off lab, không thiết kế hard-real-time, không phục vụ user không tin cậy trên hệ thống production. Driver thật có thể dùng per-reader reservation, staging và cơ chế rollback/order, hoặc định nghĩa drop on fault; phải chứng minh ownership, không chỉ thay mutex bằng spinlock cho nhanh.

## 16. Shutdown và lifetime

Finish là logical end-of-stream của nguồn data, không phải unload module. Client gọi ioctl FINISH trên writable fd, driver set finished=true dưới lock rồi wake tất cả read/write waiters. Readers drain queued records rồi EOF, writers nhận EPIPE (driver trả errno; không tự phát SIGPIPE như pipe). Lệnh idempotent vào state finished. Không reset khi một reader open mới; lần test mới cần unload/reload bình thường sau khi mọi fd đóng. Một writer chết mà không gửi FINISH không tự kết thúc nguồn; lab yêu cầu orchestration bên ngoài. Device thật có thể theo dõi producer lifetimes hoặc disconnect policy.

```flow
Running | enqueue/dequeue hoạt động; waiter có thể ngủ.
FINISH | finished=true, cấm enqueue mới, wake cả hai queue.
Draining | readers lấy các record còn lại; poll có IN+HUP.
Ended | used=0; read EOF, write EPIPE, poll HUP.
Close và unload | mọi reference được thả; .owner cho unload bình thường.
```

.owner đảm bảo file giữ module code trong normal unload. Không dùng force unload để giải quyết stuck reader. Nếu phần cứng remove khác thời điểm unload, cần state offline, wake waiter và đồng bộ IRQ/work/DMA; chỉ free khi reference cuối trả. T15 dành riêng cho vòng đời đó. Không giữ mutex xuyên cancel_work_sync nếu worker cần chính mutex để kết thúc.

## 17. UAPI nhỏ và driver kernel đầy đủ

```c
/* SPDX-License-Identifier: GPL-2.0 WITH Linux-syscall-note */
#ifndef ELM_FIFO_UAPI_H
#define ELM_FIFO_UAPI_H
#include <linux/ioctl.h>
#define FIFO_WIDTH 4
#define FIFO_CAP 8
#define FIFO_FINISH _IO('Q', 0) /* Local teaching ABI; ignored arg. */
#endif
```

FIFO_FINISH là _IO không có buffer; ioctl bỏ arg và kiểm f_mode, exact command. .compat_ioctl dùng cùng handler vì command không dereference pointer. Kernel code dùng stream_open thay nonseekable_open đơn thuần để diễn đạt stream, không dựa vào ppos và không serialize độc lập trên shared file position. Lab dùng static queue, no dynamic hot-plug.

```c
// SPDX-License-Identifier: GPL-2.0
/* Record stream, not T12's finite snapshot device. Linux 6.12. */
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/mutex.h>
#include <linux/poll.h>
#include <linux/uaccess.h>
#include <linux/wait.h>
#include "fifo_uapi.h"

static DEFINE_MUTEX(lock);
static DECLARE_WAIT_QUEUE_HEAD(can_read);
static DECLARE_WAIT_QUEUE_HEAD(can_write);
static unsigned char ring[FIFO_CAP][FIFO_WIDTH];
static unsigned int head, used;
static bool finished;

static ssize_t fifo_read(struct file *f, char __user *buf,
                         size_t n, loff_t *pos)
{
    int ret;
    (void)pos;
    if (!n)
        return 0;
    if (n < FIFO_WIDTH)
        return -EMSGSIZE;
    for (;;) {
        if (mutex_lock_interruptible(&lock))
            return -ERESTARTSYS;
        if (used)
            break;
        if (finished) {
            mutex_unlock(&lock);
            return 0;
        }
        mutex_unlock(&lock);
        if (f->f_flags & O_NONBLOCK)
            return -EAGAIN;
        ret = wait_event_interruptible(can_read,
                READ_ONCE(used) != 0 || READ_ONCE(finished));
        if (ret)
            return ret;
    }
    /* Do not consume on partial fault; user buffer may be partly changed. */
    if (copy_to_user(buf, ring[head], FIFO_WIDTH)) {
        mutex_unlock(&lock);
        return -EFAULT;
    }
    head = (head + 1) % FIFO_CAP;
    WRITE_ONCE(used, used - 1);
    mutex_unlock(&lock);
    wake_up_interruptible(&can_write);
    return FIFO_WIDTH;
}

static ssize_t fifo_write(struct file *f, const char __user *buf,
                          size_t n, loff_t *pos)
{
    unsigned char staged[FIFO_WIDTH];
    unsigned int tail;
    int ret;
    (void)pos;
    if (!n)
        return 0;
    if (n != FIFO_WIDTH)
        return -EMSGSIZE;
    if (copy_from_user(staged, buf, n))
        return -EFAULT;
    for (;;) {
        if (mutex_lock_interruptible(&lock))
            return -ERESTARTSYS;
        if (finished) {
            mutex_unlock(&lock);
            return -EPIPE;
        }
        if (used < FIFO_CAP)
            break;
        mutex_unlock(&lock);
        if (f->f_flags & O_NONBLOCK)
            return -EAGAIN;
        ret = wait_event_interruptible(can_write,
                READ_ONCE(used) < FIFO_CAP || READ_ONCE(finished));
        if (ret)
            return ret;
    }
    tail = (head + used) % FIFO_CAP;
    memcpy(ring[tail], staged, FIFO_WIDTH);
    WRITE_ONCE(used, used + 1);
    mutex_unlock(&lock);
    wake_up_interruptible(&can_read);
    return FIFO_WIDTH;
}

static __poll_t fifo_poll(struct file *f, poll_table *pt)
{
    __poll_t mask = 0;
    unsigned int n;
    bool done;
    poll_wait(f, &can_read, pt);
    poll_wait(f, &can_write, pt);
    /* Advisory readiness, not a reservation. */
    n = READ_ONCE(used);
    done = READ_ONCE(finished);
    if (n)
        mask |= EPOLLIN | EPOLLRDNORM;
    if (!done && n < FIFO_CAP)
        mask |= EPOLLOUT | EPOLLWRNORM;
    if (done)
        mask |= EPOLLHUP;
    return mask;
}

static long fifo_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    (void)arg;
    if (cmd != FIFO_FINISH)
        return -ENOTTY;
    if (!(f->f_mode & FMODE_WRITE))
        return -EBADF;
    if (mutex_lock_interruptible(&lock))
        return -ERESTARTSYS;
    WRITE_ONCE(finished, true);
    mutex_unlock(&lock);
    wake_up_interruptible_all(&can_read);
    wake_up_interruptible_all(&can_write);
    return 0;
}

static const struct file_operations fifo_fops = {
    .owner = THIS_MODULE,
    .open = stream_open,
    .read = fifo_read,
    .write = fifo_write,
    .poll = fifo_poll,
    .unlocked_ioctl = fifo_ioctl,
#ifdef CONFIG_COMPAT
    .compat_ioctl = fifo_ioctl,
#endif
};
static struct miscdevice fifo_dev = {
    .minor = MISC_DYNAMIC_MINOR,
    .name = "labfifo",
    .fops = &fifo_fops,
    .mode = 0600,
};
static int __init fifo_init(void)
{
    return misc_register(&fifo_dev);
}
static void __exit fifo_exit(void)
{
    misc_deregister(&fifo_dev);
}
module_init(fifo_init);
module_exit(fifo_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM bounded record stream with wait queues");
```

Khi module register, mutex/wait queues đã initialized bằng macro, ring static zero. .owner giữ module references, misc_register tạo mapping và node theo guest. mode 0600 không sửa policy của hệ thống. Chỉ một device instance. Khóa chung bảo vệ cả việc test used và update slot. WRITE_ONCE cho used/finished bởi có đường lockless read ở wait predicate/poll. head chỉ truy cập dưới lock. No pointer ra ngoài ring. wake sau unlock để waiter có cơ hội acquire mutex ngay, và sau update state để predicate không bị false vì wake quá sớm. Use of mutex here not in atomic context. Phân biệt can_read/data ready và can_write/space ready, không wake nhầm queue. Khi finish, wake cả hai.

## 18. Walkthrough read và write theo từng branch

fifo_read kiểm n trước. Trong loop, acquire lock interruptible, used>0 break khi vẫn giữ lock. Nếu rỗng và finished thì unlock, EOF. Nếu rỗng chưa finish, unlock, kiểm O_NONBLOCK, nếu không thì wait_event_interruptible condition used!=0 || finished. Mọi return lỗi ngoài lock, không unlock lần hai. Sau wait thành công vòng lặp lại từ đầu. Khi đã có slot, copy_to_user, nếu residual giữ head/used; unlock và EFAULT. Nếu thành công, advance head, giảm used, unlock, wake can_write. Đây là điểm consume.

fifo_write validate n, copy staged; loop acquire lock, ưu tiên finished hơn slot trống vì đã đóng nguồn không được enqueue. Nếu đầy, unlock và chờ predicate used<CAP || finished. Sau successful wake vẫn kiểm lock. Khi có slot, tính tail, copy staged, tăng used, unlock, wake can_read, return4. Nếu hai writer cạnh tranh slot cuối, một người enqueue, người còn lại recheck thấy đầy nên chờ/EAGAIN. Không đặt tail trước lock hoặc giữ nó qua wait. Trường hợp bad pointer và finished cùng lúc, code validate/uaccess trước lock nên có thể EFAULT trước EPIPE; precedence là một phần behavior, các test dùng valid pointer khi kiểm EPIPE.

## 19. Model pthread và thí nghiệm 100 record

```c
/* pthread analog: demonstrates predicates, not Linux wait-queue internals. */
#include <assert.h>
#include <errno.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdio.h>
#include "fifo_uapi.h"

enum { N = 100 };
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t readable = PTHREAD_COND_INITIALIZER;
static pthread_cond_t writable = PTHREAD_COND_INITIALIZER;
static unsigned int q[FIFO_CAP], head, used, seen[N];
static bool finished;
static unsigned int total;

static int push(unsigned int v, bool nonblock)
{
    assert(pthread_mutex_lock(&lock) == 0);
    while (used == FIFO_CAP && !finished) {
        if (nonblock) {
            assert(pthread_mutex_unlock(&lock) == 0);
            return -EAGAIN;
        }
        assert(pthread_cond_wait(&writable, &lock) == 0);
    }
    if (finished) {
        assert(pthread_mutex_unlock(&lock) == 0);
        return -EPIPE;
    }
    q[(head+used) % FIFO_CAP] = v;
    ++used;
    assert(pthread_cond_signal(&readable) == 0);
    assert(pthread_mutex_unlock(&lock) == 0);
    return 1;
}
static int pop(unsigned int *v, bool nonblock)
{
    assert(pthread_mutex_lock(&lock) == 0);
    while (!used && !finished) {
        if (nonblock) {
            assert(pthread_mutex_unlock(&lock) == 0);
            return -EAGAIN;
        }
        assert(pthread_cond_wait(&readable, &lock) == 0);
    }
    if (!used) {
        assert(pthread_mutex_unlock(&lock) == 0);
        return 0;
    }
    *v = q[head];
    head = (head+1) % FIFO_CAP;
    --used;
    assert(pthread_cond_signal(&writable) == 0);
    assert(pthread_mutex_unlock(&lock) == 0);
    return 1;
}
static void finish(void)
{
    assert(pthread_mutex_lock(&lock) == 0);
    finished = true;
    assert(pthread_cond_broadcast(&readable) == 0);
    assert(pthread_cond_broadcast(&writable) == 0);
    assert(pthread_mutex_unlock(&lock) == 0);
}
static void *consume(void *unused)
{
    unsigned int v;
    (void)unused;
    while (pop(&v, false) == 1) {
        assert(v < N);
        assert(pthread_mutex_lock(&lock) == 0);
        ++seen[v];
        ++total;
        assert(pthread_mutex_unlock(&lock) == 0);
    }
    return NULL;
}
int main(void)
{
    pthread_t a,b;
    unsigned int v;
    /* Terminal state before any waiter: no additional notification needed. */
    finish();
    assert(pop(&v,false) == 0);
    assert(push(999,false) == -EPIPE);
    /* New isolated scenario: no threads or pending waiters exist yet. */
    finished = false;
    assert(pop(&v,true) == -EAGAIN);
    /* Fill before readers start: predicate survives earlier wakeup. */
    for (unsigned int i=0; i<FIFO_CAP; ++i)
        assert(push(i,true) == 1);
    assert(push(999,true) == -EAGAIN);
    assert(pthread_create(&a,NULL,consume,NULL) == 0);
    assert(pthread_create(&b,NULL,consume,NULL) == 0);
    for (unsigned int i=FIFO_CAP; i<N; ++i)
        assert(push(i,false) == 1);
    finish();
    assert(pthread_join(a,NULL) == 0);
    assert(pthread_join(b,NULL) == 0);
    assert(total == N && !used);
    for (unsigned int i=0; i<N; ++i) assert(seen[i] == 1);
    assert(pop(&v,true) == 0);
    assert(push(100,true) == -EPIPE);
    assert(pthread_cond_destroy(&readable) == 0);
    assert(pthread_cond_destroy(&writable) == 0);
    assert(pthread_mutex_destroy(&lock) == 0);
    puts("PASS: 100 unique records, two readers, full/empty/finish (model)");
}
```

pthread_cond_wait thực hiện release mutex và chờ condition variable theo POSIX, trở lại với mutex đã acquire. Nó tương tự mục tiêu tránh lost wakeup nhưng khác API wait_event kernel; không suy rằng kernel dùng cùng semantics tự thả mutex. while kiểm used/finished, condition state giữ dưới mutex. Model thử terminal state trước khi có waiter rồi reset khi chưa tạo thread; tiếp đó prefill 8 record trước khi reader start, kiểm empty/full nonblock, sau đó tạo hai consumer và producer gửi tới 99. Finish broadcast, join reader, check seen[i]==1 cho mọi i, total==100, used==0. Kiểm cả EOF và EPIPE. Mutex tally dùng cùng lock trong model; không giữ nó lúc gọi pop để tránh recursive lock.

```bash
make check
# Dự kiến:
# PASS: 100 unique records, two readers, full/empty/finish (model)
for i in $(seq 1 20); do timeout 5s ./fifo_model || break; done
```

Mỗi lần run process mới, queue reset. 20 lần pass không chứng minh không có race ở mọi lịch, nhưng test có invariants tốt hơn so số dòng. Thử thay capacity và chạy lại, ưu tiên K=1 để ép tranh slot. Nếu muốn tạo bug trên copy riêng của model, thay while thành if và có hai reader khi một record tới, dùng timeout và assertion để quan sát; lịch không deterministic, không đảm bảo lỗi xuất hiện mỗi lần. Không cố tạo hang trong kernel host.

## 20. Client Linux thực tế: poll, full queue, drain

```c
/* Single test run per fresh module load, in a dedicated VM only. */
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <sys/ioctl.h>
#include <unistd.h>
#include "fifo_uapi.h"

enum { N = 100 };
static unsigned int seen[N], total;
static pthread_mutex_t tally = PTHREAD_MUTEX_INITIALIZER;
static void *consumer(void *unused)
{
    uint32_t v;
    (void)unused;
    int fd = open("/dev/labfifo", O_RDONLY);
    assert(fd >= 0);
    for (;;) {
        ssize_t n = read(fd, &v, sizeof(v));
        if (n < 0 && errno == EINTR) continue;
        if (!n) break;
        assert(n == FIFO_WIDTH && v < N);
        assert(pthread_mutex_lock(&tally) == 0);
        ++seen[v];
        ++total;
        assert(pthread_mutex_unlock(&tally) == 0);
    }
    assert(close(fd) == 0);
    return NULL;
}
int main(void)
{
    pthread_t a,b;
    uint32_t v;
    int fd = open("/dev/labfifo", O_RDWR|O_NONBLOCK);
    assert(fd >= 0 && sizeof(v) == FIFO_WIDTH);
    assert(read(fd,&v,1) == -1 && errno == EMSGSIZE);
    assert(read(fd,&v,sizeof(v)) == -1 && errno == EAGAIN);
    struct pollfd p = {.fd=fd,.events=POLLIN|POLLOUT};
    assert(poll(&p,1,0) == 1 && (p.revents & POLLOUT) &&
           !(p.revents & POLLIN));
    for (v=0; v<FIFO_CAP; ++v)
        assert(write(fd,&v,sizeof(v)) == FIFO_WIDTH);
    assert(write(fd,&v,sizeof(v)) == -1 && errno == EAGAIN);
    assert(poll(&p,1,0) == 1 && (p.revents & POLLIN) &&
           !(p.revents & POLLOUT));
    assert(pthread_create(&a,NULL,consumer,NULL) == 0);
    assert(pthread_create(&b,NULL,consumer,NULL) == 0);
    for (;v<N;++v) {
        for (;;) {
            ssize_t n = write(fd,&v,sizeof(v));
            if (n == FIFO_WIDTH) break;
            assert(n == -1 && (errno == EAGAIN || errno == EINTR));
            p.events = POLLOUT;
            assert(poll(&p,1,3000) == 1);
            assert(p.revents & POLLOUT);
        }
    }
    assert(ioctl(fd,FIFO_FINISH,0UL) == 0);
    assert(pthread_join(a,NULL) == 0);
    assert(pthread_join(b,NULL) == 0);
    assert(total == N);
    for (unsigned int i=0;i<N;++i) assert(seen[i] == 1);
    assert(read(fd,&v,sizeof(v)) == 0);
    assert(write(fd,&v,sizeof(v)) == -1 && errno == EPIPE);
    p.events = POLLIN|POLLOUT;
    assert(poll(&p,1,0) == 1 && (p.revents & POLLHUP));
    assert(close(fd) == 0);
    assert(pthread_mutex_destroy(&tally) == 0);
    puts("PASS: real FIFO, readiness and 100 unique records");
}
```

Client chạy một lần sau module load mới. fd O_RDWR|O_NONBLOCK, kiểm read nhỏ EMSGSIZE, empty EAGAIN, poll báo writable chưa readable. Gửi 8 record trước khi mở reader, kiểm full EAGAIN và mask readable chưa writable. Tạo hai pthread, mỗi người open fd blocking riêng. Producer write các ID từ 8 đến 99, khi full dùng poll POLLOUT với 3000ms rồi retry; hai reader pop và tally dưới mutex userspace. Sau tất cả write thành công, ioctl finish rồi join. Check total & histogram, read EOF, write EPIPE, HUP. Thread tự đóng fd. Timeout bên ngoài bảo vệ nếu một bug scheduler/queue khiến join treo; poll timeout trong code không còn đủ nếu lỗi xảy ra sau finish.

Payload là uint32_t của cùng môi trường; không serialize theo endian wire khác. Tally đếm unique không khẳng định ordering từng record giữa hai consumer. Muốn đo thứ tự hãy chạy một consumer hoặc ghi sequence tại linearization point ở driver (không log trong hot path production). Không dùng một reader read chung với writer thread trên fd chính để test vì chưa đủ target cạnh tranh hai description.

## 21. Build, quan sát trạng thái và kiểm thử nâng cao

```makefile
obj-m += fifo.o
KDIR ?= /lib/modules/$(shell uname -r)/build
HOSTCC ?= cc
UCFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: module client check clean
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
client: fifo_client
fifo_client: client.c fifo_uapi.h
	$(HOSTCC) $(UCFLAGS) -pthread $< -o $@
fifo_model: model.c fifo_uapi.h
	$(HOSTCC) $(UCFLAGS) -pthread $< -o $@
check: fifo_model
	./fifo_model
clean:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" clean
	rm -f fifo_client fifo_model
```

```bash
make check client
# Chỉ VM riêng, headers đúng kernel và snapshot
make module
modinfo ./fifo.ko
sudo insmod ./fifo.ko
cat /sys/class/misc/labfifo/dev
ls -l /dev/labfifo
sudo timeout 15s ./fifo_client
sudo rmmod fifo
```

Kết quả dự kiến guest: PASS: real FIFO, readiness and 100 unique records. Nếu cần trace, reload fresh module rồi dùng sudo strace -f -e trace=poll,read,write,ioctl,openat,close -o /tmp/fifo.trace timeout 15s ./fifo_client. Trace interleaving có thể khác giữa run; không yêu cầu các thread xen kẽ cố định. Nếu thấy read sau finish vẫn trả 4, đó là drain đúng contract. Nếu hết record mà wait mãi, kiểm điều kiện finished trong can_read và wake ở FINISH. Trong guest debug kernel config có CONFIG_PROVE_LOCKING/lockdep để phát hiện nhiều lỗi lock ordering; KCSAN có thể phát hiện một số race; chúng không chứng minh absence of all bugs. Kselftest có cơ chế test userspace với TAP và timeout; client nhỏ này chưa đăng ký kselftest upstream. Có thể tự đóng gói chạy nhiều lần với kernel debug.

## 22. Debugging lock order và deadlock

Deadlock xảy ra khi các actor không thể tiến vì đợi nhau, ví dụ A giữ lock_data đợi lock_session, B giữ lock_session đợi lock_data. Lockdep theo dõi lock dependency trong cấu hình hỗ trợ và có thể cảnh báo cycle ngay cả khi lịch thực chưa deadlock. Một lock order phải được viết rõ và duy trì trên init, hot path, release, work, IRQ và teardown. Giữ ít lock nhất có thể nhưng không phá invariant. mutex không recursive; lock lại chính nó từ callback nội bộ có thể tự deadlock.

Tình huống lab lỗi: reader giữ mutex khi gọi wait_event rỗng. Writer bị block cố acquire mutex. Không ai làm used tăng. Lỗi nhìn ngoài giống "mất IRQ/data" nhưng trace cho thấy write syscall không return. Dùng timeout ngắn, ghi lịch hai task, kiểm kernel stack theo công cụ VM cho phép; không force unload. Fix thả lock trước chờ rồi loop recheck thay vì dùng wake để cứu. Tình huống thứ hai: wake trước tăng used; reader tỉnh thấy empty, wait lại, không wake sau update -> lost wakeup. Sửa update trước wake và giữ wait pattern. Không thêm msleep để chữa race.

## 23. Từ FIFO RAM tới interrupt và thiết bị thực

Khi UART RX IRQ đến, hard IRQ không thể mutex_lock sleeping hoặc copy_to_user. Producer thật thường lấy dữ liệu từ peripheral/FIFO vào buffer kernel theo synchronization phù hợp với context, cập nhật state, wake reader; có thể sử dụng spinlock ngắn hoặc subsystem FIFO và threaded IRQ. Đường copy_to_user thực hiện từ read process context. DMA producer thay đổi ownership giữa device và CPU, phải dùng DMA API/cache maintenance và ordering đúng; READ_ONCE không thay dma_rmb hoặc DMA sync. Nếu hardware có FIFO hữu hạn, khi đầy có thể backpressure hoặc drop; giữ mọi record trong RAM không giải quyết input rate cao hơn consumer indefinitely.

Đo latency từ event đến userspace cần thời gian, clock domain và timestamp đúng; wake không chứng minh app chạy ngay. Interrupt moderation, scheduler latency, power management và affinity đều ảnh hưởng. Với embedded sản phẩm, ưu tiên subsystem serial/input/IIO đã có buffer/poll semantics. Lab chỉ chứng minh một policy trên RAM và dạy phân tách ownership; không chỉ dẫn ghi thanh ghi hoặc chạy IRQ trên board thật. Trước khi thêm driver phần cứng, phân tích datasheet, context, teardown, overrun và power failure.

## 24. Engineering Mindset – Tư duy kỹ sư

AI có thể nói "dùng atomic used++ là đủ, wait_event trả thành công là có record, poll báo readable thì đọc không block, giữ spinlock quanh copy_to_user cho an toàn, và close fd từ thread khác sẽ kết thúc reader." Viết counterexample cho mỗi câu. Rất nhiều bug concurrency không phát hiện bằng chạy một lần. Kỹ sư đặt invariant và interleaving trước, test ép lịch bằng barrier hoặc trạng thái quan sát được, dùng timeout, kiểm cả đường fail và cleanup. Một số lịch quá hiếm, cần stress và phân tích source, lockdep/KCSAN chỉ bổ sung.

Prompt dùng offline: "Review FIFO này với hai consumers và hai producers; nêu linearization point, lock context, một lịch lost wakeup, và kết thúc khi finished. Chỉ ra chính xác test nào phân biệt model với kernel runtime." Đối chiếu bằng tự vẽ timeline, mở kernel wait.h và docs locking. Nếu gợi ý AI thêm volatile, hỏi nó memory ordering nào được cung cấp, lock bảo vệ payload ở đâu. Nếu nó sửa bằng mutex dài qua wait, xem owner nào có thể làm predicate true. Senior còn cân nhắc throughput, starvation, bounded latency, user fault, capacity và ownership khi chọn giải pháp, không mặc định FIFO lab là thiết kế tối ưu.

## 25. Sáu buổi tự học và thử thách độc lập

Buổi1 đọc context và lock primitives, vẽ hai CPU cùng used++. Buổi2 xây ring invariant, mô hình lịch producer/consumer và finish. Buổi3 học wait queue và poll, tự vẽ lost wakeup và hai reader tranh slot. Buổi4 chạy model check, ép capacity1 và test 100 ID, đọc module code. Buổi5 trong VM build/load/client, trace hai lịch có timeout; nếu chưa có môi trường ghi bằng chứng host và ghi phần runtime còn thiếu. Buổi6 tự làm challenge shutdown, quiz, thẻ và interview. Không mở solution ngay.

Bằng chứng cuối: bảng state/return đầy đủ, histogram mỗi ID 1, queue empty sau finish, thread join, phân biệt EAGAIN/EOF/EPIPE, dự đoán một race và cách sửa. Thử thêm test signal trong guest controlled bằng client riêng (handler không SA_RESTART, gửi signal khi reader chờ, đo actual EINTR hoặc restart theo config); đừng dùng kill ngẫu nhiên vào process khác. Không hứa signal test đã chạy khi chưa chạy. Đọc nguồn man-pages poll, read, pthread_cond_wait và docs kernel wait queues, locking, memory barriers, lockdep.

## 26. Tóm tắt và nối sang T15

Concurrency là bảo vệ invariant dưới mọi lịch hợp lệ. Mutex phù hợp data path có thể sleep; spinlock/IRQ đòi context khác; atomic và refcount có mục tiêu riêng. Wait queue chờ predicate; update trước wake, thả lock để producer tiến, recheck sau acquire. Readiness không là reservation, HUP có thể còn dữ liệu. EAGAIN khác EOF, finished khác queue tạm rỗng. T14 thiết kế FIFO 8x4 byte với 2 consumers cạnh tranh, no drop, explicit finish; model pthread và module Linux có API khác nhau, cần test tách biệt.

T15 sẽ tập trung gỡ an toàn: ai còn tham chiếu device, fd mở, task đang chờ, worker và interrupt; thứ tự stop producer, wake reader, quiesce callback, unregister, free state. P2 dùng finite snapshot của T12/T13 làm nhánh chính, FIFO là biến thể để hiểu sync. Hãy đọc kernel locking and wakeup documentation đúng phiên bản; hiểu tại sao một module nhỏ có .owner vẫn chưa giải mọi vấn đề remove/hot-unplug. Nếu bạn giải thích được từng đường return và viết test không treo, bạn đã tiến thêm một bước từ người viết code sang kỹ sư kiểm chứng hệ thống.
