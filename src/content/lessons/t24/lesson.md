## 1. Từ một driver chạy được đến một phần của kernel

Ở T23, chúng ta đã build elm_platform.ko bên ngoài kernel source rồi insmod trên guest. Trong công việc embedded, nhiều driver cần được tích hợp chính thức vào source tree để board config quyết định có hay không, built-in hay module. Ví dụ driver storage cần có trước khi root filesystem mount; driver USB tùy chọn có thể load sau. Nếu chỉ copy .c vào thư mục kernel rồi make, compiler không tự tìm mọi file và biến chúng thành driver. Bạn phải khai báo điều kiện cấu hình, cách tạo object và sắp xếp bộ artifact khi deploy.

Mục tiêu T24 là hiểu Kconfig (tập hợp lựa chọn và dependency), Kbuild (đồ thị build thực tế) và lifecycle runtime liên quan. Bạn sẽ đọc .config, biết tại sao yêu cầu y lại thành m/n, dùng hai output tree độc lập, truy dấu symbol đến binary, kiểm modules.order và modules.builtin, rồi lập phép thử boot so built-in với module. Điều kiện tiên quyết: T03 Makefile, T08 cross-compile, T09 kernel build và T23 platform driver. Dùng Linux v6.12, guest đã được kiểm chứng; lab host dùng model và artifact synthetic, không thay kernel host.

## 2. Phân biệt Kconfig, Kbuild và Makefile cấp cao

Kconfig là ngôn ngữ mô tả lựa chọn: kiểu bool/tristate/string/int/hex, prompt, dependencies, default, select/imply, menu và help. Frontend như menuconfig đọc cấu trúc đó, kết hợp lựa chọn user với constraint để tạo .config. Kbuild là hệ thống build của kernel dựa GNU Make, conventions riêng để chọn object, composite object, thư mục con, flags và output. Top-level Makefile điều phối toolchain, architecture, generated headers, config sync và targets. Kconfig không biên dịch C, Kbuild không tự biết constraint hardware nếu chưa được khai báo.

```flow
Kconfig + defconfig | Policy và dependency hợp lệ
.config | Effective symbol values
syncconfig | auto.conf cho Make, generated autoconf.h cho C
Kbuild rules | obj-y / obj-m, recursive directories, composite objects
Compiler + linker + modpost | vmlinux, boot image, .ko, symbol metadata
Packaging + boot | Đúng kernel, modules, DTB, rootfs tương ứng
```

### Mental model

Kconfig trả lời "có muốn và có được phép build chức năng này không?". Kbuild trả lời "nếu được chọn, cần compile/link file nào vào đâu?". Runtime trả lời "hệ thống đã khởi động, driver đăng ký và device bind chưa?". Một symbol y đúng vẫn có thể không probe do DTB thiếu node. Một module compile được vẫn chưa nằm trong rootfs. Mỗi bước có đầu ra riêng cần kiểm.

## 3. Tristate: n, m, y không chỉ là boolean

Bool chỉ có n/y. Tristate có thêm m khi module support được bật và constraint cho phép. n = không build qua rule đó; m = xây loadable module; y = tích hợp vào kernel image (khi đường build tương ứng là built-in). Nếu một thư mục cha được chọn m, cách link object con còn phụ thuộc Kbuild recursion; không diễn giải cục bộ bỏ qua parent. CONFIG_MODULES=n loại khả năng m. User request trong menu không quyết định tuyệt đối, vì dependency và visibility giới hạn value.

```formula
Thang tristate :: n = 0; m = 1; y = 2 :: Model thứ tự, không phải mã C trong autoconf.h
Logical AND :: A && B = min(A; B) :: Trong biểu thức tristate Kconfig
Logical OR :: A || B = max(A; B) :: Với 0 ≤ value ≤ 2
Negation :: !A = 2 − A :: !m vẫn là m
```

| Request | Dependency | Kết quả minh họa |
|---|---|---|
| y | y | y |
| y | m | m |
| m | y | m |
| m | n | n |
| n | y | n |

Bảng là mô hình symbol visible tristate, MODULES=y, không reverse dependency hay default phức tạp. Đừng tính Kconfig toàn bộ chỉ bằng min(request, dep), vì choices, defaults, select, prompt visibility và conversion bool có thêm quy tắc. Cần đọc effective .config. Bài model làm rõ giới hạn đó.

## 4. depends on: upper bound và visibility

Ví dụ driver platform chỉ có ý nghĩa khi OF được hỗ trợ; symbol ELM_PLATFORM_LAB là tristate depends on OF. OF là bool ở kernel target. Nếu OF=n, option có thể biến mất khỏi menu và không set y/m theo cách thông thường, dù bạn sửa file .config bằng text. olddefconfig giải constraint khi đọc config. Nếu driver cần một library tristate LIB=m, một built-in consumer không thể gọi symbols chỉ có từ loadable module theo cách trực tiếp; dependency phù hợp tránh cấu hình y với supplier m. Đây là lý do dependency không chỉ giao diện.

