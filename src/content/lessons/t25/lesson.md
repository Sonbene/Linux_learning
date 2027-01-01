## 1. Từ source chạy được đến release có thể tin cậy

Một embedded engineer không chỉ viết driver. Bạn còn phải làm cho bootloader, kernel, DTB, firmware, modules, root filesystem và ứng dụng phối hợp trên đúng board. Hãy tưởng tượng bản update thay kernel image nhưng giữ modules của tháng trước. Kernel có thể boot tới shell, tuy nhiên sensor module không load hoặc thiết bị nhận sai GPIO vì DTB thuộc revision khác. Khách hàng báo hệ thống hỏng; nhóm developer nói từng file đều build được. Sai nằm ở bộ artifact và quy trình triển khai, không nhất thiết ở một dòng C.

BSP (Board Support Package) là tập cấu hình, code, patches, firmware, bootloader, hardware descriptions và hướng dẫn/tooling hỗ trợ board cụ thể. Phạm vi tùy vendor/product, không có một package format chuẩn duy nhất. Bài T25 nối T21–T24 với release engineering: identity, build provenance, module packaging, manifest, staging, storage layout, rollback A/B và debug boot. Hoàn thành bài khi có thể chứng minh update đang chạy đúng board và đúng release, nhận ra artifact bị tráo và thiết kế recovery. Mọi lab chạy thư mục tạm và state model; không ghi block device, không flash bootloader, không thử trên thiết bị sản xuất.

## 2. BSP là một hệ thống hợp đồng, không phải một thư mục driver

BSP thường chứa boot firmware/bootloader hỗ trợ SoC initialization, kernel source/patches/config, DTB cho board revisions, drivers/modules, firmware blobs, toolchain metadata và rootfs recipe. Có project còn gồm programming tool, hardware diagnostics, manufacturing configuration. Board có thể dùng upstream Linux gần như nguyên bản hoặc vendor kernel với patches riêng. Vendor BSP có ưu điểm hỗ trợ chip sớm, nhưng cần đánh giá maintenance, security fixes, license compliance và khả năng hòa vào upstream. Không coi version vendor giống upstream chỉ vì cùng 6.x.

```flow
SoC/board revision | Schematic, memory, power, storage, boot chain
Boot firmware / U-Boot | Chọn image, DTB, rootfs, slot; handoff
Kernel + config + DTB | CPU/subsystems, hardware bindings, driver model
Modules / firmware | Driver dependencies và dữ liệu cho device
Rootfs / userspace | Libraries, init, services, diagnostics
Release / recovery | Manifest, authentication, update policy, rollback
```

### Mental model

Hãy coi release là một vector gồm nhiều thành phần có version và điều kiện tương thích. Không thể cập nhật một phần tùy ý rồi giả sử các phần còn lại luôn tương thích. Có hệ thống cho phép update độc lập nhờ ABI ổn định và dependency manifest rõ, nhưng phải được thiết kế và kiểm. Mục tiêu chung là trạng thái hệ thống nhất quán, có bằng chứng, recover được.

## 3. Board revision: cùng model không có nghĩa cùng hardware

Device A revision R1 sử dụng GPIO line12 active-low, revision R2 chuyển line9 active-high do layout mới. Hai board hiển thị cùng model trên vỏ; chọn DTB theo tên marketing có thể điều khiển nhầm output. Memory population, regulator, eMMC partition map, boot straps cũng có thể khác. Board ID có thể đọc từ EEPROM, fuse, bootloader config hoặc manufacturing database, tùy thiết kế; không đoán từ serial number nếu không có mapping chính thức.

Một release manifest phải chỉ định board/revision hoặc ma trận compatibility đã verified. Independent expected board lấy từ inventory tin cậy hoặc hardware identity, không lấy expected từ manifest đang verify (như vậy chỉ so thông tin với chính nó). Nếu target revision không xác định, dừng deploy, khảo sát tài liệu và recovery access. Đọc DT root compatible/model ở runtime hỗ trợ xác minh file firmware mô tả gì, nhưng không phải bằng chứng độc lập của physical board, vì DTB sai cũng có thể ghi model sai. Cần hardware source of identity thích hợp. Với lab, demo-r1 và demo-r2 chỉ là tokens synthetic.

## 4. Kernel release, version string và ABI module

make kernelrelease xuất chuỗi release từ version, localversion và build context. Runtime uname -r báo release đang chạy. Module thường cài dưới /lib/modules/<release>. Tuy nhiên cùng release string không đảm bảo module ABI đồng nhất: source changes, config, architecture, compiler choices và exported symbols có thể khác. modinfo vermagic giúp kiểm nhiều điều kiện, CONFIG_MODVERSIONS cung cấp CRC của symbol ABI theo build; signing policy có thể yêu cầu signature tin cậy. Không tự tắt kiểm tra để load module mismatch.

```bash
# Host: kernel build đã hoàn thành, ARCH/toolchain đã đặt đúng.
make -s -C "$K" O="$OUT" kernelrelease
modinfo "$OUT/drivers/misc/elm_platform.ko"
file "$OUT/drivers/misc/elm_platform.ko"
# Guest:
uname -r
```

