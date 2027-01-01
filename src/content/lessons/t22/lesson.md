## 1. Từ DTS đúng cú pháp đến một thiết bị chạy đúng

Trong T21 bạn đã học cách đọc node, property, reg, ranges và phandle. Bây giờ đặt mình vào vai người chịu trách nhiệm bring-up: một kỹ sư gửi bản vá thêm sensor, build DTB thành công, nhưng khi boot thì driver báo thiếu property. Người khác đổi một file DTS và khẳng định đã sửa, nhưng log không thay đổi. Cả hai đều có thể đúng về phần việc của mình và sai về toàn hệ thống. DTB biên dịch được chỉ cho biết biểu diễn nhị phân hợp lệ ở mức compiler kiểm tra; chưa chứng minh hợp đồng giữa driver và hardware đúng. File DTB trong thư mục build cũng chưa chắc được firmware chọn.

Trong bài này hãy phân biệt ba câu hỏi: mô tả này có hình thức đúng không, có tuân thủ binding không, và chính kernel đang dùng dữ liệu nào? Mỗi câu hỏi cần một bằng chứng khác nhau. Khi kết thúc bạn phải tự đọc binding, tạo ca hợp lệ và không hợp lệ, nhận ra bit/cell trong live tree, kiểm tra overlay đối với bản sao DTB và xác định nguyên nhân khi image chạy không phải image dự kiến. Đọc lại T21 trước nếu chưa quen với big-endian và parent cells. Lab không yêu cầu GPIO thật, không viết vào cây firmware và dùng fixture học tập không có giá trị như DTB của board.

## 2. Mental model: một hợp đồng nhiều tầng

Binding không phải driver code; nó quy định tên, kiểu, số lượng, quan hệ và ngữ nghĩa property để nhiều implementation có thể hiểu một thiết bị. DTS không phải binding mà là một instance của các quy định đó. DTB lưu giá trị nhị phân; device driver đọc thông qua OF hoặc firmware-node API. Một schema có thể buộc property là số trong một khoảng, nhưng không thể tự đo đường mạch để biết số đó phù hợp với sensor đang hàn hay không. Vì vậy schematic, documentation của SoC và acceptance test vẫn là nguồn bằng chứng độc lập.

```flow
Schematic + datasheet | Danh tính và giới hạn của thiết bị trên đúng revision
Binding | Quy tắc tương thích giữa mô tả và phần mềm
DTS / DTSI | Instance cụ thể, cấu hình wiring và provider
dtc + dt-schema | Kiểm tra cấu trúc và ràng buộc có thể máy hóa
Firmware / bootloader | Chọn DTB, có thể thực hiện fixup
Linux live OF tree | Những gì kernel thực sự đang quan sát
Subsystem + driver + measurement | Hành vi thực và bằng chứng cuối
```

### Câu hỏi phân tầng

Nếu property tên sai nhưng driver có fallback hợp lệ thì build vẫn có thể chạy; lỗi có thể bị giấu. Nếu giá trị active-low sai trong giới hạn schema, cả compiler và validator có thể đều xanh nhưng LED tác động ngược. Không sử dụng một bước kiểm tra thành công để suy ra mọi tầng đều đúng.

## 3. DTC kiểm gì và không kiểm gì?

dtc đọc ngữ pháp DTS, ghép tham chiếu và phát hiện nhiều lỗi cấu trúc. Ví dụ tham chiếu label không tồn tại, một số trường reg có kích cỡ không phù hợp, trùng node hoặc unit address không khớp kiểu khai báo. Một cảnh báo có thể là dấu hiệu của vấn đề thực sự; không tắt warning hàng loạt chỉ để build sạch. Nhưng dtc không có hợp đồng đặc thù cho mọi sensor. Một property tùy ý như edu,build-id có thể không xuất hiện mà file vẫn parse bình thường. Compiler không biết driver của ta yêu cầu property đó.

| Câu hỏi | Công cụ | Bằng chứng |
|---|---|---|
| File có biên dịch được không? | dtc / kernel build | DTB sinh ra, warnings |
| Binding có hợp lý không? | dt-doc-validate / dt_binding_check | lỗi meta-schema, examples |
| Node thỏa hợp đồng không? | dt-validate / dtbs_check | diagnostics theo schema |
| Boot dùng giá trị nào? | live OF tree | property đọc ở guest |
| Sensor chạy đúng không? | driver, measurement | kết quả thực nghiệm |

Có một tinh tế: kernel DTS thường dùng C preprocessor, include header dt-bindings và macro. Gọi dtc trực tiếp cho file phức tạp có thể thất bại vì thiếu bước này; dùng make dtbs trong đúng kernel tree. Lab nhỏ không dùng CPP, nên dtc trực tiếp đủ. Nếu gặp lỗi cú pháp không vội sửa semantics; đầu tiên thu exact command, tool version và file input.

## 4. Đọc binding như đọc API contract

Tìm node tương ứng trước: giá trị compatible thường là chuỗi dạng vendor,model và có thể là danh sách ưu tiên từ đặc thù đến tổng quát. Trong Linux tree, Documentation/devicetree/bindings chia theo subsystem: gpio, leds, iio, serial, clock, regulator và nhiều nhóm khác. Tìm chuỗi compatible ở thư mục phù hợp, mở file YAML, xem các tham chiếu $ref, các schema cha và example. Đọc property nào required, property nào optional và default có thực sự là mặc định driver triển khai không. Đặc biệt đừng coi example là danh sách đầy đủ các khả năng.

