## 01 · Releasing P1: a working program is not yet a product

The T07 collector is validated by host fixtures, but an ARM gateway requires a matching target executable and runtime environment. A release combines source identity, toolchain, artifact identity, compatibility checks, test evidence and limitations. Keep all outputs traceable rather than copying a binary named collector and assuming it is current.

```flow
Source revision | Identify exactly what is being built.
Target SDK | Select compiler, ABI and sysroot.
ELF inspection | Verify architecture, interpreter and dependencies.
Test matrix | Distinguish host, cross-inspection, emulator and target evidence.
Release package | Bind artifact hashes to build metadata and test results.
Handoff | Document usage, constraints and pending qualification.
```

## 02 · Build machine, host and target

When building the compiler itself, build is the machine compiling it, host is the machine on which the resulting compiler runs, and target is the architecture for which it emits instructions. In P1 we use an already-built cross toolchain that runs on a development Linux machine and emits target ELF.

Host utilities such as a code generator must execute on the build machine; target utilities must be built with the target compiler. Confusing the two can cause an architecture error during the build.

## 03 · ISA, architecture, microarchitecture and ABI

ISA specifies instruction encoding, registers and architectural semantics. Different cores implementing the same ISA may have different caches, performance and optional extensions. ARMv7-A and AArch64 are not interchangeable execution states and binary formats. ABI specifies calling conventions, data layout, alignment, executable format and interfaces.

Even binaries with the same ELF machine can differ by floating-point ABI, CPU extensions, libc or minimum system expectations. Select the toolchain from the actual target SDK and configuration; do not identify compatibility from the word ARM.

## 04 · Compiler triplet and SDK identity

Toolchains commonly use a machine-vendor-system-environment name, but the number of fields and naming vary. The executable filename may be a wrapper or symlink. Query the configured target and version; inspect the resulting ELF to verify actual target output.

| Identifier | Evidence |
|---|---|
| -dumpmachine | Compiler's configured target |
| --version | Toolchain version |
| -print-sysroot | Effective sysroot setting |
| file/readelf | Actual artifact format and architecture |
| readelf -A | Architecture-specific attributes where present |

Do not select host headers or libraries just because the compiler itself runs on the host.

```bash
cc -dumpmachine
cc --version
cc -print-sysroot
cc -print-search-dirs
# Nếu compiler đã cài, đúng target chọn:
arm-linux-gnueabihf-gcc -dumpmachine
arm-linux-gnueabihf-gcc -print-sysroot
```

## 05 · How compiler and linker work

Preprocessing expands included headers and macros using target configuration. Compilation emits target assembly, assembly produces relocatable objects, and linking resolves symbols using startup files and target libraries. Header declarations provide prototypes but not implementations.

Inspect intermediate artifacts using the supplied commands. An undefined symbol in an object can be expected before final link; an unresolved reference at final link requires investigation of the library, symbol, ordering or declared ABI. Record compiler and linker flags.

```bash
# Chạy từ labs/t08, sử dụng directory tạm riêng
tmp=$(mktemp -d)
cc -E ../t07/collector.c -o "$tmp/collector.i"
cc -S -O2 ../t07/collector.c -o "$tmp/collector.s"
cc -c -O2 ../t07/collector.c -o "$tmp/collector.o"
cc "$tmp/collector.o" -o "$tmp/collector"
file "$tmp/collector.o" "$tmp/collector"
readelf -h "$tmp/collector.o"
```

## 06 · Sysroot: the toolchain's target filesystem view

```flow
Target compiler | Discover configured toolchain search paths.
Headers | Supply target declarations, types and ABI assumptions.
Startup objects | Supply runtime entry support.
Libraries | Resolve target symbols during linking.
Executable | Record format and dependencies for the target runtime.
```

A sysroot can include development headers, static libraries and linker scripts absent in the final image. It need not be bootable. The target root filesystem contains actual runtime libraries and loader. Build with a matching SDK; inspect both rather than copying files from the development host.

## 07 · Static and dynamic linking: mechanism and trade-offs

Static linking incorporates selected archive objects in the executable and can reduce dependence on a separate dynamic loader for simple programs. It increases artifact size and library updates require rebuilding. Some static libc functions may still need runtime configuration or system data.

Dynamic linking loads shared libraries and resolves relocations/symbols at runtime according to loader policy. It reduces duplication and enables shared updates but introduces dependency/version requirements. Neither strategy guarantees execution on every CPU or kernel. Choose based on size, update process, compatibility and deployment constraints.