Dùng output thực tế của từng build, không đặt release bằng tay trong directory rồi coi module đã tương thích. Với build A và B muốn dễ debug, có thể đặt localversion distinct từ config/recipe một cách nhất quán trước khi build và giữ revision/config hash. Đừng sửa string trong .ko. Keep Module.symvers, config, source commit, toolchain version ở build metadata, không nhất thiết deploy tất cả vào target runtime nếu không cần.

## 5. DTB, kernel, modules, firmware và rootfs phải đi với nhau

DT binding định nghĩa contract lâu dài nhưng driver mới có thể yêu cầu property mới theo compatible mới hoặc triển khai khác. DTB cũ không luôn sai, DTB mới không luôn tốt; xác minh compatibility matrix. Firmware blob (microcode/data cho peripheral) có version và license riêng, driver có thể kiểm version/header hoặc phụ thuộc protocol. Rootfs có userspace library/utility cần match UAPI. UAPI được thiết kế ổn định hơn kernel internal API nhưng application feature negotiation vẫn cần kiểm. Từ T13 bạn đã biết ioctl layout là contract giữa user và kernel. Update driver không tự update ứng dụng đúng.

| Thành phần | Bằng chứng build | Bằng chứng target |
|---|---|---|
| Kernel | source, config, image hash | uname, boot logs |
| DTB | board/revision, SHA256 | live tree marker/property |
| Modules | kernelrelease, build/ABI, signature | modinfo, loaded/bound state |
| Firmware | version/approved hash | driver firmware status |
| Rootfs | recipe/image digest | mounted root, version/service |
| Bootloader | compatible version/config | serial, slot selection |

Có thể boot thành công nhưng một dịch vụ thiết yếu fail; release gate không chỉ test shell. Chọn health criteria gắn business functionality, ví dụ data acquisition trong interval, log không có fatal probe error, storage mount đúng và watchdog active.

## 6. Build provenance và reproducibility

Bắt đầu record input: Git commit, patch series, kernel tag, toolchain version, architecture, defconfig/fragment, effective .config, DTS selection, build command, dependencies, firmware source/license. Generated artifacts có timestamps, build user/host, source paths và compression differences; reproducible build nghĩa cùng inputs theo quy trình kiểm soát tạo outputs giống nhau theo định nghĩa, không chỉ chạy hai lần thấy version bằng nhau. Build reproducibility là mục tiêu, không tự chứng minh correctness hoặc security. Cần lock dependencies, sử dụng môi trường xác định, kiểm hash và metadata; Linux hỗ trợ một số knobs như KBUILD_BUILD_TIMESTAMP, KBUILD_BUILD_USER/HOST, SOURCE_DATE_EPOCH tùy tool. Đọc documentation trước khi thay.

```formula
Artifact identity :: H = SHA256(bytes) :: 256-bit digest, khác nội dung thường dẫn hash khác
Build set :: R = (source; config; toolchain; board; artifact hashes) :: Identity nhiều thành phần
```

Lưu log build vào release record, không dump environment chứa tokens. Không lưu private signing keys trong repo. Với vendor blobs, lưu nguồn/version/digest và tuân license; không commit tài liệu proprietary nếu không quyền. Nếu build fail, không promote partial output. Khi cần debug một board deployed tháng trước, provenance giúp tái tạo artifact chính xác thay vì thử compile source hiện tại.

## 7. Cross-compile và chuẩn bị staging rootfs

Kernel target architecture phụ thuộc SoC chứ không phải host. T08 đã giải thích cross compiler prefix, ABI và dynamic loader; T24 dùng Linux O= cho output. Staging là thư mục riêng làm assembly trước khi tạo image, không phải "/" của host. Đặt biến paths tuyệt đối, kiểm tồn tại, không chạy sudo make modules_install mặc định vào host. Ví dụ sau dành cho build m thực tế T24 ARM32; K/OUT là đúng source/output, ARCH/CROSS_COMPILE đã được set. Khi dùng board khác, chọn artifact tương ứng.

```bash
# Host / private build; no install into host filesystem.
STAGE=$(mktemp -d)
REL=$(make -s -C "$K" O="$OUT" kernelrelease)
printf 'staging=%s release=%s\n' "$STAGE" "$REL"
test -n "$REL"
make -C "$K" O="$OUT" INSTALL_MOD_PATH="$STAGE" modules_install
depmod -b "$STAGE" "$REL"
ls "$STAGE/lib/modules/$REL"
```

Lưu ý modules_install có thể chạy depmod tùy orchestration và tooling. Lệnh depmod explicit tạo database với base directory và exact release, không chạy depmod cho host. Không merge hai builds vào cùng module tree nếu release string giống nhau. Không đặt STAGE thành directory chứa dữ liệu cá nhân. Với production dùng rootfs build system/recipe để tạo staging và quản lý tool dependency. Lab dùng staging synthetic riêng biệt, không chạy build kernel trong môi trường cung cấp web.

