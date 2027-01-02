## 01 · From working driver to kernel feature

A successful out-of-tree build does not define how a distribution includes a driver, whether it is available at boot, or whether dependencies make it reachable. Kernel configuration and build rules create those guarantees. T24 integrates the T23 educational driver in a separate Linux source clone and compares disabled, modular and built-in modes.

## 02 · Kconfig, Kbuild and top-level Makefiles

Kconfig defines symbols, constraints, defaults and user-visible choices. Kbuild consumes effective configuration through Make rules and compiles and links the selected objects. The top-level build coordinates targets, architecture and generated files. A symbol without a build rule can appear enabled but produce no code; verify both stages.

```flow
Kconfig | legal policy and dependencies
Effective config | resolved values
syncconfig | Make and C metadata
Kbuild | built-in and module rules
Compile and link | images, modules and symbols
Package and boot | matching artifact set
```

## 03 · Tristate is an ordered algebra

Tristate permits n, m and y, representing disabled, modular and built-in. The model orders them 0, 1, 2: AND is minimum, OR maximum and negation maps m to itself. Boolean sources differ. Module support and dependency reachability constrain actual values, so m is not merely another spelling of true.

```formula
Tristate ordering :: n = 0; m = 1; y = 2 :: model, not literal C macros
AND :: A && B = min(A; B) :: minimum
OR :: A || B = max(A; B) :: maximum
NOT :: !A = 2 − A :: m maps to m
```

| Requested | Dependency | Illustrative result |
| --- | --- | --- |
| y | y | y |
| y | m | m |
| m | y | m |
| m | n | n |
| n | y | n |

## 04 · Direct dependencies bound visibility

depends on sets an upper bound on a symbol and influences prompt visibility. If a required tristate dependency is m, a dependent built-in cannot generally be y. Ask where the dependency originates, whether MODULES is enabled and whether the symbol is prompted. The intended value in a fragment may differ from effective .config.

```kconfig
config FOO
    tristate "Foo driver"
    depends on OF && BAR
    default n
    help
      Support the imaginary Foo controller.
```

## 05 · Select and imply are reverse dependencies

select forces a lower bound on another symbol without respecting all of that target's direct dependencies. It can therefore create an invalid graph; use it only for appropriate internal symbols with controlled dependencies. imply is weaker and respects constraints. Resolve dependency structure rather than silencing warnings or forcing all symbols on.

```formula
Bounds :: lower ≤ value ≤ upper :: depends on limits upper value, select forces lower value
Impossible graph :: lower = y; upper = n :: repair dependencies instead of hiding warnings
```

## 06 · From .config to C preprocessor

Kconfig resolution generates build metadata such as auto.conf and autoconf.h. A y symbol is represented by CONFIG_FOO; an m symbol by CONFIG_FOO_MODULE. IS_ENABLED covers both, while IS_REACHABLE considers whether the caller can link to the implementation. Inspect the generated headers and linkage rather than defining CONFIG macros manually.

```c
/* Illustrative only: distinguish existence from link reachability. */
if (IS_ENABLED(CONFIG_ELM_PLATFORM_LAB)) {
    /* Feature selected in config, perhaps as module. */
}
if (IS_REACHABLE(CONFIG_ELM_PLATFORM_LAB)) {
    /* Reachability from current build context. */
}
```

## 07 · Kbuild: built-in and modular objects

obj-$(CONFIG_FOO) expands into obj-y or obj-m, or does not include that object when disabled. Kbuild links built-in directory objects into the kernel and builds modular objects into .ko artifacts with module metadata. Composite objects and subdirectories follow similar rules. Make the rule and dependency symbol consistent.

```makefile
obj-$(CONFIG_ELM_PLATFORM_LAB) += elm_platform.o
```

```makefile
obj-$(CONFIG_FOO) += foo.o
foo-y := main.o bus.o
foo-$(CONFIG_FOO_DEBUG) += trace.o
```

## 08 · Build outputs and their meaning

vmlinux is the linked kernel ELF; the boot image has architecture-specific packaging. A .ko is a loadable module. modules.order lists modular build order, modules.builtin identifies built-in modules, and Module.symvers captures exported symbols and version information where applicable. Presence of a stale .ko is not evidence of modular inclusion.

| Artifact | Inspect | Does not prove |
| --- | --- | --- |
| .config | Read symbol | Linked or booted |
| .o | file/readelf | In final image |
| modules.builtin | Search driver | Probe ran |
| .ko / modules.order | modinfo/list | Successful load/bind |
| Image / DTB | Hash and format | Selected by firmware |
| Guest log/sysfs | uname, marker, link | All hardware behavior |

## 09 · Initialization timing differs by mode

