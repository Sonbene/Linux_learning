## 01 · GPIO: a software bit connecting to a physical circuit

An LED or button seems simple until you must prove its path from application to Linux GPIO subsystem, controller, pin multiplexer, pad and external circuit. A successful API call does not guarantee the intended physical signal. The main skills are correct identity, polarity, direction, bias and ownership. This chapter uses a host mapping model and optional gpio-sim guest to study the actual subsystem safely without guessing board wiring.

## 02 · Prerequisites and authoritative documentation

Review kernel build/rootfs, fd/ioctl and evidence tiers. The Linux 6.12 GPIO consumer API, GPIO character-device v2 UAPI, legacy documentation, gpio-sim and libgpiod explain the interfaces. Board electrical and pin mapping facts require the actual schematic, reference manual and board revision. No verified board pinout can be inferred from a generic tutorial. Work on simulated fixtures first and mark hardware information UNKNOWN if absent.

## 03 · From register bits to pads

Controllers commonly provide direction, input sampling, output latches and interrupt status/masks; exact registers depend on SoC. Onboard hardware may be accessed through mapped registers by a kernel driver, whereas an I2C or SPI expander needs bus transactions that can sleep. gpiolib maps a chip/offset to a descriptor and delegates to controller operations. Pinmux selects GPIO versus alternate functions; pad controls and the circuit determine electrical behavior. A header pin is not automatically a GPIO offset.

```flow
Application | Chip and line request via UAPI or library.
GPIO chardev | Validate config and ownership; create request fd.
gpiolib | Resolve descriptor and logical flags.
gpio_chip | Dispatch controller or expander ops.
Pad / pinctrl | Mux, bias, drive and thresholds.
Circuit | Actual voltage, supply, load and switch.
```

## 04 · Reading a schematic like an engineer

Start with the physical connector and net name, such as USER_BTN_N. A suffix may suggest active-low, but confirm in the circuit and component documentation. Trace the net to the SoC ball or expander pin, find alternate mux function and bank/offset in the TRM, then inspect device-tree mapping and driver consumer. Document board revision, voltage domain, bias and existing owner. Leave unresolved mappings unknown rather than substituting another board's example.

## 05 · Electrical basics: why floating inputs are problematic

An input typically has high impedance and may not have a defined logic level if no circuit drives it. Leakage, capacitance and electrical noise can yield random transitions. A compatible pull-up or pull-down biases the signal in the inactive state. One common active-low button topology pulls to a supported supply and connects to ground when pressed; actual voltage and resistance require board-specific design. Do not assume GPIO voltage tolerance or switch an unknown input into output to test it.

## 06 · Direction is separate from logical polarity

Direction describes whether the line is read or driven. Active-low describes logical assertion: in a simple binary model, logical=raw XOR active_low. A raw low is logical active when the flag is set. Do not invert again if a GPIO descriptor or userspace request already applies polarity. Bias sets the undriven level, not direction or assertion. Open-drain is a drive topology and can release the line rather than actively driving high; it requires compatible circuit conditions.

```formula
Logical polarity :: logical_active = raw_level xor active_low :: Apply XOR once if polarity is not already handled.
Active-low pressed :: 0 xor 1 = 1 :: Electrical low means logical active.
Active-low released :: 1 xor 1 = 0 :: Electrical high means logical inactive.
```

## 07 · Legacy integer GPIO: why not use it in a new design?

Older Linux systems used global numbers assigned from controller bases and offsets, plus APIs such as gpio_request and the /sys/class/gpio export interface. Numbering may change with firmware, probe order and additional controllers. That sysfs GPIO ABI is deprecated for new userspace designs; character-device v2 is the modern interface. This does not make all sysfs attributes obsolete. Kernel consumer drivers typically use descriptors rather than global arithmetic.

## 08 · Kernel descriptor-based consumer API

devm_gpiod_get(dev, connection_id, flags) resolves a firmware/board mapping, commonly a property such as reset-gpios according to the documented binding. Handle ERR_PTR with IS_ERR/PTR_ERR; optional APIs have different behavior. GPIOD_OUT_LOW is a logical initial low, incorporating configured polarity. Use gpiod_get/set_value or their _cansleep variants according to the provider and context; raw functions deliberately bypass inversion. devm management follows device lifetime, not any unrelated fd.

