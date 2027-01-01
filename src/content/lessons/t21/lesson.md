## 1. Từ một con LED tới câu hỏi vì sao cần Device Tree

Sau T17–T20, bạn đã biết một LED không phải chỉ là số GPIO. Ngay cả khi viết đúng code bật tắt bằng descriptor, vẫn cần giải thích: LED được nối vào controller nào, line offset bao nhiêu, logic tác động là cao hay thấp, pin đang được mux sang chức năng nào và controller có clock hay nguồn chưa. Nếu mỗi driver tự định nghĩa các thông tin này bằng macro cố định thì driver sẽ chỉ phù hợp một board. Đổi board dùng cùng SoC nhưng chuyển LED sang chân khác sẽ buộc sửa chương trình. Hơn nữa kernel có thể không có cách tự phát hiện dây nối trên mạch.

Device Tree (DT) là một mô tả dữ liệu về phần cứng, theo những quy ước mà firmware và hệ điều hành cùng hiểu. Nó giúp tách thông tin dành riêng cho machine khỏi thuật toán dùng chung của driver. Một driver LED có thể nhận GPIO descriptor khác nhau ở hai board mà không cần thay đổi thuật toán. DT không chạy code để bật LED, không thay thế schematic, không tự phát hiện chân chưa nối và không tạo thêm phần cứng. Linux vẫn cần driver đúng chức năng, tài nguyên hoạt động được, nguồn điện và đường vật lý hợp lệ.

Bài T21 đặt móng trước T22 (binding/schema) và T23 (platform driver). Sau bài này, mục tiêu không phải thuộc một file DTS mẫu mà là cầm một node bất kỳ, xác định parent, hiểu từng cell, theo liên kết tới provider và chứng minh thông tin đó còn tồn tại trong DTB. Toàn bộ ví dụ địa chỉ và sơ đồ điện trong lab là **fixture hư cấu để học**, không phải thông số của board Tech HD. Không nạp DTB giả lập vào machine thật.

## 2. Mental model: phân tầng machine, SoC, board và driver

SoC (System-on-Chip) chứa CPU, memory controller, các bus nội bộ và nhiều peripheral controller như GPIO, UART, I²C; phần lớn khối IP này có cùng định dạng thanh ghi giữa những board dùng cùng chip. Board là mạch in cụ thể: có đường nguồn, linh kiện, điện trở kéo, oscillator, connector, sensor và LED. Hai board cùng SoC vẫn có thể đi dây khác nhau, thậm chí cùng model nhưng revision khác. CPU phải biết memory map của SoC để truy cập controller, còn cảm biến ở bus I²C phải biết địa chỉ do strap pin và datasheet quy định.

Một mô tả tốt chia các phần ổn định theo SoC và các phần tùy board. Trong Linux, file .dtsi thường chứa các node chung như controller, interrupt controller và clock provider; DTS cấp board include những phần dùng chung, bổ sung thiết bị bên ngoài và bật những controller có routing phù hợp. Đây là quy ước tổ chức mã nguồn, không phải luật cứng khiến mọi file .dtsi đều thuộc SoC hay mọi file .dts đều thuộc board.

```flow
Design evidence | Schematic/revision, TRM, datasheet, net name
SoC description | Memory mapped controllers, clocks, IRQ fabric
Board description | Consumer, dây nối, regulator, pinmux, policy
Build artifact | DTB chứa node và property đã hợp nhất
Kernel OF + subsystem | Đọc, dịch địa chỉ, tạo thiết bị, lấy tài nguyên
Driver + hardware | Probe, điều khiển, đo bằng chứng thực
```

### Ví dụ hai board

Board A có LED trên line21 của controller X và active-low. Board B chuyển sang line8 của controller Y và active-high. Driver được bàn giao mô tả consumer - provider của từng board và gọi GPIO API chung. Nếu driver dùng số 21 cố định thay vì xin line theo device, nó có thể điều khiển nhầm linh kiện trên B. Nếu DTS của B ghi đúng line nhưng driver bỏ qua active-low, mô tả cũng không thể tự sửa lỗi thuật toán. Cần kiểm cả hai phía hợp đồng.

## 3. Vì sao có loại thiết bị tự tìm thấy và loại cần mô tả?

Không phải tất cả device trên Linux đều được tạo từ DT. USB và PCI có cơ chế enumeration chuẩn; bus driver có thể đọc descriptor hay config space của thiết bị để xác định identity và tài nguyên. Một controller gắn trực tiếp vào không gian địa chỉ của SoC thường không có cơ chế enumeration tổng quát như vậy. Giả sử CPU thử đọc mọi địa chỉ để dò xem có IP nào: vừa không biết cách nhận dạng, vừa có nguy cơ gặp lỗi bus hoặc side effect trên thanh ghi. Đối với nhiều peripheral trên I²C, biết một địa chỉ phản hồi ACK cũng không đủ để suy ra chip chính xác hay IRQ nối tới đâu. Thậm chí không nên scan bừa trên hệ thống đang vận hành vì giao dịch dò có thể tác động thiết bị.

DT cung cấp phần thông tin platform chưa thể tự nhận biết an toàn. Nó mô tả controller, thiết bị con và quan hệ, chứ không phải một danh sách cứng mọi device sẽ xuất hiện trong /dev. ACPI và firmware table khác cũng giải quyết một phần bài toán tương tự trên nền tảng khác. Linux driver core có thể thấy thiết bị nguồn từ DT, ACPI, bus enumeration hoặc đăng ký thủ công. Driver API hiện đại thường có tầng abstraction như firmware node/property API để giảm phụ thuộc một loại firmware khi subsystem cho phép.

Suy luận: nếu node DT mô tả I²C sensor nhưng board không gắn sensor, kernel có thể vẫn tạo i2c_client. Xác nhận identity và giao tiếp thành công phải do driver và bus thực hiện khi thích hợp. Ngược lại boot có thiết bị USB mà không có node DT riêng cho từng USB device là chuyện bình thường.

## 4. Cấu trúc tree: node, property, tên và đường dẫn

Cây DT gồm root node /, các node con và các property. Một property có tên và dãy byte. Ý nghĩa dãy byte do DTSpec và binding xác định: string, string list, integer cell, byte array, boolean hiện diện, hoặc phandle kèm arguments. Đừng suy kiểu chỉ bằng độ dài: bốn byte có thể là một số 32-bit, bốn ký tự không có NUL (không phải string DT hợp lệ), hoặc một phần của danh sách phandle. Binding giúp đọc đúng context.

Ví dụ `/soc@48000000/gpio@10000` là absolute path. `gpio` là phần node-name chỉ loại thiết bị, `10000` là unit-address thường liên quan địa chỉ đầu tiên trong reg theo quy tắc bus. Đây không phải số chip Linux gán ở runtime. `gpio0:` đứng trước tên node là source label để tham chiếu gọn. Label có thể có nghĩa hữu ích với người đọc nhưng không phải tên devnode bắt buộc. Hai node có thể cùng tên cơ sở gpio ở hai địa chỉ trong cùng parent, phân biệt bằng unit-address. Tên đầy đủ cần duy nhất giữa các sibling.

### Đọc cú pháp một node

```dts
gpio0: gpio@10000 {
    compatible = "edu,gpio-model";
    reg = <0x10000 0x1000>;
    gpio-controller;
    #gpio-cells = <2>;
    status = "disabled";
};
```

