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
