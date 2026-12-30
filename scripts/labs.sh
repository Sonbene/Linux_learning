#!/bin/sh
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -R labs/* "$tmp/"
cd "$tmp/t01"
make
./offset | grep -Fx 'w=4 n=0 data=[]'
make observe
cc -std=c11 -Wall -Wextra shared.c -o shared
./shared | grep -Fx 'A B A'
sed -i '/ssize_t n = read/i\    if (lseek(fd, 0, SEEK_SET) < 0) { close(fd); return 1; }' offset.c
make check
cd ../t02
for f in borrow packet; do cc -std=c11 -Wall -Wextra -Werror "$f.c" -o "$f"; done
./borrow | grep -F 'view=58 copy=41 bytes=3'
./packet
cd ../t03
make check
touch queue.h
make -n check | grep queue.c
make check
make clean check