## 8. Các artifact boot và định dạng hình ảnh

Bootloader cần đúng kiểu image cho architecture và configuration: ARM zImage, ARM64 Image, FIT image, compressed formats hoặc board-specific signed container. vmlinux dùng debug không phải mặc định boot artifact. DTB có thể là file rời hoặc packed trong FIT/boot image; bootloader có thể chọn theo config. Initramfs chứa early userspace; rootfs image có thể ext4, squashfs, UBIFS hoặc format phù hợp storage. Không đổi đuôi file để biến rootfs tar thành partition image. Cần hiểu format, target storage và offset/layout.

Một release real có thể cần bootloader binary, boot environment, kernel, DTB, initramfs, rootfs, firmware, signatures và recovery images. Không cho mọi file vào cùng partition tùy tiện. Đọc U-Boot bootflow/board documentation; kernel handoff ở architecture docs. Khi build image, verify kích thước, format, alignment, partition metadata và expected load addresses theo board. Lab này chỉ dùng tên kernel.img và board.dtb với bytes synthetic, không phải actual bootable artifacts. Những file đó không bao giờ được đưa vào media boot thực.

## 9. Partition layout, capacity và update unit

Storage có logical units (GPT partitions, MTD/UBI volumes, boot partitions v.v.) tùy technology. Một device có thể chứa bootloader riêng, slot A/B cho kernel/rootfs, shared persistent data và recovery. Partition trong ví dụ không ám chỉ GPT luôn có trên NAND; raw flash cần eraseblock/bad-block/ECC/UBI phù hợp. Sizing cần worst-case artifact, alignment, reserved area, metadata. Đừng dùng dd từ Internet khi chưa biết device mapping; nhầm /dev/sdX có thể xóa máy phát triển.

```formula
Aligned size :: S_alloc = ceil(S_image / A) × A :: Alignment A theo format, byte
Capacity :: 2 × S_slot + S_data + S_recovery + S_metadata ≤ S_available :: Ví dụ A/B, tính cả overhead
Example :: 2 × 512 MiB + 256 MiB + 64 MiB + 8 MiB = 1352 MiB :: Minh họa không phải layout board thực
```

| Vùng ví dụ | Vai trò |
|---|---|
| Boot/recovery | khởi động và đường cứu hộ đã kiểm |
| Slot A | release đã biết tốt |
| Slot B | candidate hoặc release khác |
| Persistent data | settings/logs, cần migration policy |
| Slot metadata | active/pending, boot attempt, integrity |

Đối với A/B, kernel/DTB/rootfs phải thuộc cùng update unit hoặc có mechanism binding version. Nếu rootfs rollback mà bootloader vẫn chọn kernel B, hệ thống có thể mismatch. Ghi thiết kế partition layout trước thao tác, verify target identity, không đưa lệnh flash vào lab.

## 10. Manifest: danh tính release và verification contract

Manifest là metadata mô tả danh sách artifact, hash, length/version, board compatibility và policy tùy hệ thống. Nó cho phép phát hiện missing, extra, corrupted, swapped file. Dùng SHA256 không chỉ để kiểm file tải xuống mà kiểm hợp đồng bộ artifact. Nhưng hash chỉ chứng minh byte bằng kỳ vọng, không chứng minh tác giả đáng tin. Nếu kẻ xấu sửa cả file và manifest, verification hash tự nó có thể pass. Production cần authenticated manifest/signatures, trusted keys, secure boot hoặc update framework với policy anti-rollback phù hợp.

```formula
Exact set :: actual_files = expected_files ∪ manifest :: Không chấp nhận thiếu hoặc thừa artifact
Content gate :: valid = ∀f: SHA256(f) = expected_hash(f) :: Sau khi xác minh manifest identity
Trusted target :: board_actual = board_expected :: Lấy expected từ nguồn độc lập
```

Signature verification cần quản lý key rotation, revocation và threat model. Không nhầm HTTPS download với end-to-end artifact authenticity khi storage/update daemon có thể compromised. Lab checker chỉ read-only hashes + exact set + board/release tokens; synthetic manifest không có signature. Nó không phải OTA updater, không parse ELF/DTB hợp lệ, không chứng minh image boot. Khi file bytes synthetic đúng digest, chỉ chứng minh logic gate.

## 11. A/B update: tại sao không overwrite active slot ngay?

Một bản update có thể mất điện giữa write kernel/rootfs. Nếu overwrite slot đang chạy hoặc slot duy nhất, máy có thể không boot, recovery tốn thao tác vật lý. A/B giữ active known-good, ghi candidate vào inactive, verify, đặt pending/trial metadata, boot thử, commit sau health check. Nếu candidate không boot hoặc health fail, bounded attempts rồi fallback known-good. Đây là nguyên tắc phổ biến; chi tiết implementation tùy bootloader/updater/hardware.