```c
/* Sketch trong probe của driver thật, không phải module lab này. */
desc = devm_gpiod_get(dev, "reset", GPIOD_OUT_LOW);
if (IS_ERR(desc))
    return PTR_ERR(desc);
/* Trong process context nếu controller có thể ngủ: */
gpiod_set_value_cansleep(desc, 1); /* logical active */
```

## 09 · GPIO character-device ABI v2

Open a verified /dev/gpiochipN to query chip and line metadata. GET_CHIPINFO and GPIO_V2_GET_LINEINFO do not acquire lines. GPIO_V2_GET_LINE_IOCTL supplies requested offsets, flags, attributes and consumer label and returns an independent request fd. Request-index masks refer to positions in the offset list, not global GPIO numbers. This descriptor owns the requested lines until its final reference closes even if the chip fd was closed earlier.

```flow
Chip fd | Inventory only, no reservation.
Request ioctl | Offsets, flags and consumer.
Request fd | Own line access and events.
dup / fork | Keep shared descriptor references.
Final close | Release request; no output guarantee.
```

## 10 · Ownership and EBUSY

A line may already be used by a kernel driver, hog or another process. Line metadata can show USED and consumer label, but query does not reserve the line; another actor can request it before your next ioctl. The request operation is authoritative and may return EBUSY. Identify the legitimate owner and interface rather than overriding it or relaxing file permissions. Close every duplicate of the request when finished; do not promise an output level after the request is released.

## 11 · Output initial values and glitches

When acquiring an output, specify its initial logical value in the request configuration if supported, rather than requesting first and setting afterward. This reduces software-visible intermediate states but cannot guarantee electrically glitch-free behavior across boot, mux transition or power sequencing. Consider external pull, reset timing, load and controller capabilities from actual documentation. The lab does not drive arbitrary physical GPIO; use input fixtures and schematic analysis.

## 12 · Mapping by identity instead of enumeration

Adding a GPIO expander can change which device is gpiochip0. Two simulated chips each have offset zero but distinct identity and line names. Match the intended chip and a unique line name; reject missing or duplicate matches rather than guessing zero. Production mappings should use reliable firmware or board identity and validate line count and ownership. Treat enumerated node paths as discovered runtime handles, not universally stable hardware IDs.

## 13 · Mapping model: testing errors without privilege

The host model permutes chip ordering, validates name matching, rejects ambiguity and checks polarity. Predict results for a reordered list, duplicate target name and absent target before running. A successful synthetic lookup demonstrates the resolver's rule only; it does not issue ioctl, sample voltage or verify wiring. Modify a local copy to hardcode the first chip and ensure the test detects the failure.

```c
#include <assert.h>
#include <stdio.h>
#include <string.h>
/* Synthetic inventory: not gpiolib or real voltage. */
struct line { const char *chip, *label, *name; unsigned offset; };
static int locate(const struct line *ls, unsigned n, const char *label,
                  const char *name, const struct line **out)
{
    *out=NULL;
    for (unsigned i=0;i<n;++i) {
        if (strcmp(ls[i].label,label) || strcmp(ls[i].name,name)) continue;
        if (*out) { *out=NULL; return -2; }
        *out=&ls[i];
    }
    return *out ? 0 : -1;
}
static unsigned logical(unsigned raw, unsigned active_low)
{
    assert(raw<=1 && active_low<=1);
    return raw ^ active_low;
}
int main(void)
{
    const struct line a[]={{"gpiochip0","panel","button",2},
                           {"gpiochip1","aux","button",0}};
    const struct line b[]={{"gpiochip0","aux","button",0},
                           {"gpiochip1","panel","button",2}};
    const struct line duplicate[]={{"gpiochip3","panel","button",2},
                                   {"gpiochip4","panel","button",1}};
    const struct line *m;
    assert(locate(a,2,"panel","button",&m)==0 &&
           m->offset==2 && !strcmp(m->chip,"gpiochip0"));
    assert(locate(b,2,"panel","button",&m)==0 &&
           m->offset==2 && !strcmp(m->chip,"gpiochip1"));
    assert(locate(b,2,"missing","button",&m)==-1 && !m);
    assert(locate(duplicate,2,"panel","button",&m)==-2 && !m);
    for(unsigned r=0;r<2;++r)
        for(unsigned p=0;p<2;++p)
            printf("raw=%u active_low=%u logical=%u\n",r,p,logical(r,p));
    assert(logical(0,1)==1 && logical(1,1)==0);
    puts("PASS: mapping reorder, absent/ambiguous and polarity model");
}
```

