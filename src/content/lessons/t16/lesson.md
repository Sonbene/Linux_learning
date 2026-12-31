## 1. Từ driver chạy được đến driver có evidence

T15 kết thúc bằng một module có hợp đồng tương đối rõ, nhưng "chạy được" không phải tiêu chuẩn release. Bạn cần trả lời được: chạy trên môi trường nào, dữ liệu đầu vào gì, oracle nào xác nhận output, điều gì chưa kiểm tra, người khác có tái lập được không? Một engineer độc lập không dựa vào cảm giác khi nhìn dòng PASS. Bài này biến dự án P2 thành bộ kiểm chứng có thể lặp lại, từ test C thuần, client syscall, VM runner, kernel diagnostics đến git bisect. Kết quả quan trọng nhất là biết cách thu hẹp lỗi và viết test hồi quy trước khi sửa.

### Mục tiêu đầu ra

Bạn xây một matrix test theo hợp đồng, chạy test đỏ/xanh cho lỗi binary record, sử dụng một lịch sử Git tạm để tìm commit làm sai, hiểu cách chọn KUnit, kselftest, sanitizer và test runtime. Runner guest chạy 100 lần P2 client, ghi status, hash executable, kernel release, log mới; không tự nạp hay unload driver. Sau bài này bạn phải phân biệt host policy evidence, module build evidence và runtime evidence.

## 2. Điều kiện tiên quyết và phạm vi

Đã hiểu T12 record snapshot, T13 ioctl generation, T14 FIFO và T15 lifecycle. Cần cc, make, git, Python 3 trên Linux host. Lab guest bổ sung cần VM bỏ được, kernel có modules, build tree đúng release, devtmpfs/udev. Là nội dung bổ trợ kỹ thuật, không gán các bài kiểm thử cho video nếu không có timestamp kiểm chứng. Không thử regression lỗi kernel trên host hoặc hệ thống đang vận hành. Không chạy script tự động với root khi chưa đọc toàn bộ.

## 3. Scientific method cho debugging

Trước khi mở terminal, ghi hypothesis và observable prediction. Ví dụ: nghi snapshot không ổn định thì prediction phải nói rõ R mở trước W thay record, đọc một phần, W ghi record mới, R đọc phần còn lại; R dự kiến nhận record cũ nguyên vẹn. Nếu chỉ đọc toàn bộ trong một syscall, test chưa tạo interleaving mà giả thuyết nói tới.

```flow
Contract | Viết điều gì luôn đúng và điều gì cố ý không bảo đảm
Hypothesis | Giải thích nguyên nhân khả dĩ; nêu dự đoán có thể bác bỏ
Fixture | Tạo input, state ban đầu và lịch thao tác kiểm soát được
Oracle | Tính expected bytes, errno, state hoặc deadline
Observe | Chạy, giữ stdout stderr status và metadata
Revise | Thu nhỏ testcase, sửa giả thuyết, thêm regression
```

Một test không cần xác nhận mọi thứ cùng lúc. Test nhỏ giúp isolate nguyên nhân. Test lớn giúp kiểm integration nhưng khó biết lỗi thuộc phần nào. Chọn cả hai. Khi không tái lập được, ghi điều kiện lần lỗi đầu và tăng khả năng quan sát; không thay đổi hàng loạt flags ngẫu nhiên.

## 4. Oracle: tiêu chuẩn đúng phải độc lập tương đối với chương trình

Oracle có thể là tính toán trên giấy, bảng expected, specification, implementation tham chiếu hoặc invariant. Ví dụ record gồm bốn byte 00 ff 41 7f; expected length là 4, không phải strlen. Nếu test cũng dùng strlen để tính expected, cả code lỗi và test đều sai theo cùng cách. Một oracle tốt tránh tái dùng chính thuật toán đang kiểm tra. Trong runner, một dòng PASS từ client chưa đủ nếu process return nonzero. Kiểm cả exit status, nội dung logs và state cleanup.

### Test false positive và false negative

False pass: test báo thành công khi driver sai, ví dụ vì không kiểm errno. False fail: test thất bại với driver đúng, ví dụ kiểm ENODEV khi open pathname đã bị unlink và VFS hợp lệ trả ENOENT. Trong T15 ta đã ghi tập lỗi cho trường hợp node stale: ENOENT, ENXIO, ENODEV tùy tầng và timing, nhưng fd đã mở với request hợp lệ sau STOP phải ENODEV. Không nới tất cả assertion thành "bất kỳ errno" vì sẽ giấu regression. Chỉ cho phép tập kết quả được hợp đồng hoặc lớp hệ thống giải thích.