```bash
# Trong kernel source v6.12 đã được chuẩn bị:
git grep -n 'gpio-leds' -- Documentation/devicetree/bindings/leds
sed -n '1,220p' Documentation/devicetree/bindings/leds/leds-gpio.yaml
```

Binding gpio-leds mô tả container compatible và child LED có mapping GPIO; nhiều thuộc tính chung được chia sẻ với LED common schema. Đọc cả schema được $ref chỉ tới thay vì tự đoán active-low là property riêng. Cờ GPIO thường là specifier theo controller và cờ từ dt-bindings. Sau đó dùng git grep trong drivers/leds để tìm driver, function đọc fwnode, handling lỗi. Đây là kỹ năng đọc qua các lớp, không phải bài tập thuộc tên file. Nếu đang ở version khác, kiểm tra tên file và đường dẫn thực tế.

## 5. YAML schema: cấu trúc, kiểu, ràng buộc

Một schema Device Tree trong kernel dùng JSON Schema vocabulary biểu diễn bằng YAML cùng các quy ước dt-schema. $id xác định danh tính schema, $schema xác định meta-schema. properties miêu tả thuộc tính; required liệt kê những tên phải hiện diện. const dùng cho một giá trị, enum cho danh sách cho phép, minimum và maximum ràng buộc số. Với arrays, minItems/maxItems và items có ý nghĩa số phần tử và thứ tự; dt-schema biến đổi representation thô của DT để phục vụ đối chiếu. Không đoán kiểu JSON chỉ từ hình thức viết DTS.

```yaml
properties:
  compatible:
    const: edu,elm-marker
  edu,build-id:
    $ref: /schemas/types.yaml#/definitions/uint32
    minimum: 1
    maximum: 999
required:
  - compatible
  - edu,build-id
additionalProperties: false
```

Không copy snippet này vào patch production: đây chỉ là phần ràng buộc của fixture. Full schema ở phần lab. Với properties lồng nhau cần schema cho node con; additionalProperties: false giới hạn property không được mô tả trong scope đó, còn unevaluatedProperties: false có thể phù hợp khi schema lấy thêm constraint từ subschema qua $ref/allOf. Đọc hướng dẫn kernel để chọn đúng cơ chế. Dùng thêm if/then/else khi biến thể chip yêu cầu khác nhau. Việc viết "description" có giá trị lớn: kỹ sư đọc cần biết đơn vị, giới hạn, ý nghĩa giá trị và lý do contract tồn tại.

## 6. Compatible, vendor prefix và tương thích lâu dài

Tên compatible không phải tên file driver cũng không phải tên product marketing. Nó biểu diễn interface phần cứng để phần mềm chọn cách vận hành. Ví dụ thiết bị thế hệ B có thêm tính năng nhưng vẫn tương thích register layout với A có thể khai báo hai chuỗi theo thứ tự đặc thù rồi fallback nếu binding cho phép. Nếu B đổi semantics thanh ghi gây nguy hiểm khi driver A dùng, thêm fallback sai là bug. Một firmware cũ chứa DTB có thể chạy với kernel mới; vì thế không thay đổi ý nghĩa của property đã công bố tùy tiện. Binding review cần nhìn cả forward/backward compatibility, không chỉ source cùng commit.

Thông thường Linux DT vendor prefix có danh sách quản lý riêng. Prefix edu và thiết bị elm-marker trong lab không phải phần cứng upstream; không gửi patch sử dụng tên giả như thật. Schema local giúp hiểu required và range chứ không chứng minh đã qua maintainer review. Nếu schema thật mới, xác minh prefix, compatible và thiết bị từ tài liệu vendor trước. Không thêm một property chỉ để tránh viết driver đúng abstraction. Ví dụ driver A cần delay do yêu cầu điện của board, kiểm binding xác định delay có phải hardware constraint hay policy software. Nếu policy thuần phần mềm, có thể cần interface khác thay vì property DT. Bảo tồn ABI là trách nhiệm dài hạn.

## 7. Cells không phải chuỗi hay số native-endian

Một property trong Flattened Device Tree là byte sequence có length. Cú pháp `<42>` mã hóa một cell 32 bit big-endian. Trên machine little-endian, đọc bốn byte trực tiếp vào uint32_t có thể cho giá trị sai. Đừng tin kết quả của od -tu4 mặc định native endian như thể đó là số DT. Đọc hex từng byte rồi dịch bit. Compatible string là chuỗi được kết thúc bằng NUL; danh sách compatible có nhiều chuỗi NUL-separated; boolean property có thể có length 0 và presence là ý nghĩa, không phải số 0/1 mặc định.

```formula
Decode cell :: value = (b0 << 24) + (b1 << 16) + (b2 << 8) + b3 :: Mỗi byte từ 0 đến 255, dịch với kiểu uint32_t trước
42 :: 0x00 × pow(256;3) + 0x00 × pow(256;2) + 0x00 × 256 + 0x2A = 42 :: Byte cuối 0x2A, không phải 0x2A000000
```

| Property | Dữ liệu | Cách đọc |
|---|---|---|
| compatible | edu,elm-marker + NUL | chuỗi, kiểm list nếu có |
| edu,build-id | 00 00 00 2a | một cell BE |
| empty boolean | 0 byte | kiểm presence |
| reg | một hoặc nhiều cells | dựa parent |