## 08 · Read the ELF header as actual evidence

ELF begins with magic 7f 45 4c 46; identification fields describe class and byte order. e_machine identifies the architecture, e_type the object kind, e_entry the entry address, and tables describe sections/segments. ELF32 EM_ARM and ELF64 EM_AARCH64 are distinct.

Run file and readelf on the exact artifact that will be released. Inspect architecture-specific attributes where available. A build log showing an ARM compiler is not as strong as inspecting the output bytes and recording their hash.

```bash
file out-host/collector
readelf -hW out-host/collector
readelf -lW out-host/collector
readelf -dW out-host/collector
readelf -AW out-host/collector
```

## 09 · PT_LOAD, PT_INTERP and execve

Program headers describe the loadable runtime image. PT_LOAD specifies file offsets, virtual addresses, file/memory sizes and permissions; memsz beyond filesz can represent zero-filled memory. PT_INTERP specifies an interpreter pathname when a dynamic executable needs one.

```flow
execve | Validate executable and access conditions.
ELF formats | Check architecture and program headers.
PT_LOAD | Establish loadable mappings and zero-filled ranges.
PT_INTERP | Locate and load the required interpreter if present.
Entry | Transfer into the loader or executable according to ELF format.
```

Section headers primarily serve linking/debugging. The kernel and loader roles are distinct; an existing executable can fail because the requested interpreter does not exist.

## 10 · Dynamic loader, library search and symbol versions

DT_NEEDED lists shared dependencies. Library search follows the target loader's rules, potentially involving RPATH/RUNPATH, LD_LIBRARY_PATH, cache and default directories. Their precedence and transitive scope differ; secure-execution restrictions and different libc implementations matter.

Inspect the executable's dynamic section and required symbol versions, then compare with target libraries. Avoid using host ldd on an untrusted or foreign executable; static readelf inspection is safer and does not execute it. Do not assume a library filename proves its ABI is compatible.

```bash
readelf --version-info out-host/collector
readelf -dW out-host/collector | grep -E 'NEEDED|RUNPATH|RPATH'
readelf -lW out-host/collector | grep -i interpreter
```

## 11 · ABI experiment: measure a struct's layout

The abi.c example measures sizeof and offsetof and uses unsigned char representation of a uint32_t. Under the sample layout an LP64 prediction is 16 bytes, with an eight-byte pointer at offset 8; ILP32 predicts 12 bytes with a four-byte pointer at the same offset. Actual target measurements are the evidence.

Compare class/machine, endian bytes and structure layout across builds. This demonstrates why serializing native structs with pointers or padding is not a portable wire protocol.

```c
#include <stdint.h>
#include <stdio.h>
#include <stddef.h>
#include <string.h>

struct record { uint8_t kind; uint32_t seq; void *owner; };
int main(void)
{
    uint32_t word = UINT32_C(0x01020304);
    unsigned char bytes[sizeof word];
    memcpy(bytes, &word, sizeof bytes);
    printf("pointer=%zu long=%zu size_t=%zu\n",
           sizeof(void *), sizeof(long), sizeof(size_t));
    printf("record=%zu seq_offset=%zu owner_offset=%zu\n",
           sizeof(struct record), offsetof(struct record, seq),
           offsetof(struct record, owner));
    printf("object bytes=%02x %02x %02x %02x\n",
           (unsigned)bytes[0], (unsigned)bytes[1],
           (unsigned)bytes[2], (unsigned)bytes[3]);
    return 0;
}
```

```formula
LP64 predicted record size :: 8 + 8 = 16 :: First eight bytes contain data and padding; owner pointer is eight bytes at offset 8.
ILP32 predicted record size :: 8 + 4 = 12 :: Owner pointer is four bytes at offset 8; measure sizeof/offsetof on target.
```

## 12 · QEMU user mode versus system mode

QEMU user mode runs an executable of another ISA and adapts its system calls to the host kernel. The -L prefix can provide target interpreter/libraries; it does not boot a target kernel or emulate the whole board. QEMU system mode models a machine and boots a guest kernel, so guest drivers and filesystem behavior can be exercised.

```flow
QEMU user | Translate user instructions and adapt syscalls to host kernel.
Target libraries | Supply matching user-space runtime.
QEMU system | Model CPU, memory and devices; boot guest OS.
Physical target | Verify actual electrical, timing and hardware behavior separately.
```

## 13 · P1 Makefile: one source, multiple output variants

