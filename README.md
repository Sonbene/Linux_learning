# Embedded Linux Mastery

Không gian tự học Embedded Linux bằng tiếng Việt cho kỹ sư mới đi làm. Học từ cấu trúc hệ thống, cơ chế Linux và hợp đồng C tới ví dụ đã giải, lab trên Linux, tự debug và ôn tập. Không cần tài khoản riêng của ứng dụng, server xử lý lệnh, cơ sở dữ liệu hoặc AI API.

## Bắt đầu học

1. Vào **Tổng quan**, đặt số phút học thực tế. Mốc gợi ý từ nghiên cứu là 120 phút mỗi buổi. Mở **Lộ trình** để làm 12 phép tự đánh giá và theo dõi 288 buổi trong chín chặng.
2. Chọn **Bắt đầu học**. Đọc mục tiêu và phạm vi kiến thức; học từng phần qua mục lục trước khi mở lab. Thử **Tự lập** để viết dự đoán trước khi mở lab, **Hướng dẫn** để nhận từng gợi ý hoặc **Có AI** để review một nhận định sai và lưu kết quả kiểm chứng.
3. Mở **Phòng lab**, tải [gói mã C](public/labs.zip) và giải nén vào thư mục riêng. Trên Ubuntu, WSL2 hoặc VM Linux, vào `labs/t01` và chạy `make`, `./offset`, `make check` rồi `make observe` từng bước. Test đỏ ban đầu là tình huống cần điều tra.
4. Terminal web chỉ mô phỏng 18 lệnh, file văn bản, pipe, quyền đơn giản và chuyển hướng. Học theo năm thử thách hoặc tra mục **Lệnh Linux**. GCC, GDB, strace và phần cứng cần Linux thật.
5. Nhấn Ctrl+K hoặc biểu tượng kính lúp để tra cứu. Lưu ghi chú Markdown, log điều tra và dấu trang. Mỗi bài có quiz ngẫu nhiên, làm lại câu sai, flashcard và checklist. Mở **Thống kê** để xem cách tính điểm.

Đã phát hành **48/48 tuần (T01–T48)**, gồm 143 lab hướng dẫn, 48 thử thách độc lập, 1011 câu hỏi, 1013 thẻ và 386 câu phỏng vấn. Toàn bộ lộ trình có bài học chi tiết; việc hoàn thành chương học và qualification phần cứng vẫn cần người học thực hiện.