## 14 · Raw UAPI inventory: observe actual kernel metadata

The inventory opens the supplied chip path read-only, fetches chip info and iterates valid offsets with GPIO_V2_GET_LINEINFO_IOCTL. Zero-initialize UAPI structures including reserved fields. It prints line names/consumer/flags and finds a unique named line without requesting or changing it. A successful inventory is not a reservation or proof of electrical mapping. Use headers that actually define UAPI v2 rather than reproducing unknown layouts manually.

```c
/* Read-only v2 chip/line inventory; no line requests or writes. */
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <linux/gpio.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>
int main(int argc,char **argv)
{
    if (argc!=2 && argc!=3) {
        fprintf(stderr,"usage: %s /dev/gpiochipN [exact-line-name]\n",argv[0]);
        return 2;
    }
    int fd=open(argv[1],O_RDONLY|O_CLOEXEC);
    if (fd<0) { perror("open chip"); return 1; }
    struct gpiochip_info chip={0};
    if (ioctl(fd,GPIO_GET_CHIPINFO_IOCTL,&chip)<0) {
        perror("chip info"); close(fd); return 1;
    }
    printf("chip=%.*s label=%.*s lines=%u\n",GPIO_MAX_NAME_SIZE,chip.name,
           GPIO_MAX_NAME_SIZE,chip.label,chip.lines);
    unsigned matches=0,last=0;
    for (unsigned i=0;i<chip.lines;++i) {
        struct gpio_v2_line_info li={.offset=i};
        if (ioctl(fd,GPIO_V2_GET_LINEINFO_IOCTL,&li)<0) {
            perror("line info v2"); close(fd); return 1;
        }
        printf("offset=%u name=%.*s consumer=%.*s used=%u active_low=%u\n",
               i,GPIO_MAX_NAME_SIZE,li.name,GPIO_MAX_NAME_SIZE,li.consumer,
               !!(li.flags&GPIO_V2_LINE_FLAG_USED),
               !!(li.flags&GPIO_V2_LINE_FLAG_ACTIVE_LOW));
        if (argc==3 && strlen(argv[2])<GPIO_MAX_NAME_SIZE &&
            !strncmp(li.name,argv[2],GPIO_MAX_NAME_SIZE)) {
            ++matches; last=i;
        }
    }
    if (close(fd)<0) { perror("close"); return 1; }
    if (argc==3) {
        if (matches!=1) {
            fprintf(stderr,"expected exactly one match, found %u\n",matches);
            return 2;
        }
        printf("match offset=%u\n",last);
    }
    return 0;
}
```

## 15 · gpio-sim: a real kernel fixture, not physical hardware

With a kernel supporting gpio-sim and configfs configured in the isolated guest, create a simulated device and bank, declare lines and names, then activate it. Linux creates a normal GPIO chip whose request path can be exercised. Its simulator controls can change synthetic input pull. This tests actual kernel subsystem paths in a fixture; it cannot measure electrical noise, voltage, hardware interrupt latency or pinmux behavior on a board.

```flow
configfs | Define device, bank, count and names.
live=1 | Instantiate simulated chip.
Identity | Discover runtime dev_name/chip_name.
Synthetic pull | Change simulator input after setup.
live=0 | Destroy after requests close.
rmdir | Remove line, bank and device groups.
```

## 16 · Complete fixture setup and cleanup script

The script accepts only the documented fixture tags, refuses to overwrite an existing fixture, and reads generated dev_name/chip_name to discover the actual device. Cleanup releases the live configuration and directory hierarchy; a failed create may require inspecting partial state before retrying. It does not load modules or mount configfs automatically. Follow matching kernel documentation if a path is absent, and never treat an example chip number as the actual identity.