The T08 Makefile reuses T07 collector source and adds abi.c. OUT separates build artifacts, while CC, flags and libraries select the intended variant. Phony check/inspect/clean do not represent output files. An order-only directory dependency creates the directory without causing unnecessary rebuilds solely from its timestamp.

Run the native and target variants into separate output directories. Preserve the dependency graph rather than duplicating parser code. Inspect the exact selected compiler command and generated artifact.

```makefile
CC ?= cc
OUT ?= out
CFLAGS ?= -O2 -g
WARN = -std=c11 -Wall -Wextra -Wpedantic -Werror
.PHONY: all check inspect clean
all: $(OUT)/collector $(OUT)/abi
$(OUT):
	mkdir -p "$@"
$(OUT)/collector: ../t07/collector.c | $(OUT)
	$(CC) $(CPPFLAGS) $(CFLAGS) $(WARN) $(LDFLAGS) $< $(LDLIBS) -o $@
$(OUT)/abi: abi.c | $(OUT)
	$(CC) $(CPPFLAGS) $(CFLAGS) $(WARN) $(LDFLAGS) $< $(LDLIBS) -o $@
check: all
	python3 ../t07/test_collector.py "$(OUT)/collector" 10000
	"$(OUT)/abi"
inspect: all
	file "$(OUT)/collector"
	readelf -h -l -d -W "$(OUT)/collector"
clean:
	rm -f "$(OUT)/collector" "$(OUT)/abi"
```

```bash
cd labs/t08
make OUT=out-host check
make OUT=out-host inspect
CC=cc sh manifest.sh out-host
```

## 14 · Choose a cross toolchain and build ARM32 or ARM64

The later QEMU VExpress laboratory uses ARM32. A distribution's arm-linux-gnueabihf toolchain is an example, not a guarantee of compatibility with a particular Buildroot image. Choose the SDK matching the actual rootfs; use AArch64 only for an intended ARM64 target.

Run compiler identity and sysroot checks, then cross-build into an isolated output directory. Inspect class, machine, interpreter and dependencies. If the SDK is not available, record cross-build as pending rather than reporting an imagined result.

```bash
command -v arm-linux-gnueabihf-gcc
arm-linux-gnueabihf-gcc -dumpmachine
arm-linux-gnueabihf-gcc -print-sysroot
make CC=arm-linux-gnueabihf-gcc OUT=out-arm all inspect
CC=arm-linux-gnueabihf-gcc sh manifest.sh out-arm
# Khi qemu-arm và sysroot thực tế sẵn sàng:
# python3 ../t07/test_collector.py out-arm/collector 10000 qemu-arm -L "$SYSROOT"
```

## 15 · Manifest, checksum and traceability

A manifest links source revision, compiler triple/version, flags, sysroot identity, artifact name, hash and test results. SHA-256 identifies bytes, but a hash next to a file is not by itself provenance or authenticity. Trusted distribution may require signing and controlled build infrastructure.

Generate and verify the manifest using the supplied commands. Include known limitations and a clear distinction between expected and observed output. Preserve enough metadata to rebuild the same variant later.

```bash
#!/bin/sh
# Invoke from labs/t08; record relative artifact names for verification.
set -eu
out=${1:-out}
cc=${CC:-cc}
(
    printf 'compiler='
    "$cc" -dumpmachine
    "$cc" --version | sed -n '1p'
    printf 'sysroot='
    "$cc" -print-sysroot
    printf '\n'
    file "$out/collector"
    readelf -h -l -d -W "$out/collector"
) > "$out/build-info.txt"
(cd "$out" && sha256sum collector abi build-info.txt > SHA256SUMS)
(cd "$out" && sha256sum -c SHA256SUMS)
```

## 16 · Reproducible builds are stronger than repeatable instructions

A reproducible build produces byte-identical artifacts from defined inputs. A repeatable procedure lets another engineer reconstruct equivalent behavior using documented steps; timestamps, paths, build IDs or dependency changes can produce different bytes.

Build twice from the same pinned inputs and compare hashes. If they differ, inspect metadata and toolchain environment. Do not claim reproducibility merely because make succeeded twice. Initially aim for a repeatable release process and document unresolved sources of nondeterminism.

```bash
make OUT=out-repeat-a all
make OUT=out-repeat-b all
sha256sum out-repeat-a/collector out-repeat-b/collector
cmp out-repeat-a/collector out-repeat-b/collector
```

## 17 · Test matrix and limits of each evidence tier