For built-in code, module_init maps to an initcall executed during kernel initialization; a modular driver registers when loaded by the appropriate environment. Matching and probe still follow driver-core rules, not module naming. Early dependencies, firmware availability and rootfs timing can differ. Neither timing guarantees a matching device exists.

```flow
Built-in | boot and initcalls register driver
Module | loader registers driver after boot or in initramfs
Same probe | validate and publish instance
Unbind | separate device lifetime
```

## 10 · Module dependencies and boot availability

Package modprobe metadata, dependent modules and firmware for the same kernel release. A modules-only rootfs cannot supply an early-boot dependency until mounted; use a suitable initramfs or built-in support when required. Verify module signing and ABI policy for the target. A plain insmod does not resolve dependencies automatically.

## 11 · Integrate the T23 driver with a small fragment

The lab supplies Kconfig and Kbuild snippets for ELM_PLATFORM_LAB and reuses the T23 driver. Review the help text, OF dependencies and tristate, then integrate into an isolated kernel clone. The example belongs in misc for training; choose the proper upstream subsystem for real hardware.

```kconfig
config ELM_PLATFORM_LAB
	tristate "ELM no-hardware platform driver"
	depends on OF
	help
	  Build the teaching driver with independent RAM-only instances.
	  This option is for an isolated guest, not a hardware driver.
```

```makefile
obj-$(CONFIG_ELM_PLATFORM_LAB) += elm_platform.o
```

## 12 · Host tristate model and boundaries

The C model implements n/m/y ordering, minimum and maximum, and dependency-limited effective values in a deliberately restricted subset with MODULES enabled. Predict all request/dependency combinations before running. It does not model defaults, visibility complexities or reverse dependencies; inspect real Kconfig resolution for those cases.

```c
#include <assert.h>
#include <stdio.h>
enum tri { N, M, Y };
static enum tri min(enum tri a, enum tri b) { return a < b ? a : b; }
static enum tri max(enum tri a, enum tri b) { return a > b ? a : b; }
/* Simplified visible tristate, MODULES=y, no reverse deps/defaults. */
static enum tri effective(enum tri request, enum tri dep)
{
    return min(request, dep);
}
int main(void)
{
    assert(effective(Y, M) == M);
    assert(effective(Y, N) == N);
    assert(effective(M, Y) == M);
    assert(effective(Y, min(Y, M)) == M);
    assert(effective(Y, max(N, Y)) == Y);
    assert(max(N, Y) == Y); /* illustrative reverse-dep lower bound */
    for (enum tri d = N; d <= Y; ++d)
        for (enum tri r = N; r <= Y; ++r)
            printf("request=%d dep=%d effective=%d\n", r, d, effective(r,d));
    puts("PASS: tristate dependency model (not Kconfig parser)");
}
```

```bash
make check
make clean
```

## 13 · Audit artifacts instead of trusting .config

The Python checker compares the resolved config with modules.order, modules.builtin and existence of the expected .ko. A built-in directory with a stale .ko fails the audit, as does an unexpected artifact in mode n. Use independent output directories; an artifact check adds evidence, not a substitute for a boot test.

```python
"""Read-only check of one teaching Kbuild artifact set; not boot proof."""
import argparse
from pathlib import Path
import tempfile

SYMBOL = "CONFIG_ELM_PLATFORM_LAB"
MODULE = "drivers/misc/elm_platform.ko"

def audit(root, expected):
    lines = (root / ".config").read_text().splitlines()
    values = [line.split("=", 1)[1] for line in lines if line.startswith(SYMBOL + "=")]
    if "# " + SYMBOL + " is not set" in lines:
        values.append("n")
    if values != [expected]:
        raise ValueError("config mismatch")
    builtin = MODULE in (root / "modules.builtin").read_text().splitlines()
    order = (root / "modules.order").read_text().splitlines()
    # Linux builds may list .o or .ko depending on kbuild version.
    modular = any(x in order for x in (MODULE, MODULE[:-3] + ".o"))
    exists = (root / MODULE).is_file()
    if expected == "y" and not (builtin and not modular and not exists):
        raise ValueError("built-in artifact mismatch; use clean output")
    if expected == "m" and not (modular and exists and not builtin):
        raise ValueError("module artifact mismatch")
    if expected == "n" and (modular or builtin or exists):
        raise ValueError("unexpected or stale artifact")
    return expected

def test():
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        (root / MODULE).parent.mkdir(parents=True)
        for val in ("y", "m", "n"):
            (root / ".config").write_text(
                SYMBOL + "=" + val + "\n" if val != "n" else "# " + SYMBOL + " is not set\n")
            (root / "modules.order").write_text(MODULE + "\n" if val == "m" else "")
            (root / "modules.builtin").write_text(MODULE + "\n" if val == "y" else "")
            (root / MODULE).unlink(missing_ok=True)
            if val == "m":
                (root / MODULE).write_bytes(b"synthetic module, not ELF")
            assert audit(root, val) == val
            try:
                audit(root, "m" if val != "m" else "y")
            except ValueError:
                pass
            else:
                raise AssertionError("bad config accepted")
        (root / MODULE).write_bytes(b"stale")
        try:
            audit(root, "n")
        except ValueError:
            pass
        else:
            raise AssertionError("stale artifact accepted")
    print("PASS: synthetic y/m/n artifact evidence and stale detection")

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--test", action="store_true")
    p.add_argument("root", nargs="?", type=Path)
    p.add_argument("expected", nargs="?", choices=["y", "m", "n"])
    args = p.parse_args()
    if args.test:
        test()
    elif args.root is not None and args.expected is not None:
        try:
            print("PASS: evidence consistent with", audit(args.root, args.expected))
        except (OSError, ValueError) as exc:
            p.exit(1, "FAIL: " + str(exc) + "\n")
    else:
        p.error("use --test or ROOT y|m|n")
```

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 audit.py --test
clean:
	rm -f model