## 5. Phân tầng bằng chứng

| Tầng | Chạy ở đâu | Khả năng kiểm | Không chứng minh |
|---|---|---|---|
| C policy test | Host user process | Record bytes, parser, bounds | VFS, IRQ, module unload |
| Kernel build | Matching build tree | Include, symbol, types, modpost | Hành vi khi module nạp |
| KUnit | Kernel/UML phù hợp | C internal units và invariants | Hardware điện |
| kselftest/client | Guest kernel | Syscall, ABI, concurrency thực | Mọi CPU schedule |
| Board test | Thiết bị mục tiêu | Timing, điện, bus, integration | Mọi board revision |

Không lấy số dòng code hay số test làm proxy cho coverage. Một test boundary duy nhất có oracle tốt có thể phát hiện bug nguy hiểm hơn 100 lần happy path. Một test chạy 100 lần tăng cơ hội phát hiện lỗi timing, không có chứng minh toán học rằng race không tồn tại.

## 6. Tách contract từ driver T15

Contract gồm: owner lifetime, exact flags, snapshot consistency, binary payload, capacity, ioctl layout, errno, release, restart. Với mỗi điều, ghi precondition và postcondition. Một test của read phải nói fd mở trước hay sau write, mode nào, count bao nhiêu, offset nào. Một test của STOP phải nói START đã thành công chưa, fd nào còn giữ, worker nào queued và state sau STOP. Contract không nên đề cập chi tiết implementation nếu client không được cam kết điều đó. Ví dụ client không yêu cầu work_runs bằng số write, vì work coalescing là hợp lệ.

| Case | Precondition | Action | Oracle |
|---|---|---|---|
| Empty | START mới | open rồi read | 0 |
| Binary | Online | write 4 byte có NUL | 4, snapshot chính xác |
| Limit | Online | write 64, 65 | 64, EMSGSIZE |
| Stale clear | Version cũ | CLEAR | EAGAIN, state giữ |
| Held | Có fd cũ | STOP, read | ENODEV |
| Restart | Old fd còn giữ | START, open khác | Snapshot rỗng mới |

## 7. Equivalent partitions và boundary values

Nếu max record 64, phân lớp count=0, 1..63, 64, >64. Giá trị 0 đặc biệt vì no-op; 1 phát hiện rule sai ở record nhỏ; 63 và 64 sát biên; 65 là đầu tiên bị từ chối. Không dùng kích thước khổng lồ khi 65 đã đủ xác nhận nhánh validation, ngoài trường hợp test integer overflow có lý do. Payload text và binary là hai lớp khác nhau: byte NUL ở đầu, giữa, cuối; byte 0xff không nên được interpret là signed char sentinel. Một buffer 64 toàn zero vẫn có length 64 nếu contract là byte array.

Offset cũng có biên: start, short read, đúng length, beyond EOF, seek rejected. Snapshot cũ sau writer update là một lớp interleaving. T15 đã chọn read hạn chế nonseekable; không thử lseek để reset như một regular file rồi gọi đó là driver lỗi.

## 8. Negative tests và atomic failure

Chỉ kiểm return -1 chưa đủ. Một failed write có thể commit một phần và trả lỗi; điều này vi phạm all-or-none. Trước operation, snapshot metadata và bytes qua independent reader; sau operation, xác nhận latest length và version không đổi. Với CLEAR generation mismatch, assert EAGAIN và version của writer đã thành công trước đó. Với unknown ioctl, ENOTTY. Với read-only fd gọi mutation, EBADF theo profile. Với user pointer invalid, EFAULT ở request có copy; tránh tự dereference invalid pointer trong test program.

Một negative test phải tạo đúng lỗi mong đợi, không phải vô tình thiếu permission khiến operation không tới callback. In errno và stage khi fail. Nếu fd mở sai node, message "invalid record" không hữu ích. Tách setup failures khỏi assertion failures. Khi chạy với root bạn có thể không kiểm được DAC permission; test permission cần account riêng và môi trường controlled.