| Tier | What it can establish |
|---|---|
| Host 10,000 records | Algorithm and exact logical output in tested cases |
| Cross-build/ELF inspection | Target artifact format and declared dependencies |
| QEMU user | Selected target user-space execution on host kernel |
| QEMU system | Guest kernel/userspace behavior in modeled machine |
| Physical board | Actual device integration and measurements |

Ten thousand passing records do not cross the 16-bit sequence wrap boundary from zero; include a longer controlled fixture if feasible. Test malformed length, checksum and truncation separately. Keep each tier's actual result or pending state explicit.

## 18 · Debug: file exists but shell says not found

Possible causes include wrong current directory/path, missing script shebang interpreter or missing ELF PT_INTERP. For a confirmed ELF inspect machine and interpreter, then verify that exact pathname in the target root filesystem. ENOENT can refer to the interpreter, not the executable itself.

Use the sample inspection commands and compare artifact hashes if examining it on the host. Do not copy unrelated libraries or change permissions broadly to fix the symptom.

```bash
pwd
ls -l ./collector
file ./collector
readelf -hW ./collector
readelf -lW ./collector | grep -i interpreter
readelf -dW ./collector
uname -m
```

## 19 · Debug: wrong compiler and stale output

Running make OUT=out CC=cc and then make OUT=out CC=arm-linux-gnueabihf-gcc can leave native objects because Make does not track a changed variable unless the build design makes it a dependency. An unchanged source timestamp does not imply the existing artifact matches the new compiler.

Use separate output directories, record compiler identity and inspect e_machine after each build. Add a release assertion for the expected architecture; test an intentionally stale variant to prove the gate catches it.

## 20 · P1 release candidate ready for handoff

Package the source/revision, host and optional target artifacts, build instructions, manifests, hashes, wire specification and test matrix. List supported environment, known parser/checksum/timeout limitations and unresolved physical UART qualification. Expected results must remain separate from real captured outputs.

Run the release commands in a dedicated directory and verify the artifacts before sending them to a colleague. No unspecified target device is approved for deployment simply because the package exists.

```bash
# Trong checkout riêng của người học:
git status --short
git rev-parse HEAD
# Sau khi các điều kiện đã kiểm, có thể tạo tag cá nhân:
# git tag -a p1-v0.1.0 -m "P1 host tested; target guest pending"
```

## 21 · Read Linux source and authoritative documentation

Read execve(2), ELF specifications and the actual Linux tag. In Linux 6.12 locate the ELF loading path, architecture validation and interpreter logic in fs/binfmt_elf.c. Map source helpers to the conceptual steps without treating implementation names as stable ABI.

Read loader documentation for the chosen libc, GCC target/options guidance and the target SDK manual. Record the versions in your release note.

## 22 · Engineering Mindset

Review the claim that chmod +x, copied host libc and static linking make any binary work on every ARM board. Separate access permissions from ISA, ABI, interpreter, library versions and runtime kernel requirements. Design a counterexample for each hypothesis.

Explain why QEMU user execution is not an ARM-kernel boot test, and why a hash establishes byte equality rather than trust. Require evidence before labeling a release compatible.

## 23 · Six sessions and prerequisites for T09

1. Draw build/host/target and predict ABI layouts.
2. Inspect ELF headers and classify load errors.
3. Select and record a compatible SDK; cross-build.
4. Run the 10,000-record oracle and error cases.
5. Prepare manifest, test matrix and stale-artifact gate.
6. Document pending guest and board evidence before building T09.

## 24 · Explore interpreter ENOENT without a cross compiler

Use a private native experiment with a GNU-compatible linker that builds the same small source twice. The test variant specifies a deliberately nonexistent interpreter pathname, while the control uses its normal interpreter. Do not modify or remove any system loader.

Inspect the program headers and compare exec behavior. The nonexistent interpreter produces a load failure despite the executable file existing, isolating PT_INTERP from CPU architecture, file contents and permissions. Record observed errno and remove only the temporary test artifact.

```bash
tmp=$(mktemp -d)
cc abi.c -o "$tmp/normal"
test ! -e "$tmp/nonexistent-loader" || exit 1
cc abi.c -Wl,--dynamic-linker="$tmp/nonexistent-loader" -o "$tmp/broken"
file "$tmp/normal" "$tmp/broken"
readelf -lW "$tmp/normal" | grep -i interpreter
readelf -lW "$tmp/broken" | grep -i interpreter
"$tmp/normal"
"$tmp/broken"
echo "status=$?"
```