Không giải mã reg từ số cell cố định nếu binding và parent không nói như vậy. Kernel of_property_read_u32 và device_property_read_u32 giúp tránh thao tác endian trực tiếp khi đọc loại property thích hợp; nhưng vẫn cần kiểm số lượng/độ dài khi contract yêu cầu chính xác.

## 8. Phân biệt original FDT và live tree

Bootloader chọn DTB theo board ID, boot configuration, environment hoặc build recipe. Nó có thể patch /chosen để truyền bootargs, memory layout hoặc thêm data dành riêng cho boot hiện tại. Linux nhận FDT, unflatten tạo cấu trúc device_node, property trong bộ nhớ; về sau có thể thay đổi do API overlay hay cơ chế dynamic phù hợp cấu hình. Live tree phản ánh cây OF hiện tại, không nhất thiết byte-for-byte bằng file DTB ban đầu. Một số kernel export /sys/firmware/fdt là blob gốc nếu hỗ trợ; đường dẫn này không phải phổ quát, cũng không đảm bảo phản ánh overlay runtime.

```flow
DTB trên build host | ID và checksum kèm manifest
Boot medium | Bản sao thực sự firmware có thể chọn
Bootloader | Chọn và fixup FDT
Kernel unflatten | Tạo live device_node/property
sysfs OF tree | Đọc property, kiểm ID, node status
Driver | Dùng OF API, log, kiểm chức năng
```

### Tại sao marker có ích?

Chọn một property marker riêng ở node synthetic, gắn unique số cho mỗi version. Đọc marker ở guest chứng minh thuộc tính cụ thể đó đã đi tới live tree; không chứng minh toàn bộ file, driver hay kernel version đều đúng. Hash file trên boot medium và log bootloader bổ sung bằng chứng. Với production nên dùng build metadata có quy trình quản lý và binding hợp lệ, không tự thêm node tùy tiện vào mỗi board.

## 9. Khảo sát live tree chỉ đọc

Không dùng printf hoặc cat cho mọi property vì terminal có thể không hiện byte NUL. Các directory ứng với node, file ứng với property. Nếu guest boot không dùng Device Tree, đường dẫn có thể vắng; điều đó không có nghĩa Linux bị lỗi. Trên Linux x86 ACPI có thể là cơ chế chính. Một embedded system cũng có thể ẩn hoặc không mount sysfs.

```bash
base=/sys/firmware/devicetree/base
test -d "$base" && ls "$base"
# Chỉ chạy nếu đã boot guest có marker từ bài này.
od -An -tx1 "$base/elm-marker/edu,build-id"
tr '\000' '\n' < "$base/elm-marker/compatible"
# Optional, nếu dtc hỗ trợ input fs:
dtc -I fs -O dts -o live.dts "$base"
```

Ví dụ expected nếu marker đúng: od cho bốn byte 00 00 00 2a. tr in chuỗi edu,elm-marker. dtc -I fs tạo representation mới để phân tích, không phục hồi comment, label gốc hay macro CPP; thứ tự property có thể thay đổi. Đừng diff text nguyên file rồi kết luận khác hardware. Trước hết chọn tập observable properties, chuẩn hóa kiểu rồi so sánh từng giá trị. Nếu đường dẫn root không có marker, kiểm DTB được chọn, overlay đã apply hay chưa, parent path có thay đổi hay không. Không tạo file trong sysfs, không copy DTB giả vào /boot của host.

## 10. Overlay: biến đổi cây, không phải firmware executable

Overlay là tập fragment thay đổi một cây base: bổ sung node, ghi đè property, hoặc thêm liên kết. DTS plugin thường có /plugin/; fragment target có thể dùng label từ base hoặc target-path. Dtc -@ tạo symbol metadata cho base và overlay. Khi dùng &mark trong overlay, compiler chưa biết phandle thật của base; sinh fixup để resolver tìm symbol, cập nhật reference. Local fixup giúp điều chỉnh phandle nội bộ overlay khi số phandle xung đột với base. Phandle là identity trong cây chứ không phải địa chỉ memory. Không hardcode 1 hay 2 vì nhìn thấy con số đó qua decompile.

```flow
Base DTB (-@) | __symbols__ map label sang path
Plugin overlay | Fragment và __fixups__ / __local_fixups__ khi cần
Resolver | Tìm target, remap phandle, sửa reference
Merged tree | Node/property đã cập nhật
Consumer | Phải được tạo/bind đúng cơ chế của hệ thống
```

Offline overlay dùng fdtoverlay tạo file DTB mới, có thể kiểm riêng trước boot. Kernel runtime overlay dùng cơ chế in-kernel theo config và subsystem. Không mặc định mọi distro có configfs overlay interface; không coi việc ghi file overlay là thao tác an toàn. Runtime overlay có thể khiến device được tạo hoặc xóa và trigger probe/remove. Driver đang giữ pointer vào node/property của overlay phải tuân thủ lifetime; removal có dependency và constraints. Trong bài chỉ dùng offline, không xóa thiết bị runtime.

## 11. Thứ tự overlay và xung đột

Nếu overlay A set edu,build-id thành 43 rồi B set 44, kết quả thường phụ thuộc thứ tự apply đối với cùng property, miễn các target và fixup hợp lệ. Nếu B tham chiếu node chỉ A tạo, apply B trên base gốc không có target sẽ thất bại. Không xem overlay như phép cộng giao hoán. Một overlay có thể hợp lệ về cú pháp nhưng để lại trạng thái tree vi phạm binding hoặc wiring. Validation nên chạy cả trên merged artifact. Đọc property sau mỗi lần merge chứ không chỉ hash dtbo.

