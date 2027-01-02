## 01 · Why a simple LED needs a device model

An indicator is a product-level function, not just a register bit. Linux LED class offers a common brightness and trigger interface while GPIO descriptors and providers hide controller details. This enables reusable software across board revisions, including sleepable expanders. Compare the standard gpio-leds solution with a small synthetic teaching driver.

## 02 · Three contracts from application to pad

The application requests a logical LED state; LED core handles brightness, blink and triggers. The consumer translates that request into GPIO logical activity; gpiolib resolves ownership and polarity while the provider operates its controller. The PCB converts pad voltage into current and light. A successful software request is not an optical measurement.

```flow
Application | status brightness or trigger
LED core | ABI, brightness, blink and callback
LED driver | map to logical activity
GPIO descriptor | provider, line, polarity and operation
Controller | MMIO or bus operation
Board | pad, resistor, supply and light
```

## 03 · Read the LED circuit and electrical limits

A series resistor limits current; diode forward drop, pad voltage, source/sink limits and transistor topology matter. Active-high and active-low wiring can both represent an illuminated LED. The example arithmetic assumes idealized levels and ignores driver losses. Check actual schematic and datasheet before connecting hardware; simulated GPIO is sufficient for this lab.

```flow
Active-high example | output to series resistor and LED to ground
Active-low example | supply to series resistor and LED to output
Transistor topology | read schematic
Logical request | activity is not always high
```

```formula
Illustrative voltage drop :: 3.3 − 2.1 = 1.2 :: ignores output and transistor losses
Illustrative current :: I = frac(1.2;330) ≈ 0.00364 :: simplified DC series resistance
Milliamps :: 0.00364 × 1000 ≈ 3.64 :: assumed, check actual datasheet
```

## 04 · Logical versus raw value

For active-low wiring logical 1 corresponds to raw 0, and logical 0 to raw 1. The descriptor layer already handles active-low semantics; manually inverting a logical value before calling its setter produces a double inversion. Use logical operations for the intended function and raw readback only when explicitly interpreting physical levels.

```formula
Logical-to-raw :: R = L xor A :: A=1 represents active-low
Inactive active-low :: 0 xor 1 = 1 :: raw high
Active active-low :: 1 xor 1 = 0 :: raw low
Double inversion :: 1 xor 1 xor 1 = 1 :: manually inverted before descriptor flips again
```

```c
/* Correct for both wiring polarities, given a valid descriptor and sleepable context. */
gpiod_set_value_cansleep(desc, brightness != LED_OFF);

/* Wrong: manual inversion duplicates descriptor mapping on active-low lines. */
gpiod_set_value_cansleep(desc, !(brightness != LED_OFF));
```

| Polarity | Logical value | Expected push-pull raw | Meaning |
| --- | --- | --- | --- |
| Active-high | 0 | 0 | Off |
| Active-high | 1 | 1 | On |
| Active-low | 0 | 1 | Off |
| Active-low | 1 | 0 | On |

## 05 · Descriptor lookup and Device Tree

A descriptor belongs to a device's request of a GPIO line. devm_gpiod_get with a consumer ID resolves a named GPIO property, provider and flags through firmware. Use the consumer's documented binding rather than assuming a global integer GPIO number. Check ERR_PTR and defer when the provider is not yet available.

```dts
/* Teaching example with two-cell GPIO specifier for this provider only. */
elm-status {
    compatible = "edu,elm-led-t26";
    status-gpios = <&elm26_bank 0 1>;
};
```

```c
struct gpio_desc *gpio;

gpio = devm_gpiod_get(dev, "status", GPIOD_OUT_LOW);
if (IS_ERR(gpio))
    return dev_err_probe(dev, PTR_ERR(gpio), "status GPIO unavailable\n");
```

## 06 · Device model and distinct objects

A platform device represents the DT consumer and binds a platform driver. The GPIO chip represents the provider of lines; its descriptor is acquired by the consumer. The LED class device exposes a functional interface. A single driver instance may publish one or more LEDs, each with correct separate state and lifetime.

