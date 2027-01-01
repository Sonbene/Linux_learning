#!/bin/sh
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
dtc -I dts -O dtb -o "$tmp/pwm.dtb" pwm-leds.dts
dt="$tmp/pwm.dtb"
phandle=$(fdtget -t u "$dt" /pwm phandle)
test "$(fdtget -t u "$dt" /pwm '#pwm-cells')" = 3
test "$(fdtget -t u "$dt" /leds/led-0 pwms)" = "$phandle 0 1000000 0"
test "$(fdtget -t u "$dt" /leds/led-0 max-brightness)" = 100
test "$(fdtget -t s "$dt" /leds/led-0 default-state)" = off
test "$(fdtget -t s "$dt" /leds compatible)" = pwm-leds
echo "PASS: synthetic pwm-leds consumer mapping"