```formula
Non-commutative :: B(A(T)) ≠ A(B(T)) :: Hai overlay cùng sửa một property có thể cho kết quả khác nhau
Marker sequence :: 42 → 43 → 44 :: Base rồi hai overlay theo thứ tự đã chọn
```

Thử suy nghĩ trường hợp hai overlay cùng bật GPIO consumer sử dụng một pin. Hai node đều chứng minh binding đúng nhưng phần cứng không thể đồng thời cấp độc quyền line; probe có thể trả -EBUSY. Binding không phải solver toàn board cho mọi resource conflict. Cần inventory pinmux và dependency từ nhiều node. Trong production mỗi overlay cần danh tính target board, version dependency, ordering và regression tests. Thử apply offline vào bản sao trước, giữ bản base checksum. Nếu công cụ thất bại, không sử dụng output dở dang; tạo file mới và kiểm tra exit status.

## 12. Lab: bộ điều kiện marker và schema hoàn chỉnh

Fixture nhỏ mô tả marker nguyên 1..999, yêu cầu compatible đúng. Hai file DTS khác nhau một property để tách syntax khỏi schema. Không giả lập register, interrupt, clock; fixture này chỉ minh họa data contract. Đọc source để dự đoán DTB compile và expected validation trước khi chạy.

**marker.dts**

```dts
/dts-v1/;
/ {
    model = "ELM teaching fixture (not bootable)";
    compatible = "edu,marker-board";
    #address-cells = <1>;
    #size-cells = <1>;
    mark: elm-marker {
        compatible = "edu,elm-marker";
        edu,build-id = <42>;
    };
};
```

**missing.dts**

```dts
/dts-v1/;
/ {
    model = "ELM teaching fixture (not bootable)";
    compatible = "edu,marker-board";
    #address-cells = <1>;
    #size-cells = <1>;
    elm-marker {
        compatible = "edu,elm-marker";
    };
};
```

**edu,elm-marker.yaml**

```yaml
# SPDX-License-Identifier: (GPL-2.0-only OR BSD-2-Clause)
%YAML 1.2
---
$id: http://devicetree.org/schemas/misc/edu,elm-marker.yaml#
$schema: http://devicetree.org/meta-schemas/core.yaml#
title: Synthetic ELM marker for learning
maintainers:
  - ELM example <elm@example.invalid>
description: |
  Educational marker, not an upstream hardware binding or a real device.
properties:
  compatible:
    const: edu,elm-marker
  edu,build-id:
    description: Numeric teaching release marker.
    $ref: /schemas/types.yaml#/definitions/uint32
    minimum: 1
    maximum: 999
required:
  - compatible
  - edu,build-id
additionalProperties: false
```

Nếu marker.dts có root compatible model synthetic, schema upstream khác có thể báo vendor hoặc root properties khi dùng toàn bộ cây: tập trung diagnostics chính xác dành cho edu,elm-marker, không bỏ qua cảnh báo trong sản phẩm. Dùng dt-schema phiên bản phù hợp với Linux tree, đọc help từng công cụ. Full schema ví dụ chỉ phục vụ học, chưa được upstream certify. Khi kiểm thử negative case, dự đoán lỗi required; nếu lại thiếu meta-schema dependency, đó là lỗi công cụ, không phải chứng minh negative case đúng. Khi tất cả fixture đều đỏ vì một lỗi setup, kết quả không có giá trị. Cần ít nhất một positive test hợp lệ và một negative test lỗi đúng nguyên nhân, cùng command và schema.

## 13. Workflow kiểm tra binding trong kernel source

Linux có hai target bổ sung nhau. dt_binding_check kiểm YAML binding và examples, kể cả meta-schema; dtbs_check validate DTB được build. Schema lỗi có thể bị bỏ qua ở bước kiểm DTB, do đó phải chạy binding check trước. Dùng DT_SCHEMA_FILES khoanh vùng khi phát triển, sau đó thực hiện kiểm rộng hơn ở tree/board thích hợp. dtbs cần ARCH và config/toolchain đúng với target. Đừng copy lệnh ARM64 để chạy cho một ARM32 board. Đường dẫn và cấu hình phải chọn theo board thật.

```bash
# Ví dụ từ repo kernel, chỉ kiểm binding thật đã đọc:
make dt_binding_check DT_SCHEMA_FILES=leds/leds-gpio.yaml
# Chọn ARCH, CROSS_COMPILE và config thích hợp trước khi build target:
make ARCH=arm dtbs_check DT_SCHEMA_FILES=leds/leds-gpio.yaml
```

Mục tiêu là đọc diagnostic gồm path node, property, giá trị, constraint và schema. Khi sửa một property, test lại ca previously valid để tránh mở rộng/hạn chế không chủ ý. Nếu schema đã thay đổi interface cho board khác, review cùng maintainers. Tại host thiếu dtschema, ghi trạng thái "chưa kiểm schema" thay vì cho rằng dtc tương đương. Đường dẫn binding có thể khác theo kernel; dùng git grep. Công cụ dt-schema có dependencies Python và dtc phù hợp; môi trường cài đặt riêng giúp tránh thay đổi system Python.

## 14. Lab 1: kiểm cú pháp và validation có đối chứng

Giải nén labs.zip (nút tải lab), vào labs/t22. Chạy bộ host C riêng trước hoặc chuẩn bị dtc rồi chạy script. Shell sau tự tạo thư mục riêng và xóa đúng thư mục temporary của nó. Không cài output vào /boot. Bạn cần dtc, fdtget, fdtoverlay cùng package device-tree-compiler ở nhiều distro. Nếu máy không có chúng, script không thể thực hiện, ghi rõ điều đó.

