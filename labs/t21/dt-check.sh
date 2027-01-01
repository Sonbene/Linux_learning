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