```bash
#!/bin/sh
# Guest VM only. Change ONLY named synthetic chips, never physical GPIO.
set -eu
[ "$#" -ge 2 ] || { echo "usage: $0 create|info|pull|destroy a|b [pull-up|pull-down]" >&2; exit 2; }
op=$1
case "$2" in a|b) tag=$2;; *) exit 2;; esac
root=/sys/kernel/config/gpio-sim
dev=$root/elm-$tag
bank=$dev/bank0
[ -d "$root" ] || { echo 'gpio-sim configfs absent' >&2; exit 2; }
# Refuse paths that aren't our fixture before modifying them.
verify() {
    [ -d "$bank/line0" ] && [ "$(cat "$bank/line0/name")" = "elm-$tag-btn" ]
}
path() {
    verify
    chip=$(cat "$bank/chip_name")
    platform=$(cat "$dev/dev_name")
    case "$chip" in gpiochip[0-9]*) ;; *) return 1;; esac
    case "$platform" in gpio-sim.[0-9]*) ;; *) return 1;; esac
    printf '%s\n' "/sys/devices/platform/$platform/$chip"
}
case "$op" in
create)
    [ ! -e "$dev" ] || { echo 'fixture exists, refuse overwrite' >&2; exit 2; }
    mkdir "$dev"
    cleanup() {
        set +e
        [ ! -f "$dev/live" ] || printf '0\n' > "$dev/live"
        for i in 3 2 1 0; do [ ! -d "$bank/line$i" ] || rmdir "$bank/line$i"; done
        [ ! -d "$bank" ] || rmdir "$bank"
        rmdir "$dev"
    }
    trap cleanup EXIT
    mkdir "$bank"
    printf '4\n' > "$bank/num_lines"
    for i in 0 1 2 3; do mkdir "$bank/line$i"; done
    printf 'elm-%s-btn\n' "$tag" > "$bank/line0/name"
    printf 'elm-%s-led\n' "$tag" > "$bank/line1/name"
    printf 'elm-%s-aux2\n' "$tag" > "$bank/line2/name"
    printf 'elm-%s-aux3\n' "$tag" > "$bank/line3/name"
    printf '1\n' > "$dev/live"
    trap - EXIT
    ;;
info)
    p=$(path)
    printf 'chip=/dev/%s\npull=%s/sim_gpio0/pull\n' "$(basename "$p")" "$p"
    ;;
pull)
    [ "$#" -eq 3 ] || exit 2
    case "$3" in pull-up|pull-down) ;; *) exit 2;; esac
    p=$(path)
    printf '%s\n' "$3" > "$p/sim_gpio0/pull"
    ;;
destroy)
    verify
    printf '0\n' > "$dev/live" # release ALL line requests first
    for i in 3 2 1 0; do rmdir "$bank/line$i"; done
    rmdir "$bank" "$dev"
    ;;
*) exit 2;;
esac
```

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
map_model: map_model.c
	$(CC) $(CFLAGS) $< -o $@
inventory: inventory.c
	$(CC) $(CFLAGS) $< -o $@
check: map_model inventory
	./map_model
	sh -n sim.sh
clean:
	rm -f map_model inventory
