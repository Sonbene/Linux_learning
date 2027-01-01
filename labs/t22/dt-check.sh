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
