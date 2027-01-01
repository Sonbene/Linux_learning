# T23 — platform driver, Linux 6.12 API
make check runs the userspace model. make module KDIR=/absolute/matching/6.12/build
builds only (requires full matching kernel/headers; no load on host/CI).
Use a disposable DT-booted QEMU guest: copy original guest DTB, compile
nodes.dtso with dtc -@, merge with fdtoverlay, boot guest using merged DTB only
if machine and kernel match. Copy module to guest and insmod there only.
Inspect /sys/bus/platform/drivers/elm-platform and lab_id on bound devices;
expect IDs 7 and 42 independently, missing property fails, wrong compatible
does not match this driver. Names vary; inspect of_node links. rmmod inside
guest and check remove logs. No MMIO, no real hardware. See lesson for details.