## 9. Concurrency: từ random stress đến barrier

Stress nhiều thread tạo khả năng đan xen, nhưng test mạnh hơn nếu điều khiển precondition bằng barrier, condition variable hoặc pipe. Ví dụ R1 gọi open, báo barrier A; W bắt đầu thay latest sau A; R1 chỉ đọc phần hai sau barrier B từ W. Oracle không cần dựa vào sleep. Với race STOP/open có thể chấp nhận open fail theo node path hoặc open success tham chiếu old instance; nhưng nếu success thì fd phải gắn old instance, không ngầm đổi sang mới. Test timeout là giới hạn quan sát, không chứng minh deadlock: máy có thể quá tải. Khi timeout, lấy thông tin thread stack và locks trong VM nếu có thể, không bỏ qua.

```flow
Reader | open A; đọc một byte; báo barrier
Writer | Chờ barrier; thay record B và báo lại
Reader | Đọc phần còn lại; so sánh toàn bộ A
Controller | STOP; yêu cầu read của reader trả ENODEV
New reader | START; mở mới, nhận generation mới rỗng
```

## 10. Binary regression: hiểu lỗi strlen

C string là dãy byte kết thúc bằng NUL. Record của P2 là bytes + length; NUL có thể xuất hiện ở bất cứ vị trí nào. Một implementation lấy strlen thay explicit length sẽ nghĩ payload bắt đầu bằng 0 có length zero. Với buffer không có NUL, strlen còn có thể đi quá giới hạn object. Không chỉ sửa một dòng; viết regression để chứng minh byte semantics. Trong code contract, macro BUG tạo biến thể sai chủ đích. Normal binary version và BUG version dùng cùng oracle độc lập. Chạy bản lỗi chỉ trên host, tắt core dump vì assert cố ý abort.

### Mã test C đầy đủ

```c
#include <assert.h>
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include "../t15/record.h"
/* Deliberate policy regression only in userspace; BUG must fail. */
static int write_model(struct record *r, const unsigned char *p,
                       unsigned n, unsigned residual)
{
    if (!n) return 0;
    if (n > REC_CAP) return -EMSGSIZE;
    if (residual) return -EFAULT;
#ifdef BUG
    /* Wrong: treating valid NUL byte as string terminator. */
    unsigned k=0; while (k<n && p[k]) ++k; n=k;
    if (!n) return 0;
#endif
    rec_replace(r,p,n);
    return (int)n;
}
int main(void)
{
    struct record r={0}, old;
    unsigned char p[65]={0,0xff,0x41,0x7f};
    assert(write_model(&r,p,64,0)==64);
    assert(write_model(&r,p,4,0)==4 && r.len==4);
    old=r;
    assert(write_model(&r,p,0,0)==0);
    assert(write_model(&r,p,65,0)==-EMSGSIZE);
    assert(write_model(&r,p,3,1)==-EFAULT);
    assert(r.len==old.len && !memcmp(r.bytes,old.bytes,REC_CAP));
    assert(write_model(&r,p+2,1,0)==1 && r.bytes[0]==0x41);
    for (unsigned i=1;i<REC_CAP;++i) assert(r.bytes[i]==0);
    puts("PASS: binary boundary and failure oracle");
}
```

Đọc các assertion theo thứ tự setup → operation → verify. Nếu code lỗi fail, tìm assertion đầu tiên chứ không xem các assertion sau như đã chạy. Khi normal pass, thử đổi pattern sang NUL cuối rồi giữa trong bản sao. Hãy dùng hex dump nếu terminal không thể hiển thị byte 00. Không lấy printf("%s") làm bằng chứng rằng record chính xác.

## 11. Makefile và trạng thái đỏ/xanh

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
contract: contract.c ../t15/record.h
	$(CC) $(CFLAGS) $< -o $@
broken: contract.c ../t15/record.h
	$(CC) $(CFLAGS) -DBUG $< -o $@
check: contract broken
	./contract
	sh -c 'ulimit -c 0; if ./broken >/dev/null 2>&1; then exit 1; fi'
	sh bisect_demo.sh
	sh -n run_guest.sh
clean:
	rm -f contract broken