| Bài | Kết quả cần chứng minh | Mã thí nghiệm |
|---|---|---|
| [T01 · Linux nền tảng và file I/O](src/content/lessons/t01/lesson.md) | Kiến trúc Linux, shell, filesystem, quyền, process, file I/O | [intro_io.c, offset.c, shared.c, names.c](labs/t01/) |
| [T02 · C nâng cao và lifetime](src/content/lessons/t02/lesson.md) | So sánh view với bản sao, xử lý biên gói | [borrow.c, packet.c, owned_packet.c](labs/t02/) |
| [T03 · Hàng đợi và build](src/content/lessons/t03/lesson.md) | Kiểm tra FIFO, dependency và rebuild | [queue, Makefile, thread_queue.c](labs/t03/) |
| [T04 · CPU, MMU và tín hiệu](src/content/lessons/t04/lesson.md) | Xác định năm mapping, kiểm tra mask, rà sơ đồ LED trên giấy | [maps.c, bank.c, pages.c](labs/t04/) |
| [T05 · GDB và dấu vết bộ nhớ](src/content/lessons/t05/lesson.md) | Tách lỗi heartbeat khỏi leak tại nhánh thoát sớm | [decoder.c, inspect.gdb, unwind.c](labs/t05/) |
| [T06 · Syscall và VFS](src/content/lessons/t06/lesson.md) | Đo offset, xử lý short read, trạng thái chờ và EOF | [offsets.c, stream.c, events.c](labs/t06/) |
| [T07 · P1 trình thu dữ liệu](src/content/lessons/t07/lesson.md) | Wire protocol, parser FSM, queue, poll/HUP, monotonic timeout, TTY | [collector.c, pty_demo.c, test_collector.py](labs/t07/) |
| [T08 · P1 phát hành và cross-build](src/content/lessons/t08/lesson.md) | ABI, sysroot, ELF, loader, 10k oracle và manifest | [abi.c, Makefile, manifest.sh](labs/t08/) |
| [T09 · Kernel có thể tái tạo](src/content/lessons/t09/lesson.md) | Buildroot/QEMU system, boot, rootfs, release gate, P1 smoke | [guest_probe.c, smoke.sh, check_release.sh](labs/t09/) |
| [T10 · Vòng đời module](src/content/lessons/t10/lesson.md) | Kbuild, load/init/exit, context, GFP, unwind và fault injection | [lifecycle.c, model.c, Makefile](labs/t10/) |
| [T11 · Character Device Driver (bài mẫu)](src/content/lessons/t11/lesson.md) | 26 mục, /dev/vchar, dev_t/cdev/fops, user copy, test ABI và rollback | [vchar.c, vchar_ram.h, test.c, Makefile](labs/t11/) |
| [T12 · Đọc ghi có hợp đồng](src/content/lessons/t12/lesson.md) | uaccess residual, 64 byte replacement, snapshot-at-open, offset và EOF | [labrec.c, record.h, model.c, client.c](labs/t12/) |
| [T13 · Điều khiển và ABI](src/content/lessons/t13/lesson.md) | GET_STATS/CLEAR, fixed-width layout, compat, stale generation | [control.c, rec_uapi.h, layout.c, client.c](labs/t13/) |
| [T14 · Cạnh tranh và chờ](src/content/lessons/t14/lesson.md) | Mutex/spinlock, wait queue, poll, FIFO 100 unique ID và finish | [fifo.c, fifo_uapi.h, model.c, client.c](labs/t14/) |
| [T15 · P2 gỡ an toàn](src/content/lessons/t15/lesson.md) | Kref, held fd, STOP/restart, quiesce workqueue | [p2.c, client.c, model.c](labs/t15/) |
| [T16 · P2 kiểm thử](src/content/lessons/t16/lesson.md) | Oracle, regression, bisect, runner guest 100 vòng | [contract.c, bisect_demo.sh, run_guest.sh](labs/t16/) |
| [T17 · GPIO hai thế hệ](src/content/lessons/t17/lesson.md) | Mapping, electrical bias/polarity, descriptor và chardev v2 | [map_model.c, inventory.c, sim.sh](labs/t17/) |
| [T18 · libgpiod và event](src/content/lessons/t18/lesson.md) | Request lifetime, timestamp, event buffer, 20 edges | [events.c, raw_capture.c, event_policy.h](labs/t18/) |
| [T19 · sysfs](src/content/lessons/t19/lesson.md) | Kobject, show/store, strict threshold 0–100, locking | [threshold.c, threshold.h, client.c](labs/t19/) |
| [T20 · P3 bàn thử GPIO](src/content/lessons/t20/lesson.md) | Debounce FSM, trace integrity, 100 bounce clusters | [debounce.c, test_debounce.py](labs/t20/) |
| [T21 · Từ schematic tới Device Tree](src/content/lessons/t21/lesson.md) | Parent cells, ranges, phandle/GPIO/IRQ/clock/reset, DTB và handoff | [cells.c, DTS/DTSI, dt-check.sh](labs/t21/) |
| [T22 · Binding và cây live](src/content/lessons/t22/lesson.md) | Schema, overlay, marker, đối chiếu source/DTB/live | [marker.c, YAML, DTS/DT overlay](labs/t22/) |
| [T23 · Platform driver](src/content/lessons/t23/lesson.md) | OF population, matching/probe/remove, devres, instance | [elm_platform.c, model.c, overlay](labs/t23/) |
| [T24 · Kconfig và tích hợp in-tree](src/content/lessons/t24/lesson.md) | Tristate, Kbuild, y/m build, artifact audit | [Kconfig, Kbuild, audit.py, model.c](labs/t24/) |
| [T25 · BSP và triển khai](src/content/lessons/t25/lesson.md) | Release manifest, staging, A/B rollback, boot evidence | [stage.py, model.c](labs/t25/) |
| [T26 · LED subsystem và device model](src/content/lessons/t26/lesson.md) | LED class, gpio-leds, polarity, callback context, lifecycle | [elm_led.c, model.c, DT A/B](labs/t26/) |
| [T27 · Pinmux và pinconf](src/content/lessons/t27/lesson.md) | Pad mapping, bitfields, pin configuration | [model.c, fixture.dts](labs/t27/) |
| [T28 · Pinctrl state](src/content/lessons/t28/lesson.md) | Lifecycle, PM, ownership và rollback | [model.c, audit.py](labs/t28/) |
| [T29 · PWM framework](src/content/lessons/t29/lesson.md) | Timer, duty, quantization, edge capture | [model.c, capture.py](labs/t29/) |
| [T30 · PWM consumer](src/content/lessons/t30/lesson.md) | pwm-leds, freshness, fault latch, evidence | [model.c, pwm-leds.dts](labs/t30/) |
| [T31 · Boot ROM tới U-Boot](src/content/lessons/t31/lesson.md) | Reset, SRAM/DDR, xPL, firmware, FIT, stage evidence | [model.c, Makefile](labs/t31/) |
| [T32 · Kernel handoff và rootfs](src/content/lessons/t32/lesson.md) | Boot protocol, memory range, console, initramfs/root mount, PID 1 | [model.c, diagnose.py](labs/t32/) |
| [T33 · Lệnh trong U-Boot sandbox](src/content/lessons/t33/lesson.md) | Command registration, parser và validation | [model.c, labinfo.c](labs/t33/) |
| [T34 · Mô hình thanh ghi và recovery](src/content/lessons/t34/lesson.md) | Register semantics, bit aliases và recovery | [model.c, Makefile](labs/t34/) |
| [T35 · Cảm biến I²C và hwmon](src/content/lessons/t35/lesson.md) | TMP102, I²C và hwmon | [model.c, Makefile](labs/t35/) |
| [T36 · P4 • thiết bị giám sát](src/content/lessons/t36/lesson.md) | Sensor/actuator, hysteresis, freshness và cold boot | [model.c, Makefile](labs/t36/) |
| [T37 · Đọc Oops và symbol](src/content/lessons/t37/lesson.md) | Oops, build identity và symbols | [model.c, symbols.c](labs/t37/) |
| [T38 · IRQ và deferred work](src/content/lessons/t38/lesson.md) | Hard IRQ, thread, workqueue và teardown | [model.c, Makefile](labs/t38/) |
| [T39 · Race, lockdep và sanitizer](src/content/lessons/t39/lesson.md) | Race, locking, lockdep và sanitizer | [model.c, safe_threads.c](labs/t39/) |
| [T40 · Timing và RCA hệ thống](src/content/lessons/t40/lesson.md) | Latency, percentiles, tracing và root cause | [model.c, Makefile](labs/t40/) |
| [T41 · P5 • yêu cầu và thiết kế](src/content/lessons/t41/lesson.md) | Gateway requirements, queue và durability | [model.c, Makefile](labs/t41/) |
| [T42 · P5 • image và CI](src/content/lessons/t42/lesson.md) | Buildroot, Yocto, manifest và smoke gate | [model.c, manifest.py](labs/t42/) |
| [T43 · P5 • thu và lưu mẫu](src/content/lessons/t43/lesson.md) | UART/I²C/SPI adapter, wire, FIFO, write/fsync, retention, replay 10.000 | [gateway.c, Makefile](labs/t43/) |
| [T44 · P5 • chính sách lỗi và phục hồi](src/content/lessons/t44/lesson.md) | Freshness, FSM, bounded retry, watchdog, scanner qua 10 process restart | [model.c, recover.py, Makefile](labs/t44/) |
| [T45 · P5 • bring-up có kiểm soát](src/content/lessons/t45/lesson.md) | Board identity, DT live, binding, I²C bit decode, 5 tầng evidence | [model.c, evidence.py, Makefile](labs/t45/) |
| [T46 · P5 • ngân sách hiệu năng](src/content/lessons/t46/lesson.md) | CPU/RSS, p99/max, DMA, scheduling, 3 cặp A/B | [model.c, ab.py, Makefile](labs/t46/) |
| [T47 · P5 • độ tin cậy và phát hành](src/content/lessons/t47/lesson.md) | Soak plan, 5 fault fixtures, A/B rollback, integrity, release gate | [model.c, release.py, Makefile](labs/t47/) |
| [T48 · P5 • bảo vệ kỹ thuật](src/content/lessons/t48/lesson.md) | Traceability, ADR/RCA, code review, handoff, rubric | [model.c, handoff.py, Makefile](labs/t48/) |