```

## 14 · Prepare a clean source clone

Check out Linux v6.12 in an isolated clone or worktree and record the exact revision and toolchain. Review status before copying the lab driver and appending the small fragments. Do not overwrite other work. Keep target architecture, configuration and module signing assumptions explicit; build never implies permission to load on the host.

```bash
# K và LABS do bạn đặt, là đường dẫn tuyệt đối.
cd "$K"
git status --short
git rev-parse HEAD
test ! -e drivers/misc/elm_platform.c
! grep -q '^config ELM_PLATFORM_LAB$' drivers/misc/Kconfig
cp "$LABS/t23/elm_platform.c" drivers/misc/
printf '\n' >> drivers/misc/Kconfig
cat "$LABS/t24/Kconfig" >> drivers/misc/Kconfig
printf '\n' >> drivers/misc/Makefile
cat "$LABS/t24/Kbuild" >> drivers/misc/Makefile
git add drivers/misc/elm_platform.c drivers/misc/Kconfig drivers/misc/Makefile
git diff --cached --check
git diff --cached
```

## 15 · Reproducible comparison with O=

Use separate clean output directories for modes m and y with the same source, architecture, toolchain and base config. Vary only the intended driver setting and resolve it through olddefconfig. Keep paths and generated config hashes in the evidence. Reusing an output tree can retain stale .ko or metadata and invalidate comparison.

```bash
# Ví dụ ARM32; thay bằng target machine thực sự.
export ARCH=arm
export CROSS_COMPILE=arm-linux-gnueabihf-
OUT_M=$(mktemp -d)
OUT_Y=$(mktemp -d)
# DEFCONFIG là target đã dùng để boot guest ở T09.
make -C "$K" O="$OUT_M" "$DEFCONFIG"
make -C "$K" O="$OUT_Y" "$DEFCONFIG"
"$K/scripts/config" --file "$OUT_M/.config" -e OF -e MODULES -m ELM_PLATFORM_LAB
"$K/scripts/config" --file "$OUT_Y/.config" -e OF -e MODULES -e ELM_PLATFORM_LAB
make -C "$K" O="$OUT_M" olddefconfig
make -C "$K" O="$OUT_Y" olddefconfig
grep -E '^CONFIG_(OF|MODULES|ELM_PLATFORM_LAB)=' "$OUT_M/.config" "$OUT_Y/.config"
```

## 16 · Build both modes and audit

Build the appropriate boot image, modules and relevant DTBs for the target, using the same baseline. ARM64 Image, ARM zImage and x86 bzImage are examples, not universal targets. Check effective config, build log and audit output. Compare distinct artifact hashes; retain logs rather than infer success from make invocation.

```flow
Independent M | effective module config and headers
Independent Y | built-in config and headers
Build | correct image, modules and DTB
Audit | modules.order, modules.builtin and .ko
Guest | compare binding on same node
```

```bash
# Ví dụ trên ARM32, guest đúng defconfig.
make -C "$K" O="$OUT_M" -j2 zImage modules dtbs
make -C "$K" O="$OUT_Y" -j2 zImage modules dtbs
python3 "$LABS/t24/audit.py" "$OUT_M" m
python3 "$LABS/t24/audit.py" "$OUT_Y" y
make -s -C "$K" O="$OUT_M" kernelrelease
make -s -C "$K" O="$OUT_Y" kernelrelease
file "$OUT_M/drivers/misc/elm_platform.ko"
modinfo "$OUT_M/drivers/misc/elm_platform.ko"
grep -F elm_platform "$OUT_M/modules.order" "$OUT_Y/modules.builtin"
```

## 17 · Guest smoke test for built-in and module modes

Boot two isolated guest copies from a known-good setup with the T23 synthetic nodes described by the appropriate DTB. Built-in registration needs no insmod, while modular registration requires a matching module. Record uname, matching and sysfs results. lsmod omits built-ins; device binding is stronger evidence.

```bash
# Chạy bên trong từng guest, không host:
uname -r
lsmod
dmesg | grep -E 'elm-platform|probe id='
ls -l /sys/bus/platform/drivers/elm-platform
```

| Condition | y | m |
| --- | --- | --- |
| Driver code | In image | Separate .ko |
| lsmod | Not listed as loaded module | Entry after load |
| Registration | Initcall | Module load |
| lab_id 7/42 | If probe succeeds | After successful bind |
| rmmod | Cannot unload built-in | If supported and not busy |

## 18 · Debug hidden or constrained symbols

If menuconfig cannot select y, search for the symbol and inspect its definition, direct dependencies, reverse dependencies and visibility. Check MODULES and architecture constraints, then compare intended fragment with effective .config and generated headers. Avoid adding select just to force a menu choice. Verify the graph with the actual tool.

```bash
git grep -n 'config ELM_PLATFORM_LAB' -- '*Kconfig*'
grep -E '^CONFIG_OF=|^CONFIG_MODULES=|ELM_PLATFORM_LAB' "$OUT_M/.config"
# Chỉ khi cần chi tiết command:
make -C "$K" O="$OUT_M" V=1 modules
```

## 19 · Link, load and packaging failures

Undefined references at link time can indicate an unreachable implementation. Unknown symbols during loading often involve missing dependencies, exports or versions. Invalid module format indicates incompatibility or policy and requires checking target release and metadata. Module not found may simply mean incorrect installation path or dependency indexing. Investigate the appropriate stage.

| Symptom | Priority evidence |
| --- | --- |
| Source not compiled | Kbuild rules and effective config |
| modpost undefined | Dependency/export/Module.symvers |
| modprobe not found | uname, module tree, depmod |
| Invalid module format | file, modinfo, dmesg, release/config |
| Load succeeds, probe fails | DT, sysfs, errno (T23) |

## 20 · Footprint and engineering trade-offs

Built-in drivers support early initialization but increase the boot image. Modules allow optional loading but add storage, packaging, signing and loader dependencies. Compare equivalent image formats and compression with a documented capacity budget. A module that is always loaded need not save RAM; measure representative boot and runtime conditions instead of assuming.

```formula
Image size delta :: ΔS = S_y − S_m :: same format, compression and toolchain
Capacity :: S_kernel + S_dtb + S_initramfs + overhead ≤ capacity :: account for real layout, alignment and overhead
```

## 21 · Review an in-tree integration patch

Keep the source, symbol description and build rule coherent. Review dependency reachability, all supported modes, target architecture and subsystem ownership. Keep unrelated changes out. Follow MAINTAINERS and kernel style for real contributions. Include disabled-mode and negative tests so accidental dependency changes do not silently include code.

## 22 · Independent challenge: clean n, m and y

Build a third clean output tree with the symbol disabled. Predict no driver artifact or matching driver registration, but the synthetic firmware node may still exist. Contrast a deliberately stale modular output with the clean audit. Record effective values rather than requested settings and explain every unexpected artifact.

## 23 · Engineering mindset

Independent: draw the symbol dependency graph and predict each build mode. Guided: inspect resolved config, generated header, build rule and artifacts in sequence. AI-assisted: challenge advice to force select or treat lsmod as proof of all drivers; review IS_ENABLED versus IS_REACHABLE with exact kernel headers and test both built cases.

## 24 · Interview and source reading

Explain Kconfig versus Kbuild, tristate logic, upper and lower bounds, generated symbols, object rules and initialization differences. Describe how a built-in consumer can depend on a modular provider incorrectly. Identify the evidence for a missing module file, failed symbol resolution and a device that did not match.

## 25 · Handoff and summary

Record source revision, config fragment, effective config hash, toolchain, architecture, rule, output directory, kernelrelease and artifact hashes. Include checker outputs and separate guest logs if actually run. The release set must preserve matching kernel and modules. Explicitly label models, host build and live boot evidence.

## 26 · References and onward learning

Consult Linux v6.12 Kconfig Language, Linux Kernel Makefiles and Building External Modules; inspect include/linux/kconfig.h and drivers/misc build definitions. Repeat the experiment only in an isolated clone and guest. T25 connects these artifacts to complete BSP identity, release staging and rollback policy.
