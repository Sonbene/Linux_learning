#!/bin/sh
# Static artifact test only; never boot or apply this synthetic tree.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
dtc -I dts -O dtb -o "$tmp/fixture.dtb" fixture.dts
dt="$tmp/fixture.dtb"
test "$(fdtget -t s "$dt" /consumer pinctrl-names)" = "default sleep"
for n in 0 1; do
    if [ "$n" = 0 ]; then node=default-pins; value=42
    else node=sleep-pins; value=30; fi
    path="/pin-controller/$node"
    test "$(fdtget -t x "$dt" "$path" edu,pad-offset)" = 24
    test "$(fdtget -t x "$dt" "$path" edu,pad-config)" = "$value"
    test "$(fdtget -t u "$dt" /consumer "pinctrl-$n")" =          "$(fdtget -t u "$dt" "$path" phandle)"
done
echo "PASS: default/sleep phandles and exact synthetic cells"