```kconfig
config FOO
    tristate "Foo driver"
    depends on OF && BAR
    default n
    help
      Support the imaginary Foo controller.
```

Nếu BAR=m, OF=y, MODULES=y, request FOO=y bị giới hạn m trong model thông thường. Nếu BAR=n, FOO không thể enable qua prompt. Đừng sửa thành phép OR chỉ để option xuất hiện: thay toán tử thay đổi contract và có thể gây unresolved symbol. Với optional features, chọn dependency pattern và reachability đúng thay vì ép module. Parent menu có depends on cũng ảnh hưởng visibility. Đọc toàn cây menu chứ không chỉ đoạn symbol.

## 5. select và imply: lower bound và cái bẫy dependency

select đẩy giá trị của symbol khác lên từ phía reverse dependency; target không cần tự thỏa direct dependencies một cách bình thường. Vì vậy Kconfig documentation cảnh báo chỉ nên select symbol không có dependencies phức tạp (thường hidden helper) khi đã biết điều kiện. Nếu A select B nhưng B depends on C và C=n, có thể tạo cấu hình mâu thuẫn và warning. Đừng thêm select để vượt menuconfig: nó có thể làm build lỗi hoặc feature không làm việc.

imply là reverse dependency yếu hơn, gợi ý target enable nhưng dependency trực tiếp và lựa chọn user vẫn ảnh hưởng. default là gợi ý khi user chưa chọn, không phải cưỡng chế, và defaults có ordering. Một symbol không prompt có thể được điều khiển bởi default/reverse dependency; không nên dùng scripts/config rồi kỳ vọng mọi hidden symbol nhận value.

```formula
Boundary view :: lower ≤ value ≤ upper :: depends on tạo giới hạn trên; select có thể buộc dưới và gây mâu thuẫn
Invalid request :: lower = y; upper = n :: Phải sửa dependency graph, không bỏ warning
```

Đọc config patch như review graph: symbol nào phụ thuộc symbol nào, supplier built-in/module, chức năng optional/mandatory, kiến trúc được hỗ trợ. Nếu user tắt provider, consumer cần degrade hay biến mất? Test cả config min/max. Không giữ config auto-generated khổng lồ nếu chỉ cần defconfig delta.

## 6. Từ .config đến preprocessor C

Kbuild dùng generated include/config/auto.conf để có biến CONFIG_* trong Make; C lấy generated headers như include/generated/autoconf.h thông qua hệ thống build. Ví dụ FOO=y tạo CONFIG_FOO theo convention, FOO=m dùng CONFIG_FOO_MODULE. #ifdef CONFIG_FOO không luôn đúng cho module case. Linux cung cấp IS_ENABLED(CONFIG_FOO) để test y hoặc m, và IS_REACHABLE(CONFIG_FOO) để xử lý khả năng consumer gọi implementation từ context hiện tại (ví dụ built-in code không gọi trực tiếp symbol chỉ có ở module). Đọc include/linux/kconfig.h ở target để hiểu macros.

```c
/* Illustrative only: distinguish existence from link reachability. */
if (IS_ENABLED(CONFIG_ELM_PLATFORM_LAB)) {
    /* Feature selected in config, perhaps as module. */
}
if (IS_REACHABLE(CONFIG_ELM_PLATFORM_LAB)) {
    /* Reachability from current build context. */
}
```

Không dùng hai condition này để test device thực sự present hoặc driver đang bound: chúng compile-time, không phải check runtime. Không include file .config trực tiếp vào C. Generated header đi cùng build tree, không copy header output từ một config khác. Nếu object dùng macro cũ, clean output mới rồi chạy build. Trong out-of-tree driver phải dùng kernel build system để lấy flags/headers chính xác.

## 7. Kbuild: obj-y và obj-m

Thông thường, ở thư mục driver có Makefile với obj-$(CONFIG_FOO) += foo.o. Khi CONFIG_FOO=y, mở rộng thành obj-y; khi m, obj-m; khi n/không đặt, không được đưa vào danh sách build tương ứng. Kbuild compile foo.c thành foo.o; built-in objects được gom thành built-in.a ở thư mục, đi vào linkage vmlinux qua rule kernel; module qua modpost và bước link .ko. Không dùng GNU Make đơn giản để link kernel bằng tay.

```makefile
obj-$(CONFIG_ELM_PLATFORM_LAB) += elm_platform.o
```

Một driver nhiều translation units có composite object:

```makefile
obj-$(CONFIG_FOO) += foo.o
foo-y := main.o bus.o
foo-$(CONFIG_FOO_DEBUG) += trace.o
```

Ở ví dụ composite, main.c và bus.c là hai nguồn tạo foo.o (không đặt source foo.c cùng composite name). Cách optional component phụ thuộc mode và rules, cần đọc makefiles docs. Nếu thêm driver trong thư mục mới, parent Kbuild cũng phải descend, Kconfig cha cần source file con. Một rule đúng ở thư mục không đi tới vẫn không compile. Dùng make V=1 khi cần xem actual commands, không mặc định config y là dấu hiệu linker đã đưa symbol vào image.

