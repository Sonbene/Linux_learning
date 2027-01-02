## 01 · From working source to a trustworthy release

A successful kernel build is only one input to an embedded product. A deployable release must identify every compatible artifact, boot selection, board revision and recovery path. T25 teaches a synthetic staged release and bounded trial-boot policy. All host exercises operate on ordinary temporary files, never on real storage partitions.

## 02 · BSP as a system of contracts

A BSP coordinates boot firmware, kernel, DTBs, modules, firmware, rootfs and board-specific constraints. It is not merely a folder containing drivers. Every handoff includes assumptions about architecture, address map, power, storage or ABI. An otherwise valid component may be incompatible with the selected release set.

```flow
Board and SoC | hardware, storage and boot contracts
Boot firmware | choose slot and artifacts
Kernel and DTB | CPU, subsystems and bindings
Modules and firmware | runtime dependencies
Rootfs | libraries, init and services
Release | identity, acceptance and recovery
```

## 03 · Board revisions and hardware identity

Boards sold under the same name can differ in PHY, sensor, power sequencing, flash geometry or GPIO wiring. Use an independent trusted board identity and revision from manufacturing records or a supported mechanism, not from the candidate image itself. Match the intended hardware to its DTB and supported firmware before release.

## 04 · Kernel release and module ABI

uname -r identifies the running release string; modules are commonly installed under that release's directory. A matching string alone cannot guarantee ABI compatibility when config, symbol versions, architecture or signing policy differ. Preserve the exact build provenance and package modules with the kernel that generated them. Never bypass compatibility checks to make a release boot.

```bash
# Host: kernel build đã hoàn thành, ARCH/toolchain đã đặt đúng.
make -s -C "$K" O="$OUT" kernelrelease
modinfo "$OUT/drivers/misc/elm_platform.ko"
file "$OUT/drivers/misc/elm_platform.ko"
# Guest:
uname -r
```

## 05 · Keep DTB, kernel, modules, firmware and rootfs together

An image set can pass individual integrity checks yet fail as a system if it combines artifacts from different releases. A new kernel might require a new DT property, module or firmware blob. Verify a coherent identity and exact file set, then prove the bootloader selects the same set. Stage and boot evidence are separate.

| Component | Build evidence | Target evidence |
| --- | --- | --- |
| Kernel | Source, config and digest | uname and logs |
| DTB | Revision and digest | Live properties |
| Modules | Release, ABI and signature | modinfo and binding |
| Firmware | Approved digest/version | Request status |
| Rootfs | Recipe/image digest | Mounted root and service |
| Bootloader | Version/config | Serial and slot |

## 06 · Build provenance and reproducibility

Record source revision, patches, resolved config, toolchain identity, target board and artifact digests. A reproducible build aims to recreate identical bytes given defined inputs; timestamps, paths and environment may affect them. Hashes detect unexpected byte differences, but a hash alone does not authenticate the publisher or establish functional correctness.

```formula
Artifact hash :: H = SHA256(bytes) :: 256-bit digest, changed bytes typically change digest
Release identity :: R = (source; config; toolchain; board; artifact hashes) :: source, config, toolchain, board and artifact digests
```

## 07 · Cross-compile and stage a rootfs

Use the architecture and cross-toolchain that correspond to the target. Install modules and userspace into a separate staging root with appropriate build-system variables; never install target artifacts over the development host. Check ELF architecture, interpreter, libraries, firmware availability and release metadata. Keep each candidate isolated until verification.

```bash
# Host / private build; no install into host filesystem.
STAGE=$(mktemp -d)
REL=$(make -s -C "$K" O="$OUT" kernelrelease)
printf 'staging=%s release=%s\n' "$STAGE" "$REL"
test -n "$REL"
make -C "$K" O="$OUT" INSTALL_MOD_PATH="$STAGE" modules_install
depmod -b "$STAGE" "$REL"
ls "$STAGE/lib/modules/$REL"
```

## 08 · Boot artifacts and image formats

The bootloader needs a supported image format, DTB and possibly initramfs. Raw kernel Image, compressed or packaged variants and filesystem images have distinct meanings; consult the specific board boot chain. A filesystem image is not a partition layout and a DTB is not executable boot firmware. Record load and selection policy independently.

## 09 · Partition capacity and update units

Storage alignment, overhead, recovery, persistent data and update metadata consume space in addition to image bytes. A/B layouts reserve two independently bootable slots and must define shared-data compatibility. Calculate allocation by rounding up to the specified alignment. The example capacity numbers are illustrative, never a partition recipe for an actual board.

