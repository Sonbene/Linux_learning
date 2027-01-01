## 1. Bài toán kỹ thuật và đích đến

T41 đặt contract của gateway. T42 biến contract thành artifact có thể build và kiểm lại, tránh tình trạng chạy được trên máy developer nhưng không chạy ở board. Buildroot và Yocto không phải hai lệnh cài package giống nhau. Chúng tổ chức source, toolchain, kernel, bootloader, root filesystem và package theo mô hình riêng. Bài này dạy cách tách board config khỏi package logic, cách pin input, tạo manifest, tạo smoke test có build identity, cách thiết kế pipeline nhiều tầng. Model C kiểm marker và Python kiểm artifact hash trên file giả; không build image Linux thật trong make check, không flash board. Một ảnh QEMU boot thành công cũng không thay test driver và nguồn thật trên target.

Đầu ra của tuần: Lệnh clean build, log boot có marker và một lỗi CI đúng kỳ vọng. Mục tiêu: Cố định môi trường chạy và loại phụ thuộc ngầm vào laptop. Không coi hoàn thành khi chỉ đọc xong trang. Trước khi làm, tự viết lời giải cho câu hỏi: Cách phát hiện build dùng thư viện của host? Đối chiếu từng khái niệm với source và bài thực hành; nếu điều kiện tiên quyết còn thiếu, dùng lộ trình để quay lại. Tài liệu video chỉ bổ trợ, không phải bằng chứng cho board hoặc version khác. Phần model dùng giá trị tự tạo để luyện cách suy luận, không phải log, số đo hoặc driver thật.

### Hợp đồng đầu ra

- Buildroot external tree, defconfig, packages and toolchain
- Kernel/DTB/rootfs/image pipeline, init and service integration
- Yocto layers, recipes, BitBake and machine/distro concepts
- Compare build systems, artifact versioning and reproducibility
- CI builds, caching, licenses/SBOM and smoke tests
- QEMU boot, manifest and reproducible release image

Giữ artifact thật, bản copy để thí nghiệm, mã nguồn và nhật ký riêng. Khi không có thiết bị, ghi kết quả host riêng. Một phép kiểm đạt phải có expected result tính trước; nếu chỉ thấy output mà không biết kiểm bất biến nào, chưa chứng minh yêu cầu.

## 2. Bản đồ cơ chế và ranh giới

Chương này ghép các lớp liên quan thành một luồng suy luận. Đi theo thứ tự từ Buildroot & output domains tới Licenses & supply-chain evidence, nhưng không coi mọi hệ thống có tất cả tầng cùng lúc. Tách định nghĩa khái niệm, cách triển khai và dấu vết quan sát được. Kết quả ở lớp này chỉ là điều kiện của lớp khác, không đủ để suy ngược tất cả.



```flow
Buildroot & output domains | Buildroot tạo hệ thống Linux hoàn chỉnh từ cấu hình và package metadata.
br2-external & package | Giữ customization của gateway bên ngoài source Buildroot.
Yocto layers & recipes | Yocto/OpenEmbedded biểu diễn build graph bằng metadata, không chỉ script shell.
Buildroot vs Yocto | Chọn theo product, team và maintenance, không theo khẩu hiệu.
Reproducibility & manifest | Build identity phải nối source/config/toolchain/artifact với kết quả test.
Init & readiness | Boot tới shell là chưa đủ nếu gateway chưa sẵn sàng.
```



| Tầng | Điều cần xác định | Bằng chứng |
|---|---|---|
| Buildroot & output domains | Buildroot tạo hệ thống Linux hoàn chỉnh từ cấu hình và package metadata. | Kiểm build config, actual images list, toolchain tuple, filesystem format, artifact manifest. |
| br2-external & package | Giữ customization của gateway bên ngoài source Buildroot. | Rebuild từ source + external tree + defconfig pinned; kiểm package selection và file ownership trong image. |
| Yocto layers & recipes | Yocto/OpenEmbedded biểu diễn build graph bằng metadata, không chỉ script shell. | Kiểm layer revision, compatibility, MACHINE, DISTRO, recipe providers và deploy/images theo machine. |
| Buildroot vs Yocto | Chọn theo product, team và maintenance, không theo khẩu hiệu. | ADR so RAM/disk build, rebuild duration, BSP support, license process, deployment/update strategy và team skill. |
| Reproducibility & manifest | Build identity phải nối source/config/toolchain/artifact với kết quả test. | Hai clean output dirs, cùng pinned inputs, compare hashes; nếu khác phân tích timestamps/build paths/config, báo nondeterminism. |
| Init & readiness | Boot tới shell là chưa đủ nếu gateway chưa sẵn sàng. | Test wrong build, readiness trước identity, missing config, timeout và process exit; lưu full serial log. |
| CI tiers & release gate | CI giảm regression bằng evidence, không tự chứng minh đủ mọi target. | Matrix host/guest/board, actual durations, timeout/exit status và known limitations; kiểm artifact hash trước boot. |
| Licenses & supply-chain evidence | Release không chỉ là file image; cần provenance và thông tin license. | Check generated manifest coverage, missing warnings, source/license records; quy trình review riêng và không ghi nhận PASS nếu chưa thực hiện. |