```bash
#!/bin/sh
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
dtc -@ -I dts -O dtb -o "$tmp/base.dtb" marker.dts
dtc -I dts -O dtb -o "$tmp/missing.dtb" missing.dts
dtc -@ -I dts -O dtb -o "$tmp/change.dtbo" change.dtso
fdtoverlay -i "$tmp/base.dtb" -o "$tmp/merged.dtb" "$tmp/change.dtbo"
test "$(fdtget -t u "$tmp/base.dtb" /elm-marker edu,build-id)" = 42
test "$(fdtget -t u "$tmp/merged.dtb" /elm-marker edu,build-id)" = 43
if fdtget -t u "$tmp/missing.dtb" /elm-marker edu,build-id; then exit 1; fi
echo 'PASS: compile syntax, missing required property, offline overlay'
```

```bash
make dt-check
# Tùy chọn: khi đã cài công cụ dtschema phù hợp
dt-doc-validate edu,elm-marker.yaml
dt-mk-schema -j edu,elm-marker.yaml > /tmp/elm-marker-schema.json
dtc -I dts -O dtb -o /tmp/elm-good.dtb marker.dts
dtc -I dts -O dtb -o /tmp/elm-bad.dtb missing.dts
dt-validate -s /tmp/elm-marker-schema.json -l edu,elm-marker /tmp/elm-good.dtb
dt-validate -s /tmp/elm-marker-schema.json -l edu,elm-marker /tmp/elm-bad.dtb
```

Expected: cả hai DTB compile. fdtget của missing lỗi do property vắng. Nếu schema tooling chạy đúng, ca negative báo required; positive không báo lỗi marker. Đọc diagnostic, không chỉ kiểm exit code của dt-validate vì tool version có thể in lỗi mà không trả nonzero như mong muốn. Lưu input và output. Nếu schema dependency không cài, thử ghi chính xác lệnh thiếu; không thay bằng lệnh echo PASS.

## 15. Lab 2: overlay offline và truy target

Overlay change.dtso tham chiếu label mark trong base, set giá trị mới. Base phải có __symbols__ tương ứng vì compile -@; nếu loại bỏ symbols, overlay dùng label ngoài khó resolve. Target-path "/" trong guest-marker.dtso tránh phụ thuộc label cụ thể của board nhưng vẫn cần một base hợp lệ. Đọc cả hai file dưới đây.

```dts
/dts-v1/;
/plugin/;
&mark {
    edu,build-id = <43>;
};
```

```dts
/dts-v1/;
/plugin/;
&{/} {
    elm-marker {
        compatible = "edu,elm-marker";
        edu,build-id = <42>;
    };
};
```

```bash
work=$(mktemp -d)
dtc -@ -I dts -O dtb -o "$work/base.dtb" marker.dts
dtc -@ -I dts -O dtb -o "$work/overlay.dtbo" change.dtso
fdtoverlay -i "$work/base.dtb" -o "$work/merged.dtb" "$work/overlay.dtbo"
fdtget -t u "$work/base.dtb" /elm-marker edu,build-id
fdtget -t u "$work/merged.dtb" /elm-marker edu,build-id
sha256sum "$work/base.dtb" "$work/merged.dtb"
```

Expected 42 và 43; checksum khác. Bản base giữ nguyên. Đọc overlay qua dtc -I dtb -O dts để xem fragment/fixups. Thử tạo base bỏ -@ trên file riêng, apply cùng overlay và giải thích error target resolve; phụ thuộc compiler và base nên kiểm actual. Cũng thử đổi target path sang node không tồn tại, không ghi vào output đang tốt. Khi copy lệnh ở trên, work phải là thư mục mới của chính bạn; không dùng một tên output chung mà script khác đang sử dụng.

## 16. Lab 3: đọc property bằng C, xử lý input xấu

Trong thực tế bạn thường chỉ cần OF API trong kernel; trên userspace muốn xác minh artifact có thể đọc sysfs binary. Chương trình marker.c nhận root và expected ID, giới hạn length, kiểm compatible NUL chính xác, decode big-endian bằng kiểu unsigned. Nó là checker chuyên biệt, không phải parser FDT hoàn chỉnh. Giá trị hợp lệ về range nhưng khác expected vẫn phải báo fail, bởi mục tiêu không chỉ là "đúng kiểu" mà là đúng bản triển khai. Root test do bạn tự tạo. Không yêu cầu chạy privileged.