```formula
Aligned allocation :: S_alloc = ceil(S_image / A) × A :: A is format-specific byte alignment
Capacity inequality :: 2 × S_slot + S_data + S_recovery + S_metadata ≤ S_available :: include metadata and recovery overhead
Illustrative capacity :: 2 × 512 MiB + 256 MiB + 64 MiB + 8 MiB = 1352 MiB :: not a real board layout
```

| Example region | Role |
| --- | --- |
| Boot/recovery | Verified recovery path |
| Slot A | Known-good release |
| Slot B | Candidate or alternate release |
| Persistent data | Settings/logs and migration policy |
| Metadata | Active/pending, attempt budget and integrity |

## 10 · Manifest as identity and acceptance contract

A release manifest declares board, release and expected artifacts and digests. Reject missing or extra files, unexpected names and mismatched hashes. Verify expected board and release using trusted independent inputs, and authenticate the manifest in a production design. SHA256 comparison detects byte changes but cannot stop a maliciously replaced unsigned manifest.

```formula
Exact set :: actual_files = expected_files ∪ manifest :: reject missing or extra artifacts
Digest gate :: valid = ∀f: SHA256(f) = expected_hash(f) :: after verifying manifest identity
Independent target :: board_actual = board_expected :: expected board comes from a trusted source
```

## 11 · A/B updates preserve the known-good slot

Stage a verified candidate in the inactive slot while leaving the active slot intact. Mark it pending with a finite attempt budget, boot it as a trial, then commit only after health acceptance. Failed acceptance or exhausted attempts returns to the known-good slot. A download completing is not equivalent to a successful update.

```flow
Active A | known-good, B inactive
Stage B | leave A intact
Verify B | identity, signature, hash and completeness
Trial pending | bounded attempts
Boot B | decrement budget and collect health
Healthy | commit B
Failed or exhausted | return to A
```

## 12 · Power loss and persistent metadata

Real update state must survive resets and power loss. Persist the attempt decrement before trial boot under the chosen transaction protocol; otherwise each reboot may restart the budget. Atomicity depends on storage, flush, metadata format and recovery semantics. The C model proves abstract transitions in RAM only, not power-loss resilience.

```formula
Attempt budget :: attempts_next = attempts_now − 1 :: persist decrement before trial
Fallback :: attempts = 0 ∧ not healthy ⇒ boot known-good :: do not loop indefinitely
Commit :: active_new = candidate only if health_ok :: only after verified health and durable update
```

## 13 · Lab one: complete manifest checker

The Python fixture creates A/B directories with five synthetic artifacts and streamed SHA256 hashes. Verification checks independent board/release tokens, safe paths, exact set and regular files rather than following symlinks. Inspect why checking only a manifest's listed files misses unexpected files. Production authentication, storage durability and concurrent attackers are outside this simple fixture.

```python
"""Read-only release gate + synthetic fixtures. Never writes block devices."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile

def token(s):
    if not isinstance(s, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+-]{0,79}", s):
        raise ValueError("invalid board/release token")
    return s

def required(release):
    return {"kernel.img", "board.dtb", "kernel.config",
            f"lib/modules/{token(release)}/elm_platform.ko", "lib/firmware/elm.bin"}

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()

def files(root):
    if not root.is_dir() or root.is_symlink():
        raise ValueError("expected ordinary staging directory")
    result = set()
    for path in root.rglob("*"):
        if path.is_symlink() or not (path.is_file() or path.is_dir()):
            raise ValueError("unsupported entry: " + str(path))
        if path.is_file():
            result.add(path.relative_to(root).as_posix())
    return result

def verify(root, board, release):
    board, release = token(board), token(release)
    actual = files(root)
    need = required(release)
    if actual != need | {"manifest.json"}:
        raise ValueError("missing or unexpected artifact")
    m = json.loads((root / "manifest.json").read_text())
    if (not isinstance(m, dict) or m.get("schema") != 1 or
        m.get("board") != board or m.get("release") != release or
        not isinstance(m.get("sha256"), dict) or set(m["sha256"]) != need):
        raise ValueError("manifest contract mismatch")
    for name in sorted(need):
        if digest(root / name) != m["sha256"][name]:
            raise ValueError("hash mismatch: " + name)
    return len(need)

def fixture(root, board, release):
    # Must be a new, ordinary directory. Only synthetic bytes.
    root.mkdir(parents=False, exist_ok=False)
    for name in required(release):
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(f"SYNTHETIC {board} {release} {name}\n".encode())
    manifest = {"schema": 1, "board": board, "release": release,
                "sha256": {n: digest(root / n) for n in sorted(required(release))}}
    (root / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")

def test():
    with tempfile.TemporaryDirectory() as td:
        base = Path(td)
        a, b = base / "A", base / "B"
        fixture(a, "demo-r1", "6.12-elm-a")
        fixture(b, "demo-r1", "6.12-elm-b")
        assert verify(a, "demo-r1", "6.12-elm-a") == 5
        assert verify(b, "demo-r1", "6.12-elm-b") == 5
        def reject(path, board, release):
            try:
                verify(path, board, release)
            except (OSError, ValueError):
                return
            raise AssertionError("invalid set accepted")
        bad = base / "bad"
        shutil.copytree(b, bad)
        shutil.copyfile(a / "board.dtb", bad / "board.dtb")
        reject(bad, "demo-r1", "6.12-elm-b")
        (bad / "kernel.img").unlink()
        reject(bad, "demo-r1", "6.12-elm-b")
        reject(a, "demo-r2", "6.12-elm-a")
        reject(b, "demo-r1", "6.12-elm-a")
        restored = base / "restored"
        shutil.copytree(a, restored)
        assert verify(restored, "demo-r1", "6.12-elm-a") == 5
        (restored / "extra").touch()
        reject(restored, "demo-r1", "6.12-elm-a")
    print("PASS: A/B manifests, swapped DTB, missing, wrong board/release, extra, restore")

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--test", action="store_true")
    p.add_argument("root", nargs="?", type=Path)
    p.add_argument("board", nargs="?")
    p.add_argument("release", nargs="?")
    a = p.parse_args()
    if a.test:
        test()
    elif a.root and a.board and a.release:
        try:
            print("PASS:", verify(a.root, a.board, a.release), "artifact hashes")
        except (OSError, ValueError) as exc:
            p.exit(1, "FAIL: " + str(exc) + "\n")
    else:
        p.error("use --test or ROOT BOARD RELEASE")
```