Đọc bảng từ trên xuống để tự xây mental model. Với một hiện tượng thực tế, ghi rõ thông tin nào là dữ liệu vào, state nào được giữ, ai có quyền cập nhật, thời điểm nào được công nhận thành công. Đặc biệt phân biệt lỗi trả về với việc state đã đổi một phần. Nếu không xác định được contract, quay lại tài liệu đúng version thay vì tăng log hoặc sửa nhiều biến cùng lúc.

## 3. Buildroot & output domains

### Hiểu từ trực quan

Buildroot tạo hệ thống Linux hoàn chỉnh từ cấu hình và package metadata.

Toolchain target/host khác nhau; output/host chứa công cụ host và cross toolchain, staging symlink tới target sysroot (headers/libs), target là tree gần rootfs chưa thích hợp deploy trực tiếp, images chứa artifact deploy theo config. O= tách build products khỏi source; clean build khi đổi ABI/toolchain hoặc để chứng minh tái lập.

### Ví dụ và cơ chế thực thi

Kernel Image, rootfs.ext4, dtb hoặc bootloader chỉ sinh nếu config yêu cầu; không giả định mọi build có cùng tên file. Đọc config và ls images, phân biệt staging/target.

### Ngộ nhận cần bác bỏ

Tar thư mục output/target là phương pháp luôn tương đương rootfs image.

### Dấu vết cần kiểm

Kiểm build config, actual images list, toolchain tuple, filesystem format, artifact manifest.

## 4. br2-external & package

### Hiểu từ trực quan

Giữ customization của gateway bên ngoài source Buildroot.

br2-external có external.desc, Config.in, external.mk; configs chứa defconfig, package/gateway chứa Config.in và gateway.mk; source có version/site/hash hoặc phương án local development rõ. generic-package khai báo bước build/install cho project không dùng infra chuyên biệt; dùng TARGET_CC, TARGET_CFLAGS và TARGET_DIR phù hợp, không dùng cc host cho executable target.

### Ví dụ và cơ chế thực thi

Gateway install binary /usr/bin/elm-gateway, config /etc/elm/gateway.conf; init SysV hoặc systemd tùy image. Đưa config và service identity vào integration test. Không copy bí mật vào overlay.

### Ngộ nhận cần bác bỏ

Sửa trực tiếp output/target rồi coi thay đổi sẽ sống qua clean build.

### Dấu vết cần kiểm

Rebuild từ source + external tree + defconfig pinned; kiểm package selection và file ownership trong image.

## 5. Yocto layers & recipes

### Hiểu từ trực quan

Yocto/OpenEmbedded biểu diễn build graph bằng metadata, không chỉ script shell.

BitBake xử lý recipe .bb, append .bbappend, class, layer.conf và config MACHINE/DISTRO. Tasks như fetch/unpack/patch/configure/compile/install/package/image theo recipe và class; dependencies, task signatures và sstate hỗ trợ reuse. Layer priority và overrides ảnh hưởng metadata; dùng branch release tương thích.

### Ví dụ và cơ chế thực thi

meta-elm có recipe gateway, image recipe thêm package, machine config tách BSP; bitbake-layers show-layers và bitbake -e recipe giúp kiểm metadata thật. Không giả định output path/task giống Buildroot.

### Ngộ nhận cần bác bỏ

Copy một .bb sang bất kỳ release Yocto nào chắc chắn build được.

### Dấu vết cần kiểm

Kiểm layer revision, compatibility, MACHINE, DISTRO, recipe providers và deploy/images theo machine.

## 6. Buildroot vs Yocto

### Hiểu từ trực quan

Chọn theo product, team và maintenance, không theo khẩu hiệu.

Buildroot hợp image appliance tương đối nhỏ, full-image update và ít biến thể; Yocto hỗ trợ metadata/layer ecosystem, package manifests, nhiều product và policy phức tạp, đổi lại graph/resources/learning cost. Cả hai có khả năng tạo image; khả năng update và packaging tùy thiết kế, không tự có OTA an toàn.

### Ví dụ và cơ chế thực thi

Cho P5 guest, chọn Buildroot để giảm friction. Nếu công ty có BSP Yocto vendor, lấy quy trình layer/recipe của công ty, không port khi chưa có lý do.

### Ngộ nhận cần bác bỏ

Yocto luôn tốt hơn Buildroot hoặc Buildroot không dùng được production.

### Dấu vết cần kiểm

ADR so RAM/disk build, rebuild duration, BSP support, license process, deployment/update strategy và team skill.

## 7. Reproducibility & manifest

### Hiểu từ trực quan

Build identity phải nối source/config/toolchain/artifact với kết quả test.

Pin source versions/commits, hashes, dependencies, host environment/container, config, locale và reproducible build flags nếu support; SOURCE_DATE_EPOCH hỗ trợ nhưng không tự bảo đảm deterministic. SHA-256 so bytes của từng artifact; manifest giống nhau sau hai independent builds là bằng chứng trong điều kiện đã ghi; hash không xác minh tính đúng/chữ ký hay license.