## 8. Các artifact và ý nghĩa của chúng

vmlinux là kernel ELF có symbol/link layout phục vụ debug; boot image theo arch (zImage, Image, bzImage hoặc format board) là file để bootloader/QEMU sử dụng theo quy định riêng. DTB là data artifact; rootfs cung cấp userspace. Module .ko là ELF relocatable, chứa metadata, symbols, relocation; kernel loader xử lý khi load. modules.order ghi danh sách module theo thứ tự build; modules.builtin ghi những module-style drivers đã built-in, giúp module tooling nhận biết. Module.symvers cung cấp các exported symbols và CRC khi CONFIG_MODVERSIONS. System.map là bản đồ symbol; symbol presence không đủ chứng minh code chạy.

| Artifact | Cách quan sát | Không chứng minh |
|---|---|---|
| .config | grep symbol | đã link hoặc boot |
| .o | file, readelf | đã vào final image |
| modules.builtin | grep driver | đã probe |
| .ko / modules.order | modinfo / đọc danh sách | module load/bind thành công |
| image / DTB | hash, format | firmware thực sự chọn |
| guest log / sysfs | uname, marker, driver link | mọi hardware behavior đúng |

Dùng artifact checker trong lab để bắt mismatch và stale file. Không grep text PASS trong script rồi tuyên bố kernel chạy. Build proof và runtime proof khác.

## 9. Built-in initcall và module_init: cùng source, khác timing

module_platform_driver khai báo wrapper init/exit. Nếu built-in, module_init trở thành initcall theo machinery kernel, thực thi trong quá trình boot phù hợp thứ tự initcalls; module exit không có ý nghĩa unload driver module-style khỏi image. Built-in driver vẫn có thể unbind device nếu framework cho phép, nhưng không thể rmmod để lấy code built-in khỏi vmlinux. Nếu build m, init chạy khi module loader load module, exit khi unload nếu supported. Device có thể đã được đăng ký hoặc xuất hiện sau; driver core xử lý matching. Probe được gọi theo từng device, không phải duy nhất ở module_init.

```flow
Built-in y | Boot loader → kernel initcalls → platform driver registration → match
Module m | Boot kernel → userspace/early initramfs loads module → registration → match
Same probe | Validate instance, acquire resources, publish per-device interface
Unbind | Device lifetime riêng, không nhất thiết unload code
```

Timing ảnh hưởng dependency. Built-in consumer cần resource provider trước hoặc chấp nhận deferred probe nếu appropriate. Không hardcode sleep đợi module; supplier có thể không được đóng gói. Nếu driver cần để mount root filesystem, nó phải built-in hoặc module sẵn trong initramfs và được load sớm. T24 lab không liên quan rootfs hardware, để boot failure không ảnh hưởng host.

## 10. Module dependencies, firmware và rootfs

Một module có thể reference exported symbol từ module khác; modpost kiểm symbols và sinh metadata, depmod xây database modules.dep và alias databases từ modules đã cài. modprobe giải dependency/alias theo cấu hình, insmod chỉ load file chỉ định và không tự load dependency. Module built-in không có .ko riêng để copy, nhưng modules.builtin giúp tooling nhận biết. Nếu .ko được cài vào lib/modules/<wrong-release> thì modprobe trên guest có thể không tìm thấy, mặc dù file tồn tại trên USB host.

Firmware blob do request_firmware hoặc subsystem đọc không phải kernel module. Nếu built-in driver probe sớm, firmware có thể chưa có trên rootfs thật, do đó cần initramfs hoặc cơ chế firmware built-in phù hợp license/config. Không mặc định mọi request firmware sẽ tự tải Internet. Khi kernel cần storage driver để mount rootfs, module nằm trong rootfs mà chưa thể mount tạo vòng phụ thuộc. Build-time y giải một phần nhưng vẫn cần provider/firmware. T25 sẽ quản lý release đồng bộ.

## 11. Kconfig fragment thực tế cho T23

Chúng ta tái sử dụng chính driver T23, không tạo bản fork với behavior khác. File fragment dưới đây định nghĩa symbol dành cho guest. depends on OF vì lab lấy properties từ DT; driver có thể được chọn y hoặc m (MODULES=y). Không select OF tự động để ép architecture. Help nói rõ không phải hardware driver.

```kconfig
config ELM_PLATFORM_LAB
	tristate "ELM no-hardware platform driver"
	depends on OF
	help
	  Build the teaching driver with independent RAM-only instances.
	  This option is for an isolated guest, not a hardware driver.
```

```makefile
obj-$(CONFIG_ELM_PLATFORM_LAB) += elm_platform.o
```

Nếu chọn n, driver không được build qua rule. Nếu y, object vào built-in path của drivers/misc. Nếu m, tạo elm_platform.ko trong output drivers/misc sau full modules build. Fragment Kbuild được append vào Makefile thực tế của thư mục; không overwrite drivers/misc/Makefile bằng file này. Kernel source tree có nhiều driver khác cần giữ. Mục đích chọn drivers/misc ở lab vì bài học độc lập; driver production thuộc subsystem thích hợp, nên chọn vị trí theo maintainer.

