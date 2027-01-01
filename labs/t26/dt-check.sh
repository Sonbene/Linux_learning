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