### Ví dụ và cơ chế thực thi

Hai file tên Image có thể khác content. Manifest sorted canonical JSON và hash mỗi file, reject missing; lưu revision/build ID và config hash bên cạnh. Không hash tên đường dẫn thay content.

### Ngộ nhận cần bác bỏ

Build cùng commit chắc chắn binary byte-identical; hoặc SHA giống nghĩa image đúng chức năng.

### Dấu vết cần kiểm

Hai clean output dirs, cùng pinned inputs, compare hashes; nếu khác phân tích timestamps/build paths/config, báo nondeterminism.

## 8. Init & readiness

### Hiểu từ trực quan

Boot tới shell là chưa đủ nếu gateway chưa sẵn sàng.

Init system khởi động service theo dependencies; process lifecycle, config validation, permission, sensor/storage availability và service health quyết định readiness. Marker phải đến từ real check của service/harness, chứa build ID; không coi chuỗi in tùy ý là nguồn tin production hoặc authentication.

### Ví dụ và cơ chế thực thi

Fixture cần ELM_BUILD=fixture-v1 trước ELM_READY=1; ELM_CONFIG_MISSING làm fail. Trong real smoke script gắn marker sau config smoke và bounded self-test, logs từ đúng guest và run ID.

### Ngộ nhận cần bác bỏ

Bất kỳ dòng READY=1 hoặc login prompt đều là test thành công.

### Dấu vết cần kiểm

Test wrong build, readiness trước identity, missing config, timeout và process exit; lưu full serial log.

## 9. CI tiers & release gate

### Hiểu từ trực quan

CI giảm regression bằng evidence, không tự chứng minh đủ mọi target.

Unit job host compile warnings/test negative, image job pin toolchain/build metadata, guest job boot bounded QEMU matching architecture và artifacts, hardware job riêng nếu có board và quyền. Pipeline publish artifacts + logs + manifest; fail khi tiêu chí không đạt, ghi SKIPPED explicitly. Cache chỉ tăng tốc, clean rebuild test tái lập.

### Ví dụ và cơ chế thực thi

Model check trên mỗi PR; image/nightly nếu chi phí lớn; guest boot dùng known command tương ứng board/machine; timeout 120s minh họa phải điều chỉnh theo measured baseline. Không deploy release khi mandatory tier pending.

### Ngộ nhận cần bác bỏ

QEMU pass chứng minh mọi GPIO, I²C và flash board thực hoạt động.

### Dấu vết cần kiểm

Matrix host/guest/board, actual durations, timeout/exit status và known limitations; kiểm artifact hash trước boot.

## 10. Licenses & supply-chain evidence

### Hiểu từ trực quan

Release không chỉ là file image; cần provenance và thông tin license.

Buildroot make legal-info thu license/source/manifest theo package metadata và giới hạn documented, không tự là ý kiến pháp lý; Yocto có SPDX generation tùy release/config, SBOM là danh sách components/provenance hỗ trợ review. Pin source, lưu checksum và review package update; không đặt secrets vào image hoặc build logs.

### Ví dụ và cơ chế thực thi

Một package custom cần license expression và license files/hashes phù hợp; giữ file legal-info và source obligations theo policy công ty. Build success không tự validate license text.

### Ngộ nhận cần bác bỏ

SBOM có nghĩa image không có lỗi và đã tuân thủ pháp lý.

### Dấu vết cần kiểm

Check generated manifest coverage, missing warnings, source/license records; quy trình review riêng và không ghi nhận PASS nếu chưa thực hiện.

## 11. Tính toán và biểu diễn trạng thái

Các công thức sau chỉ áp dụng trong giả định của bài. Giữ đơn vị, giá trị đầu vào và các bước trung gian; không đổi sang đơn vị vật lý khác hoặc format khác nếu chưa kiểm. 

```formula
Artifact identity :: id = SHA256(bytes) :: So byte identity; không thay signature hay source authenticity.
Manifest :: M = sorted(name, SHA256(bytes)) :: Canonical ordering; missing file fail trước khi release.
```

```formula
Smoke gate :: PASS = expected AND ready AND NOT error :: Fixture contract, deadline do outer runner kiểm.
Integration gate :: Release = host AND image AND guest AND required_board :: Nếu tier required chưa run, release gate chưa đạt.
```

Bắt đầu bằng một ví dụ nhỏ tính tay, rồi so với bất biến hoặc quan sát trong model. Khi cần so hai kết quả, chúng phải có cùng điều kiện đo và cùng quy ước làm tròn. Nếu phép tính đi qua C, kiểm cả kiểu trung gian, biên và lỗi thay vì chỉ kết quả cuối. Đặc biệt, giới hạn của mô hình không phải giới hạn phần cứng. Dự đoán một trường hợp chạm đúng biên; chỉ ra input nào làm đổi nhánh, kết quả thay đổi ở đâu. Đừng đồng nhất số liệu của một lần chạy thực nghiệm giả lập với thông số của thiết bị.

## 12. Bảng tình huống và oracle

### Các tình huống được phân tách