T12–T14 bổ sung 78 mục, hơn 18.600 từ (tính cả code), 9 lab hướng dẫn, 3 thử thách, 63 quiz, 63 flashcards và 24 interview. Mỗi thư mục có Makefile check/client/module. Host kiểm record model, native UAPI static assertions, pthread FIFO 100 unique IDs (capacity 8 và 1); CI build-only T10–T14 với distro headers. Client runtime module, compat 32-bit và kiểm phần cứng là các mức kiểm chứng riêng: chỉ load trong VM snapshot, không load trên host/CI. P2 sẽ chọn finite snapshot T12/T13, T14 là nhánh stream để học synchronization.

T15–T20 bổ sung 156 mục H2, hơn 30.000 từ (tính cả code), 18 lab, 6 thử thách, 126 quiz, 126 flashcard, 48 câu phỏng vấn và 24 thuật ngữ. P2 chọn finite snapshot; T15 hoàn thiện offline/restart và lifetime, T16 runner/evidence. T17–T20 đi từ GPIO mapping tới event trace và debounce, giữ sysfs attribute RAM tách biệt. Mỗi thư mục có Makefile check; T18 có raw v2 client và libgpiod 2.x client tùy SDK (kiểm bằng pkg-config); T15/T19 thêm CI build-only. Gói lab không cần board để chạy model. Module runtime, gpio-sim thực và hardware measurement cần VM/board phù hợp, không đánh đồng với model.