```flow
DT platform device | match consumer
Provider | chip and local line
Probe | own descriptor and instance state
Class | publish brightness and trigger
Lifetime | unpublish before descriptor and state release
```

| Object | Role | Typical evidence |
| --- | --- | --- |
| Platform device | Firmware consumer | driver/of_node links |
| GPIO chip | Line provider | gpioinfo, label and offset |
| LED class device | Common LED interface | /sys/class/leds/ |
| Descriptor | Driver line access | Consumer label and flags |

## 07 · Brightness is a functional ABI, not voltage

LED class exposes brightness values between zero and max_brightness. A binary GPIO LED typically maps zero to inactive and nonzero to active, not to analog voltage. Other backends may support intensity control. Inspect the interface's max value and trigger state; do not assume a brightness number equals a PWM percentage or measured luminance.

```bash
# Read only: run on any lab guest; names vary.
for led in /sys/class/leds/*; do
    [ -e "$led/brightness" ] || continue
    printf '%s max=' "$(basename "$led")"
    cat "$led/max_brightness"
    readlink -f "$led"
    [ ! -r "$led/trigger" ] || cat "$led/trigger"
done
```

## 08 · Triggers and the source of policy

A trigger is a kernel mechanism deciding brightness based on events or timing, such as timer or heartbeat where configured. An application writing brightness while a trigger is active may conflict with its policy. Identify which actor owns functional decisions and use the documented trigger semantics. The GPIO descriptor itself remains owned by the LED consumer.

| Control | Decision source | GPIO owner |
| --- | --- | --- |
| Manual | Application request | LED driver |
| Timer trigger | LED core timer/work | LED driver |
| Hardware blink | Provider blink_set | LED driver |
| Separate gpioset | Other GPIO consumer | Cannot share exclusive line |

## 09 · Blink and Linux timing limitations

A 200-ms active and 800-ms inactive sequence nominally gives 1 second per cycle. Software timers and workqueues can introduce scheduling delays, particularly on a sleepable backend; hardware blink may support different constraints. Compute nominal frequency and ratio, then measure actual timing and jitter if accuracy matters. This is not a hard-real-time pulse generator.

```formula
Nominal period :: T = 200 + 800 = 1000 :: on plus off
Nominal frequency :: f = frac(1000;1000) = 1 :: 1000 ms is one second
Duty ratio :: D = frac(200;1000) × 100 = 20 :: on fraction of full period
```

## 10 · Non-sleeping and blocking callbacks

LED class differentiates brightness_set, which must not sleep, from brightness_set_blocking for operations that can block. The core can defer a blocking operation to workqueue context when appropriate. Match the callback and GPIO API to provider capability; calling a sleepable bus operation in atomic context is a serious context bug.

```flow
led_set_brightness | non-sleeping interface
Fast backend | brightness_set
Sleepable backend | workqueue calls brightness_set_blocking
Device access | bus may block
Observation | distinguish request and physical state
```

## 11 · I2C expanders change the execution contract

An SoC GPIO may be manipulated without sleeping while an I2C expander commonly requires a bus transaction and sleepable locking. gpiod_cansleep distinguishes this property. Use gpiod_set_value_cansleep from sleepable context and design callbacks accordingly. Actual bus transfer errors and timing must be considered separately from a logical request.

```c
/* Sleepable callback in this lesson. */
static int example_set(struct led_classdev *cdev, enum led_brightness val)
{
    /* Private state and valid GPIO descriptor assumed. */
    struct my_state *s = container_of(cdev, struct my_state, cdev);
    gpiod_set_value_cansleep(s->gpio, val != LED_OFF);
    return 0;
}
```

## 12 · Walk upstream gpio-leds in Linux 6.12

Read drivers/leds/leds-gpio.c at the target revision. Probe handles platform data or firmware child nodes, obtains descriptors and creates per-LED state. create_gpio_led handles initial state and callback selection based on sleeping capability, then registers with the class. Follow error unwinding and shutdown choices rather than copying isolated functions.

```flow
gpio_led_probe | firmware or platform data
gpio_leds_create | each child and descriptor
create_gpio_led | sleeping capability, default and direction
Register class | firmware node and attributes
gpio_led_set | map zero or nonzero to logical activity
Cleanup | managed class release and retention policy
```