```

make check chạy contract, sau đó đòi biến thể broken thất bại, git bisect demo, và syntax check shell runner. Red test chỉ hợp lệ nếu thất bại vì bug cần phát hiện; nếu binary không được compile hoặc không tìm thấy thì đó là setup fail. Make dependency bảo đảm executable đã tồn tại. Trong một pipeline production nên capture stderr của lỗi cố ý và assert vị trí/message cụ thể, thay vì chỉ coi mọi lỗi nonzero là detection. Ở đây macro BUG được kiểm bằng assert đơn giản để focus vào binary semantics. Có thể chạy ./broken riêng để xem assertion trong môi trường host; không đưa binary broken vào deploy.

## 12. Git bisect: tìm commit đầu tiên làm hỏng

Nếu lịch sử có nhiều thay đổi, bisection giảm số lần checkout cần thiết đối với predicate đơn điệu good trước bad. git bisect start BAD GOOD, sau đó chạy oracle tại mỗi revision. Khi script trả 0 là good, 1..127 (trừ 125) thường là bad, 125 skip khi revision không test được. Các lỗi chạy shell như command not found cần xử lý rõ, không mặc định gán bad. Bisect không tìm root cause về mặt thiết kế; nó khoanh commit đầu tiên có biểu hiện theo test. Nếu bug biến mất rồi xuất hiện lại, lịch sử không còn đơn điệu và kết luận phải giới hạn đường đã chọn.

```flow
Known good | Một revision có oracle pass
Known bad | Một revision fail cùng oracle
Midpoint | Git chọn commit ở giữa graph
Run | 0 good; lỗi có ý nghĩa bad; 125 skip
Narrow | Lặp đến ứng viên đầu tiên gây fail
Explain | Đọc diff, tạo regression và xác nhận fix
```

## 13. Lab Git độc lập: không thay repo đang học

```bash
#!/bin/sh
# Creates four commits only in a disposable temp repository.
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
git config user.name 'ELM Fixture'
git config user.email 'fixture@example.invalid'
git config commit.gpgsign false
cat > check.sh <<'CHECK'
#!/bin/sh
set -eu
# Oracle: reject >64, accept 64.
[ "$(sh policy.sh 64)" = OK ] && [ "$(sh policy.sh 65)" = ERR ]
CHECK
for i in 1 2 3 4; do
    cap=64
    [ "$i" -lt 3 ] || cap=65
    printf '#!/bin/sh\nif [ "$1" -le %s ]; then echo OK; else echo ERR; fi\n' "$cap" > policy.sh
    printf '%s\n' "$i" > version
    git add policy.sh version check.sh
    git commit -qm "fixture $i"
    case "$i" in
        1) good=$(git rev-parse HEAD);;
        3) culprit=$(git rev-parse HEAD);;
    esac