### Một patch in-tree tốt

Tách thay đổi source, Kconfig/Makefile theo logic cần review; nếu driver DT mới thật cần binding document và tests, chuẩn upstream không chỉ code C. Commit message giải quyết vấn đề gì, why và constraints. Không commit generated .o, .ko, .config cá nhân hoặc toolchain path.

## 12. Host lab: model logic tristate và state boundary

Model C biểu diễn ba giá trị bằng enum, min/max cho and/or. effective() dùng dependency upper bound trong subset giới hạn: symbol visible, MODULES=y, không defaults/reverse dependency. Test tất cả combination request và dependency. Dự đoán output nếu request=2 dep=1. Sau đó chạy code, kiểm assert. Tập này không cài đặt Kconfig parser, không dùng để quyết định real config. Kconfig engine nhiều rules hơn.

```c
#include <assert.h>
#include <stdio.h>
enum tri { N, M, Y };
static enum tri min(enum tri a, enum tri b) { return a < b ? a : b; }
static enum tri max(enum tri a, enum tri b) { return a > b ? a : b; }
/* Simplified visible tristate, MODULES=y, no reverse deps/defaults. */
static enum tri effective(enum tri request, enum tri dep)
{
    return min(request, dep);
}
int main(void)
{
    assert(effective(Y, M) == M);
    assert(effective(Y, N) == N);
    assert(effective(M, Y) == M);
    assert(effective(Y, min(Y, M)) == M);
    assert(effective(Y, max(N, Y)) == Y);
    assert(max(N, Y) == Y); /* illustrative reverse-dep lower bound */
    for (enum tri d = N; d <= Y; ++d)
        for (enum tri r = N; r <= Y; ++r)
            printf("request=%d dep=%d effective=%d\n", r, d, effective(r,d));
    puts("PASS: tristate dependency model (not Kconfig parser)");
}
```

```bash
make check
make clean
```

Expected bảng 9 rows (request, dep, effective) và PASS model; Python checker tiếp theo cũng chạy qua make check. Hãy thay min bằng max trên bản sao, dự đoán test fail đầu tiên. Thêm kiểm not bằng 2 - a (n/y đảo, m giữ). Nếu C enum không nằm trong valid values từ input, cần validate; model chỉ dùng literals và loop. Kỹ sư có thể dùng small model để làm rõ logic nhưng phải giữ abstraction boundary. Khi .config thực tế trái dự đoán, đọc Kconfig symbol definitions và reverse dependencies thay vì chỉnh model để echo expected.

## 13. Audit build artifacts: tại sao .config chưa đủ?

audit.py lấy output tree và expected y/m/n. Nó buộc symbol đúng trong .config, kiểm entry drivers/misc/elm_platform.ko trong modules.builtin hoặc modules.order, và tồn tại .ko đúng mode. Nếu y mà .ko stale vẫn còn từ build cũ, checker fail. Nếu n nhưng object cũ tồn tại .ko, fail. modules.order có thể dùng .o ở một số version; code hỗ trợ cả hai dạng. Checker hướng tới output tree mới, không coi tồn tại object cũ là bằng chứng build success.

```python
"""Read-only check of one teaching Kbuild artifact set; not boot proof."""
import argparse
from pathlib import Path
import tempfile

SYMBOL = "CONFIG_ELM_PLATFORM_LAB"
MODULE = "drivers/misc/elm_platform.ko"

def audit(root, expected):
    lines = (root / ".config").read_text().splitlines()
    values = [line.split("=", 1)[1] for line in lines if line.startswith(SYMBOL + "=")]
    if "# " + SYMBOL + " is not set" in lines:
        values.append("n")
    if values != [expected]:
        raise ValueError("config mismatch")
    builtin = MODULE in (root / "modules.builtin").read_text().splitlines()
    order = (root / "modules.order").read_text().splitlines()
    # Linux builds may list .o or .ko depending on kbuild version.
    modular = any(x in order for x in (MODULE, MODULE[:-3] + ".o"))
    exists = (root / MODULE).is_file()
    if expected == "y" and not (builtin and not modular and not exists):
        raise ValueError("built-in artifact mismatch; use clean output")
    if expected == "m" and not (modular and exists and not builtin):
        raise ValueError("module artifact mismatch")
    if expected == "n" and (modular or builtin or exists):
        raise ValueError("unexpected or stale artifact")
    return expected

def test():
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        (root / MODULE).parent.mkdir(parents=True)
        for val in ("y", "m", "n"):
            (root / ".config").write_text(
                SYMBOL + "=" + val + "\n" if val != "n" else "# " + SYMBOL + " is not set\n")
            (root / "modules.order").write_text(MODULE + "\n" if val == "m" else "")
            (root / "modules.builtin").write_text(MODULE + "\n" if val == "y" else "")
            (root / MODULE).unlink(missing_ok=True)
            if val == "m":
                (root / MODULE).write_bytes(b"synthetic module, not ELF")
            assert audit(root, val) == val
            try:
                audit(root, "m" if val != "m" else "y")
            except ValueError:
                pass
            else:
                raise AssertionError("bad config accepted")
        (root / MODULE).write_bytes(b"stale")
        try:
            audit(root, "n")
        except ValueError:
            pass
        else:
            raise AssertionError("stale artifact accepted")
    print("PASS: synthetic y/m/n artifact evidence and stale detection")

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--test", action="store_true")
    p.add_argument("root", nargs="?", type=Path)
    p.add_argument("expected", nargs="?", choices=["y", "m", "n"])
    args = p.parse_args()
    if args.test:
        test()
    elif args.root is not None and args.expected is not None:
        try:
            print("PASS: evidence consistent with", audit(args.root, args.expected))
        except (OSError, ValueError) as exc:
            p.exit(1, "FAIL: " + str(exc) + "\n")
    else:
        p.error("use --test or ROOT y|m|n")
```

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 audit.py --test
clean:
	rm -f model