## 13 · Binding and standard LED names

The gpio-leds binding specifies parent compatible and child GPIO specifiers, inheriting LED common properties. function and color express meaning; function-enumerator differentiates multiple instances where appropriate. Follow the documented naming scheme and avoid inventing a new userspace ABI. Verify child property names and flags against the binding.

```dts
leds {
    compatible = "gpio-leds";
    led-0 {
        gpios = <&elm26_bank 0 1>; /* GPIO_ACTIVE_LOW */
        color = <2>;                /* LED_COLOR_ID_GREEN */
        function = "status";
        default-state = "off";
    };
};
```

## 14 · Default state, boot handoff and glitches

default-state on, off or keep specifies initial logical behavior under gpio-leds. Keep derives the current state if readback is meaningful; off requests inactivity, which can be raw high. Direction changes, boot firmware configuration, pinmux and supply transitions can still create glitches. A software default is not a guarantee across power-up or reset.

```formula
Off with active-low :: L = 0; R = 0 xor 1 = 1 :: logical low maps raw high
Keep with raw low :: L = 0 xor 1 = 1 :: logical on if readback valid
Custom initial state :: L = 0 :: no trigger yet, other policy could change it
```

## 15 · Exclusive GPIO ownership

Ordinary GPIO line requests are exclusive. If the LED driver owns a descriptor, a second GPIO character device request normally fails with EBUSY. LED brightness and its trigger use the same consumer, not two line owners. Never work around ownership by writing MMIO or forcing a conflicting output; release through its proper interface and verify identity.

```flow
Free | no line owner
Acquire | request and configure
Owned | class calls consumer
Other request | reject exclusive conflict
Remove | stop class, drain and release
```

## 16 · Probe deferral and precise errors

A DT consumer may be visible before its GPIO provider registers. Preserve -EPROBE_DEFER so driver core can retry, and distinguish it from malformed properties and busy lines. dev_err_probe reports errors while retaining appropriate deferral information. Do not collapse all causes into EINVAL or use arbitrary sleeps to hide initialization-order problems.

| Observation | Hypothesis | First check |
| --- | --- | --- |
| Node but no class | Unbound or probe failure | Compatible, driver link, logs |
| -EPROBE_DEFER | Supplier not ready | Provider/modules/deferred list |
| -EBUSY | Other consumer | GPIO offset and owner |
| -ENOENT | Missing consumer mapping | Correct status-gpios node |
| Class exists, raw wrong | Polarity/trigger/pinctrl | Trace logical and raw values |

## 17 · Choose stock driver before custom code

A binary status LED generally fits gpio-leds and an existing trigger or userspace policy. The custom lab driver uses a named descriptor and LED class to reveal acquisition, callback and cleanup mechanisms, not because production needs another implementation. Prefer the standard binding and driver unless requirements justify a distinct mechanism.

| Criterion | gpio-leds | elm-led-t26 |
| --- | --- | --- |
| Binding | Upstream | Educational compatible |
| Multiple LEDs | Children | One per instance |
| Callback | Based on can_sleep | Blocking |
| Default/retain | Binding policies | Off, core PM |
| Purpose | Product reuse if suitable | Learn resource lifetime |

## 18 · Complete Linux consumer driver

Read elm_led.c as a resource-lifetime exercise. It matches only the synthetic B compatible, acquires status-gpios, prepares an initial inactive state and registers one LED class device with a sleepable callback. Check return values and cleanup ordering. Build against the disposable guest's matching Linux 6.12 tree; do not load on the host.