T21 mở chặng Device Tree: 26 mục H2, 3 lab, 1 thử thách, 21 câu hỏi, 21 thẻ, 8 câu phỏng vấn; model big-endian và dịch cửa sổ C có test biên. Dùng `make -C labs/t21 check` và, khi có device-tree-compiler, `make -C labs/t21 dt-check` để biên dịch/kiểm DTB và roundtrip, không boot fixture hư cấu. CI cài dtc/fdtget. Chưa thay schema hay ID cũ.

T22–T25 mỗi chương 26 mục, 3 lab, 1 challenge, 21 câu hỏi, 21 thẻ, 8 câu phỏng vấn. Chạy make -C labs/t22 check (và dt-check nếu có dtc/fdtget/fdtoverlay), make -C labs/t23 check, make -C labs/t24 check và make -C labs/t25 check. Các model/fixtures là host-only; schema tooling, module build Linux 6.12, full kernel build, QEMU và board testing cần môi trường riêng. Không flash thiết bị hay load module trên host.

T26 có 26 mục, 3 lab, 1 challenge, 21 câu hỏi, 21 thẻ, 8 câu phỏng vấn. Phân tích source Linux v6.12, LED class, gpio-leds, active-low, callback context và devres. Dùng `make -C labs/t26 check` cho polarity/lifetime model và compile client; `make -C labs/t26 dt-check` yêu cầu dtc/fdtget/fdtoverlay. CI build-only module; guest A/B và hardware evidence là bước riêng.