Dòng đầu mở node có label. Property compatible kiểu string; reg dùng cell array; gpio-controller không có giá trị là boolean property theo binding; số lượng cell của GPIO arguments là hai; status là string. Không khai báo gpio-controller = <0> để nói false nếu binding định nghĩa boolean theo sự hiện diện: phải bỏ property đó. Các dấu chấm phẩy phân cách property và kết thúc node. Trong bản compiled, phần thông tin cần dùng là tên/path, giá trị property và quan hệ; dấu ngoặc, comments và biểu thức nguồn không phải runtime state.

## 5. DTSpec, binding và compatible: ba cấp hợp đồng

DTSpec mô tả cú pháp/cấu trúc tổng quát, kiểu dữ liệu và các property chuẩn như reg, ranges, compatible, status. Binding quy định một family phần cứng sử dụng cấu trúc đó thế nào: compatible nào được chấp nhận, property nào bắt buộc, số cell, thứ tự clock và ý nghĩa interrupt flags. Driver thực thi hợp đồng cụ thể. Một file DTS syntactically hợp lệ không có nghĩa nó tuân binding. Bạn sẽ kiểm schema trong T22, nhưng ngay bây giờ phải biết đọc tên property từ binding chứ không chế tạo tên theo ý mình.

Compatible là danh sách string theo thứ tự từ đặc thù đến tổng quát hơn. Ví dụ board compatible `"edu,board-model", "edu,soc-model"` nói rằng board được mô tả đặc thù trước, sau đó là fallback phù hợp SoC theo giả định fixture. Với controller thật, fallback chỉ dùng khi phần cứng thực sự tương thích theo binding. Không chọn một compatible của chip khác chỉ để thấy driver probe. Driver có bảng `of_match_table` hay có match qua subsystem; việc match chỉ là lựa chọn candidate, vẫn có thể fail probe vì cấu hình, resource hoặc hardware.

Mỗi node sensor không cần có tên giống tên driver. Ví dụ sensor@48 có thể match nhờ compatible; chữ sensor chỉ mô tả loại thiết bị. Đổi tên node vì tưởng driver hardcode tên là sửa nhầm lớp. Trừ khi một binding quy định node name hoặc logic kernel đặc thù, điều quan trọng là binding và identity. Không tự thêm compatible `edu,...` vào board thật; những tên này trong lab cố ý không phải binding upstream của bất kỳ hardware nào.

## 6. Status và parent: node tồn tại chưa chắc có device chạy

Property status nói về availability của node. Linux OF thông thường coi node không có status, hoặc status là `"okay"` hay `"ok"`, là available ở phép kiểm node riêng. Các giá trị như `"disabled"`, fail/fail-... không báo available theo phép kiểm này. Node disabled không bị xóa khỏi DTB; nó vẫn inspect được và có thể có property đầy đủ. Điều này khác với việc xóa node khỏi source cuối cùng.

Một nhầm lẫn nguy hiểm là nghĩ status của mọi ancestor được tự copy xuống child. Thực tế kiểm `of_device_is_available(node)` liên quan node đang hỏi; đường tạo thiết bị còn phụ thuộc cách kernel đi qua bus, subsystem và parent. Nếu controller I²C disabled thì thường controller không được khởi tạo, không có adapter để enumerate I²C children, dù sensor child ghi okay. Không kết luận có runtime device chỉ bằng đọc status child. Đồng thời đây không phải định luật rằng mọi code OF bỏ qua tất cả descendant của mọi node disabled; hãy kiểm call site và bus thực tế.

| Controller I²C | Sensor child | Điều có thể chứng minh từ DTB |
|---|---|---|
| okay | okay | Mô tả cho phép, chưa chứng minh driver probe |
| disabled | okay | Child còn trong cây; đường enumeration thông thường bị chặn ở controller |
| okay | disabled | Child bị đánh dấu không available |
| không có status | okay | Kiểm availability riêng của controller theo mặc định |

Trong lab có hai source chỉ khác status của parent. Sau compile, dùng fdtget để đọc cả hai. Mọi output của fdtget là dữ liệu static, không phải log kernel. Node có compatible và status okay mà thiếu clock provider hoặc chip thật không trả lời vẫn có thể không bound. Ở T23 bạn mới kiểm tầng đó.

## 7. Address space: tại sao reg không luôn là địa chỉ CPU?

CPU phát địa chỉ khi instruction load/store tới memory hoặc peripheral. Interconnect và bus bridges routes transaction tới thiết bị. Một bridge có thể nhìn thiết bị con ở offset địa phương rồi map cửa sổ đó vào CPU physical address space. Một thiết bị trên I²C lại không phải một block MMIO riêng của CPU: host controller có thanh ghi MMIO, nhưng sensor được truy cập qua bus bằng địa chỉ slave và giao dịch.

Trong DT, reg của một node được đọc theo **không gian địa chỉ của parent bus**. Nếu parent là root, địa chỉ thông thường là CPU real/physical address theo spec; nếu parent là simple-bus phía sau bridge thì cần dịch qua ranges; nếu parent I²C thì field address là I²C address theo binding. Không lấy reg trực tiếp cast thành pointer C. Ngay cả địa chỉ physical đã dịch cũng không phải virtual address kernel dùng ngay. MMU và kiểu memory mapping của MMIO cần API như ioremap/devm_ioremap_resource trong đúng driver (học sau), không đọc /dev/mem từ lab.

```flow
CPU physical space | Cửa sổ bắt đầu 0x48000000 trong fixture
simple-bus child space | Địa chỉ nội bộ bắt đầu 0
GPIO reg | Offset 0x10000 và size 0x1000
Resource translated | 0x48010000 tới 0x48010fff
Driver mapping | API MMIO phù hợp khi hardware thật đã xác nhận
```

Hai địa chỉ có cùng giá trị số nhưng khác address space không đương nhiên chỉ cùng thứ. Ghi trong notebook tên space bên cạnh mỗi số. Thực hành tốt: vẽ parent controller, ghi loại bus và địa chỉ của child; chỉ khi hiểu trường reg mới chuyển sang tính offset. Không nhầm pin offset 21 với bus address 0x10000 hay register offset bên trong controller.

## 8. Cell là gì? Big-endian và ghép địa chỉ rộng

Một cell chuẩn DT có độ rộng 32 bit (4 byte), được mã hóa big-endian trong DTB, độc lập với endian của CPU chạy parser. Trên host x86 little-endian, nếu đọc trực tiếp một pointer uint32_t tới bytes của cell 00 01 00 00 thì giá trị quan sát có thể bị đảo. Cast pointer còn gặp alignment và vi phạm hợp đồng aliasing trong nhiều trường hợp. Giải mã từ bytes hoặc dùng libfdt/OF API đúng kiểu; không cần suy đoán storage của CPU.

```formula
Cell 32 bit :: pow(2;32) = 4294967296 :: Một cell biểu diễn các giá trị unsigned từ 0 đến 0xffffffff.
Ghép hai cell :: address = high × pow(2;32) + low :: Cell cao trước, cell thấp sau; kết quả 64-bit nếu cả hai là u32.
Thí dụ high = 1, low = 0x23456789 :: address = 0x123456789 :: Dãy byte big-endian: 00 00 00 01 23 45 67 89.
```

Cách chuyển trên không giới hạn tất cả DT ở 2 cell: một binding có thể dùng nhiều cell với quy tắc riêng, ví dụ PCI address gồm thông tin space/flags. Không ép mọi loại bus thành integer địa chỉ tuyến tính. Model C của lab giới hạn 0..2 cell đủ cho fixture simple-bus. Cell được khai báo trong `<...>` mặc định 32 bit; trong DTS có cú pháp bits khi thích hợp, nhưng reg phải đúng encoding mà binding mong đợi.

### Các đơn vị hay nhầm