```c
// SPDX-License-Identifier: GPL-2.0
/* Teaching driver for a disposable Linux guest with the T26 simulated GPIO. */
#include <linux/device.h>
#include <linux/gpio/consumer.h>
#include <linux/leds.h>
#include <linux/module.h>
#include <linux/of.h>
#include <linux/platform_device.h>
#include <linux/slab.h>

struct elm_led {
    struct led_classdev cdev;
    struct gpio_desc *gpio;
};

static int elm_set(struct led_classdev *cdev, enum led_brightness value)
{
    struct elm_led *led = container_of(cdev, struct elm_led, cdev);

    /* Logical value. The descriptor handles active-low exactly once. */
    gpiod_set_value_cansleep(led->gpio, value != LED_OFF);
    return 0; /* The setter is void: this does not prove electrical output. */
}

static void elm_off(void *data)
{
    struct elm_led *led = data;

    gpiod_set_value_cansleep(led->gpio, 0);
}

static int elm_probe(struct platform_device *pdev)
{
    struct device *dev = &pdev->dev;
    struct elm_led *led;
    int ret;

    led = devm_kzalloc(dev, sizeof(*led), GFP_KERNEL);
    if (!led)
        return -ENOMEM;

    led->gpio = devm_gpiod_get(dev, "status", GPIOD_OUT_LOW);
    if (IS_ERR(led->gpio))
        return dev_err_probe(dev, PTR_ERR(led->gpio),
                             "status GPIO unavailable\n");

    /* LIFO: unregister LED, request off, release GPIO, free state. */
    ret = devm_add_action_or_reset(dev, elm_off, led);
    if (ret)
        return ret;

    led->cdev.name = devm_kasprintf(dev, GFP_KERNEL, "%s:green:status",
                                  dev_name(dev));
    if (!led->cdev.name)
        return -ENOMEM;
    led->cdev.brightness = LED_OFF;
    led->cdev.max_brightness = 1;
    led->cdev.flags = LED_CORE_SUSPENDRESUME;
    led->cdev.brightness_set_blocking = elm_set;
    ret = devm_led_classdev_register(dev, &led->cdev);
    if (ret)
        return dev_err_probe(dev, ret, "cannot register LED\n");

    dev_info(dev, "T26 LED registered: %s\n", dev_name(led->cdev.dev));
    return 0;
}

static const struct of_device_id elm_match[] = {
    { .compatible = "edu,elm-led-t26" },
    { }
};
MODULE_DEVICE_TABLE(of, elm_match);

static struct platform_driver elm_driver = {
    .probe = elm_probe,
    .driver = {
        .name = "elm-led-t26",
        .of_match_table = elm_match,
    },
};
module_platform_driver(elm_driver);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("T26 LED class teaching driver (simulated GPIO lab)");
```

## 19 · Remove, managed resources and asymmetric lifetime

Registration makes callbacks possible; teardown must stop those callbacks before releasing the descriptor and state. The lab acquires state, GPIO, an off action and name before class registration, so reverse managed cleanup unregisters the class first. Follow the core's trigger and work handling; the off action still has a valid line.

```flow
Acquire | state and descriptor before class
Prepare off action and name | cleanup before publish
Register class | callbacks are now possible
Unregister | stop triggers/blink and flush work
Off action | GPIO still owned
Release | no stale callback
```

## 20 · Suspend, resume, shutdown and safe state

Suspend preserves binding but may change controller power and output state. LED_CORE_SUSPENDRESUME enables LED core PM behavior; shutdown retention depends on the chosen driver policy. Trace actual callbacks and hardware dependencies. Logical off, high impedance and electrical safety are not equivalent; verify the circuit and power transitions independently.

| Event | State | Intent | Verify |
| --- | --- | --- | --- |
| Probe | New | Default off/keep/on | Class, owner, raw |
| Suspend | May persist | Core off if PM policy | PM/provider |
| Resume | May reuse | Restore cached brightness | Raw and trigger |
| Remove | Release | Unpublish then off/release | No stale callback |
| Shutdown | Driver dependent | Shutdown policy | Power/reset |

## 21 · Host model for polarity, ownership and lifetime

The C model implements a single synthetic line, provider readiness, active-low conversion, exclusive request and publication failure. Test successful binding, double acquisition, logical values and removal. It does not call Linux gpiolib or model scheduling or electronics. A deterministic host test provides an oracle for the contract only.