```

Expected --test chạy fixture synthetic, không tạo module ELF thực. Nó kiểm positive y/m/n, mismatched expected, stale .ko. Khi audit output thật, chỉ chạy sau full build tương ứng, cần modules.builtin/modules.order được tạo. Nếu missing file, script trả lỗi chứ không đoán. Không dùng nó cho hệ thống build custom không có artifacts này. Nếu kernel thay đổi layout, cập nhật checker sau khi kiểm documentation và actual output, không bỏ validation cho qua.

## 14. Chuẩn bị kernel clone riêng và patch an toàn

Cần source Linux v6.12 đã checkout và toolchain đúng guest. Dùng worktree/clone riêng không ảnh hưởng thay đổi khác. Kiểm git status trước, ghi git rev-parse HEAD. LABS là absolute path tới thư mục labs sau giải nén. Copy T23 driver và append hai fragment một lần; kiểm diff. Đừng lặp append khi chạy lại; lệnh grep guard dưới đây chỉ hỗ trợ phát hiện symbol đã tồn tại, nếu có thì dừng và review thay vì overwrite.

```bash
# K và LABS do bạn đặt, là đường dẫn tuyệt đối.
cd "$K"
git status --short
git rev-parse HEAD
test ! -e drivers/misc/elm_platform.c
! grep -q '^config ELM_PLATFORM_LAB$' drivers/misc/Kconfig
cp "$LABS/t23/elm_platform.c" drivers/misc/
printf '\n' >> drivers/misc/Kconfig
cat "$LABS/t24/Kconfig" >> drivers/misc/Kconfig
printf '\n' >> drivers/misc/Makefile
cat "$LABS/t24/Kbuild" >> drivers/misc/Makefile
git add drivers/misc/elm_platform.c drivers/misc/Kconfig drivers/misc/Makefile
git diff --cached --check
git diff --cached
```

Chạy từng lệnh, nếu test guard fail dừng. Với script tự động dùng set -eu và explicit if/exit; khi copy từng command vào shell tương tác, lỗi không tự dừng toàn bộ. Review patch bằng scripts/checkpatch.pl trên diff mới nếu có; checkpatch warning cần đọc chứ không sửa code máy móc. Fixture dùng API 6.12, kiểm include/linux/platform_device.h trước nếu target khác.

## 15. Reproducible output: O= và architecture

Hai config chỉ khác một driver flag, vì vậy dùng hai thư mục output sạch, cùng source revision, toolchain, defconfig, LOCALVERSION policy, cùng target architecture. Không reuse một output directory để so y/m vì stale .ko và generated headers có thể khiến bằng chứng mơ hồ. O= giữ source tree sạch khỏi build products và cho phép build nhiều config. Luôn truyền O= consistent ở mỗi lệnh kernel make, dùng path tuyệt đối. Không đặt O= trong source nếu không có quy tắc quản lý.

```bash
# Ví dụ ARM32; thay bằng target machine thực sự.
export ARCH=arm
export CROSS_COMPILE=arm-linux-gnueabihf-
OUT_M=$(mktemp -d)
OUT_Y=$(mktemp -d)
# DEFCONFIG là target đã dùng để boot guest ở T09.
make -C "$K" O="$OUT_M" "$DEFCONFIG"
make -C "$K" O="$OUT_Y" "$DEFCONFIG"
"$K/scripts/config" --file "$OUT_M/.config" -e OF -e MODULES -m ELM_PLATFORM_LAB
"$K/scripts/config" --file "$OUT_Y/.config" -e OF -e MODULES -e ELM_PLATFORM_LAB
make -C "$K" O="$OUT_M" olddefconfig
make -C "$K" O="$OUT_Y" olddefconfig
grep -E '^CONFIG_(OF|MODULES|ELM_PLATFORM_LAB)=' "$OUT_M/.config" "$OUT_Y/.config"
```

Nếu actual symbol không m/y theo ý muốn, dừng. OF có thể hidden và architecture quyết định; scripts/config sửa request, olddefconfig mới quyết effective. Không ép config generated. So diff bằng scripts/diffconfig OUT_M/.config OUT_Y/.config. Nếu khác nhiều symbol ngoài dự kiến, tìm dependency hoặc toolchain config trước khi build.

## 16. Build hai mode, đọc log và artifact

```flow
Independent output M | Effective config m, generated headers riêng
Independent output Y | Effective config y, generated headers riêng
Build targets | Image, modules và DTB theo đúng arch
Audit | So modules.order, modules.builtin và .ko
Guest smoke | Cùng node, hai boot, so trạng thái bind
```

Build full image, modules, dtbs cho đúng architecture. Trên ARM32 thường zImage; ARM64 thường Image, x86 bzImage, và boot chain có thể yêu cầu artifact khác. Không giả định mọi target đều có dtbs. Chọn guest đã chạy đúng trước, đọc Makefile/architecture docs. Dùng jobs phù hợp RAM và CPU; build kernel tốn nhiều thời gian và dung lượng. Không dùng install, modules_install vào host.

```bash
# Ví dụ trên ARM32, guest đúng defconfig.
make -C "$K" O="$OUT_M" -j2 zImage modules dtbs
make -C "$K" O="$OUT_Y" -j2 zImage modules dtbs
python3 "$LABS/t24/audit.py" "$OUT_M" m
python3 "$LABS/t24/audit.py" "$OUT_Y" y
make -s -C "$K" O="$OUT_M" kernelrelease
make -s -C "$K" O="$OUT_Y" kernelrelease
file "$OUT_M/drivers/misc/elm_platform.ko"
modinfo "$OUT_M/drivers/misc/elm_platform.ko"
grep -F elm_platform "$OUT_M/modules.order" "$OUT_Y/modules.builtin"
```

Expected m: .ko và modules.order; y: modules.builtin và không .ko. Nếu full build fail, dừng ngay; output partial không phù hợp audit. Nếu modules.order không đúng, kiểm parent Kbuild và effective config. Nếu make link fail unresolved external, kiểm export, reachability và dependencies. Không sửa bằng cách comment code call. Ghi actual kernelrelease của hai build; nếu giống, vẫn giữ release set tách riêng. T25 sẽ dùng độc lập identity.

## 17. Guest smoke: built-in không cần insmod

Dùng hai kernel artifact đúng machine, cùng guest rootfs baseline (copy disposable cho từng run), cùng merged DTB chứa nodes T23 phù hợp source. Thay kernel image trong command QEMU đã xác minh ở T09, thay DTB nếu cần cùng build version; không chuyển command ARM sang arch khác. Với y, sau boot nên thấy platform driver registered và bound ids nếu OF population đúng. Với m, trước load không có driver này trừ khi autoload từ rootfs/initramfs; kiểm kmod và modules staged. Nếu không có init system/udev autoload, insmod manual trong guest dùng file .ko của build m.

| Điều kiện | y | m |
|---|---|---|
| Driver code | trong image | .ko riêng |
| lsmod | không hiện như module tải | sau load có entry |
| registration | initcall | module load |
| lab_id 7/42 | nếu probe thành công | sau load/bind |
| rmmod | không unload built-in | nếu hỗ trợ và không busy |

```bash
# Chạy bên trong từng guest, không host:
uname -r
lsmod
dmesg | grep -E 'elm-platform|probe id='
ls -l /sys/bus/platform/drivers/elm-platform
```

Nếu command lsmod không có trên minimal rootfs, đọc /proc/modules khi được hỗ trợ. Kiểm sysfs link, log và marker DT. Với m, kiểm before/after load. Với y, không dùng insmod để chứng minh module built-in. Quan sát cả ca missing property để chứng minh probe chạy đúng contract không phụ thuộc mode.

## 18. Debug: menuconfig không hiện hoặc y bị ép xuống m

Một engineer muốn y nhưng menu chỉ có m. Đầu tiên tìm symbol bằng search trong menuconfig (thường /), xem definition, dependencies, selected by và visibility. Kiểm CONFIG_MODULES, architecture constraints, supplier tristate. Mở Kconfig nguồn và xem parent menu. Nếu symbol hidden, tìm config điều khiển thay vì thêm prompt bừa. Nếu olddefconfig làm n, output đã giải constraint khác request. Dùng scripts/diffconfig trước/sau để tìm nguyên nhân.

```bash
git grep -n 'config ELM_PLATFORM_LAB' -- '*Kconfig*'
grep -E '^CONFIG_OF=|^CONFIG_MODULES=|ELM_PLATFORM_LAB' "$OUT_M/.config"
# Chỉ khi cần chi tiết command:
make -C "$K" O="$OUT_M" V=1 modules
```

Nếu y phải gọi provider m, không sửa bằng select provider y trừ khi graph được thiết kế hợp lý và mọi constraint compiler/hardware được đáp ứng. Chọn mode phù hợp, hoặc thiết kế optional interface stubs theo contract. Kiểm compiler options tương ứng config; output V=1 rất dài, lưu log và tìm target object. Không sửa auto.conf trực tiếp: lần sync tới sẽ overwrite, khiến reproducibility mất.

## 19. Debug: undefined symbol, Invalid module format, module not found

Ba lỗi ở ba tầng khác. Undefined reference trong built-in link có thể do implementation chưa build, reachability sai, missing export phù hợp. Unknown symbol khi load module có thể do dependency module chưa load, symbol version mismatch hoặc symbol không exported. Invalid module format có thể architecture/vermagic/modversions/signing hoặc lỗi khác; dmesg giúp phân biệt. Module not found từ modprobe thường là search path/database/release mismatch, không nhất thiết driver code sai.

| Dấu hiệu | Evidence ưu tiên |
|---|---|
| compiler không compile foo.c | Kbuild rule, parent recursion, .config |
| modpost undefined | dependency, export, Module.symvers |
| modprobe not found | uname -r, module tree, depmod |
| insmod invalid format | file, modinfo, dmesg, release/config |
| load success, probe fail | DT, sysfs, errno T23 |

Không dùng force-vermagic, force-modversion hoặc force load làm fix; đó là bypass bảo vệ ABI và có thể gây crash. Full modules install vào staging và depmod đúng release là giải pháp packaging, không copy random .ko. Nếu chưa có actual guest test, ghi build-only. Kernel symbols private có thể đổi ngay cả cùng version string; rebuild module đúng exact kernel artifacts.

## 20. Footprint và trade-off engineering

Built-in giúp giảm phụ thuộc loaders khi boot sớm, có thể làm image lớn lên; module giúp chức năng tùy chọn load theo nhu cầu nhưng cần storage, dependency, loader, signing và rootfs strategy. Không mặc định module luôn tiết kiệm RAM: unloaded module không chiếm runtime memory phần code, khi load có overhead metadata và allocations; built-in init sections có thể được giải phóng sau init. So sánh thực sự cần cùng config/toolchain, từ image artifact, resident memory và boot traces. Boot time phụ thuộc driver init, asynchronous services và I/O, không chỉ flag y/m.

```formula
Image delta :: ΔS = S_y − S_m :: Dùng cùng format/compression và source/toolchain
Budget :: S_kernel + S_dtb + S_initramfs + overhead ≤ capacity :: Theo partition layout, alignment và format thật
```

Nếu một board thiếu storage có thể ưu tiên built-in tối giản, hoặc module set nhỏ; không thể quyết định từ một file size duy nhất. Khi đo, kiểm debug symbols, compression, stripping và source diff. Đừng cộng kích thước vmlinux ELF với compressed zImage như cùng hai artifact cần deploy. Với secure boot, module signatures và signed images có chi phí nhưng là yêu cầu trust, không tắt chỉ để nhỏ hơn.

## 21. Review và maintain in-tree patch

Tạo patch nhỏ, tránh sửa hàng trăm dòng unrelated. Kiểm source style, Kconfig help có giải thích feature, architecture support/dependencies và mode, Kbuild đúng. Đọc MAINTAINERS cho production subsystem; không để driver thật ở misc vì tiện nếu subsystem đúng là IIO, input, tty. Thêm binding mới theo T22, không sử dụng prefix synthetic. C code kiểm errno, devres, PM, multi-instance như T23. Build test nhiều config có ý nghĩa: n để chắc không có unresolved reference, m để modpost/dependency, y để link và init. Nếu architecture khác không hỗ trợ, review constraint rõ.

Ghi revision và build command trong commit/test notes, không commit private signing keys, password, toolchain binary hoặc DTB proprietary không có quyền. scripts/checkpatch.pl giúp tìm style nhưng không chứng minh correctness. Kỹ sư nên chạy actual boot smoke hoặc yêu cầu reviewer có board, ghi điều kiện chưa test. Bản vá làm thay đổi existing symbols cần kiểm defconfig khác. Không blind select dependency. Khi dùng AI generate patch, kiểm diff từng file, đảm bảo không overwrite Makefile cha.

## 22. Independent challenge: kiểm ba mode và stale output

Thiết kế mode n thứ ba trong output sạch. Cùng kernel source, config và toolchain; scripts/config -d ELM_PLATFORM_LAB rồi olddefconfig. Full build, audit expected n. Dự đoán sysfs driver directory không có (trừ driver khác cùng tên), node DT vẫn có thể tạo device chưa bound. Thử mô phỏng stale .ko bằng fixture riêng, không làm hỏng artifact thật, audit phải fail. Viết bảng actual .config, modules.order, modules.builtin và .ko path. Nếu không có kernel environment, dùng audit --test, tự tạo mẫu fixture và ghi host-only.

Sau đó đề xuất một scenario consumer built-in gọi function exported từ supplier m: vẽ dependency và giải pháp hợp lý, giải thích khi IS_ENABLED không đủ, IS_REACHABLE khác gì. Kiểm source thay vì chạy module lỗi trên host. Đánh giá: chứng minh ít nhất một trường hợp effective config khác requested, một case artifact mismatch, một case feature không cần .ko vì built-in. Với guest, nếu build y và m chưa thực hiện, để trống cột runtime thay vì giả log.

## 23. Engineering Mindset – Tư duy kỹ sư

AI thường nói đổi CONFIG_FOO=y trong .config rồi make, nếu không được hãy select dependency; nếu lsmod không có nghĩa driver chưa load. Bạn cần review ba lỗi: .config là effective sau constraint resolution, select có thể tạo illegal graph, built-in driver không hiện lsmod. Yêu cầu AI đưa evidence từ Kconfig docs và source của version target; không trust tên symbol nếu chưa git grep. Khi AI đưa make command, xác nhận ARCH, cross compiler, output dir, defconfig, target image, root filesystem packaging và safe scope.

- Independent Mode: vẽ dependency graph, tính bảng tristate, đọc Makefile và dự đoán artifacts trước build.
- Guided Mode: hint theo .config → recursion → compile/link → output → runtime; chỉ xem giải pháp sau khi có diagnostic.
- AI-Assisted Mode: đưa diff Kconfig/Kbuild và log đã lọc thông tin nhạy cảm, yêu cầu AI phân loại lỗi build vs load, đề xuất một experiment có đối chứng. Kiểm lại bằng toolchain thật.

Không để AI tự chạy make install/module load trên host. Lựa chọn kỹ thuật cần rõ lý do và hậu quả cho boot chain, footprint, maintenance.

## 24. Phỏng vấn và luyện khả năng đọc code

Tự trình bày tám vấn đề: Kconfig khác Kbuild; vì sao n/m/y có thứ tự; direct dependency và reverse dependency; IS_ENABLED khác IS_REACHABLE; obj-y/m đi tới artifact gì; built-in initcall khác module load; module dependencies/firmware early boot; cách xác nhận y khi lsmod không hiện. Hãy giải thích với ví dụ thực của T23, không chỉ thuật ngữ. Mỗi câu có một phản ví dụ (request config không effective, .ko stale, built-in probe fail). Quiz yêu cầu dự đoán output model và phân tầng debugging. Flashcard nhắc lại khái niệm, dùng terminal để xác nhận.

Một câu phỏng vấn hay: "Driver storage mới hoạt động sau modprobe, nhưng rootfs của board nằm trên storage đó. Bạn chọn m hay y và vì sao?" Trả lời không tuyệt đối: y và dependencies built-in có thể cần thiết, hoặc module load sớm từ initramfs nếu boot chain cung cấp. Tính trade-off và kiểm firmware/provider. Nêu cách xác minh qua boot log thay vì chỉ sửa config rồi báo thành công.

## 25. Checklist và tổng kết

Để bàn giao patch, lưu git revision source, config fragment, effective config hash, toolchain identity, architecture, Kbuild rule, output path, kernelrelease, artifact hash, audit result và guest log. Nếu có hai build modes, giữ hai output/staging riêng. Đánh dấu test synthetic, actual compiler, actual guest, hardware test cho từng mục. Không dùng n/m/y như trạng thái progress chung: y có thể compile nhưng không probe và m có thể chưa được packaged. Khi module load sai, quay lại artifact and release gate, không bypass.

Kconfig là lựa chọn bị constraint, Kbuild xây graph tương ứng, driver core tạo runtime behavior. Những thứ này chỉ ghép thành sản phẩm khi boot chain và rootfs chứa đúng bộ artifacts. T24 hoàn thành bước "source chính thức có configurable driver"; T25 sẽ đưa image, DTB, modules, firmware và rootfs vào release staging có manifest và cơ chế fallback. Đừng copy riêng kernel image sang board trong khi giữ modules cũ rồi hy vọng tương thích.

## 26. Tài liệu chính thức và bước tiếp

Đọc Linux 6.12 Kconfig Language, Linux Kernel Makefiles, Building External Modules và kbuild documentation. Trong kernel source, tìm include/linux/kconfig.h, drivers/misc/Kconfig, drivers/misc/Makefile, các module built-in được liệt kê sau build. Chọn một upstream driver đơn giản và trace từ symbol qua rule đến source, đọc giúp xác định constraints vì sao tồn tại. Thử đọc một patch thêm driver cùng Kconfig/Makefile để biết quy trình maintainer. Không cần đọc hết GNU Make internals ngay; bắt đầu bằng biến, rule, recursion, composite object và artifact.

Câu hỏi dẫn tới T25: nếu kernelrelease giống mà config/DTB/modules đến từ hai build khác nhau, liệu system đáng tin không? Tại sao cần manifest và board revision, tại sao checksum không thay thế chữ ký, và rollback thế nào khi bản mới không boot? Chúng ta sẽ làm lab staging trong thư mục bình thường trước. Không đụng storage device thật cho đến khi hiểu recovery policy và được phép.