```flow
Active A verified | A chạy ổn, B inactive
Stage B | Ghi candidate vào B, không thay A
Verify B | Identity, signature, hash, complete set
Pending trial | Mark B pending và attempts
Boot B | Giảm attempt theo policy, watchdog/health
Health OK | Commit B active
Fail or exhausted | Fallback A, giữ log, không commit B
```

Không mark boot good ngay khi kernel start. System có thể boot shell nhưng app fail, network chưa có, sensor timeout. Thiết kế health signal và timeout có ý nghĩa. Không retry mãi một candidate hỏng làm mất availability. Recovery path phải test từ trước: serial, safe image, boot selection policy và key/authorization. A/B không tự bảo vệ nếu firmware chung bị corrupt hoặc shared data migration phá compatibility.

## 12. Power loss và tính atomic: model khác production

Trong production, metadata active/pending/attempts phải tồn tại qua reboot và power loss, cập nhật atomically hoặc có redundant records/checksum/generation và protocol recovery đúng hardware. Nếu decrement attempts chỉ trong RAM, mỗi reboot reset budget và fallback không bao giờ xảy ra. Nếu metadata ghi nửa chừng, bootloader phải chọn valid record hoặc recovery. Không suy diễn fsync trên file thường bảo đảm mọi storage/controller/power fail; cần thiết kế theo filesystem và block/flash semantics, flush/barriers và hardware guarantees. Test fault injection và brownout trong lab được phép.

```formula
Retry budget :: attempts_next = attempts_now − 1 :: Persist trước trial boot theo policy
Fallback :: attempts = 0 ∧ not healthy ⇒ boot known-good :: Không lặp candidate vô hạn
Availability :: active_new = candidate only if health_ok :: Sau xác minh và commit bền vững
```

Model C chỉ giữ struct state trong process, không mô phỏng persistence, concurrency, bootloader authentication hoặc torn writes. Đây là deliberate simplification. Thử nghiệm production phải mô phỏng mất điện tại nhiều phase: giữa download, stage, verify, pending write, boot, health commit và data migration. Sau mỗi phase kỳ vọng state recover hợp lệ, không chỉ file vẫn tồn tại.

## 13. Lab 1: manifest checker hoàn chỉnh

stage.py tạo fixture A/B với five artifacts, verify set exact, SHA256 streamed, board/release independent. Path token validation tránh slash và path traversal từ board/release strings. Nó reject symlink trong allowed tree và special file. Manifest list phải đúng set; file có byte swap từ A sang B gây mismatch. File đọc theo chunks đỡ tăng RAM khi artifact lớn. Trong lab root do người học kiểm soát và không có concurrent writer, không thiết kế chống mọi TOCTOU. Với production dùng authenticated data, atomic snapshot, privilege separation và safe filesystem APIs; không nhận arbitrary input từ untrusted network.

```python
"""Read-only release gate + synthetic fixtures. Never writes block devices."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile

def token(s):
    if not isinstance(s, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+-]{0,79}", s):
        raise ValueError("invalid board/release token")
    return s

def required(release):
    return {"kernel.img", "board.dtb", "kernel.config",
            f"lib/modules/{token(release)}/elm_platform.ko", "lib/firmware/elm.bin"}

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()

def files(root):
    if not root.is_dir() or root.is_symlink():
        raise ValueError("expected ordinary staging directory")
    result = set()
    for path in root.rglob("*"):
        if path.is_symlink() or not (path.is_file() or path.is_dir()):
            raise ValueError("unsupported entry: " + str(path))
        if path.is_file():
            result.add(path.relative_to(root).as_posix())
    return result

def verify(root, board, release):
    board, release = token(board), token(release)
    actual = files(root)
    need = required(release)
    if actual != need | {"manifest.json"}:
        raise ValueError("missing or unexpected artifact")
    m = json.loads((root / "manifest.json").read_text())
    if (not isinstance(m, dict) or m.get("schema") != 1 or
        m.get("board") != board or m.get("release") != release or
        not isinstance(m.get("sha256"), dict) or set(m["sha256"]) != need):
        raise ValueError("manifest contract mismatch")
    for name in sorted(need):
        if digest(root / name) != m["sha256"][name]:
            raise ValueError("hash mismatch: " + name)
    return len(need)

def fixture(root, board, release):
    # Must be a new, ordinary directory. Only synthetic bytes.
    root.mkdir(parents=False, exist_ok=False)
    for name in required(release):
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(f"SYNTHETIC {board} {release} {name}\n".encode())
    manifest = {"schema": 1, "board": board, "release": release,
                "sha256": {n: digest(root / n) for n in sorted(required(release))}}
    (root / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")

def test():
    with tempfile.TemporaryDirectory() as td:
        base = Path(td)
        a, b = base / "A", base / "B"
        fixture(a, "demo-r1", "6.12-elm-a")
        fixture(b, "demo-r1", "6.12-elm-b")
        assert verify(a, "demo-r1", "6.12-elm-a") == 5
        assert verify(b, "demo-r1", "6.12-elm-b") == 5
        def reject(path, board, release):
            try:
                verify(path, board, release)
            except (OSError, ValueError):
                return
            raise AssertionError("invalid set accepted")
        bad = base / "bad"
        shutil.copytree(b, bad)
        shutil.copyfile(a / "board.dtb", bad / "board.dtb")
        reject(bad, "demo-r1", "6.12-elm-b")
        (bad / "kernel.img").unlink()
        reject(bad, "demo-r1", "6.12-elm-b")
        reject(a, "demo-r2", "6.12-elm-a")
        reject(b, "demo-r1", "6.12-elm-a")
        restored = base / "restored"
        shutil.copytree(a, restored)
        assert verify(restored, "demo-r1", "6.12-elm-a") == 5
        (restored / "extra").touch()
        reject(restored, "demo-r1", "6.12-elm-a")
    print("PASS: A/B manifests, swapped DTB, missing, wrong board/release, extra, restore")

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--test", action="store_true")
    p.add_argument("root", nargs="?", type=Path)
    p.add_argument("board", nargs="?")
    p.add_argument("release", nargs="?")
    a = p.parse_args()
    if a.test:
        test()
    elif a.root and a.board and a.release:
        try:
            print("PASS:", verify(a.root, a.board, a.release), "artifact hashes")
        except (OSError, ValueError) as exc:
            p.exit(1, "FAIL: " + str(exc) + "\n")
    else:
        p.error("use --test or ROOT BOARD RELEASE")
```