```c
/* Policy model only: no GPIO driver, device core, timing or electrical I/O. */
#include <assert.h>
#include <errno.h>
#include <stdbool.h>
#include <stdio.h>

enum owner { FREE, STOCK, CUSTOM };
struct line {
    enum owner owner;
    bool provider, low, published, logical, raw;
};
static void apply(struct line *l, bool logical)
{
    assert(l->owner != FREE);
    l->logical = logical;
    l->raw = logical != l->low;
}
static int acquire(struct line *l, enum owner owner, bool fail_publish)
{
    if (!l->provider)
        return -EAGAIN; /* Model token for probe deferral, not kernel errno. */
    if (l->owner != FREE)
        return -EBUSY;
    l->owner = owner;
    apply(l, false);
    if (fail_publish) {
        l->owner = FREE;
        return -ENOMEM;
    }
    l->published = true;
    return 0;
}
static int set(struct line *l, unsigned brightness)
{
    if (!l->published)
        return -ENODEV;
    if (brightness > 1)
        return -EINVAL; /* Model rejects; LED core can clamp values. */
    apply(l, brightness != 0);
    return 0;
}
static void remove_led(struct line *l)
{
    l->published = false;
    apply(l, false);
    l->owner = FREE;
}
int main(void)
{
    for (unsigned low = 0; low <= 1; ++low) {
        struct line l = { .low = low != 0 };
        assert(acquire(&l, STOCK, false) == -EAGAIN);
        l.provider = true;
        assert(acquire(&l, STOCK, true) == -ENOMEM);
        assert(l.owner == FREE && !l.published);
        assert(acquire(&l, STOCK, false) == 0);
        assert(l.raw == (low != 0));
        assert(acquire(&l, CUSTOM, false) == -EBUSY);
        assert(set(&l, 1) == 0 && l.raw == (low == 0));
        assert(set(&l, 2) == -EINVAL && l.logical);
        assert(set(&l, 0) == 0 && l.raw == (low != 0));
        assert(set(&l, 1) == 0);
        remove_led(&l);
        assert(set(&l, 1) == -ENODEV);
        assert(!l.logical && l.owner == FREE);
        assert(acquire(&l, CUSTOM, false) == 0);
        assert(set(&l, 1) == 0 && l.raw == (low == 0));
        remove_led(&l);
        printf("active_low=%u: off(raw=%u) on(raw=%u), ownership OK\n",
               low, low, !low);
    }
    puts("PASS: LED polarity and lifetime policy model");
    return 0;
}
```

```bash
make check
```

```text
active_low=0: off(raw=0) on(raw=1), ownership OK
active_low=1: off(raw=1) on(raw=0), ownership OK
PASS: LED polarity and lifetime policy model
```

## 22 · A/B DT fixtures with the same provider

Both fixtures reference the same GPIO simulator topology, line name, offset and active-low flag. A uses gpio-leds; B uses the custom consumer. Compare only the consumer mechanism while preserving provider configuration. Merge into a suitable disposable DT-booted guest; standalone fixtures are not bootable boards and never address physical pins.

```dts
elm-t26-sim {
    compatible = "gpio-simulator";
    elm26_bank: bank0 {
        gpio-controller;
        #gpio-cells = <2>;
        ngpios = <1>;
        gpio-sim,label = "elm-t26-bank";
        gpio-line-names = "elm-t26-status";
    };
};
```

```dts
/dts-v1/;
/plugin/;
/ {
    fragment@0 {
        target-path = "/";
        __overlay__ {
            /include/ "provider.dtsi"
            elm-t26-stock {
                compatible = "gpio-leds";
                led-0 {
                    /* Numeric 1 is GPIO_ACTIVE_LOW. Green = 2. */
                    gpios = <&elm26_bank 0 1>;
                    color = <2>;
                    function = "status";
                    default-state = "off";
                };
            };
        };
    };
};
```

```dts
/dts-v1/;
/plugin/;
/ {
    fragment@0 {
        target-path = "/";
        __overlay__ {
            /include/ "provider.dtsi"
            elm-t26-custom {
                compatible = "edu,elm-led-t26";
                status-gpios = <&elm26_bank 0 1>;
            };
        };
    };
};
```

```dts
/dts-v1/;
/ {
    compatible = "edu,elm-t26-test-only";
    model = "T26 offline fixture, not a bootable board";
    #address-cells = <1>;
    #size-cells = <1>;
};
```