Mỗi hàng là một thí nghiệm riêng. Các cột giả định là thông tin đầu vào phải xác nhận trước, không phải log đã thu từ board. Chỉ giữ lại kết luận được hỗ trợ.

| Điều kiện | Kết quả dự kiến | Điều cần bác bỏ |
|---|---|---|
| Developer vá file trong output/target | Clean build có thể mất vá; đưa vào package/overlay đúng | Commit output/target là cách duy trì customization chuẩn. |
| Gateway compile bằng cc host trong image build | Có thể sai target ABI; sửa dùng cross compiler | Compile không lỗi thì target chạy. |
| Yocto layer branch lệch release | Dừng và kiểm layer compatibility/version | BitBake tự sửa mọi mismatch. |
| Chọn cho một appliance và BSP vendor | Dùng ADR với constraints, không mặc định | So sánh công cụ chỉ bằng build time lần đầu. |
| Tên file ảnh giống nhưng bytes đổi | Manifest khác; truy build inputs | Tên ảnh là build identity đủ. |
| READY xuất hiện trước identity hoặc CONFIG_MISSING | Smoke fail | Chỉ grep READY là đủ. |
| QEMU boot pass nhưng board chưa cắm | Guest PASS, hardware NOT RUN | Release đã vượt toàn bộ hardware gate. |
| legal-info có warning, SBOM thiếu custom package | Review và bổ sung metadata, không claim compliance | Tạo được tar SBOM nghĩa mọi license đã xử lý. |

Bảng này là oracle định tính, không dùng cùng implementation để sinh expected rồi tự so sánh với chính nó. Thực hành bằng cách che cột kết quả, tự giải thích tất cả hàng. Những ca dữ liệu lỗi phải giữ trạng thái hợp lệ, trả kết quả rõ ràng hoặc báo không chắc chắn theo từng contract. Không phải mọi hàng đều được model C chạy; một số là tình huống source review hoặc guest/board cần lập bằng chứng riêng. Bảng cuối bài phân biệt các mức kiểm.

## 13. Tình huống 1: Developer vá file trong output/target

### Prediction

Giả sử chỉ có điều kiện này: Developer vá file trong output/target. Kết quả dự kiến: Clean build có thể mất vá; đưa vào package/overlay đúng. Để giải thích phải truy lại khái niệm Buildroot & output domains, không chỉ nhớ đáp án. output tree là sản phẩm phát sinh, không source of truth.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Commit output/target là cách duy trì customization chuẩn.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Xóa riêng output test, reconstruct từ pinned config.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Xóa riêng output test, reconstruct từ pinned config.

## 14. Tình huống 2: Gateway compile bằng cc host trong image build

### Prediction

Giả sử chỉ có điều kiện này: Gateway compile bằng cc host trong image build. Kết quả dự kiến: Có thể sai target ABI; sửa dùng cross compiler. Để giải thích phải truy lại khái niệm br2-external & package, không chỉ nhớ đáp án. host build tools và target executable khác arch/ABI.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Compile không lỗi thì target chạy.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. file/readelf header so target architecture, ABI và interpreter.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. file/readelf header so target architecture, ABI và interpreter.

## 15. Tình huống 3: Yocto layer branch lệch release

### Prediction

Giả sử chỉ có điều kiện này: Yocto layer branch lệch release. Kết quả dự kiến: Dừng và kiểm layer compatibility/version. Để giải thích phải truy lại khái niệm Yocto layers & recipes, không chỉ nhớ đáp án. Metadata APIs và overrides, recipes có thể thay đổi.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: BitBake tự sửa mọi mismatch.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Kiểm revisions, layer dependencies, show-layers, parse.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Kiểm revisions, layer dependencies, show-layers, parse.

## 16. Tình huống 4: Chọn cho một appliance và BSP vendor

### Prediction

Giả sử chỉ có điều kiện này: Chọn cho một appliance và BSP vendor. Kết quả dự kiến: Dùng ADR với constraints, không mặc định. Để giải thích phải truy lại khái niệm Buildroot vs Yocto, không chỉ nhớ đáp án. Ecosystem và product ownership quan trọng hơn tên tool.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: So sánh công cụ chỉ bằng build time lần đầu.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. So supported board, maintenance, features, team và licenses.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. So supported board, maintenance, features, team và licenses.

## 17. Tình huống 5: Tên file ảnh giống nhưng bytes đổi

### Prediction

Giả sử chỉ có điều kiện này: Tên file ảnh giống nhưng bytes đổi. Kết quả dự kiến: Manifest khác; truy build inputs. Để giải thích phải truy lại khái niệm Reproducibility & manifest, không chỉ nhớ đáp án. Hash đọc bytes content, thứ tự names normalized.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Tên ảnh là build identity đủ.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Tạo changed fixture, assert SHA khác; missing file must fail.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Tạo changed fixture, assert SHA khác; missing file must fail.

## 18. Tình huống 6: READY xuất hiện trước identity hoặc CONFIG_MISSING

### Prediction