### Tại sao exact set?

Nếu chỉ loop qua manifest.sha256, một manifest thiếu module có thể pass vì không hề kiểm module; required() độc lập định nghĩa danh sách bắt buộc. Nếu có extra file stale, tooling có thể chọn nhầm; checker reject. Tuy nhiên real rootfs chứa rất nhiều file và symlinks hợp lệ; checker lab dành riêng manifest bundle 5 file, không chạy nguyên staging rootfs của distro. Production manifest definition cần format, partitions và policy chính xác. Không mang restriction synthetic áp vào toàn hệ thống.

## 14. Chạy positive và negative fixtures

Giải nén labs.zip rồi vào labs/t25. Make check chạy C model và Python test. Không cần root, QEMU hay block device. Python tự tạo TemporaryDirectory; mọi byte được ghi là synthetic. Hai sets A/B khác release tokens và content. Test reject DTB tráo, artifact missing, target board khác, release mismatch, extra file; restore bản sao A và verify lại. Nhìn exit status, không chỉ chữ PASS. Dự đoán trước khi chạy: B đúng board/release nhưng DTB từ A phải fail hash; A manifest đúng nhưng expected R2 fail identity.

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 stage.py --test
clean:
	rm -f model
```

```bash
make check
python3 stage.py --test
make clean
```

Expected PASS model và manifest fixtures. Nếu test fail do Python version/permissions, xem traceback và command, không bỏ assert. Thử thay một hash character trong temp manifest; expected mismatch. Thử symlink thay ordinary file trong fixture, verify phải reject. Không tự tạo symlink tới file nhạy cảm để thử; dùng dummy file trong temp tree. Nếu muốn kiểm tool bằng CLI, tạo new directory qua module fixture (bài sau) và chạy stage.py PATH BOARD RELEASE, không dùng path root /.

## 15. Thực hành CLI: stage A và B độc lập

Ta có thể gọi fixture() để tạo hai thư mục mới từ Python import. Dùng môi trường riêng và variable path tuyệt đối. Không đụng directory tồn tại. Mục tiêu kiểm output thực tế và ghi evidence; thao tác copy vào bad chỉ trên folder synthetic. Chọn SHA256 command để so output, không dùng để viết lại manifest sau khi thay file vì như vậy test sẽ che lỗi.

```bash
work=$(mktemp -d)
export work
python3 - <<'PYLAB'
import os
from pathlib import Path
from stage import fixture
base = Path(os.environ["work"])
fixture(base / "A", "demo-r1", "6.12-elm-a")
fixture(base / "B", "demo-r1", "6.12-elm-b")
PYLAB
python3 stage.py "$work/A" demo-r1 6.12-elm-a
python3 stage.py "$work/B" demo-r1 6.12-elm-b
cp -R "$work/B" "$work/bad"
cp "$work/A/board.dtb" "$work/bad/board.dtb"
python3 stage.py "$work/bad" demo-r1 6.12-elm-b
```

Expected A/B PASS 5 artifact hashes, bad fail hash mismatch board.dtb. Không tiếp tục promote bad candidate. Thử fresh copy B, bỏ kernel.img riêng, verify fail missing; đổi expected board/release mà không đổi files, verify fail contract. Restore bằng copy A sang directory mới, verify A expected. Giữ A gốc và B gốc; ghi actual test results. Không dùng rm -rf biến chưa được kiểm trong shell.

## 16. Lab 2: C state machine cho rollback

Model sau có active, pending, attempts, trial. stage chỉ chấp nhận candidate inactive và verified, tránh stage mới trong trial. choose decrement bounded attempts, khi hết fallback active; health commit chỉ khi booted pending và ok. Assertions kiểm invalid candidate không stage, hai failed attempts rồi rollback, và lần stage sau healthy commit. Mô hình chưa lưu metadata durable, chưa có token xác minh một boot session, không kiểm parallel actors/race; health caller được giả định tin cậy, chỉ gọi theo thứ tự test. Đây không phải code bootloader.

```c
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
/* A/B policy model: metadata changes only after verification. */
enum slot { A, B };
struct state { enum slot active, pending; unsigned attempts; bool trial; };
static bool stage(struct state *s, enum slot candidate, bool verified)
{
    if (!verified || candidate == s->active || s->trial)
        return false;
    s->pending = candidate;
    s->attempts = 2;
    s->trial = true;
    return true;
}
static enum slot choose(struct state *s)
{
    if (s->trial && s->attempts) {
        --s->attempts;
        return s->pending;
    }
    s->trial = false;
    return s->active;
}
static bool health(struct state *s, enum slot booted, bool ok)
{
    if (!s->trial || booted != s->pending || !ok)
        return false;
    s->active = booted;
    s->trial = false;
    return true;
}
int main(void)
{
    struct state s = { A, A, 0, false };
    assert(!stage(&s, B, false));
    assert(stage(&s, B, true));
    assert(choose(&s) == B && s.attempts == 1);
    assert(!health(&s, B, false));
    assert(choose(&s) == B && s.attempts == 0);
    assert(choose(&s) == A && s.active == A);
    assert(stage(&s, B, true) && choose(&s) == B);
    assert(health(&s, B, true) && choose(&s) == B);
    puts("PASS: bounded trial, rollback and health commit model");
}
```

```bash
make model
./model
```

Dự đoán attempts: stage B sets2, choose B →1, health false không đổi active, choose B→0, lần choose tiếp theo A. Nếu health OK sau lần boot cuối cùng vẫn có thể commit B trước lần choose tiếp theo vì trial còn active. Đó là chủ ý; attempt đã giảm tại selection, health phản ánh boot vừa chọn. Test model không tự hiểu reboot hay watchdog. Thử sửa choose không decrement và thấy assertion fail. Thử health với wrong slot; expected false. Nâng model với explicit boot generation để loại stale health report.

## 17. State transitions và acceptance gate

Một bảng trạng thái rõ giúp review firmware/team integration. Không dùng biến bool "updated" cho toàn bộ lifecycle vì download complete, verified, booted và committed khác nhau. Trong model active=A không đổi khi trial fail; pending=B là candidate; sau successful health active=B, trial=false. Attempts có thể vẫn còn số trong struct nhưng không có ý nghĩa khi trial=false. Production nên version metadata, clear/normalize hoặc define invariants cho fields không active, test parser malformed.

| State | Điều kiện chuyển | Kết quả |
|---|---|---|
| Known-good A | B chưa verified | A giữ nguyên |
| Verified candidate | stage B | pending=B, attempts=2 |
| Trial B | choose, attempts>0 | giảm attempts, boot B |
| Trial B | health false | chưa commit |
| Trial B | health true | active=B |
| Exhausted | choose khi attempts=0 | fallback A |

Acceptance gate kiểm ứng dụng và driver theo requirements, không chỉ boot time. Ví dụ sensor service lấy được một mẫu trong deadline, read đúng identity, data valid range, log không có persistent retry; write/read persistent config không corrupt, watchdog. Không bỏ health vì update thành công ở máy development. Health check cũng cần version/slot identity để không commit nhầm candidate; nếu service gửi heartbeat cũ sau boot khác, updater phải xác minh context.

## 18. Lab 3: boot evidence, serial, uname, live DT và module state

Khi board không boot, serial console thường quan trọng trước khi network hoặc userspace logging sẵn sàng. Capture whole boot log với target identity, nguồn điện ổn và serial config đúng board; không đoán wiring/voltage. Chia log thành ROM/bootloader, kernel early boot, rootfs mount, init/userspace, service. Một số giai đoạn không xuất log tùy platform. Nếu kernel panic mount rootfs, ưu tiên bootargs, storage/controller, filesystem driver, initramfs, correct root path. Nếu boot shell nhưng peripheral fail, quay lại T22/T23.

```flow
Boot selection | Serial log và slot/image path
Kernel | uname -r, early log, cmdline
Root filesystem | findmnt hoặc proc mounts
Live DT | Property đã decode, đúng expected
Driver | modinfo, bound state, probe result
Application | Acceptance test, health commit
```

```bash
# Guest / target được phép khảo sát, read-only.
uname -r
cat /proc/cmdline
findmnt /
ls /lib/modules
modinfo elm_platform 2>/dev/null || true
dmesg | tail -n 60
# Nếu có marker trong live tree:
od -An -tx1 /sys/firmware/devicetree/base/elm-marker/edu,build-id
```

Minimal rootfs có thể thiếu findmnt/modinfo, dùng /proc/mounts hoặc logs tương ứng. cmdline/log có thể chứa thông tin nội bộ; lọc trước chia sẻ. uname đúng không xác nhận DTB đúng. Marker đúng không xác nhận module/firmware đúng. modinfo đọc file trong tree không chứng minh module đã load hay driver bound; xem /proc/modules, /sys/bus/platform và driver logs.

## 19. Debug scenario: kernel B nhưng DTB A

Giả sử sau update uname cho B nhưng probe log thiếu property chỉ có trong DTB B. Manifest staging B đã pass. Ba hypotheses: bootloader vẫn chọn A DTB ở partition/config cũ; DTB B bị fixup/overlay làm mất property; source driver lấy từ node khác. Kiểm hash actual boot media chỉ đọc và manifest, đọc bootloader selection logs, live property bytes và of_node. Nếu boot medium file đúng nhưng marker sai, xác định boot config chọn file nào; không đơn giản copy B lần nữa. Nếu DTB actual file mismatch digest, lỗi packaging/update verify sau write.

| Quan sát | Hướng điều tra |
|---|---|
| Manifest B fail trên staging | dừng promote, artifact nguồn sai |
| Staging B pass, boot-file digest sai | packaging / write / selection |
| Boot image B, live marker A | DTB chọn khác / fixup |
| Marker B, module not found | module path/depmod/release |
| Release đúng, lab_id không có | match/probe/error T23 |

Khi rollback, khôi phục set A đồng bộ, không chỉ kernel. Lưu logs của B trước khi reboot nếu có thể an toàn. Nếu shared data đã migrate version không tương thích, slot A có thể không chạy; cần migration plan trước. Không tạo patch workaround driver để chấp nhận mô tả sai revision.

## 20. Debug scenario: firmware không tìm thấy và rootfs quá sớm

Kernel y built-in driver request_firmware trong probe trước rootfs thật được mount. Firmware chỉ đặt ở /lib/firmware trong rootfs mới, không có trong initramfs, dẫn tới error hoặc timing khác. Module version m có thể hoạt động khi modprobe sau boot; không kết luận code built-in bị lỗi. Kiểm request_firmware return code, expected file name/version, firmware search policy/config và thời điểm probe. Cần chuẩn bị firmware sớm (initramfs hoặc built-in firmware theo docs/license) nếu driver thực sự cần trước rootfs. Hoặc thay đổi boot/driver sequencing đúng thiết kế. Không thêm sleep arbitrary.

Thêm case module installed nhưng filesystem read-only/incorrect partition; depmod database thiếu hoặc rootfs mount A. Theo /proc/cmdline, findmnt, actual release path. Nếu file module architecture ARM32 trong AArch64 kernel, không dùng force load. Hệ thống có thể dùng compressed/signed modules, checker synthetic không nhận chúng vì file set học tập cố định; production gate phải biết format và signatures. Khi gặp EKEYREJECTED hoặc loading policy mismatch, kiểm signing trust chain, không tắt secure boot vì tiện debug.

## 21. Release process và recovery design chuyên nghiệp

Một release checklist cần build reproducible, tests, versioning, artifact signing, staging verification, updater preflight, post-write verify, health/commit và monitoring. Production OTA chọn framework phù hợp (ví dụ RAUC, SWUpdate, Mender hoặc vendor-supported flow) sau khi hiểu storage/bootloader/security, không tự viết updater production từ script học tập. Review release compatibility matrix và end-of-life update policy. Anti-rollback bảo vệ khỏi package cũ dễ bị khai thác, nhưng recovery cần policy cho known-good approved version. Hai yêu cầu security và availability có trade-off; không bypass trust check để rollback.

Backup persistent user data nếu được phép, encryption/credentials phải bảo vệ. Schema migration cần forward/backward strategy hoặc copy-on-write/reversible transformation; đừng rollback kernel mà giữ config data không đọc được. Kiểm recovery image có thể boot trên mọi supported revisions, đường console/recovery đúng, người vận hành có authorization. Không ship debug keys hoặc production secrets. Test mất điện trên thiết bị dành riêng có recovery. Nếu không có board, chỉ deliver design + host/guest evidence, ghi rõ thực tế chưa test.

## 22. Independent challenge: candidate B bị lỗi ba cách

Tạo hai staging directories A/B theo lab. Bản A phải verify với expected A trước, B đúng ban đầu. Trong fresh copies, inject (1) swap board.dtb, (2) missing firmware, (3) expected board khác. Dự đoán gate nào fail; thu exit status và message. Thêm manifest bị sửa hoặc extra file tùy chọn. Restore A bằng copy vào folder mới, verify A. Không sửa hashes để tự hợp thức hóa file B sai. Sau đó mô phỏng failed trial hai lần và fallback A; vẽ state table và explain tại sao attempts phải durable. Làm tất cả không đụng block device.

Nếu có guest T24 chạy được, tiến hành smoke trên hai release sets tương ứng; giữ snapshot rootfs riêng, target path read-only inventory, capture boot log. Không tạo actual A/B partition hoặc OTA update ngoài authorized environment. Tự thiết kế test plan 6 phase power loss, nêu expected recovery state và failure criteria. Tiêu chí đạt: phân biệt hash integrity với authenticity, xác minh expected identity từ nguồn độc lập, có known-good fallback, không coi Python PASS là actual board boot.

## 23. Engineering Mindset – Tư duy kỹ sư

AI có thể khuyên copy Image và .ko mới vào /boot hay /lib/modules của host, chạy dd vào /dev/sdb, hoặc tắt kiểm vermagic để module load. Không làm vậy. Trước lệnh tác động storage, cần target identity, authorization, layout, recovery, backup và thử nghiệm trên môi trường disposable. Yêu cầu AI giải thích assumptions và kiểm data contract, không cho AI tự chọn partition. Với script manifest, yêu cầu chỉ ra threat model: attacker sửa manifest, symlink, race, signature, rollback. Nếu AI tuyên bố SHA256 xác thực vendor, yêu cầu phân biệt digest và signature.

- Independent Mode: tự viết artifact checklist, dự đoán 3 failure modes và rollback transitions, chạy host test rồi phân tích actual.
- Guided Mode: hint theo set → identity → digest → boot selection → runtime health; chỉ mở solution khi có evidence.
- AI-Assisted Mode: đưa manifest synthetic và log giả lập đã gắn rõ, yêu cầu review policy và design test; kiểm bằng fixtures, official docs và actual guest nếu có. Không upload signing key hoặc serial inventory nội bộ.

Mục tiêu engineer AI-resilient là biết kiểm chứng, quản lý risk và hậu quả, không chỉ viết lệnh nhanh.

## 24. Phỏng vấn và luyện review release

Trước quiz trả lời: BSP gồm gì; board revision khác kernel version; cùng uname -r có đủ cho ABI không; modules_install staging và depmod có tác dụng gì; tại sao manifest phải kiểm exact set và independent board; checksum khác signature; A/B boot trial/commit/fallback; health check gồm gì và power loss ảnh hưởng thế nào. Hãy trả lời bằng example T23/T24 thay vì đọc định nghĩa. Ví dụ case driver load fail vì .ko từ build A trên B, evidence file architecture, vermagic, symbol versions và kernel log; không kết luận chỉ từ error text.

Quiz sẽ yêu cầu predicted state khi attempts=2, phân biệt evidence và tooling, thiết kế scenario. Flashcards giúp ghi nhớ nhưng phải mở lab lại sau vài ngày, tự thực hiện injection mà không nhìn solution. Tự luận record trade-off A/B vs single slot + recovery khi dung lượng thấp, bao gồm capacity, reliability, data migration và bảo mật, không giả định A/B là lựa chọn duy nhất.

## 25. Knowledge checklist và tổng kết

Khi bàn giao BSP release, ít nhất có identity board/revision, source/config/toolchain provenance, kernelrelease, boot artifact format, DTB identity/hash, modules/firmware/rootfs versions, manifest trust, staging verification, target boot evidence, health policy, recovery and rollback procedure. Mọi test phải ghi level: synthetic host, actual build, guest boot, board. Giới hạn script hiện tại: không authenticate, không parse thực kernel/DTB, không handle concurrent writes, không lưu durable metadata. Không triển khai nó như OTA. Test chỉ có giá trị trong scope đã mô tả.

Bài này nối thành chu trình từ code đến hardware product: T21–22 mô tả và kiểm DT, T23 driver binding/lifetime, T24 configurable build, T25 release packaging và recovery. Nếu gặp lỗi field, bạn đã có các điểm kiểm để xác định layer fail thay vì sửa driver mù. Giữ invariant: deployed artifact set đúng target, candidate chưa healthy không thay known-good, verify từng tầng. Trong thực tế hãy làm với team hardware, BSP, security và QA; thuật toán tốt không thay thế bằng chứng hardware và process.

## 26. Tài liệu chính thức và bước tiếp

Tham khảo Linux 6.12 Kbuild/Building External Modules, Firmware API, Initial RAM filesystem/initrd, Linux kernel module signing; U-Boot documentation về boot flow và bootcount nếu board hỗ trợ; Buildroot và Yocto manual về build/packaging rootfs. Đọc đúng release/version tài liệu, vendor BSP manual và board schematic được phép xem. Tập trace một release có sẵn: source tag → config → image → DTB → module tree → init/system service, note mỗi lớp và command xác minh. Không cố thuộc mọi option updater.

T26 sẽ đưa LED vào Linux Device Model: LED class, gpio-leds binding, brightness và trigger; củng cố kiến thức driver/BSP bằng cách ưu tiên subsystem có sẵn thay vì viết lại. Trước đó nên tạo notebook ghi case study: hai revision board, driver platform nhiều instance, mode y/m, candidate B sai DTB, phương án rollback. Ghi rõ bạn đã test gì và chưa test gì. Nếu muốn tiến tới board thật, bắt đầu bằng documentation, inventory/read-only inspection và guest smoke, rồi thực hiện bring-up dưới quy trình được phép. Đó là cách học để làm việc độc lập thay vì chỉ sao chép tutorial.