```bash
#!/bin/sh
# Offline DT artifact checks. Never deploys or applies a live overlay.
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
dtc -@ -I dts -O dtb -o "$out/base.dtb" base.dts
for variant in stock custom; do
    dtc -@ -I dts -O dtb -o "$out/$variant.dtbo" "$variant.dtso"
    fdtoverlay -i "$out/base.dtb" -o "$out/$variant.dtb" "$out/$variant.dtbo"
    dt="$out/$variant.dtb"
    bank=/elm-t26-sim/bank0
    test "$(fdtget -t s "$dt" "$bank" gpio-sim,label)" = elm-t26-bank
    test "$(fdtget -t u "$dt" "$bank" ngpios)" = 1
    phandle=$(fdtget -t u "$dt" "$bank" phandle)
    if [ "$variant" = stock ]; then
        node=/elm-t26-stock/led-0
        prop=gpios
        absent=elm-t26-custom
        test "$(fdtget -t s "$dt" /elm-t26-stock compatible)" = gpio-leds
        test "$(fdtget -t s "$dt" "$node" default-state)" = off
    else
        node=/elm-t26-custom
        prop=status-gpios
        absent=elm-t26-stock
        test "$(fdtget -t s "$dt" "$node" compatible)" = edu,elm-led-t26
    fi
    test "$(fdtget -t u "$dt" "$node" "$prop")" = "$phandle 0 1"
    if fdtget -l "$dt" / | grep -Fx "$absent"; then
        echo "FAIL: competing consumer in tree" >&2
        exit 1
    fi
    echo "PASS: $variant phandle, offset, polarity and exclusive description"
done
```

```makefile
ifneq ($(KERNELRELEASE),)
obj-m := elm_led.o
else
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
KDIR ?= /lib/modules/$(shell uname -r)/build
.PHONY: check module dt-check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
busy: busy.c
	$(CC) $(CFLAGS) $< -o $@
check: model busy
	./model
dt-check:
	sh dt-check.sh
module:
	$(MAKE) -C "$(KDIR)" M="$(CURDIR)" modules
clean:
	rm -f model busy
endif
```

## 23 · Guest lab: compare actual A and B

Prepare a known-good Linux 6.12 guest with OF, GPIO simulator, LED class and appropriate driver configuration; optional triggers require their config. Build the module for that guest and use the separate DTB variants. Inspect class names, max brightness, logical changes and simulator observation. Retain actual logs; don't claim guest execution from a host model.

```bash
# Build host, using the existing guest BSP output and cross toolchain.
# KDIR, ARCH and CROSS_COMPILE must identify the already-built guest tree.
make module KDIR="$KDIR" ARCH="$ARCH" CROSS_COMPILE="$CROSS_COMPILE"
make -B busy CC="${CROSS_COMPILE}gcc"
file busy
modinfo ./elm_led.ko
# Compile ONE variant against a copy of the original guest DTB (not base.dts).
# Repeat in separate staging directory for the other variant.
dtc -@ -I dts -O dtb -o stock.dtbo stock.dtso
fdtoverlay -i "$ORIGINAL_GUEST_DTB" -o guest-stock.dtb stock.dtbo
dtc -@ -I dts -O dtb -o custom.dtbo custom.dtso
fdtoverlay -i "$ORIGINAL_GUEST_DTB" -o guest-custom.dtb custom.dtbo
sha256sum guest-stock.dtb guest-custom.dtb
```

```bash
# In disposable guest only. These are read-only discovery commands.
uname -r
ls /sys/firmware/devicetree/base/elm-t26-sim
ls /sys/firmware/devicetree/base/elm-t26-stock 2>/dev/null || true
ls /sys/firmware/devicetree/base/elm-t26-custom 2>/dev/null || true
gpioinfo
for led in /sys/class/leds/*; do
    [ -e "$led/brightness" ] || continue
    printf '%s ' "$led"
    readlink -f "$led"
done
find /sys/devices -path '*/elm-t26-sim*/gpiochip*/sim_gpio0/value' -print
```