Offset MMIO đo bằng byte; #address-cells là số cell, không phải số byte địa chỉ; kích thước resource đo bằng đơn vị của bus, thường là byte đối với simple memory mapped bus; GPIO cell offset là line index; clock-frequency dùng Hz nếu binding đó ghi như vậy. Viết rõ đơn vị trước khi tính. Một cell size = 1 không luôn có nghĩa size một byte; #size-cells = 1 nghĩa trường length dùng một cell.

## 9. Parent định nghĩa #address-cells và #size-cells

Đây là cơ chế quan trọng nhất của T21. `#address-cells` và `#size-cells` trên một node mô tả định dạng reg của **các child trực tiếp**. Khi đọc reg của GPIO, nhìn parent soc chứ không nhìn root hoặc #gpio-cells của GPIO. Khi đọc reg của controller I²C, cũng nhìn parent soc. Khi đọc reg của sensor dưới I²C, nhìn controller I²C. Hai property addressing cần được xác định theo binding trên parent; theo DTSpec khi thiếu, client có quy tắc mặc định 2 và 1 nhưng đừng thiết kế theo suy đoán hoặc coi chúng là thuộc tính được kế thừa tự động.

```dts
/ {
    #address-cells = <2>;
    #size-cells = <2>;
    soc@48000000 {
        #address-cells = <1>;
        #size-cells = <1>;
        ranges = <0x0 0x0 0x48000000 0x00100000>;
        i2c@20000 {
            reg = <0x20000 0x1000>;
            #address-cells = <1>;
            #size-cells = <0>;
            sensor@48 {
                reg = <0x48>;
            };
        };
    };
};
```

| Node đang đọc | Parent | Cell address | Cell size | Độ dài một tuple |
|---|---|---:|---:|---:|
| gpio@10000 | soc | 1 | 1 | 8 byte |
| i2c@20000 | soc | 1 | 1 | 8 byte |
| sensor@48 | i2c | 1 | 0 | 4 byte |
| Child MMIO dưới root | root | 2 | 2 | 16 byte |

Khi size-cells bằng 0 thì phần size **không được mã hóa**, khác hẳn một trường size với giá trị 0. Nếu đọc reg sensor <0x48 0x1000> theo quy tắc trên, nó không có nghĩa kích thước là 0x1000; đó là hai cell address theo format, có hợp lệ hay không còn phụ thuộc binding. Không tự thêm cell length cho sensor chỉ vì quen mọi reg MMIO có cặp start, size.

## 10. Reg nhiều resource và cách tính đúng biên

Với một bus có A address cells và S size cells, mỗi tuple reg chiếm A+S cell. Có thể có nhiều resource liên tiếp; reg-names nếu binding định nghĩa cung cấp tên theo thứ tự tương ứng. Ví dụ một IP có block control offset 0x10000 dài 0x1000 và block data offset 0x20000 dài 0x2000; trên parent 1/1, reg bốn cell mô tả hai resource. Không coi bốn cell đó là một địa chỉ 64-bit và một size 64-bit. Cần đọc đúng contextual counts trước.

```formula
Byte mỗi tuple :: tuple_bytes = 4 × (A + S) :: A=1, S=1: 8 byte; A=2, S=2: 16 byte.
Số tuple :: count = frac(property_bytes;tuple_bytes) :: Chỉ khi chia hết và tuple_bytes dương; binding có thể đặt min/max số entry.
Resource inclusive last :: last = start + length − 1 :: Chỉ áp dụng length dương và đã kiểm overflow.
MMIO GPIO trong child space :: 0x10000 + 0x1000 − 1 = 0x10fff :: Địa chỉ cuối thuộc block; 0x11000 là byte đầu sau block.
```

Một lỗi phổ biến cộng size rồi gọi đó là end inclusive. Linux resource thường có start/end inclusive, vì vậy size là end-start+1. Nếu length=0 thì phép tính end dưới unsigned có thể wrap; cần xem hợp đồng loại resource. Model C của chúng ta từ chối resource byte length0 vì mục tiêu kiểm tra window. Không mở rộng guard đó sang I²C child không mã hóa size. Reg không mô tả mọi offset thanh ghi bên trong IP; TRM hoặc header driver cho offset từng register, field width/side effect. DT chỉ cung cấp resource block theo binding. Nếu block quá ngắn, driver có thể truy ngoài resource dù địa chỉ đầu đúng.

## 11. Ranges: dịch địa chỉ giữa các bus từng tầng

Ranges là property trên một bus, mô tả ánh xạ từ address space của child bus sang address space của parent. Mỗi tuple trên simple-bus được đọc theo thứ tự child address (count trên bus), parent address (count trên parent của bus), size (size count trên bus). Đây là lý do ranges của soc fixture dài bốn cell dù reg từng GPIO chỉ hai cell. Không dùng một quy tắc số cell duy nhất cho mọi property.

```dts
ranges = <0x0 0x0 0x48000000 0x00100000>;
```

Root 2 address cells; soc 1 address cell và 1 size cell. Tách thành child start 0, parent start 0x0000000048000000, span 0x00100000. Một window dài 1 MiB chứa offset 0 tới 0xfffff. GPIO reg child address 0x10000, size 0x1000 hoàn toàn nằm trong window. Dùng delta so với đầu child window, không cộng nguyên địa chỉ nếu child start khác 0.

```formula
Delta trong cửa sổ :: delta = addr − child_base :: Chỉ trừ khi addr ≥ child_base.
Kiểm toàn bộ resource :: size ≤ span − delta :: Trước hết delta < span, size > 0; guard không cần tính addr + size.
Dịch địa chỉ :: parent_addr = parent_base + delta :: Sau khi kiểm không overflow và resource nằm trọn window.
GPIO fixture :: 0x48000000 + 0x10000 = 0x48010000 :: Bắt đầu CPU physical ở mô hình.
Byte cuối :: 0x48010000 + 0x1000 − 1 = 0x48010fff :: Không phải địa chỉ register riêng hay virtual pointer.
```

### Hai trường hợp dễ sai

Nếu window child start 0x2000 map sang parent 0x9000, child address 0x2100 map tới 0x9100 (delta 0x100), không phải 0xb100. Nếu resource bắt đầu offset 0xfffff trong window 1MiB, size1 hợp lệ nhưng size2 cắt qua window; chỉ kiểm byte đầu sẽ bỏ qua lỗi. Với nhiều bridge cần lặp lại translation tới root và theo đúng bus-specific semantics. Ranges rỗng `ranges;` chỉ identity giữa hai không gian theo hợp đồng; ranges vắng mặt không đồng nghĩa identity (theo DTSpec không có mapping được mô tả). Linux có quirks cho một số platform; không lấy chúng làm quy tắc viết DTS mới.

## 12. I²C: một ví dụ reg hoàn toàn khác MMIO

Sensor@48 có reg <0x48>, tức địa chỉ I²C 7-bit theo ví dụ phổ biến; bus-specific binding có thể dùng thêm cờ địa chỉ cho chế độ khác, cần đọc riêng. Số này không phải CPU physical address. Controller i2c@20000 có reg <0x20000 0x1000> của chính IP controller. CPU điều khiển controller thông qua MMIO; driver I²C adapter biết cách tạo transaction trên SDA/SCL. Client driver cung cấp địa chỉ và message; adapter tạo START, chuyển địa chỉ và R/W bit theo protocol, xử lý ACK, dữ liệu, STOP hay repeated START tùy transfer.

```flow
Sensor client | reg là địa chỉ 7-bit 0x48 theo fixture
I2C subsystem | Tạo i2c_client thuộc adapter đã đăng ký
Adapter driver | Chuyển message sang controller transaction
I2C controller | Resource MMIO riêng sau ranges translation
SDA / SCL | Bus vật lý, địa chỉ, ACK, transfer timing
```

