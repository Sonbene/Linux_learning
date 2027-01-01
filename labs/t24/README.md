# T24 — Kconfig/Kbuild
make check: tristate simplified C model + artifact checker fixtures (not kernel
build). Kconfig and Kbuild are in-tree fragments; copy T23's elm_platform.c to
drivers/misc/ in a private Linux v6.12 clone and append the fragments' contents
to drivers/misc/Kconfig and Makefile once, review diff. Do not overwrite existing
files. Use two separate O= output trees, same guest defconfig/toolchain, set
CONFIG_OF and CONFIG_MODULES as supported, scripts/config --file ... -m/-e
ELM_PLATFORM_LAB then olddefconfig and full build. Run audit.py OUTPUT m or y.
Boot only matching disposable guest using T23 nodes and correct image; do not
install on host. Actual kernel builds and boot require matching environment.