T27–T30 mỗi chương 26 mục, 3 lab hướng dẫn, 1 challenge, 21 quiz, 21 flashcards và 8 câu phỏng vấn. Chạy `make check` trong mỗi thư mục lab; T27/T30 có thêm `make dt-check` với dtc/fdtget. Model host và capture tổng hợp không chứng minh runtime driver, tín hiệu vật lý hoặc an toàn điện.

T31–T32 mỗi chương 26 mục, 3 lab, 1 challenge, 21 quiz, 21 flashcards, 8 câu phỏng vấn. Chạy make check trong labs/t31 và labs/t32 để kiểm marker/run identity, half-open interval, overflow và synthetic root/init diagnostics. U-Boot v2025.01 và Linux v6.12 làm mốc source; QEMU cần artifact tương thích, đọc-only virtual disk, không flash hoặc attach board. Kết quả host không chứng minh ROM, DDR, boot guest hay hardware.

T33–T42 bổ sung 260 mục, 30 lab hướng dẫn, 10 challenge, 210 quiz, 210 thẻ, 80 interview; mỗi lab có Makefile check và code trùng chương. T37 có symbols-check, T39 có threads-check, T42 có manifest.py. Model host kiểm contract, không phải bằng chứng runtime U-Boot, kernel, image boot, hardware hoặc production persistence. Ghi NOT RUN nếu thiếu guest/board.

T43 có 26 mục, 3 lab, 1 challenge, 21 quiz/thẻ và 8 interview. Chạy make -C labs/t43 check trong bản copy: golden wire, 10.000 replay kiểm mỗi batch, ENOSPC/EINTR/short write qua wrapper, pipe EOF và torn tail. File system/pipe thật trên host, synthetic source; không power-loss/restart/HW test. Chương trình dùng thư mục tạm riêng; không nhận device path.

T44–T48 mỗi bài 26 mục, 3 lab, 1 challenge, 21 quiz/thẻ và 8 interview. Chạy make check trong từng lab: state machine/freshness, scanner 10 process độc lập, I²C bits và identity fixture, 3 cặp phép đo host /dev/null, A/B trial và fault/release gates, rubric/handoff integrity. Host fixture không thay guest/board; soak 8h và release product vẫn NOT RUN.

T11 mở trước theo yêu cầu để đánh giá chiều sâu. T07–T48 đã phát hành theo chuẩn đó; nội dung lộ trình 48 tuần đã đầy đủ. T07–T10 có 97 mục, hơn 24.000 từ phân cách bằng khoảng trắng, 12 lab + 4 thử thách, trong đó P1 có test host 100/10.000 frame, PTY và missing interpreter. T09/T10 có bài guest riêng, probe và model host; kết quả host không thay cho boot ARM, build .ko đúng guest hay runtime. CI build-only T10–T15 và T19 trên distro headers, không load. T11 có sơ đồ luồng mở/thu gọn trong phần lý thuyết, code trùng gói lab. Chạy `make -C labs/t11 check client` để test policy và compile client không cần kernel headers. Với module, xem [hướng dẫn guest](labs/t11/README.md); CI có bước build-only với distro headers. Load/run/unload chỉ trong VM snapshot riêng, không chạy trên CI hay host.