Tại sao datasheet có thể ghi 0x90/0x91 trong bảng access? Trong ví dụ 7-bit 0x48, byte địa chỉ trên bus ghép bit R/W. Không nhầm địa chỉ encoded trên wire với giá trị reg cần khai báo theo binding.

```formula
Wire address write :: 0x48 × 2 = 0x90 :: Địa chỉ 7-bit dịch trái một bit; R/W=0.
Wire address read :: 0x90 + 1 = 0x91 :: R/W=1; reg 7-bit trong ví dụ vẫn là 0x48.
```

Thực tế phải đọc datasheet xem nhà sản xuất đang dùng cách trình bày 7-bit hay 8-bit. Không lấy số minh họa để dò bus hoặc đấu sensor. Nếu hai chip trùng địa chỉ trên cùng segment, DT không giải quyết xung đột điện; cần đổi strap/address, mux hoặc thiết kế bus khác. Nếu reader code đang đọc địa chỉ đúng nhưng nhầm adapter thì đường vật lý cũng sai. Alias i2c0 không bảo đảm số bus user space đồng nhất trên mọi kernel.

## 13. Phandle: quan hệ ngoài cấu trúc parent-child

Nhiều liên kết phần cứng không thể biểu diễn bằng việc child nằm dưới provider. LED nằm trong node leds theo binding subsystem LED, nhưng dây vật lý nối tới GPIO controller; sensor là child của I²C bus nhưng lấy nguồn từ fixed regulator ở root; controller lấy clock từ oscillator và interrupt từ interrupt controller. Vì vậy DT dùng phandle, một giá trị u32 nhận dạng node trong một cây. Compiler resolve `&label` thành phandle hoặc trong một số context thành path string. Một phandle dùng trong reference phải trỏ đúng provider; số do compiler gán có thể đổi khi build, không hardcode vào driver.

```flow
Consumer property | gpios = <&gpio0 21 1>
Source reference | dtc tìm node có label gpio0
DTB cells | phandle, arguments 21, 1
Provider node | phandle + #gpio-cells mô tả format arguments
Subsystem parser | Resolve phandle; chuyển args theo provider binding
Driver resource | Descriptor được request nếu provider và line khả dụng
```

Phandle không phải pointer RAM, không phải bus address và không phải tên label. DTB có thể có property phandle trên node được tham chiếu. Decompile cho thấy `gpios = <0x03 0x15 0x01>;` (số 0x03 chỉ là ví dụ): tìm node mang phandle 0x03, không tìm GPIO chip số 3. Label thường không còn ở runtime trừ metadata đặc biệt như __symbols__ khi build hỗ trợ. Linux OF cung cấp lookup/parsing APIs như of_parse_phandle_with_args cho format phandle + arguments; caller tuân ownership (of_node_put khi cần), không giữ node pointer vô hạn mà thiếu reference. Các subsystem như gpiolib bọc chi tiết này bằng API chuyên biệt.

## 14. GPIO specifier: provider, line offset và polarity

Trong fixture, provider gpio0 có `gpio-controller;` và `#gpio-cells = <2>;`. Chúng ta đặt quy ước phổ biến của một số GPIO bindings: argument thứ nhất line offset trong controller, argument thứ hai flags. Consumer `gpios = <&gpio0 21 1>;` chứa ba cell: phandle + hai argument. Giá trị 21 là offset decimal, fdtget -t x in 15 (hex), 1 là GPIO_ACTIVE_LOW theo quy ước flags phổ biến. Với provider thật, đọc binding của nó vì số và nghĩa argument có thể khác. Không suy từ tên gpio-controller rằng mọi controller đều dùng hai cell. Flag không phải chỉ số chân connector và không tự thiết lập pad mux.

```formula
Độ dài một GPIO entry :: 4 × (1 + 2) = 12 :: Một cell phandle, hai cell arguments theo provider fixture.
Đọc offset :: 0x15 = 21 :: fdtget -t x in hexadecimal, không phải line15 decimal.
Polarity active-low :: raw = logical xor 1 :: Chỉ áp dụng khi chuyển từ logical sang physical theo quy ước; không đảo hai lần.
```

Với device binding có property `reset-gpios`, driver có thể request descriptor bằng con_id "reset"; gpiolib tra property phù hợp. LED standard binding dùng `gpios` ở child và driver LED subsystem xử lý. API gpiod_get_value/gpiod_set_value dùng logical semantics (có active-low), raw API khác. Nếu LED mắc theo kiểu sink current, logical on nhiều trường hợp tương ứng mức thấp; cần schematic/datasheet xác nhận. Không đổi polarity chỉ để đèn sáng khi chưa hiểu circuit. Bạn đã học T17 về GPIO controller/line mapping và T20 về active-low trong event path; DT là nơi khai báo mapping phía kernel consumer.

## 15. Interrupt provider, interrupt-parent và interrupts

Hardware interrupt báo cho CPU có sự kiện cần xử lý, thường qua interrupt controller, có thể qua nhiều cấp controller. Node thiết bị không nhất thiết con trực tiếp của interrupt controller trong tree. `interrupt-parent` chỉ nguồn diễn giải specifier; nếu không có, việc tìm parent interrupt theo quy tắc cây và binding. Provider đánh dấu interrupt-controller và #interrupt-cells cho số cell mỗi interrupt specifier. `interrupts` chứa các tuple theo provider, không có phandle đứng trước mỗi tuple khi parent đã được xác định. `interrupts-extended` là dạng mỗi entry gồm phandle và arguments, hữu ích khi nhiều provider khác nhau; không trộn hai cách khai báo tùy tiện.

```dts
interrupt-parent = <&intc>;
interrupts = <5>;
```

Ở fixture intc dùng #interrupt-cells=1, 5 chỉ là số giả theo quy ước của model. Nhiều interrupt controller thực có 2 hoặc 3 cells (ví dụ một GIC binding có type, interrupt number, flags); mỗi cell có contract riêng. Đừng lấy raw IRQ specifier làm Linux IRQ number. Linux IRQ domain map hardware identifier và loại trigger tới Linux virtual IRQ; driver dùng API theo subsystem như platform_get_irq và request_irq trong đúng context. Kết quả /proc/interrupts nếu có là runtime evidence khác DTB. Cần tách route vật lý, controller-local hardware IRQ và số Linux cấp.

Nếu driver probe xin IRQ thất bại, giả thuyết có thể là interrupt-parent sai, missing interrupts theo binding, provider chưa khởi tạo, hoặc hardware config không đúng. Không đoán fix bằng cách đổi 5 thành 6. Trace provider, đọc #interrupt-cells, so sơ đồ route và binding; khi cần đo trên board thật, xác nhận scope và an toàn phần cứng.

## 16. Clock và reset: có địa chỉ chưa đủ hoạt động

Một thể hiện driver có block thanh ghi ở đúng địa chỉ chưa chắc block clocked hay đã ra khỏi reset. Trong nhiều SoC, clock tree có oscillator, PLL, mux, divider và gate. Driver không nên tự ghi clock register nếu clock framework và provider quản lý tài nguyên đó. Consumer mô tả `clocks` với phandle + arguments theo #clock-cells của provider; `clock-names` nếu binding yêu cầu đặt tên để request đúng nguồn. Clock frequency cụ thể có thể phụ thuộc runtime, không suy từ tần số oscillator rằng peripheral đang chạy cùng rate. Provider fixed-clock trong fixture dùng #clock-cells=0 nên entry chỉ chứa phandle &osc; tần số 24MHz là giả định minh họa.