Giả sử chỉ có điều kiện này: READY xuất hiện trước identity hoặc CONFIG_MISSING. Kết quả dự kiến: Smoke fail. Để giải thích phải truy lại khái niệm Init & readiness, không chỉ nhớ đáp án. Readiness cần đúng build, thứ tự và error-free state.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Chỉ grep READY là đủ.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Test marker sequence độc lập, timeout và error.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Test marker sequence độc lập, timeout và error.

## 19. Tình huống 7: QEMU boot pass nhưng board chưa cắm

### Prediction

Giả sử chỉ có điều kiện này: QEMU boot pass nhưng board chưa cắm. Kết quả dự kiến: Guest PASS, hardware NOT RUN. Để giải thích phải truy lại khái niệm CI tiers & release gate, không chỉ nhớ đáp án. Emulator không mô phỏng mọi peripheral/timing/power.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Release đã vượt toàn bộ hardware gate.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Traceability hardware checks, board revision và logs riêng.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Traceability hardware checks, board revision và logs riêng.

## 20. Tình huống 8: legal-info có warning, SBOM thiếu custom package

### Prediction

Giả sử chỉ có điều kiện này: legal-info có warning, SBOM thiếu custom package. Kết quả dự kiến: Review và bổ sung metadata, không claim compliance. Để giải thích phải truy lại khái niệm Licenses & supply-chain evidence, không chỉ nhớ đáp án. Tool tạo evidence theo metadata, không thay review.

### Phân tích nhánh đúng và phản ví dụ

Nhận định dễ mắc: Tạo được tar SBOM nghĩa mọi license đã xử lý.. Kiểm lại bằng hợp đồng và đường thao tác, không dựa vào tên hàm hay thông báo thành công. Kiểm coverage, warnings, package origin và source/license obligations.

### Bài kiểm chứng

Tự dự đoán một input thay đổi đúng một điều kiện, rồi giải thích vì sao kết quả có thể khác. Ghi expected và actual nếu chạy, hoặc ghi rõ đây là source review. Không sửa oracle theo implementation. Kiểm coverage, warnings, package origin và source/license obligations.

## 21. Model đầy đủ và cách build

Đây là source hoàn chỉnh tải về trong gói labs. Mô hình offline giữ phạm vi nhỏ, có các assertion dương và âm; không chạy code kernel, không truy cập MMIO hoặc board thật. Các file dưới đây khớp chính xác source phân phối. Chú ý giới hạn của biến/struct, hàm xử lý và thứ tự gọi trong main: đây là nơi đặt oracle để chứng minh cả case sai.

### model.c


```c
/* Smoke marker contract only; no image boot. */
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>

struct smoke { bool expected, ready, error; };
static void feed(struct smoke *s,const char *line)
{
    if (!strcmp(line,"ELM_BUILD=fixture-v1")) s->expected=true;
    else if (!strcmp(line,"ELM_BUILD=other")) { s->expected=false; s->error=true; }
    else if (!strcmp(line,"ELM_READY=1") && s->expected && !s->error) s->ready=true;
    else if (!strcmp(line,"ELM_CONFIG_MISSING")) s->error=true;
}
static bool pass(struct smoke s) { return s.expected && s.ready && !s.error; }
int main(void)
{
    struct smoke a={0},b={0},c={0},d={0};
    feed(&a,"ELM_BUILD=fixture-v1"); feed(&a,"ELM_READY=1");
    assert(pass(a));
    feed(&b,"ELM_READY=1"); assert(!pass(b));
    feed(&c,"ELM_BUILD=fixture-v1"); feed(&c,"ELM_CONFIG_MISSING");
    feed(&c,"ELM_READY=1"); assert(!pass(c));
    feed(&d,"ELM_BUILD=other"); feed(&d,"ELM_READY=1"); assert(!pass(d));
    puts("PASS: expected build+readiness; missing config, mismatch and false marker rejected");
}
```

### manifest.py


```python
"""Offline deterministic artifact manifest; no downloads or image writes."""
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory

def manifest(root, names):
    result = {}
    for name in sorted(names):
        p = root / name
        if not p.is_file():
            raise FileNotFoundError(name)
        result[name] = hashlib.sha256(p.read_bytes()).hexdigest()
    return json.dumps(result, sort_keys=True, separators=(",", ":"))

def test():
    names = ["Image", "rootfs.ext4", "service.conf"]
    with TemporaryDirectory() as aa, TemporaryDirectory() as bb:
        a, b = Path(aa), Path(bb)
        for p in (a,b):
            for name in names:
                (p/name).write_text("fixture:" + name)
        expected=manifest(a,names)
        assert expected==manifest(b,list(reversed(names)))
        (b/"service.conf").unlink()
        try:
            manifest(b,names)
        except FileNotFoundError:
            pass
        else:
            raise AssertionError("missing artifact accepted")
        (b/"service.conf").write_text("changed")
        assert expected!=manifest(b,names)
        print("PASS: repeatable manifest, missing file and changed content detected")

if __name__ == "__main__":
    test()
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
	python3 manifest.py
clean:
	rm -f model
```





```bash
cd labs/t42
make check
```