## 14 · Positive and negative stage fixtures

Extract labs.zip and run the provided checks under labs/t25. Each test constructs a temporary synthetic release; no root or block device is required. Predict why exchanging a DTB, removing a required artifact, changing identity or introducing a symlink should fail. Record actual exit codes and do not count a rejected fixture as a broken checker.

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 stage.py --test
clean:
	rm -f model
```

```bash
make check
python3 stage.py --test
make clean
```

## 15 · CLI staging of independent A and B

Use the supplied Python calls to create new temporary directories and generate independent release sets. Validate A and B against their corresponding expected release identity. Corrupt only an isolated candidate copy and compare verification results. Preserve the known-good directory and observe that verification is about a complete candidate, not the last copied file.

```bash
work=$(mktemp -d)
export work
python3 - <<'PYLAB'
import os
from pathlib import Path
from stage import fixture
base = Path(os.environ["work"])
fixture(base / "A", "demo-r1", "6.12-elm-a")
fixture(base / "B", "demo-r1", "6.12-elm-b")
PYLAB
python3 stage.py "$work/A" demo-r1 6.12-elm-a
python3 stage.py "$work/B" demo-r1 6.12-elm-b
cp -R "$work/B" "$work/bad"
cp "$work/A/board.dtb" "$work/bad/board.dtb"
python3 stage.py "$work/bad" demo-r1 6.12-elm-b
```

## 16 · Lab two: C rollback state machine

The model tracks active, pending, remaining attempts and trial state. Staging requires a verified inactive candidate and no active trial. Selection decrements the attempt budget; health acceptance commits only the booted pending slot. Explore assertions for failed verification, failed health, exhausted attempts and successful commit. This is a policy model rather than bootloader code.

```c
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
/* A/B policy model: metadata changes only after verification. */
enum slot { A, B };
struct state { enum slot active, pending; unsigned attempts; bool trial; };
static bool stage(struct state *s, enum slot candidate, bool verified)
{
    if (!verified || candidate == s->active || s->trial)
        return false;
    s->pending = candidate;
    s->attempts = 2;
    s->trial = true;
    return true;
}
static enum slot choose(struct state *s)
{
    if (s->trial && s->attempts) {
        --s->attempts;
        return s->pending;
    }
    s->trial = false;
    return s->active;
}
static bool health(struct state *s, enum slot booted, bool ok)
{
    if (!s->trial || booted != s->pending || !ok)
        return false;
    s->active = booted;
    s->trial = false;
    return true;
}
int main(void)
{
    struct state s = { A, A, 0, false };
    assert(!stage(&s, B, false));
    assert(stage(&s, B, true));
    assert(choose(&s) == B && s.attempts == 1);
    assert(!health(&s, B, false));
    assert(choose(&s) == B && s.attempts == 0);
    assert(choose(&s) == A && s.active == A);
    assert(stage(&s, B, true) && choose(&s) == B);
    assert(health(&s, B, true) && choose(&s) == B);
    puts("PASS: bounded trial, rollback and health commit model");
}
```

```bash
make model
./model
```

## 17 · Explicit transitions and acceptance gate

Avoid one ambiguous updated flag. Downloaded, verified, pending, trial booted and committed are distinct states. A failed candidate must not replace active A; a validated healthy trial may commit B. Write a transition table with preconditions and postconditions and check every invalid event. Real metadata storage must preserve the same invariants.

| State | Transition condition | Result |
| --- | --- | --- |
| Known-good A | B not verified | A unchanged |
| Verified candidate | Stage B | Pending B, attempts 2 |
| Trial B | Choose with budget | Decrement and boot B |
| Trial B | Health false | No commit |
| Trial B | Health true | Active B |
| Exhausted | Choose with zero attempts | Fallback A |

## 18 · Lab three: collect boot evidence

On an authorized disposable guest or board with documented console access, capture serial boot selection, kernel release, command line, mounted rootfs, live DT properties, module identity and functional acceptance. Use the known boot setup. Compare the actual selection to the manifest; do not treat a staged file's existence as proof that it booted.

```flow
Boot selection | serial output and slot
Kernel | release, logs and cmdline
Rootfs | mount evidence
Live DT | expected decoded property
Driver | module and binding status
Application | acceptance and commit
```

```bash
# Guest / target được phép khảo sát, read-only.
uname -r
cat /proc/cmdline
findmnt /
ls /lib/modules
modinfo elm_platform 2>/dev/null || true
dmesg | tail -n 60
# Nếu có marker trong live tree:
od -An -tx1 /sys/firmware/devicetree/base/elm-marker/edu,build-id
```

## 19 · Debug kernel B with DTB A

If uname identifies B but a required B DT property is missing, investigate stale DTB selection, firmware fixups or a driver reading the wrong node. Compare staged hashes, boot path and live property bytes; establish which DTB was chosen. A passing manifest verifies staged content, not necessarily the bootloader's selection.

| Observation | Investigation |
| --- | --- |
| Staging manifest fails | Stop promotion and inspect source set |
| Staging passes but boot digest differs | Packaging/write/selection |
| Kernel B but live marker A | Different DTB/fixup |
| Marker B, module not found | Release/path/depmod |
| Correct set, lab_id absent | Match/probe/error T23 |

## 20 · Debug missing firmware during early boot

A built-in driver can request firmware before the normal rootfs is mounted. Determine the request path, timing and exact firmware name; inspect early logs and initramfs content. The same file later appearing under /lib/firmware does not prove availability at probe time. Choose an appropriate packaging and initialization strategy instead of ignoring errors.

## 21 · Professional release and recovery

Document compatibility, trusted identities, test gates, signed release policy where needed, atomic metadata design, trial criteria and a tested recovery method. Preserve known-good artifacts and logs; ensure persistent data remains compatible after rollback. A successful synthetic A/B model is only policy evidence. Hardware storage and power-cut testing require an authorized target and separate plan.

## 22 · Independent candidate-failure challenge

Create three isolated candidate B failures: wrong board identity, corrupted artifact and failed trial health. Predict where each must be rejected and whether active A remains unchanged. Add a test for an exhausted retry budget and for acceptance of the wrong slot. Explain what changes when metadata survives power loss.

## 23 · Engineering mindset

Independent: draw artifact and state-transition contracts before executing tests. Guided: follow source, staging, selection, boot and health gates in sequence. AI-assisted: review claims that checksums authenticate an image or successful boot implies health; ask for counterexamples, then verify with the fixture and authoritative bootloader/update documentation.

## 24 · Interview and release review

Explain why matching uname is insufficient for module compatibility, what a manifest protects, why expected identity must be independent, how A/B protects a known-good slot and why trial attempts need durable metadata. Describe the evidence required to distinguish a stale DTB from a driver bug and a staged release from a committed release.

## 25 · Checklist and summary

Deliver source and artifact provenance, positive/negative checker outputs, state transitions, expected and observed acceptance evidence, capacity assumptions and documented limitations. Specify pending guest or hardware tests explicitly. The invariant is a coherent verified release and a recoverable active slot, not merely a collection of individually valid files.

## 26 · Official references and next steps

Read Linux kbuild and firmware-loading documentation, U-Boot boot and bootcount guidance and the documentation for the actual image/update system. Buildroot and Yocto describe staging and reproducibility workflows. Reuse the T25 evidence discipline when T26 introduces an LED class driver and later P4 integrates real output policy.