```c
/* Read only: validate a teaching node in a supplied tree directory. */
#include <errno.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int exact(const char *root, const char *prop, unsigned char *b, size_t n)
{
    char path[4096];
    int len = snprintf(path, sizeof path, "%s/elm-marker/%s", root, prop);
    if (len < 0 || (size_t)len >= sizeof path)
        return -1;
    FILE *f = fopen(path, "rb");
    if (!f)
        return -1;
    size_t got = fread(b, 1, n, f);
    int extra = fgetc(f);
    int ok = got == n && extra == EOF && !ferror(f);
    if (fclose(f))
        ok = 0;
    return ok ? 0 : -1;
}

int main(int argc, char **argv)
{
    static const char compatible[] = "edu,elm-marker";
    unsigned char type[sizeof compatible], bytes[4];
    if (argc != 3 || !argv[2][0] || argv[2][0] == '-') {
        fprintf(stderr, "usage: marker TREE EXPECTED_DECIMAL_ID\n");
        return 2;
    }
    for (const char *p = argv[2]; *p; ++p)
        if (*p < '0' || *p > '9')
            return 2;
    char *end;
    errno = 0;
    unsigned long expected = strtoul(argv[2], &end, 10);
    if (errno || *end || expected < 1 || expected > 999)
        return 2;
    if (exact(argv[1], "compatible", type, sizeof type) ||
        memcmp(type, compatible, sizeof type) ||
        exact(argv[1], "edu,build-id", bytes, sizeof bytes)) {
        fprintf(stderr, "FAIL: marker missing or malformed\n");
        return 1;
    }
    uint32_t id = ((uint32_t)bytes[0] << 24) | ((uint32_t)bytes[1] << 16)
                | ((uint32_t)bytes[2] << 8) | bytes[3];
    if (id < 1 || id > 999 || id != expected) {
        fprintf(stderr, "FAIL: observed=%" PRIu32 " expected=%lu\n", id, expected);
        return 1;
    }
    printf("PASS: marker=%" PRIu32 "\n", id);
    return 0;
}
```

### Giải phẫu

Hàm đọc exact bytes phải phân biệt dữ liệu thiếu với dư. Đọc dữ liệu size 4 nhưng có byte thứ năm là invalid; không lấy 4 byte đầu như thể đúng hợp đồng. Dịch byte bằng uint32_t trước để tránh sign extension và undefined behavior khi shift signed. Kiểm expected ID nhập từ CLI tránh nhập "42abc" rồi parse thành 42. Chương trình này không chạy arbitrary shell và không ghi cây.

## 17. Kiểm thử tự động và fault injection

Python test không cần guest: tạo directory synthetic có layout giống một đoạn OF tree và ghi byte sequences. Chạy checker qua subprocess, so exit status và expected output. Mỗi trường hợp hướng tới một điều kiện riêng, giúp xác định lần sai nào là lỗi parse, length, endianness, compatible hay mismatch expected. Khi test sai hãy đọc stderr thay vì đoán.

```python
import pathlib
import subprocess
import tempfile

with tempfile.TemporaryDirectory() as tmp:
    node = pathlib.Path(tmp) / "elm-marker"
    node.mkdir()
    (node / "compatible").write_bytes(b"edu,elm-marker\0")
    prop = node / "edu,build-id"
    def check(data, expected, ok):
        if data is None:
            prop.unlink(missing_ok=True)
        else:
            prop.write_bytes(data)
        p = subprocess.run(["./marker", tmp, str(expected)], capture_output=True)
        assert (p.returncode == 0) == ok, p
    check((42).to_bytes(4, "big"), 42, True)
    check((43).to_bytes(4, "big"), 42, False)
    check(None, 42, False)
    check(b"\0\0\x2a", 42, False)
    check(b"\0\0\0\x2a\0", 42, False)
    check((42).to_bytes(4, "little"), 42, False)
    check((1000).to_bytes(4, "big"), 42, False)
    (node / "compatible").write_bytes(b"edu,elm-marker")
    check((42).to_bytes(4, "big"), 42, False)
print("PASS: marker directory fixture, stale/missing/length/endian/range/type")
```

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check dt-check clean
marker: marker.c
	$(CC) $(CFLAGS) $< -o $@
check: marker
	python3 test_marker.py
dt-check:
	sh dt-check.sh
clean:
	rm -f marker