Kết quả theo oracle: PASS: expected build+readiness; missing config, mismatch and false marker rejected; PASS: repeatable manifest, missing file and changed content detected. Chạy trong thư mục bản sao, không dùng quyền root. Nếu compiler báo warning/error, kiểm kiểu dữ liệu và phiên bản toolchain trước. Đừng gọi output host là đo hardware.

## 22. Walkthrough mã nguồn và negative test

### Đọc từ contract tới implementation

feed nhận toàn dòng marker chính xác, expected chỉ set khi fixture-v1, other tạo error, ready chỉ set nếu identity đã thấy và chưa error. pass là conjunction; main kiểm đúng build, ready trước identity, missing config và sai build. Production phải xử lý mọi unexpected build marker, duplicate run, EOF, timeout, log source identity và parser limits; model không tổng quát. manifest.py sort names, check is_file, read bytes, json.dumps sort_keys, test hai temp dirs giống nhau, reverse list, missing và changed. Đây là file fixture, không hashing image thực. Với image lớn cần streaming digest thay read_bytes; tên manifest phải lấy từ allowlist trusted.

Đọc từng assertion như một yêu cầu nhỏ. Trước khi chạy, so đáp án từ bảng và tự ghi trạng thái trước/sau. Dùng các biến trung gian để xác định đường lỗi. Trong copy đổi pass thành chỉ s.ready hoặc feed chấp nhận ready trước identity; assertion âm phải fail (chú ý missing marker/identity). Với manifest đổi hash content thành hash filename; test changed phải fail. Sửa lại, chạy cả hai.



```flow
Contract | Buildroot tạo hệ thống Linux hoàn chỉnh từ cấu hình và package metadata.
Implementation | Yocto/OpenEmbedded biểu diễn build graph bằng metadata, không chỉ script shell.
State | Chọn theo product, team và maintenance, không theo khẩu hiệu.
Verification | Boot tới shell là chưa đủ nếu gateway chưa sẵn sàng.
Regression | Negative test trong bản copy, chạy lại oracle độc lập
```

### Bảng chẩn đoán

| Điểm kiểm | Expected | Cách phân biệt |
|---|---|---|
| Developer vá file trong output/target | Clean build có thể mất vá; đưa vào package/overlay đúng | Xóa riêng output test, reconstruct từ pinned config. |
| Gateway compile bằng cc host trong image build | Có thể sai target ABI; sửa dùng cross compiler | file/readelf header so target architecture, ABI và interpreter. |
| Yocto layer branch lệch release | Dừng và kiểm layer compatibility/version | Kiểm revisions, layer dependencies, show-layers, parse. |
| Chọn cho một appliance và BSP vendor | Dùng ADR với constraints, không mặc định | So supported board, maintenance, features, team và licenses. |

Lưu log baseline, log lỗi và log khi sửa; sửa một điều kiện ở mỗi lượt. Nếu assertion không fail như mong muốn, xem test có chạy đúng binary vừa build không; so timestamp và hash hoặc clean build. Không thêm blind retry. Test phải kiểm state sau lỗi, không chỉ code trả về. Nếu oracle không bắt mutation, bổ sung test độc lập rồi mới sửa. Chỉ claim test đã thực sự chạy, không dùng output dự kiến làm actual. Model là dụng cụ cho contract, không đại diện performance, physical signal hay mọi trường hợp của implementation thật.

## 23. Lab 2 và lab 3: nối với môi trường thực

### Đọc source có mục tiêu

Lab 2: đọc Buildroot manual; sketch external tree gồm external.desc, Config.in, external.mk, configs/elm_defconfig, package/elm/Config.in và elm.mk; ghi file names và dependency graph. Nếu đã có checkout/version phù hợp và defconfig thật, lệnh định hướng: make O=/absolute/output BR2_EXTERNAL=/absolute/external elm_defconfig; make O=/absolute/output -j2; make O=/absolute/output legal-info. Không copy đường dẫn minh họa để chạy thiếu config. So output/host, staging, target, images. Với Yocto đã setup đúng release, source oe-init-build-env rồi bitbake-layers show-layers, bitbake -e elm-gateway (recipe phải tồn tại); bitbake image của project; kiểm tmp/deploy/images theo MACHINE. Lab 3: khi có kernel/rootfs và QEMU machine khớp T32, run smoke bounded theo hướng dẫn board, thu serial log và manifest, so identity/ready/errors cùng run. Chưa có environment thì viết CI pseudocode và chạy model; đánh dấu image/guest NOT RUN. Không ghi image vào đĩa vật lý.

Trước khi thực hiện, ghi version, configuration, tool và phạm vi truy cập. Dùng guest hoặc host phù hợp, chỉ trên bản sao hoặc môi trường đã chuẩn bị. Nếu thiếu artifact hoặc công cụ, đọc tài liệu, vẽ flow và đánh dấu guest pending. Không tự sinh log "đã chạy". Thu baseline, chọn một biến thay đổi, dự đoán output, ghi actual và lý do nếu sai. Luôn có đường trở về known-good.

### Kế hoạch sáu buổi