Reset controller tương tự: property resets gồm phandle và arguments theo #reset-cells; reset-names đặt tên nếu binding yêu cầu. Reset có thể shared/exclusive theo API. Có những trường hợp controller phải enable clock trước deassert reset, hoặc thứ tự khác theo TRM. DT chỉ mô tả liên kết, driver/provider thực thi sequence đúng. Không đặt delay ngẫu nhiên cho mọi thiết bị vì một board mang lên thử thấy hết lỗi.

```formula
Chu kỳ oscillator giả định :: T = frac(1;24000000) s :: Nếu nguồn chạy đúng 24MHz, chu kỳ khoảng 41,7 ns; không phải mặc định clock mọi peripheral.
```

Một failure khi đọc MMIO có thể do block bị power gated, clock tắt, reset asserted, địa chỉ sai, permission/firewall hoặc bus fault. Không lặp read/write vô hạn khi chưa chứng minh điều kiện. T23 sẽ làm resource acquisition và deferred probe; T21 chỉ diễn giải topology/dependency. Trên lab không có hardware clock/reset thật nào được điều khiển.

## 17. Regulator, pinctrl và quan hệ với schematic

Schematic cho biết lưới nguồn của linh kiện và dây nối. Regulator provider có thể là nguồn fixed, PMIC rail hoặc switch điều khiển được. Consumer `vdd-supply = <&vdd>;` trỏ tới nguồn theo tên supply mà binding chip định nghĩa; không nhầm property vdd-supply với số volt ghi trực tiếp. Regulator framework có shared users, constraints và lifecycle; enable/disable phải phù hợp với driver/provider. Fixture ghi source 3300000 microvolt chỉ để đọc property, không tuyên bố một sensor cụ thể chịu được điện áp đó. Mỗi board thực tra datasheet, rail sequencing, dòng và mức logic.

Pinctrl giải quyết lựa chọn chức năng pad và cấu hình điện như pull, drive strength, slew rate tùy controller. Một pin SoC có thể mux UART, GPIO hoặc PWM; GPIO line offset đúng vẫn không hoạt động nếu pad mux không phù hợp. Pinctrl-names = "default" và pinctrl-0 tham chiếu nhóm pin configuration cho default state. Naming/index theo consumer binding và pin controller binding; nội dung nhóm khác giữa vendor. Fixture có `edu,pins` chỉ là một marker dạy học không có ý nghĩa Linux pinctrl thật. Học chi tiết T27–28.

| Bằng chứng cần có | Điều mô tả | Điều chưa chứng minh |
|---|---|---|
| Schematic net name | Dây nối consumer tới pad | Đã chọn mux ở runtime |
| TRM pin table | Pad/function, controller/line | Board thật có đúng revision |
| Binding pinctrl | Cách mã hóa group/state | Điện áp và tín hiệu chính xác |
| Regulator binding | Provider và supply | Rail đã enable và đủ dòng |
| Driver log + đo | Trạng thái runtime theo môi trường | Mọi ca hoạt động/lỗi đều đúng |

Nếu một chip dùng I²C pull-up tới rail khác CPU IO domain, chỉ sửa GPIO_ACTIVE_LOW không giúp. Đừng thử tùy ý pull-up/down trên device đang hoạt động; chuẩn bị board lab riêng và xem kỹ yêu cầu an toàn T17.

## 18. Aliases, chosen, memory và reserved-memory

Root là nơi tập hợp thông tin platform. Aliases chứa name ngắn ánh xạ sang full path; ví dụ i2c0 = &i2c0 được dtc giải thành path string trong /aliases. Alias có thể ảnh hưởng số bus ở subsystem biết sử dụng alias, nhưng không đồng nghĩa tên file /dev luôn giống trên mọi kernel; kiểm runtime. Không dùng alias để thay thế provider phandle argument hay để chứng minh controller instance. Node /chosen truyền thông tin firmware chọn ở boot như bootargs, stdout-path, initrd metadata theo platform/spec. Đây không phải nơi tùy tiện đặt tài nguyên driver.

Memory node mô tả RAM; reg của memory theo root cell counts. Reserved-memory khai báo vùng được giữ lại cho firmware/device hay các mục đích theo binding, có thể có no-map hoặc reusable theo contract. FDT cũng có memory reservation block riêng. Không đánh đồng hai representation; một vùng "reserved" không có nghĩa app được phép truy cập. Không sửa vùng RAM boot khi chưa đọc boot protocol, linker placement và tài nguyên đang dùng; lỗi có thể khiến kernel boot fail hoặc ghi đè dữ liệu. Bài lab không khai báo memory, CPUs và chosen để nhấn mạnh rằng nó chỉ là một artifact cấu trúc, **không bootable**.

Thực tế firmware có thể sửa /chosen hoặc memory khi phát hiện RAM, chọn bootargs, tạo fixup phù hợp board. Bản source, DTB trên storage và live tree vì thế không nhất thiết giống byte-for-byte. Bạn phải ghi provenance từng artifact (commit, config, tool version, hash và path) trước khi so kết quả.

## 19. Đọc schematic và TRM như một quy trình chuyển đổi có kiểm chứng

Hãy lấy một ví dụ giả định: board model ELM có net LED_N nối vào một pad mà tài liệu model ghi thuộc GPIO0, line21; LED được nối theo kiểu active-low. SoC model ghi GPIO0 block ở child address 0x10000 kích thước 0x1000 dưới soc window 0x48000000; interrupt route tới intc specifier5; clock oscillator là 24MHz. Không phải sơ đồ board ngoài đời. Mục tiêu là lập bảng evidence trước khi viết node. Một senior luôn hỏi phiên bản schematic, BOM option/strap và silicon revision; một pin label trên tài liệu rời không đủ để ghép thông tin.

| Property | Nguồn cần đối chiếu ở board thật | Fixture |
|---|---|---|
| compatible | Binding + part number/revision | edu,gpio-model |
| reg/ranges | TRM memory map, bus mapping | 0x10000/0x1000 → 0x48010000 |
| gpios | Schematic net, pad table, GPIO binding | GPIO0 line21, flag1 |
| interrupts | TRM IRQ route + irq binding | intc, 5 |
| clocks/resets | Clock/reset chapter và binding | osc, rst argument2 |
| status | Routing/BOM và parent | GPIO okay |
| pinctrl/vdd-supply | Pad mux và power tree | marker nhóm pin, vdd phandle |

### Trình tự review

Đọc từ connector hoặc consumer về pad rồi controller; đọc từ controller lên bus/CPU map, không đi ngược từ một global GPIO number mà không biết origin. Đọc binding cùng tag kernel đang build, xem example chỉ như gợi ý chứ không copy khác chip. Kiểm node source và include; tính địa chỉ bằng tay, kiểm bằng cell decoder; compile DTB, đọc property và trace phandle. Nếu có board, đối chiếu cây live, log driver và phép đo đúng thiết bị. Dừng trước bước hardware nếu thiếu schematic/revision hoặc pinout còn mâu thuẫn. Không suy số pin từ video chưa xác minh.

## 20. DTS, DTSI, include và override

DTS (Device Tree Source) là file source text. DTSI là convention cho source include. Dtc có cú pháp `/include/ "file.dtsi"`; kernel thường dùng C preprocessor với `#include` cho DTS/DTSI, header dt-bindings và macro. Hai cơ chế không phải một. Một file dùng #include hoặc GPIO_ACTIVE_LOW chưa được preprocess có thể fail khi gọi dtc trực tiếp. Khi build kernel, dùng đúng target Kbuild (ví dụ make ARCH=arm CROSS_COMPILE=... dtbs theo config/toolchain của T09) thay vì tự đoán include flags. Lab dùng native /include/ và numeric flags để compile độc lập, không cần source kernel.