done
git bisect start HEAD "$good"
git bisect run sh check.sh
test "$(git rev-parse refs/bisect/bad)" = "$culprit"
git bisect reset
echo 'PASS: isolated four-version bisect found fixture 3'
```

Script dùng repo tạm với commit dựng có chủ đích. Nó không thay đổi branch của project người học, không push và không cần network. Hãy đọc tên commit, dự đoán version nào first bad, sau đó chạy. Giá trị của bài tập là kiểm cách automation chọn revision và hiểu vì sao không tùy tiện thay test ở mỗi commit. Với project thật nên giữ test script ngoài worktree bisect, build mỗi revision trong directory sạch, kiểm dependencies thay đổi và reset khi xong.

## 14. Reproducible build và module ABI matching

Kernel module không chỉ phụ thuộc C source mà còn release, config, generated headers, compiler ABI, symbol export và Module.symvers nếu dùng CONFIG_MODVERSIONS. uname -r của host không phải của board. Build against kernel source chưa prepare hoặc chỉ copies headers có thể fail modpost. Module vermagic khác không nên ép load; cần đúng build tree và config. Cross build phải ghi ARCH, CROSS_COMPILE, target rootfs, toolchain và artifact hash. T08 và T09 đã đặt nền tảng phần này.

Reproducibility ở đây có hai mức: chạy lại cùng control inputs cho cùng verdict, và bit-for-bit artifact reproducibility (đòi thêm chuẩn hóa timestamp, paths, build configuration). Bài này không cam kết bit-for-bit kernel builds; nó lưu đủ identifying metadata để người khác chọn đúng environment và tái lập. Đừng gắn PASS của host vào target ABI. Khi copy module sang VM, modinfo và uname -r đối chiếu trước khi insmod; nếu mismatch dừng.

## 15. KUnit: unit test chạy cùng kernel primitives

KUnit là framework test in-kernel, có suite, test case, assertion và expectation. Dùng để kiểm hàm pure policy, state transition, parser hoặc behavior internal cần kernel context. KUNIT_ASSERT_* dừng test case khi điều kiện nền tảng sai; KUNIT_EXPECT_* ghi failure rồi tiếp tục, hữu ích cho nhiều independent checks. KUnit có thể chạy bằng UML với kunit.py trong kernel tree hoặc config phù hợp. Không tự động có suite P2 chỉ vì CONFIG_KUNIT enabled. Cần thiết kế test registration và Kconfig/Makefile trong tree hoặc theo hướng dẫn chính thức.

```c
/* Sketch KUnit, không phải suite build sẵn của P2. */
static void record_keeps_binary(struct kunit *test)
{
    struct record r = {0};
    const unsigned char payload[] = {0, 0xff, 0x41, 0x7f};
    rec_replace(&r, payload, sizeof(payload));
    KUNIT_EXPECT_EQ(test, (size_t)r.len, sizeof(payload));
    KUNIT_EXPECT_EQ(test, memcmp(r.bytes, payload, sizeof(payload)), 0);
}
```

Macro này kiểm length và bytes; fake model chạy userland không thể dùng KUnit macro thật. Tùy version, signature và Kconfig phải tra kernel docs và source. Trong P2 ta đã có header pure C; host test nhanh phù hợp với CI. KUnit bổ sung khi tích hợp vào kernel source, chứ không cần dựng kernel chỉ để test một vòng for thuần.

## 16. kselftest: quan sát ABI từ bên ngoài

Linux kselftest tập hợp test userland cho kernel interfaces, có harness và quy ước skip/fail. Một bài test syscall có thể được phát triển độc lập như P2 client trước khi tích hợp harness. Khi build kernel mới, chạy suite liên quan và xem SKIP riêng với FAIL; host thiếu feature không có nghĩa interface đúng hoặc sai. Ví dụ một target không bật CONFIG_GPIO_SIM sẽ không thể chạy fixture T17; đây là prerequisite missing, không nên báo pass. Cũng không bắt tất cả suite kernel full trên mỗi commit nhỏ nếu chi phí quá lớn; plan chọn subsystem liên quan và schedule rộng hơn trước release.

## 17. Sanitizers, locks và giới hạn quan sát

Userspace ASan bắt một số memory bugs như heap-use-after-free, out-of-bounds; UBSan kiểm một số undefined behavior; TSan hỗ trợ data race nhưng cần runtime phù hợp. Kernel KASAN dùng instrumentation để phát hiện memory access sai; KCSAN dùng sampling để phát hiện data races, có thể bỏ lỡ. lockdep phân tích lock ordering và context. CONFIG_DEBUG_MUTEXES, refcount diagnostics, kmemleak có thể thêm evidence. Mỗi công cụ thay đổi timing, memory và hiệu năng. Một pass dưới debug kernel không đảm bảo release kernel; sanitizer failure là evidence mạnh cần đọc stack, build ID, allocation/free sites và reproduction.

Trong lab không cố tình kích hoạt kernel memory corruption. Test lỗi C host bằng sanitizer nếu muốn, giữ toàn bộ log locally. Không suy rằng dmesg không có WARNING đồng nghĩa RAM an toàn. Dmesg ring có thể wrap, quyền đọc bị hạn chế hoặc warning đi sang console khác. Runner phát hiện baseline không còn nguyên để báo inconclusive.

## 18. Guest runner: thu thập evidence như một engineer

```bash
#!/bin/sh
# Run only after manually loading p2.ko in a disposable VM with devtmpfs.
set -eu
[ "$#" -eq 3 ] && [ "$1" = --guest ] ||
    { echo "usage: $0 --guest /absolute/p2_client /new/report-dir" >&2; exit 2; }
client=$2
out=$3
[ "$(id -u)" = 0 ] && [ -d /sys/module/p2 ] &&
    [ -c /dev/p2ctl ] && [ -x "$client" ] ||
    { echo 'guest module/client prerequisites missing' >&2; exit 2; }