1. Lưu defconfig và các commit đã chọn. Ghi artifact, predicted/actual và giới hạn quan sát.
2. Đóng gói daemon tối thiểu vào image, ghi service startup. Ghi artifact, predicted/actual và giới hạn quan sát.
3. Tách job host test, guest boot và target thủ công. Ghi artifact, predicted/actual và giới hạn quan sát.
4. Viết smoke test chờ marker với timeout và log đầy đủ. Ghi artifact, predicted/actual và giới hạn quan sát.
5. Cố tình bỏ một file cấu hình trong bản test và xem CI bắt. Ghi artifact, predicted/actual và giới hạn quan sát.
6. Rebuild từ thư mục output mới, xác nhận các phiên bản. Ghi artifact, predicted/actual và giới hạn quan sát.

Khi xem source upstream, dùng tag đã nêu trong tài liệu. Tìm caller và config chứ không chỉ declaration. Nếu caller chạy trong context khác, điều kiện sử dụng và lifetime có thể khác model. Hãy viết một bảng giữa lớp học (fixture), host thực hiện, guest chạy source và board đo được. Không lấy kết quả từ tầng thấp hơn để thay bằng chứng ở tầng cao hơn. Lab 3 ưu tiên review, checklist và evidence plan.

## 24. Debugging scenario và root cause analysis

Đặt bài toán: legal-info có warning, SBOM thiếu custom package. Một đồng nghiệp đưa ra lời giải nhanh: Tạo được tar SBOM nghĩa mọi license đã xử lý.. Đừng chấp nhận chỉ vì lời giải nghe hợp lý. Tool tạo evidence theo metadata, không thay review.



```flow
Symptom | legal-info có warning, SBOM thiếu custom package
Hypothesis | Tạo được tar SBOM nghĩa mọi license đã xử lý.
Contract | Review và bổ sung metadata, không claim compliance
Discriminator | Kiểm coverage, warnings, package origin và source/license obligations.
Regression | Trong copy đổi pass thành chỉ s.ready hoặc feed chấp nhận ready trước identity; assertion âm phải fail (chú ý missing marker/identity). Với manifest đổi hash content thành hash filename; test changed phải fail. Sửa lại, chạy cả hai.
Evidence | Ghi giới hạn host, guest và hardware
```

### RCA chuyên nghiệp

Lập timeline gồm điều kiện ban đầu, event, observed state và thời điểm phát hiện lỗi. Chia giả thuyết theo lớp: dữ liệu đầu vào, policy, implementation, môi trường và quan sát. Một giả thuyết có thể bị bác khi có dấu vết không phù hợp. Chọn phép thử rẻ nhất và ít tác động nhất trước; nếu không được phép trên thiết bị thật, dùng model/guest. Sau khi tái hiện, sửa nhỏ nhất có thể, kiểm regression và mở rộng test biên. Đừng đưa raw log chứa dữ liệu nội bộ lên AI. Báo điều chưa biết thay vì gán nguyên nhân chắc chắn.

Thử viết RCA trong năm câu: triệu chứng; expected contract; bằng chứng; root cause giả định đã/ chưa kiểm; kế hoạch xác minh. Nếu thông tin còn thiếu phải nói rõ. Nếu thực nghiệm không tái hiện, không sửa nhiều phần để "chữa" một lỗi chưa hiểu.

## 25. Engineering Mindset – Tư duy kỹ sư

### Challenge độc lập

Viết external-tree skeleton/Yocto layer sketch, build identity contract và CI matrix có timeout, negative smoke cases và mandatory gate. Thêm test marker lặp/wrong identity và Python manifest large file streaming; nếu có guest artifacts thì kiểm actual hashes và boot, không tự nhận đã chạy.

Tự giải thích trước khi dùng AI. Hãy lập bảng input, condition, state before/after, return code, side effects và independent oracle. Đọc official reference đúng version. Sau mỗi test negative, giữ log và sửa một yếu tố, xác nhận hành vi cũ không bị phá. Một bản giải thích tốt phải nói tại sao cơ chế tồn tại, vấn đề được giải quyết, giả định, điều có thể sai và cách verify. Khi đổi từ mô hình sang phần cứng thật, nêu điều kiện chưa kiểm: thực thi đúng architecture, thiết bị, scheduler, timing, memory hoặc artifact.

### Review một câu trả lời AI sai

Tar thư mục output/target là phương pháp luôn tương đương rootfs image. Yêu cầu AI nêu caller, source/tag và phép kiểm phản chứng; không yêu cầu chỉ đưa patch. Kiểm độc lập qua Kiểm build config, actual images list, toolchain tuple, filesystem format, artifact manifest.. Sau đó review thêm giả định cuối chương: SBOM có nghĩa image không có lỗi và đã tuân thủ pháp lý. Kết quả review cần bao gồm việc AI đã bỏ qua boundary nào, liệu có negative test, có thể chịu lỗi hay không, và điều kiện nào chưa có evidence. Không gửi code/log công ty. Trong Guided Mode chỉ xem hint thứ nhất khi đã có prediction; trong Independent Mode cố hoàn thành không solution. Trong AI-Assisted Mode dùng prompt mô-đun và đối chiếu thực nghiệm.