Dtc hợp nhất định nghĩa node cùng path và các block tham chiếu label sau khi resolve. Base mở controller disabled; board override status okay khi có wiring. Variant lại override disabled. Nếu cùng property được định nghĩa ở block mở lại node, kết quả là giá trị cuối theo cấu trúc merge của input chứ không phải append list tự động. Khi thấy một property xuất hiện nhiều lần, xem merged tree. Xóa property/node có cú pháp riêng, không chỉ comment một block nếu include khác vẫn cung cấp. Overlay runtime là cơ chế khác, liên quan fixup và lifetime, học T22.

```flow
board.dts | /dts-v1/ và include soc + board-common
soc.dtsi | Controller, clock, IRQ, ranges, default disabled
board-common.dtsi | Consumer, status override okay và đường nối
disabled.dts | Cùng topology, chỉ override parent i2c disabled
dtc | Resolve labels, merge node, encode DTB
fdtget | Kiểm giá trị final trong binary, không cần boot
```

Source Linux v6.12 có thể đọc đường dẫn trong lộ trình: arch/arm/boot/dts/ti/omap/am335x-bone-common.dtsi cùng board .dts và các file am33xx*.dtsi mà source include thực tế dẫn tới. Đây là bài đọc source, không giả định revision BeagleBone hay video sử dụng đúng board này. Khi bạn có cây Linux local, dùng grep lần tới property leds, controller label, node path và include. Ghi rõ tag, không dùng snippet cũ trên forum làm bằng chứng cho revision chưa biết.

## 21. DTB, FDT handoff và live tree trong Linux

Dtc chuyển source thành flattened device tree blob. FDT là format tuyến tính không lưu C pointer tới các node; header có magic 0xd00dfeed, totalsize, offset tới các block, version và size block. Memory reservation block chứa entries, structure block mã hóa begin/end node, property và tên reference qua strings block; số header/cell dùng big-endian theo DTSpec. Alignment và boundary quan trọng. Không đọc file bằng struct cast rồi tin totalsize: file có thể bị cắt hoặc hỏng. Libfdt có API kiểm header và parsing đúng format; kernel tự có path kiểm và xử lý. Model C T21 chỉ decode byte array do ta cung cấp, không phải parser FDT tổng quát.

Firmware chọn DTB phù hợp machine, có thể apply fixup, nạp blob vào RAM và truyền địa chỉ theo boot protocol. Trên ARM32 boot DT truyền địa chỉ physical trong r2 theo protocol tương ứng; AArch64 entry dùng x0, yêu cầu alignment/size theo tài liệu booting của kiến trúc. Không suy mọi architecture dùng cùng register. Kernel early boot kiểm FDT, lấy thông tin machine/memory/chosen, sau đó xây biểu diễn OF tree trong memory. Đọc Linux v6.12 drivers/of/fdt.c cho unflatten path; drivers/of/base.c cho lookup và availability; drivers/of/address.c cho address translation; drivers/of/platform.c cho platform population. Đường gọi cụ thể phụ thuộc architecture và config.

Linux có thể expose live tree tại /sys/firmware/devicetree/base (nếu có thiết lập hỗ trợ); /proc/device-tree thường là đường dẫn tương thích nếu có. Property là binary file, không phải mọi thứ đều đọc bằng cat. Không ghi vào live tree để thử. Kernel device object, sysfs devices, driver binding và resource acquired là thông tin tầng khác. DTB chứa node mà chưa có driver chạy không phải mâu thuẫn.

## 22. Bộ fixture đầy đủ: source và lý do mỗi file tồn tại

Tải gói lab từ web, vào labs/t21 trên Linux, Ubuntu VM hoặc WSL2. Không cần quyền root, không boot DTB fixture. Code sau là source nguyên bản trong ZIP. SoC dùng địa chỉ và binding edu giả; property mô phỏng GPIO, clock, IRQ, reset và pinctrl chỉ phục vụ đọc topology. Standard fixed-clock, fixed-regulator, gpio-leds được dùng làm ví dụ cấu trúc consumer. Không tuyên bố fixture qua dt-schema hoặc có driver thực cho các edu provider.

### soc.dtsi — SoC và providers

```dts
// Synthetic topology only. These addresses do not describe real hardware.
/ {
    compatible = "edu,soc-model";
    #address-cells = <2>;
    #size-cells = <2>;

    osc: clock-24000000 {
        compatible = "fixed-clock";
        #clock-cells = <0>;
        clock-frequency = <24000000>;
    };

    soc@48000000 {
        compatible = "simple-bus";
        #address-cells = <1>;
        #size-cells = <1>;
        ranges = <0x0 0x0 0x48000000 0x00100000>;

        gpio0: gpio@10000 {
            compatible = "edu,gpio-model";
            reg = <0x10000 0x1000>;
            gpio-controller;
            #gpio-cells = <2>;
            interrupt-parent = <&intc>;
            interrupts = <5>;
            clocks = <&osc>;
            resets = <&rst 2>;
            status = "disabled";
        };

        i2c0: i2c@20000 {
            compatible = "edu,i2c-model";
            reg = <0x20000 0x1000>;
            #address-cells = <1>;
            #size-cells = <0>;
            status = "disabled";
        };

        intc: interrupt-controller@30000 {
            compatible = "edu,irq-model";
            reg = <0x30000 0x1000>;
            interrupt-controller;
            #interrupt-cells = <1>;
            #address-cells = <0>;
        };

        rst: reset-controller@40000 {
            compatible = "edu,reset-model";
            reg = <0x40000 0x1000>;
            #reset-cells = <1>;
        };

        pinctrl@50000 {
            compatible = "edu,pinctrl-model";
            reg = <0x50000 0x1000>;
            led_pins: led-pins {
                edu,pins = <21>;
            };
        };
    };
};
```

### board-common.dtsi — board wiring

```dts
// Fictional board wiring, deliberately not a bootable board description.
/ {
    model = "ELM synthetic teaching board";
    compatible = "edu,board-model", "edu,soc-model";

    aliases {
        i2c0 = &i2c0;
    };

    vdd: regulator-vdd {
        compatible = "regulator-fixed";
        regulator-name = "vdd-model";
        regulator-min-microvolt = <3300000>;
        regulator-max-microvolt = <3300000>;
    };

    leds {
        compatible = "gpio-leds";
        pinctrl-names = "default";
        pinctrl-0 = <&led_pins>;

        led-0 {
            // Fixture convention: provider offset, standard GPIO flags.
            // 1 denotes GPIO_ACTIVE_LOW in the common two-cell GPIO binding.
            gpios = <&gpio0 21 1>;
            default-state = "off";
        };
    };
};

&gpio0 {
    status = "okay";
};

&i2c0 {
    status = "okay";
    sensor@48 {
        compatible = "edu,sensor-model";
        reg = <0x48>;
        vdd-supply = <&vdd>;
        status = "okay";
    };
};
```

### board.dts và disabled.dts — hai build khác nhau

```dts
/dts-v1/;
/include/ "soc.dtsi"
/include/ "board-common.dtsi"
```

```dts
/dts-v1/;
/include/ "soc.dtsi"
/include/ "board-common.dtsi"

&i2c0 {
    status = "disabled";
};
```