```

## 17 · Lab 1: host mapping and inventory compilation

Run the model and compile the inventory with Linux UAPI headers, without root. Record the predicted raw/logical table and resolver output. Try an inverted polarity or duplicate name in a copied model and verify rejection. If gpio_v2_line_info is unavailable, check installed headers and document the missing build prerequisite. Compiling proves type compatibility with those headers, not that a guest kernel offers the feature.

```bash
cd labs/t17
make check
```

## 18 · Lab 2: create two gpio-sim chips and locate lines

In the disposable VM, confirm required configfs and gpio-sim support. Create both fixtures and obtain their actual chip paths from the script output. The uniquely named button line should be offset zero on each fixture, but the chip enumeration may differ. Query each and deliberately query the wrong chip for the other name to verify rejection. Keep all requests closed before destroying fixtures; record actual output separately from the example.

```bash
sudo modprobe gpio-sim
mountpoint /sys/kernel/config
# Nếu chưa mount trong VM, mount tại mountpoint chuẩn:
# sudo mount -t configfs none /sys/kernel/config
sudo sh sim.sh create a
sudo sh sim.sh create b
sudo sh sim.sh info a
sudo sh sim.sh info b
```

```bash
CHIP_A=$(sudo sh sim.sh info a | sed -n 's/^chip=//p')
CHIP_B=$(sudo sh sim.sh info b | sed -n 's/^chip=//p')
sudo ./inventory "$CHIP_A" elm-a-btn
sudo ./inventory "$CHIP_B" elm-b-btn
```

```bash
sudo sh sim.sh destroy b
sudo sh sim.sh destroy a
```

## 19 · Lab 3: map a board without applying power

Choose a documented board revision and identify a button and LED net using its official schematic, pinout and TRM. Make a mapping table from header to pad, mux, controller, offset, polarity, bias, voltage domain, firmware property, consumer and expected line name. Unknown information stays unknown. Do not attach wiring on the basis of a guessed value. Compare how such identity differs from the two synthetic chips.

## 20 · Debugging the wrong LED after a kernel update

An application that assumed gpiochip0 offset1 may target another controller after a probe-order change. Treat that as a hypothesis: stop unintended output, compare old/new chip labels, line names/counts and DT and board revision, then exercise reordered fixtures. Do not change the offset at random. A stable resolver needs explicit identity, ambiguity rejection and ownership validation before opening a line.

## 21 · Debugging a randomly changing released button

Possible causes include floating input, unsupported bias setting, wrong mux, circuit noise, mechanical bounce or incorrect logical inversion. Establish actual circuit and configured direction/bias first, then investigate event history. Longer debounce cannot repair wrong routing or voltage. gpio-sim only produces synthetic changes, not physical noise measurements. Use appropriate board documentation and safe measurement procedures for any later hardware diagnosis.

## 22 · Independent challenge: a resolver that rejects ambiguity

Create mappings for two fictional board revisions using the provided fixture identity. Require an explicit chip identity and unique line name; reject empty, missing or duplicated names and unexpected offsets. Test reorder, absent chip and count changes without touching a real pin. Compare error reports and explain which information a production deployment must provide. Avoid a fallback to the first node merely to make the test pass.

## 23 · Engineering mindset

Draw every boundary from application handle to circuit. Review an AI answer identifying GPIO 17 without specifying board revision, hardcoding chip numbering, using old sysfs export, double-inverting active-low or trying to override EBUSY. Require source references and a verified mapping. Check direction, bias and polarity independently. Use the model, then guest simulation and only later hardware evidence, never treating these as equivalent.

## 24 · Interview and knowledge assessment

Explain global numbers versus chip offsets, chip fd versus request fd, logical versus raw values, _cansleep context, pull resistors and ownership lifetime. Why is line-info USED not a synchronization primitive, and why is deprecated GPIO sysfs different from sysfs attributes generally? Draw the request state machine and complete the self-check. Record simulator and physical-board evidence separately.

## 25 · Next: events instead of repeated reads

Polling instantaneous GPIO values can miss a pulse that occurs between samples and waste CPU. Character-device v2 supplies edge events with sequence and timestamp through the request fd. T18 builds input-only capture, readiness and integrity validation. Retain the fixture script but clean up each request and simulated chip after use. Review GPIO consumer, chardev v2 and simulator documentation before moving on.

## 26 · Summary: mapping is a contract

Correct pin behavior requires correct identity, polarity, mux, ownership and electrical conditions, not just return 0. Host mapping checks validate design policy; gpio-sim exercises a kernel fixture; actual board testing validates physical behavior. Keep each tier distinct and record what you do not yet know. Use the standard kernel subsystem rather than implementing an undocumented register interface.

```dts
/* Phác thảo cho board giả định; không nạp lên board thật. */
example-consumer {
    compatible = "example,consumer";
    reset-gpios = <&example_gpio 3 GPIO_ACTIVE_LOW>;
    pinctrl-names = "default";
    pinctrl-0 = <&example_pins>;
};
```