mkdir "$out"  # refuse an existing report; keep the first evidence
uname -r > "$out/release.txt"
sha256sum "$client" > "$out/client.sha256"
dmesg > "$out/dmesg.before"
printf 'round\tstatus\n' > "$out/status.tsv"
rc=0
for i in $(seq 1 100); do
    status=0
    timeout 15s "$client" > "$out/run-$i.stdout" 2> "$out/run-$i.stderr" || status=$?
    printf '%s\t%s\n' "$i" "$status" >> "$out/status.tsv"
    if [ "$status" -ne 0 ]; then rc=1; break; fi
done
dmesg > "$out/dmesg.after"
# Detect a lost baseline rather than silently treating wrapped logs as clean.
python3 - "$out" <<'PY'
import pathlib,sys
p=pathlib.Path(sys.argv[1])
before=(p/'dmesg.before').read_bytes()
after=(p/'dmesg.after').read_bytes()
if not after.startswith(before):
    print("INCONCLUSIVE: kernel log baseline changed",file=sys.stderr)
    raise SystemExit(2)
(p/'dmesg.new').write_bytes(after[len(before):])
PY
if grep -Ei 'WARNING:|BUG:|KASAN:|KCSAN:|Oops:' "$out/dmesg.new"; then rc=1; fi
if [ "$rc" -ne 0 ]; then
    echo 'FAIL: preserve first failure and investigate; no force unload' >&2
    exit 1