Giải thích khi đọc: reg GPIO không đọc theo root 2/2 vì parent soc 1/1; ranges trên soc dùng 1/2/1; i2c child đọc 1/0; controller chưa available ở SoC default; board-common enables GPIO và I²C; disabled.dts chỉ đổi I²C, không xóa sensor. Trong LED property, &gpio0 resolve integer phandle, 21 decimal và 1 là args. Trong alias, &i2c0 resolve thành path. Clock không args vì #clock-cells=0; reset một arg. Pinctrl nhóm pin và nguồn có quan hệ chéo, không phải cha-con. Đối chiếu từng dòng với evidence table mục 19, không cần nhớ toàn bộ source.

## 23. Chương trình C: giải mã big-endian và dịch cửa sổ

Đây là model độc lập không cần dtc, không truy cập MMIO, không đọc firmware/DTB thật. Nó cho phép học bản chất cell encoding và kiểm tra arithmetic, trước khi dùng tools đọc DTB. Hàm cells chỉ nhận đúng số byte n*4, n từ 0 đến 2, output pointer hợp lệ. Khi n=0 và len0, value0 là convenience của model dành cho size omitted; không biến nó thành field số trên wire. Tạo từng uint32_t từ 4 byte sau cast trước shift để tránh integer promotion signed; ghép bằng uint64_t. Hàm translate nhận window tuyến tính giả định, chỉ translate toàn bộ resource length dương, kiểm cả window không wrap và địa chỉ resource nằm trọn. Không dùng cho PCI, DMA ranges, interrupt specifiers hoặc I²C.

```c
#include <assert.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

/* A bounded teaching model for ordinary 0..2-cell unsigned values.
 * Not a general DTB parser or a Linux bus translator. */
static bool cells(const uint8_t *p, size_t len, unsigned n, uint64_t *out)
{
    if (!out || n > 2 || len != (size_t)n * 4 || (len && !p))
        return false;
    uint64_t v = 0;
    for (unsigned i = 0; i < n; ++i) {
        uint32_t c = ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16)
                   | ((uint32_t)p[2] << 8) | (uint32_t)p[3];
        v = (v << 32) | c;
        p += 4;
    }
    *out = v;
    return true;
}

struct window {
    uint64_t child, parent, span;
};

/* Translate an entire nonempty byte resource in one simple-bus window.
 * Validate inclusive last bytes without overflowing addition. */
static bool translate(struct window w, uint64_t addr, uint64_t size,
                      uint64_t *out)
{
    if (!out || !size || !w.span ||
        w.span - 1 > UINT64_MAX - w.child ||
        w.span - 1 > UINT64_MAX - w.parent ||
        addr < w.child)
        return false;
    uint64_t delta = addr - w.child;
    if (delta >= w.span || size > w.span - delta)
        return false;
    *out = w.parent + delta;
    return true;
}

int main(void)
{
    const uint8_t addr64[] = {0, 0, 0, 1, 0x23, 0x45, 0x67, 0x89};
    const uint8_t reg[] = {0, 1, 0, 0, 0, 0, 0x10, 0};
    uint64_t addr = 0, size = 0, phys = 0;
    assert(cells(addr64, sizeof addr64, 2, &addr));
    assert(addr == UINT64_C(0x123456789));
    printf("two cells = 0x%" PRIx64 "\n", addr);
    assert(cells(reg, 4, 1, &addr));
    assert(cells(reg + 4, 4, 1, &size));
    assert(addr == 0x10000 && size == 0x1000);
    struct window bus = {0, 0x48000000, 0x100000};
    assert(translate(bus, addr, size, &phys));
    assert(phys == 0x48010000);
    printf("GPIO resource = 0x%" PRIx64 "..0x%" PRIx64 "\n",
           phys, phys + size - 1);
    assert(translate(bus, 0xfffff, 1, &phys) && phys == 0x480fffff);
    assert(!translate(bus, 0xfffff, 2, &phys));
    assert(phys == 0x480fffff); /* failure leaves output unchanged */
    assert(!translate(bus, 0x100000, 1, &phys));
    assert(!translate(bus, 0, 0, &phys));
    assert(!translate((struct window){10, 20, 4}, 9, 1, &phys));
    assert(!translate((struct window){0, UINT64_MAX, 2}, 0, 1, &phys));
    assert(!translate((struct window){UINT64_MAX, 0, 2}, UINT64_MAX, 1, &phys));
    assert(translate((struct window){UINT64_MAX, UINT64_MAX, 1},
                     UINT64_MAX, 1, &phys) && phys == UINT64_MAX);
    uint64_t sentinel = 42;
    assert(!cells(reg, 3, 1, &sentinel) && sentinel == 42);
    assert(!cells(reg, sizeof reg, 3, &sentinel) && sentinel == 42);
    assert(!cells(NULL, 4, 1, &sentinel) && sentinel == 42);
    assert(cells(NULL, 0, 0, &sentinel) && sentinel == 0);
    puts("PASS: big-endian cells, translation, boundary and overflow model");
    return 0;
}
```

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check dt-check clean
cells: cells.c
	$(CC) $(CFLAGS) $< -o $@
check: cells
	./cells
dt-check:
	sh dt-check.sh
clean:
	rm -f cells board.dtb disabled.dtb roundtrip.dts