## 26. Phỏng vấn, tự kiểm tra và bước tiếp

### Câu hỏi kỹ thuật

1. Giải thích Buildroot & output domains bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Toolchain target/host khác nhau; output/host chứa công cụ host và cross toolchain, staging symlink tới target sysroot (headers/libs), target là tree gần rootfs chưa thích hợp deploy trực tiếp, images chứa artifact deploy theo config. O= tách build products khỏi source; clean build khi đổi ABI/toolchain hoặc để chứng minh tái lập.
2. Giải thích br2-external & package bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: br2-external có external.desc, Config.in, external.mk; configs chứa defconfig, package/gateway chứa Config.in và gateway.mk; source có version/site/hash hoặc phương án local development rõ. generic-package khai báo bước build/install cho project không dùng infra chuyên biệt; dùng TARGET_CC, TARGET_CFLAGS và TARGET_DIR phù hợp, không dùng cc host cho executable target.
3. Giải thích Yocto layers & recipes bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: BitBake xử lý recipe .bb, append .bbappend, class, layer.conf và config MACHINE/DISTRO. Tasks như fetch/unpack/patch/configure/compile/install/package/image theo recipe và class; dependencies, task signatures và sstate hỗ trợ reuse. Layer priority và overrides ảnh hưởng metadata; dùng branch release tương thích.
4. Giải thích Buildroot vs Yocto bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Buildroot hợp image appliance tương đối nhỏ, full-image update và ít biến thể; Yocto hỗ trợ metadata/layer ecosystem, package manifests, nhiều product và policy phức tạp, đổi lại graph/resources/learning cost. Cả hai có khả năng tạo image; khả năng update và packaging tùy thiết kế, không tự có OTA an toàn.
5. Giải thích Reproducibility & manifest bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Pin source versions/commits, hashes, dependencies, host environment/container, config, locale và reproducible build flags nếu support; SOURCE_DATE_EPOCH hỗ trợ nhưng không tự bảo đảm deterministic. SHA-256 so bytes của từng artifact; manifest giống nhau sau hai independent builds là bằng chứng trong điều kiện đã ghi; hash không xác minh tính đúng/chữ ký hay license.
6. Giải thích Init & readiness bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Init system khởi động service theo dependencies; process lifecycle, config validation, permission, sensor/storage availability và service health quyết định readiness. Marker phải đến từ real check của service/harness, chứa build ID; không coi chuỗi in tùy ý là nguồn tin production hoặc authentication.
7. Giải thích CI tiers & release gate bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Unit job host compile warnings/test negative, image job pin toolchain/build metadata, guest job boot bounded QEMU matching architecture và artifacts, hardware job riêng nếu có board và quyền. Pipeline publish artifacts + logs + manifest; fail khi tiêu chí không đạt, ghi SKIPPED explicitly. Cache chỉ tăng tốc, clean rebuild test tái lập.
8. Giải thích Licenses & supply-chain evidence bằng ví dụ, chỉ ra một ngộ nhận và một phép kiểm: Buildroot make legal-info thu license/source/manifest theo package metadata và giới hạn documented, không tự là ý kiến pháp lý; Yocto có SPDX generation tùy release/config, SBOM là danh sách components/provenance hỗ trợ review. Pin source, lưu checksum và review package update; không đặt secrets vào image hoặc build logs.

### Checklist kiến thức

- Buildroot external tree, defconfig, packages and toolchain
- Kernel/DTB/rootfs/image pipeline, init and service integration
- Yocto layers, recipes, BitBake and machine/distro concepts
- Compare build systems, artifact versioning and reproducibility
- CI builds, caching, licenses/SBOM and smoke tests
- QEMU boot, manifest and reproducible release image

### Tóm tắt

Buildroot & output domains: Buildroot tạo hệ thống Linux hoàn chỉnh từ cấu hình và package metadata.; br2-external & package: Giữ customization của gateway bên ngoài source Buildroot.; Yocto layers & recipes: Yocto/OpenEmbedded biểu diễn build graph bằng metadata, không chỉ script shell.; Buildroot vs Yocto: Chọn theo product, team và maintenance, không theo khẩu hiệu.; Reproducibility & manifest: Build identity phải nối source/config/toolchain/artifact với kết quả test.; Init & readiness: Boot tới shell là chưa đủ nếu gateway chưa sẵn sàng.; CI tiers & release gate: CI giảm regression bằng evidence, không tự chứng minh đủ mọi target.; Licenses & supply-chain evidence: Release không chỉ là file image; cần provenance và thông tin license..

Bước tiếp theo: P5 • thu và lưu mẫu. Không bỏ qua kiến thức chỉ vì đã qua quiz. Thực hành giải thích không nhìn tài liệu, ôn flashcards sau 1/3/7 ngày, ghi câu chưa chắc trong notebook. Tài liệu gốc ở cuối bài, bao gồm tài liệu subsystem và source theo version. Nếu một link được cập nhật, tìm cùng tag chứ không tự suy behavior từ nhánh mới. Giữ mã nguồn, output và số liệu thực nghiệm riêng.