fi
echo 'PASS: 100 client runs; inspect full new kernel log manually'
```

Runner yêu cầu --guest rõ ràng, uid 0, module và node đã tồn tại, absolute client path dự kiến và directory output mới. mkdir từ chối ghi đè báo cáo cũ. Mỗi round có timeout; status.tsv có cột round/status. Sau failure nó break để giữ first failure và driver state, không thử 99 lần nữa làm nhiễu. dmesg.before và after lấy snapshot; Python kiểm prefix và tách phần mới. Nếu log wrap không suy từ grep rỗng, báo inconclusive. grep một nhóm diagnostic phổ biến không phải complete oracle; vẫn cần review logs. Hash client giúp nối report với artifact. Không upload reports có kernel cmdline, paths, thiết bị và thông tin riêng lên repo công khai.

## 19. Lab 1: chạy regression host và điều tra

```bash
cd labs/t16
make check
printf 'status=%s\n' "$?"
```
Dự đoán biến thể BUG fail vì length chứ không phải race. Đọc contract, normal pass, compile broken. Trong bản sao, tạo bug ghi length đúng nhưng chỉ copy trước first NUL; regression còn bắt được không? Thử thêm case expected byte ở vị trí 3 và kiểm toàn bộ memcmp. Khi sửa test phải chắc normal vẫn pass. Ghi bảng input, expected, actual và reason. Đây là thí nghiệm trên host, không dùng kernel log, không nạp module.

## 20. Lab 2: Git bisect và lịch sử

```bash
sh bisect_demo.sh
git status --short
```
Lệnh thứ hai nếu đang trong repo project sẽ cho biết script không đổi worktree; nếu chỉ có ZIP, không cần git status. Dự đoán số lần chạy test cần khi có 4 commits. Ghi candidate first bad và diff về predicate. Sau đó vẽ lịch sử 8 commits có một commit không build được; nếu test script trả 125 thì Git có thể không chỉ ra một commit duy nhất. Hãy giải thích vì sao báo nhiều candidate trung thực hơn việc chọn đại commit. Challenge nâng cao: thêm commit fix rồi reintroduce bug trong repo tạm riêng; so sánh cách xác định first bad của từng range.

## 21. Lab 3: guest P2 soak và report

Chuẩn bị VM như T15. Chỉ khi đã xác nhận guest và có snapshot:
```bash
cd labs/t15
make module client
sudo insmod ./p2.ko
sudo timeout 15s ./p2_client
cd ../t16
report="$PWD/report-$(date +%s)"
sudo sh run_guest.sh --guest "$(realpath ../t15/p2_client)" "$report"
sudo cat "$report/status.tsv"
sudo tail -n 30 "$report/dmesg.new"
sudo rmmod p2
```
Dòng pass dự kiến 100 client runs; mỗi client chứa 100 opens, nên tối đa 10000 open-read-close từ vòng concurrency trong các run thành công. Điều này không có nghĩa 10000 schedule khác nhau được cover. Không thực hiện rmmod nếu client treo còn fd; kiểm trạng thái tiến trình, dùng guest snapshot nếu cần. Nếu root-owned reports, đọc trong guest và giữ riêng, không thay quyền rộng. Note release/hash, status tất cả, diagnostic mới và kết luận test. Nếu không có VM, dừng ở host evidence và ghi pending runtime.

## 22. Debugging scenario: flaky test sau 37 vòng

Giả định lần 37 timeout, 36 lần trước pass; chưa biết vì driver deadlock, worker chậm, VM thiếu CPU hay client logic. Không sửa timeout lên 300 giây rồi đóng ticket. Điều tra: xác định stage từ stdout/stderr, kernel log mới, process còn sống, stuck syscall bằng strace nếu môi trường cho phép; kiểm dmesg hung task/lockdep, đối chiếu open/STOP ordering. Nếu process đã bị timeout kill, vẫn bảo toàn artifact và repo commit. Dùng test tối thiểu có barrier để tái lập thay vì chạy cả pipeline. Nếu không chứng minh nguyên nhân, trạng thái RCA là hypothesis chứ không phải root cause.

## 23. Viết bug report và regression acceptance

Một report tốt chứa version, expected contract, minimal reproduction, actual evidence, scope, hypothesis và next experiment. Ví dụ title là "Held fd GET_STATS after STOP returns stale metadata" rõ hơn "driver unstable". Không đưa raw private logs ra ngoài. Khi sửa, regression cần fail trên bản cũ và pass trên bản fix, các test liên quan vẫn pass, lifetime audit xem đường lỗi mới. Đừng chỉ assert không crash; kiểm đúng errno và state. Release review cần người đọc code khác xem lock ownership và resource unwind vì automated stress không thay thế lý luận.

### Bảng quyết định release
| Evidence | Kết luận phù hợp |
|---|---|
| Host pass, guest chưa chạy | Policy pass; runtime pending |
| Build fail modpost | Không đủ artifact để test runtime |
| Guest pass, KASAN chưa enable | Pass trong config đã ghi; memory-race risk còn |
| WARN mới không rõ nguyên nhân | Hold release, investigation |
| Ring log wrapped | Inconclusive, không đánh pass |

## 24. Independent challenge: release dossier P2

Tạo thư mục report riêng, file Markdown với matrix tối thiểu 12 case. Mỗi case chỉ rõ tầng test, precondition, input, oracle, cleanup và status thực tế. Chọn một case mới chưa có trong client (CLEAR unknown version, mode mismatch hoặc open/STOP interleaving); viết test host hoặc pseudocode guest có expected. Tạo bug fixture C thuần, dùng bisect hoặc diff để tìm nguyên nhân. Đánh tag trong repo thực hành của riêng bạn sau khi đủ evidence, không push private report. Nếu guest không có, không giả log; dùng status NOT RUN và nêu prerequisite cần bổ sung.

## 25. Engineering Mindset – Tư duy kỹ sư

Independent: dự đoán test nào bắt được NUL bug, test nào không. Hỏi vì sao một test repeat 100 lần không thay thế một boundary test. Guided: xem lớp equivalence và so sánh expected với actual ở điểm gần contract nhất. AI-Assisted: yêu cầu AI tạo test matrix, nhưng kiểm xem các case có oracle độc lập, error path có kiểm state, race có barrier hay chỉ sleep, có nhầm SKIP với PASS. Nếu AI tuyên bố sanitizer đủ chứng minh safety, phản biện bằng schedule chưa xảy ra và resource hardware chưa được mô phỏng. Senior review hỏi trade-off thời gian CI, chi phí debug config, test flakiness, integrity report, gate release và khả năng rollback.

## 26. Tổng kết và bước tiếp theo

Kỹ năng test không phụ thuộc domain: cùng nguyên tắc áp dụng cho GPIO trace, sysfs parser, DMA và bus I/O. Đọc tài liệu KUnit, kselftest, KASAN/KCSAN, git bisect; hiểu rõ version. Làm quiz, flashcard và interview, tự diễn giải bằng tiếng Việt. Nếu chưa thực hiện guest runtime, ghi vào checklist là chưa kiểm chứng, không tick thay. T17 chuyển sang GPIO: hãy sử dụng cùng mindset xác định line đúng và test trên gpio-sim trước khi dùng hardware.

### Phụ lục: thiết kế test matrix trước khi đặt lịch chạy

Một tình huống release thực tế: nhóm có một driver RAM đã ổn định, sau đó thay compiler và đổi layout của một struct. Client được build từ header cũ có thể vẫn compile nhưng ioctl command number mã hóa size khác hoặc buffer layout không còn tương thích. Ta cần giữ artifact UAPI cũ để lập test backward compatibility. Không chỉ build client cùng header mới vì khi đó cả hai phía cùng thay đổi và lỗi ABI có thể không lộ. Thử đọc struct bằng static assertions theo T13, so sánh sizeof và offsetof giữa toolchain mục tiêu; sau đó dùng client binary cũ trong guest mới. Nếu chưa có binary cũ, báo rằng compatibility mới chỉ được review ở mức source, chưa kiểm runtime. Đây là một ví dụ điển hình về test giả định: môi trường cần giống điều kiện người dùng hiện hữu chứ không phải thuận tiện cho developer.

Một trường hợp khác là lỗi khi module init thất bại ở allocation thứ ba. Happy path không chạm error unwinding. Hãy viết bảng tài nguyên theo các bước init: bộ nhớ, work, publication, registration; tại từng điểm fail chỉ unwind resource đã acquire, theo thứ tự ngược dependency; không deregister device chưa register. Trên host có thể tách allocator giả với fail-at-N, đếm acquired và released. Nhưng count bằng nhau chưa đủ nếu release sai object hoặc double free cùng object và leak object khác; thêm ID truy vết. Kernel fault injection có cơ chế phù hợp cho một số subsystem, nhưng không bật global fault injection trên hệ đang vận hành; test có scope, snapshot và biết exact config. Sau failure thử init lại để kiểm không còn stale registration. Đây là một test state restoration, khác invocation tests đơn lẻ.

### Tính độ tin cậy và giới hạn của số liệu

Giả sử giả thuyết rằng mỗi run độc lập và failure có xác suất cố định p. Nếu p là 0,01, xác suất không gặp lỗi sau 100 run là 0,99 mũ 100, xấp xỉ 0,366. Vẫn có hơn một phần ba cơ hội bỏ lỡ lỗi. Nếu các run dùng cùng CPU schedule gần giống nhau thì giả định độc lập không còn đúng, con số này không thể dùng để tuyên bố confidence. Muốn tăng khả năng detection có thể thay số thread, CPU affinity trong guest, kích thước input, debug config và tạo barrier hướng tới cửa sổ race. Đừng chỉ tăng số loop mà không thay chất lượng stimulus. Không suy 100 test pass thành "99% reliable" khi không có mô hình thống kê phù hợp.

```formula
Xác suất bỏ lỡ lỗi sau N lần độc lập :: P_miss = pow(1−p;N) :: Giả định xác suất failure p cố định, các lần chạy độc lập.
Với p = 0,01 và 100 lần :: P_miss = pow(0.99;100) ≈ 0.366 :: Khoảng 36,6% cơ hội không gặp lỗi dù lỗi tồn tại theo giả định.
```

### Bảng review kết quả có thể áp dụng ngay

| Quan sát | Câu hỏi kế tiếp | Thí nghiệm |
|---|---|---|
| assert len sai | Oracle có nhầm text với bytes không? | So hex, dùng payload NUL đầu/giữa/cuối |
| open ENOENT | Callback có được gọi chưa? | Kiểm node, registration, state |
| module invalid format | Build và guest release có khớp? | uname, modinfo và kernel log |
| timeout sau STOP | Waiter hoặc worker bị giữ lock? | Timeline và trace trong VM |
| PASS, dmesg mất prefix | Có mất evidence vì ring wrap? | Snapshot mới và chạy lại với tác động nhỏ |

Một báo cáo nên tách cột observed và inferred. Ví dụ observed: client exit 124, status round 37, không có line mới; inferred: có thể stuck syscall. Chưa được viết "deadlock trong mutex" nếu chưa kiểm được stack hoặc mô hình lock dependency. Một engineer khi chưa biết nguyên nhân phải có khả năng nói chưa biết, nhưng kèm thí nghiệm kế tiếp có thể thu hẹp phạm vi. Đó là cách biến dữ liệu đo thành kiến thức thay vì tích lũy những log khó đọc.