```

### Walkthrough có thể tái tạo

Dãy addr64 byte đầu 00 00 00 01 cho high1; byte sau 23 45 67 89 cho low0x23456789, ghép như mục 8. Dãy reg tám byte biểu diễn offset 0x10000 và size 0x1000. Decoder đọc hai cell riêng n=1. Translation delta0x10000, span0x100000, còn 0xf0000 bytes trong window, đủ 0x1000. Phys = 0x48010000. assert kiểm kết quả, không chỉ in ra để người dùng đoán. Boundary case 0xfffff size1 nằm đúng byte cuối, size2 fail. Window cuối UINT64_MAX span1 hợp lệ; span2 wrap nên bị reject. Output sentinel không đổi khi malformed, giống tư duy failure atomicity T19.

```bash
cd labs/t21
make check
make clean
```

Output dự kiến (đối chiếu actual trên host): two cells = 0x123456789, GPIO resource = 0x48010000..0x48010fff và PASS. Compiler line/path khác tùy môi trường. Assertion failure phải tìm input, actual, expected; không sửa expected chỉ vì thấy output khác. Khi thử thay code, dùng bản sao lab. Ví dụ cố tình bỏ guard full length, dự đoán ca size2 cuối window sẽ làm assert fail. Vì chương trình chỉ hoạt động trên integer và byte array, không gây truy cập phần cứng. Test này không chứng minh kernel of_translate_address thực hiện y hệt model; mục tiêu chứng minh arithmetic và invariants.

## 24. Lab DTB: compile, đọc property và decompile

Cài device-tree-compiler theo hướng dẫn distro trong máy lab (nếu chưa có); package Ubuntu cung cấp dtc và fdtget. Dtc nhận -I dts input text, -O dtb output binary; -i thêm include directory; -o chọn output. Không dùng dtc trực tiếp trên kernel DTS phụ thuộc CPP như mục 20. Ở đây source do ta tự tạo, không có macro CPP. Mọi command chạy trong thư mục lab hoặc tmp, không ghi tới /boot, không tải module và không deploy.

```bash
cd labs/t21
dtc -I dts -O dtb -i . -o board.dtb board.dts
dtc -I dts -O dtb -i . -o disabled.dtb disabled.dts
fdtget -t x board.dtb /soc@48000000 ranges
fdtget -t x board.dtb /soc@48000000/gpio@10000 reg
fdtget -t x board.dtb /soc@48000000/gpio@10000 phandle
fdtget -t x board.dtb /leds/led-0 gpios
fdtget -t s board.dtb /aliases i2c0
fdtget -t s disabled.dtb /soc@48000000/i2c@20000 status
fdtget -t s disabled.dtb /soc@48000000/i2c@20000/sensor@48 status
dtc -I dtb -O dts -o roundtrip.dts board.dtb
```

Expected output theo fixture: ranges 0 0 48000000 100000, reg 10000 1000, một số phandle, gpios cùng số phandle đó rồi 15 1 (hex), alias path /soc@48000000/i2c@20000, parent disabled, child okay. Không ghi cứng phandle vào oracle. Dtc decompile có thể in warning vì numeric phandle hoặc hình thức source sau decompile; giữ log thật, phân biệt warning với lỗi compile và lỗi schema. Chạy script sau để kiểm nhiều property độc lập và roundtrip. Script viết vào mktemp rồi cleanup; không ghi firmware thật.

```bash
#!/bin/sh
# Read-only inspection of generated teaching artifacts; never boot them.
set -eu
export LC_ALL=C
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
dtc -I dts -O dtb -i . -o "$tmp/board.dtb" board.dts
dtc -I dts -O dtb -i . -o "$tmp/disabled.dtb" disabled.dts
dtb="$tmp/board.dtb"
bus=/soc@48000000
gpio="$bus/gpio@10000"
i2c="$bus/i2c@20000"
sensor="$i2c/sensor@48"
test "$(fdtget -t s "$dtb" / compatible)" = "edu,board-model edu,soc-model"
test "$(fdtget -t x "$dtb" "$bus" ranges)" = "0 0 48000000 100000"
test "$(fdtget -t x "$dtb" "$gpio" reg)" = "10000 1000"
test "$(fdtget -t x "$dtb" "$sensor" reg)" = "48"
phandle=$(fdtget -t x "$dtb" "$gpio" phandle)
test "$(fdtget -t x "$dtb" /leds/led-0 gpios)" = "$phandle 15 1"
test "$(fdtget -t s "$dtb" /aliases i2c0)" = "$i2c"
test "$(fdtget -t s "$dtb" "$i2c" status)" = "okay"
test "$(fdtget -t s "$tmp/disabled.dtb" "$i2c" status)" = "disabled"
test "$(fdtget -t s "$tmp/disabled.dtb" "$sensor" status)" = "okay"
dtc -I dtb -O dts -o "$tmp/roundtrip.dts" "$dtb"
dtc -I dts -O dtb -o "$tmp/roundtrip.dtb" "$tmp/roundtrip.dts"
test "$(fdtget -t x "$tmp/roundtrip.dtb" "$gpio" reg)" = "10000 1000"
test "$(fdtget -t x "$tmp/roundtrip.dtb" /leds/led-0 gpios)" = "$phandle 15 1"
printf 'PASS: DTB properties, GPIO phandle, disabled parent, roundtrip\n'
```

```bash
make dt-check
make clean
```

Nếu môi trường không có dtc/fdtget, ghi rõ phần này pending, vẫn chạy C model. Đừng bịa PASS hay coi kết quả model là đã compile DTB. Dtc success chỉ xác minh compile và một số check, chưa xác nhận binding và hardware; T22 bổ sung schema. Decompile không khôi phục comments, file include ban đầu, macro names, thứ tự override và label nguyên bản nếu không có metadata. Trường __symbols__ nếu được build có thể giữ mapping tên nhưng không khôi phục mọi lịch sử source. So semantic properties thay vì text diff tuyệt đối.

## 25. Debugging và tư duy kỹ sư: từ LED không hoạt động đến evidence

Tình huống: teammate nói "GPIO21 không sáng, tôi đã sửa reg thành địa chỉ CPU và đổi status của LED thành okay". Đừng patch tiếp ngay. Đặt hai giả thuyết có thể phân biệt: H1 DTB build không chứa mapping dự tính vì sai include, override hoặc sai artifact; H2 DTB đúng, nhưng driver/protocol/điện không đúng. Bước một xác định revision và phạm vi hardware, ghi expected mapping. Đọc file đúng commit, lấy hash DTB, dùng fdtget kiểm tuple theo parent. So phandle của provider với gpios, flags và pinctrl; xem controller status và dependency. Nếu phát hiện reg đã thay 0x10000 bằng 0x48010000 trong child space, tính delta và chứng minh nó nằm ngoài ranges fixture. Chỉ sửa đúng tầng đó và chạy positive/negative tests.

Bước hai (chỉ guest hay board đúng revision) đối chiếu deployed DTB và live tree, device binding và log, quyền sở hữu line. Nếu DTB đúng nhưng live khác, điều tra loader/firmware trước khi đổ lỗi driver. Nếu live đúng nhưng probe fail, xem return code, provider chưa ready hay resource lỗi. Nếu consumer request thành công nhưng tín hiệu sai, xem pinctrl, schematic, polarity, power và phép đo phù hợp. Không dùng dmesg thiếu log làm kết luận hardware hỏng. Phân biệt điều quan sát được và suy diễn. Viết nhật ký debug theo từng bằng chứng.

### Engineering Mindset – Tư duy kỹ sư

Independent: tự vẽ topology và tính 5 property trước khi chạy fdtget; viết phản ví dụ window crossing, không xem solution. Guided: mở gợi ý từ parent → cell count → ranges → phandle, mỗi lần kiểm một giả thuyết. AI-Assisted: yêu cầu AI review câu "reg luôn là physical address; nếu child status okay thì Linux chắc chắn probe; GPIO offset 21 tương ứng /dev/gpiochip0 line21". Chỉ chấp nhận nhận định sau khi tìm binding, source đúng tag và thí nghiệm fixture. Yêu cầu AI liệt kê giả định, không yêu cầu đoán pinout. Nếu AI đề xuất đọc/ghi /dev/mem để thử địa chỉ giả, bác bỏ: đó là sai môi trường, sai ownership, có thể đụng hardware. Học cách kiểm bằng code và static artifact trước. Senior engineer sẽ xét tính tái sử dụng driver, review DTS diff, versioned artifact, tương thích binding và recovery trước thay đổi boot.

## 26. Tự kiểm tra và nối tới binding (T22)

Lập checklist cá nhân: nhìn node biết parent bus, giải từng cell của reg/ranges, truy phandle tới provider, nói được vì sao clock/reset/pinctrl khác GPIO, giải thích khác nhau giữa source label, full path, alias và numeric phandle. Kiểm tính byte big-endian khi đọc bằng C, không ép pointer. Thực hành hai lab (model và compile DTB), lập bảng ít nhất năm property có bằng chứng từ DTB nếu công cụ có sẵn. Thử challenge bằng một biến thể địa chỉ khác và status parent khác, dự đoán trước khi chạy, ghi output thật và giới hạn. Làm quiz, thẻ và câu hỏi phỏng vấn bên dưới, không dùng điểm quiz để tự chứng minh đã bring-up board.

Tóm tắt: DT không thay thế driver hay schematic. Nó là hợp đồng mô tả machine, model hardware topology và dependencies, dựa trên binding. Parent quyết định cách đọc reg; ranges đổi address space; phandle nối consumer với provider; GPIO/I²C/IRQ có format riêng; status không phải probe status. DTB là artifact đã compile, firmware có thể thay đổi khi handoff, live tree là bằng chứng ở runtime. Ngay cả cây hợp lệ cấu trúc vẫn có thể sai binding hoặc sai hardware. Trong T22, ta sẽ kiểm YAML schema, marker và so DTB with live tree trong guest có kiểm soát. Sau đó T23 mới tập trung platform matching, probe, resource ownership và lỗi deferred. Chỉ tiếp tục khi tự giải thích được vì sao sensor reg <0x48> không thể dùng như địa chỉ CPU và hai reader nhìn cùng DTB có thể đưa ra kết luận khác nếu bỏ qua parent.