```

```bash
make check
make clean
```

Tám case fixture là kiểm chức năng userspace, không phải kiểm dt-schema, kernel hoặc hardware. Bạn nên mở rộng bằng property rỗng, chuỗi compatible có extra NUL, symbolic path giả, và một input expected ngoài range. Chú ý checker lab chỉ chạy trên directory tin cậy do người học tạo; không thiết kế parser này như dịch vụ đọc path tùy ý từ client không tin cậy. Nếu code chạy ở privileged process, cần giới hạn path, tránh symlink, kiểm resource size và race. Đừng biến lab thành daemon chạy root.

## 18. Từ fixture sang một QEMU guest thật

Dùng machine/QEMU/kernel/rootfs đã chạy ổn ở T09. Lấy bản DTB gốc đúng machine từ build output hoặc cách export được machine hỗ trợ; không dùng marker.dts đứng riêng vì nó thiếu CPUs, memory, interrupt controller và thiết bị boot. Ghi checksum original. Compile guest-marker.dtso, apply vào bản copy. Kiểm merged bằng fdtget trước khi boot.

```bash
# Chạy ở thư mục lab; đặt BASE tới DTB gốc của guest đã xác minh.
test -f "$BASE"
work=$(mktemp -d)
sha256sum "$BASE"
dtc -@ -I dts -O dtb -o "$work/guest.dtbo" guest-marker.dtso
fdtoverlay -i "$BASE" -o "$work/guest.dtb" "$work/guest.dtbo"
fdtget -t u "$work/guest.dtb" /elm-marker edu,build-id
sha256sum "$work/guest.dtb"
```

Chỉ thay tham số DTB trong command boot guest tin cậy đã ghi trước đó, nếu QEMU machine hỗ trợ DTB ngoài. Dùng thiết bị lưu trữ disposable và serial logs. Nếu guest CPU khác host, không copy binary marker build native; cross-compile bằng toolchain phù hợp guest, hoặc compile trong guest. Nếu không đủ môi trường, lab host hoàn thành được nhưng guest test đánh dấu chưa thực hiện. Sau khi boot vào guest, chạy marker /sys/firmware/devicetree/base 42. Đọc uname -r để liên kết bộ artifact. Expected PASS chỉ khi marker, compatible và range đều đúng. Sau reboot bản gốc, marker có thể không tồn tại; đây là đối chứng.

## 19. Debug thực tế: “Tôi đã sửa DTS nhưng vẫn báo missing”

Xây giả thuyết có thứ tự trước khi sửa code. H1: sửa sai node hoặc include override làm mất property. H2: DTB output không rebuild hoặc bị chọn sai target. H3: bootloader load bản cũ trên partition khác. H4: fixup/overlay sửa tree. H5: driver đọc property từ device khác hoặc fwnode khác. H6: driver không hiểu kiểu dữ liệu. Mỗi giả thuyết có quan sát phân biệt.

| Quan sát | Điều nên kiểm tiếp |
|---|---|
| DTS có ID nhưng fdtget output cũ | build/include và target DTB |
| Output DTB đúng, boot file hash sai | packaging / chọn partition |
| Boot medium đúng, live marker cũ | boot config, fixup, overlay |
| Live marker đúng, driver báo thiếu | node path, fwnode, driver log |
| Property đọc đúng, hardware sai | binding semantics và wiring |

Không sửa đồng thời DTS và driver vì mất đối chứng. Lưu exact revision, dtb path, hash, machine, command boot, kernelrelease và serial boot log. Đọc log sớm từ bootloader có thể cho biết đường dẫn DTB đã chọn; một số bootloader không log chi tiết, nên cần trace cấu hình riêng. Nếu chỉ chụp screenshot source, chưa có bằng chứng runtime. Nếu marker đúng nhưng sensor vẫn fail, xác nhận node chứa sensor cụ thể chứ không dùng marker toàn tree làm thay thế.

## 20. Hardware-software: schema không đo điện áp

Giả sử board có sensor I²C address 0x48, schema cho phép reg từ 0 đến 127. DTS ghi 0x49 cũng thuộc range, nhưng đúng sai thực sự phụ thuộc strap chân và datasheet. Nếu driver đọc register thất bại, không vội thử mọi địa chỉ trên bus sản phẩm đang chạy: probing có thể làm thay đổi thiết bị, một số transaction có side effect. Đối chiếu schematic, revision và quyền test hardware. Dùng lab riêng hoặc thiết bị được phép khảo sát, kết hợp logic analyzer nếu có. Đọc driver xem transport transaction và error. Đo physical evidence khi phù hợp, không đánh đồng log ENXIO với một nguyên nhân duy nhất.

Tương tự một GPIO specifier hợp lệ về số cells không chứng minh đúng pin routing hoặc voltage domain. Một phandle clock hợp lệ không đảm bảo clock đang active, regulator có thể chưa sẵn sàng. Binding thu hẹp không gian lỗi và cho người review một contract, nhưng thiết kế board mới cần sequencing và measurement. Viết log quy trình theo từng tầng: source, build, runtime, driver, physical. Kỹ năng Embedded là biết giới hạn công cụ, không tìm một công cụ duy nhất thay thế tri thức hardware.

## 21. Review patch binding và DTS như maintainer

Bắt đầu bằng thông điệp commit: phần cứng nào thêm, revision nào, lý do. Schema thay đổi là một contract mới hoặc mở rộng; xem có làm board cũ fail không. Nếu thêm compatible, xem vendor prefix và fallback có đúng semantics. Nếu thêm property numeric, đơn vị gì, range dựa datasheet nào, có default và thiếu property ra sao? Xem ví dụ có thực tế hay chỉ để qua schema. Xem các phandle consumer lấy provider có đúng #cells và regulator/clock domain không. Không copy một node từ board khác mà giữ nguyên reg, IRQ, pinctrl.

Đọc code driver ở nơi lấy property: of_property_read* trả error khi dữ liệu thiếu hoặc kiểu không phù hợp; device_property APIs có abstraction cho nhiều firmware backend. Nếu driver bỏ qua return value, schema đúng không cứu được một giá trị uninitialized khi boot từ DTB cũ. Đặt câu hỏi về compatibility và behaviour thiếu optional property. Đề nghị patch nhỏ với test positive và negative có kết quả tái hiện. Với production, logs và dtbs_check chỉ là một phần review; cần boot đúng machine và acceptance. Ghi rõ giới hạn nếu không có board, không giả tạo log.

## 22. Independent challenge: marker đổi nhưng giá trị không được tin

Tạo một branch fixture mới, không đụng board thật. Thiết kế ba case độc lập: A có marker 42 chuẩn, B dùng overlay set 43, C có marker property bốn byte nhưng sai encoding hoặc ngoài range. Viết dự đoán cho dtc, validator, fdtget, marker checker khi expected 42 và 43. Sau đó chạy từng tầng thật sự có sẵn. Nếu dùng synthetic directory, label kết quả host-only. Nếu guest có thể chạy, dùng hai boot với cùng kernel/rootfs và hai DTB, ghi marker và boot evidence.

Chọn thêm một biến thể missing compatible hoặc compatible string thừa. Giải thích tại sao schema match có thể không chạy nếu compatible hoàn toàn khác; đó là lý do phải kiểm selection và kết quả validator, không chỉ báo "no errors". Viết bảng dự đoán/actual/nguyên nhân và kèm exact input. Không mở solution trước khi hoàn tất một vòng. Tiêu chí đạt: ít nhất một ca compile thành công nhưng không qua contract, một ca đúng kiểu nhưng sai expected, và một ca overlay target không resolve. Sau mỗi thay đổi chỉ sửa một yếu tố. Giữ file good để lặp lại test sau cùng.

## 23. Engineering Mindset – Tư duy kỹ sư

Tập phản biện câu AI thường có thể tạo: "Dtc không cảnh báo nên Device Tree chắc chắn đúng. Chỉ cần xem /sys/firmware/fdt là file DTB đã nạp. Overlay thay đổi gì cũng có thể remove khi muốn." Hãy chỉ ra ba sự nhầm lẫn: syntax không đồng nghĩa semantic contract, original blob không đồng nghĩa live tree, overlay runtime là thay đổi có lifecycle. Đưa phản ví dụ cụ thể từ fixture và từ một hardware mapping hợp lệ về kiểu nhưng sai thực tế. Không nhờ AI suy đoán wiring từ tên pin.

- Independent Mode: tự đọc binding, viết bảng điều kiện required/optional, dự đoán negative case. Chỉ sử dụng hint sau khi có log.
- Guided Mode: hỏi lần lượt đang ở lớp nào, input nào, output expected/actual là gì. Hint đầu chỉ chỉ đường đọc, hint cuối cho command.
- AI-Assisted Mode: đưa một node synthetic và schema cùng phiên bản, yêu cầu AI lập bảng constraint và đề xuất phép test phân biệt; tự chạy. Nếu AI dẫn link không có thật, đối chiếu documentation. Không đưa schematic nội bộ.

Thói quen: với mỗi claim viết "bằng chứng nào có thể bác bỏ?" Nếu không có, claim chưa hữu ích cho debug.

## 24. Phỏng vấn kỹ thuật và quiz

Trước khi mở Quiz, tự giải thích bằng lời: tại sao phandle không nên hardcode; dt_binding_check và dtbs_check khác nhau thế nào; tại sao property tồn tại trong DTB chưa chắc live tree có; cách xác định bốn byte 00 00 00 2a; một overlay target label cần metadata nào; runtime overlay ảnh hưởng lifecycle ra sao; và cách debug DTB sai. Không thuộc lòng option nhưng hãy biết tìm help và documentation. Khi trả lời, phân biệt behavior theo version với nguyên tắc chung. Ví dụ không khẳng định cấu hình sysfs hay configfs có trên mọi kernel.

Quiz tập trung dự đoán và chọn evidence. Flashcards dùng để nhắc lại khái niệm, không thay thế terminal. Nếu trả lời nhầm endianness, mở phần 7 và thử tự tính. Nếu nhầm semantic validator, lặp lại missing fixture. Nếu nhầm marker proof, vẽ lại chuỗi artifact từ phần 8. Điều quan trọng là làm lại thử nghiệm sau một ngày mà không nhìn command cũ. Tự nói nguyên nhân trước khi chạy, rồi ghi journal actual; học thuộc output mà không hiểu input sẽ không giúp khi machine khác.

## 25. Checklist bàn giao và tổng kết

Bạn phải đưa cho một đồng nghiệp đủ bằng chứng để họ tái hiện: version kernel/dtc/dtschema, source fixture, schema, compile command, warning/diagnostic exact, hash base và merged, path property, bytes decoded, expected ID, exit code checker; với guest thêm machine, kernelrelease, command boot và serial log. Mark rõ "host fixture", "DTB offline", "guest" và "hardware" để tránh suy diễn. Không viết "verified on hardware" khi chỉ chạy C. Template debugging journal của web phù hợp lưu từng issue, root cause và verification.

Một engineer độc lập không dừng ở câu "code đúng". Họ phân tách câu hỏi theo các lớp, dùng kết quả một lớp để quyết định bước tiếp theo. DT là dữ liệu, binding là hợp đồng, overlay là biến đổi, runtime tree là quan sát. Bốn khái niệm liên quan nhưng không đồng nhất. Nếu nắm được khác biệt, khi gặp device không probe, bạn có thể xác nhận device node thực sự tồn tại trước khi debug callback của driver. Đó chính là bước sang T23: Linux Driver Model sẽ tạo và bind device như thế nào, vì sao match vẫn có thể probe fail.

## 26. Tài liệu chính thức và bước tiếp

Đọc Linux 6.12 Writing Devicetree Bindings in json-schema, Devicetree Overlay Notes, Device Tree Usage Model và Devicetree Specification về flattened format. Trong nguồn kernel đã checkout đúng version, tìm LED binding và schema dependencies; so sánh với driver đọc dữ liệu. Đừng cần đọc toàn bộ JSON Schema spec trong một lần: ưu tiên required, properties, $ref, select, additionalProperties và examples. Thực hành với một binding khác, ví dụ serial controller hay sensor, bằng cách trích danh sách constraint và đối chiếu một node thực tế có quyền xem. Đọc upstream patch review để hiểu vì sao maintainers quan tâm ABI.

Bài tiếp sẽ biến node synthetic thành platform_device, nhận per-device state, xử lý missing property, hiểu deferred probe và managed resources. Mang theo thói quen đo evidence: live node có thể có nhưng chưa có device, device có thể có nhưng driver chưa đăng ký, match có thể đúng nhưng probe fail. Đừng nhảy thẳng vào MMIO. Chỉ khi biết driver instance nào sở hữu resource, mới thiết kế lifecycle đúng. Trong guest, giữ nguyên bản DTB đã biết chạy, nhờ đó có đường quay lại khi bài tiếp theo xảy ra lỗi.