Markdown là chương lý thuyết chính. Đọc [nghiên cứu giáo trình](CURRICULUM_RESEARCH.md) để hiểu cách phân bổ theo sách và tài liệu kỹ thuật. T01–T06 đã được mở rộng theo chuẩn T11 mà người học duyệt: hơn 40.000 từ phân cách bằng khoảng trắng, tổng 162 mục H2, 28 sơ đồ luồng nội tuyến, sáu chương trình C mới chạy được và sáu lab tương ứng. Nội dung đi từ mô hình trực quan tới cơ chế nội bộ và contract, code hoàn chỉnh, giải thích từng bước, ca biên, debug và kế hoạch sáu buổi. ID, checklist và mọi câu hỏi/thẻ/lab cũ được giữ nguyên; nội dung mới bổ sung ID mới. Vì chương dài hơn, vị trí cuộn theo pixel cũ có thể không trùng đoạn cũ. Web ghép thêm module.json, video, sơ đồ, bài tập và công cụ ôn luyện. Xem [lộ trình](ROADMAP.md) và [ma trận thực hành](PRACTICE_MAP.md). [Linux Embedded Level 2 – Tech HD](https://www.youtube.com/playlist?list=PLj8OZpgBcVFubDGtEh46kL4BiGh6kXcN8) là nguồn video tùy chọn. Bài viết, mã và quiz là học liệu chính.

## Phát triển và kiểm thử

Dùng Node.js 24, npm và Git. Không cần file .env. Máy chạy lab và CI cần Linux với GCC, GNU Make, binutils, zip và unzip. Dùng Linux x86-64 có GDB, Valgrind và strace để chạy đầy đủ T05–T06.

```bash
git clone https://github.com/Sonbene/Linux_learning.git
cd Linux_learning
npm ci
npm run dev
```

Mở địa chỉ Vite in ra. Để kiểm tra trước khi phát hành, chạy từ thư mục dự án.

```bash
npm run check
npm run lint
npm test
TRACE_LABS=1 sh scripts/labs.sh
npm run build
npx playwright install --with-deps chromium
npm run e2e
```

`npm run check` chạy TypeScript strict và kiểm tra học liệu. Playwright tự phục vụ bản build ở cổng 4173. Có thể đặt CHROMIUM_PATH tới binary Chromium sẵn có hoặc E2E_URL tới bản production dùng riêng cho test. Các test dùng browser context tách biệt. CI nằm tại [.github/workflows/ci.yml](.github/workflows/ci.yml).

Script kiểm tra ZIP trùng cây labs, dịch C trong thư mục tạm và chạy cả các ca lỗi chủ động. T05 có hai bản biên dịch dùng cờ BUG_LAB hoặc LEAK_LAB để tái hiện lỗi trên dữ liệu tổng hợp. Test phụ trong tests/ kiểm tra cấp phát thất bại, cân bằng cấp phát và đường đọc bị ngắt. T06 dùng pipe thường và hàm đọc giả có chuỗi kết quả tái lập.

Nếu máy không hỗ trợ ptrace, dùng Linux VM phù hợp để lấy backtrace và trace. Khi không đặt TRACE_LABS=1, script bỏ qua strace. Thiếu GDB hoặc Valgrind sẽ có dòng SKIP tương ứng. Nếu LeakSanitizer không chạy được trong container, có thể dùng `ASAN_OPTIONS=detect_leaks=0 sh scripts/labs.sh` để chạy phần còn lại. Cấu hình đó vẫn kiểm tra ASan và UBSan, chưa kiểm tra leak bằng LeakSanitizer. Không dùng kết quả stub thay bằng chứng trên board.

## Triển khai và PWA

Dùng `npm run build`, sau đó `npm run preview` để xem thử. Đưa toàn bộ **nội dung** thư mục dist lên host tĩnh HTTPS. Có thể kết nối repo với Cloudflare Pages, chọn nhánh main, lệnh build `npm run build` và thư mục xuất `dist`. Dùng Node 24. Ứng dụng dùng hash routes và asset tương đối, hỗ trợ cả đường dẫn con. Không cần chuyển hướng API hay khóa dịch vụ. Phát hành repo và triển khai website là hai thao tác độc lập.

Sau khi tải lần đầu và service worker đã cài đặt, có thể mở lại bài học, gói lab và công cụ học offline. Kiểm tra trong Cài đặt và thử tải lại sau khi chuyển trình duyệt sang offline. Android có thể dùng chức năng thêm vào màn hình chính nếu trình duyệt hỗ trợ. Cần mạng cho YouTube và tài liệu bên ngoài. Đóng các tab cũ rồi mở lại để nhận cache mới.

## Sao lưu

Trong **Cài đặt**, dùng **Xuất JSON** trước khi đổi máy, đổi domain, đổi profile hoặc xóa dữ liệu trình duyệt. Ở nơi mới chọn **Nhập JSON**, xem số lượng bản ghi rồi xác nhận. Thao tác này thay toàn bộ dữ liệu hiện có tại nơi nhập. Lưu bản sao cũ trước khi thay. Sổ tay còn hỗ trợ nhập và xuất từng ghi chú Markdown. Backup chứa dữ liệu dạng rõ, gồm lịch sử terminal và ghi chú. Không commit chúng. Bản này lưu cục bộ theo origin, chưa đồng bộ giữa thiết bị.

## Thêm bài

Thêm `lesson.md` và `module.json` dưới `src/content/lessons/<id>/`, theo [hướng dẫn nội dung](CONTENT_GUIDE.md), [mẫu](LESSON_TEMPLATE.md) và [prompt](prompts/generate-next-lesson.md). Xem [kiến trúc](ARCHITECTURE.md) và [quy trình đóng góp](CONTRIBUTING.md).

### Vietnamese / English (VI / EN)

Use the selector in the header or Settings. Vietnamese remains the canonical
course edition. The English interface, curriculum titles and lesson summaries
are bundled and work offline. English lesson paragraphs, diagrams, lab
instructions, questions and built-in flashcards can be translated progressively
by a compatible browser's on-device Translator API after clicking **Enable
lesson translation**. This is machine translation, not a reviewed English
edition; validate terminology and technical claims against the original.
Unsupported browsers keep the original Vietnamese content visible and display
a fallback notice (browser page translation is another option). Code fences,
inline code, math expressions and link targets are not sent through the
translator. Existing learning data and IDs are unchanged. The language choice
is browser-local, separate from the progress backup; translated public passages
are cached best-effort in IndexedDB, keyed by the original text. No application
translation server or paid API is used. Personal notes, journals, custom cards,
terminal history and learning records are not sent to the translation model.

### Dự án thực chiến P1–P5

Mở **Dự án thực chiến** ở thanh điều hướng để áp dụng 48 bài vào 5 bài toán tích hợp, với 32 milestone, bằng chứng tự ghi, code kiểm thử và xuất portfolio Markdown. Dữ liệu được backup cùng tiến độ. Đọc [PROJECT_GUIDE.md](PROJECT_GUIDE.md) và [labs/projects/README.md](labs/projects/README.md).

## Reading and interactive mechanism workshop

See [UX_RESEARCH.md](UX_RESEARCH.md) for the educational decisions, limitations and sources. The reader supports full or chunked reading, section-level self-checks, Vietnamese accent-insensitive search, quick flashcard reviews, code wrapping/line numbers and step-by-step flow diagrams. The workshop includes seven local deterministic experiments; compare your predictions with their modeled results, then use the real labs.

### English reader editions

Select EN in the header. T01–T48 include bundled English companion articles (1247 aligned sections), original code/output blocks and formula expressions, plus English lesson objectives, mechanism diagrams, interviews, prerequisite/knowledge lists and self-checks. They work offline without the browser Translator API. English is an adapted edition, not a literal translation of every paragraph; the original Vietnamese chapters remain intact. Lab, quiz, flashcard, glossary and other material without an authored translation still use the existing optional browser translation/fallback. Study marks, bookmarks and checklist progress are shared between languages.