```bash
# Inside the disposable guest, set LED and RAW to the verified paths.
# Run in a separate guest shell; any failing check exits before writes.
set -eu
case "$(readlink -f "$LED")" in
    */elm-t26-stock/*|*/elm-t26-custom/*) ;;
    *) echo "Not a T26 LED" >&2; exit 1 ;;
esac
case "$(readlink -f "$RAW")" in
    */elm-t26-sim/*/sim_gpio0/value) ;;
    *) echo "Not a T26 simulator line" >&2; exit 1 ;;
esac
test "$(cat "$LED/max_brightness")" = 1
if [ -e "$LED/trigger" ]; then
    printf '%s\n' none > "$LED/trigger"
fi
printf '0\n' > "$LED/brightness"
cat "$LED/brightness" "$RAW"
printf '1\n' > "$LED/brightness"
cat "$LED/brightness" "$RAW"
printf '0\n' > "$LED/brightness"
cat "$LED/brightness" "$RAW"
```

## 24 · Busy-line experiment and safe client guard

The accompanying GPIO v2 client identifies the expected synthetic chip label, line name, offset and used flag before requesting input. It does not drive physical outputs. On the intended fixture the already-owned line should yield EBUSY. Stop if identity does not match; never substitute a production GPIO chip just to reproduce an error.

```c
/* Only attempts an INPUT request on a dedicated, already owned gpio-sim line. */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/gpio.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

int main(int argc, char **argv)
{
    struct gpiochip_info chip = { 0 };
    struct gpio_v2_line_info info = { .offset = 0 };
    struct gpio_v2_line_request req = { 0 };
    int fd, rc = 1;

    if (argc != 2) {
        fprintf(stderr, "usage: %s /dev/gpiochipN (T26 guest only)\n", argv[0]);
        return 2;
    }
    fd = open(argv[1], O_RDONLY | O_CLOEXEC);
    if (fd < 0) {
        perror("open");
        return 1;
    }
    if (ioctl(fd, GPIO_GET_CHIPINFO_IOCTL, &chip) < 0 ||
        ioctl(fd, GPIO_V2_GET_LINEINFO_IOCTL, &info) < 0) {
        perror("chip/line info");
        goto out;
    }
    if (strncmp(chip.label, "elm-t26-bank", sizeof(chip.label)) ||
        strncmp(info.name, "elm-t26-status", sizeof(info.name)) ||
        !(info.flags & GPIO_V2_LINE_FLAG_USED)) {
        fputs("refuse: not the named occupied T26 simulated line\n", stderr);
        goto out;
    }
    printf("chip=%.*s line=%.*s owner=%.*s\n",
           (int)sizeof(chip.label), chip.label,
           (int)sizeof(info.name), info.name,
           (int)sizeof(info.consumer), info.consumer);
    req.offsets[0] = 0;
    req.num_lines = 1;
    req.config.flags = GPIO_V2_LINE_FLAG_INPUT;
    strcpy(req.consumer, "elm-t26-probe");
    if (ioctl(fd, GPIO_V2_GET_LINE_IOCTL, &req) == 0) {
        close(req.fd);
        fputs("FAIL: request unexpectedly succeeded\n", stderr);
    } else if (errno == EBUSY) {
        puts("PASS: occupied line rejects second exclusive request (EBUSY)");
        rc = 0;
    } else {
        perror("line request");
    }
out:
    close(fd);
    return rc;
}
```

## 25 · Debug inverted LED and intermittent probe

Separate two hypotheses: incorrect logical polarity or double inversion explains reversed light; unavailable supplier or ownership conflict explains intermittent missing LED class. Inspect live specifier and provider flags, class trigger and probe errno. Test the two A/B mechanisms with the same provider. Avoid mixing polarity fixes with timing changes that confound the experiment.

## 26 · Competency and next step

Explain the LED class contract, active-low mapping, sleepable callbacks, ownership, deferral and teardown; submit host model output, DT checks and guest results only when observed. Independent mode predicts polarity and lifetime; guided mode follows descriptor and class source; AI-assisted reviews context and double inversion. Consult GPIO consumer and LED class docs. T27 follows the signal into pinctrl.
