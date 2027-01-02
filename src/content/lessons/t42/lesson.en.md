## 01 · Turn gateway requirements into a reproducible image

T41 defined the gateway; T42 integrates its application, target compiler, kernel, DTB, root filesystem and init policy into identifiable artifacts. Buildroot and Yocto are build systems with different metadata and workflow, not interchangeable package installers. The C smoke-marker model and Python manifest tests use fabricated files, not actual image builds or flash. Define build, boot and readiness gates separately.

## 02 · Map image-building mechanisms

Trace source and configuration through target/host tools, package metadata, image generation, boot and service readiness. Record source versions, compiler identity, binary hashes and test environment. A build that produces a file and a guest that reaches a shell are independent prerequisites, not proof that the intended service is healthy.

```flow
Buildroot and output domains | Buildroot constructs the system from configuration and package metadata.
br2-external and packages | Maintain gateway customization outside the upstream source.
Yocto layers and recipes | Metadata describes a build graph, not just a shell script.
Buildroot versus Yocto | Choose by product, team and maintenance needs.
Reproducibility and manifest | Build identity connects inputs to outputs and test evidence.
Init and readiness | A shell does not establish gateway readiness.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| Buildroot and output domains | Buildroot constructs the system from configuration and package metadata. | Check build configuration, images, target tuple, filesystem format and manifest. |
| br2-external and packages | Maintain gateway customization outside the upstream source. | Rebuild from pinned external tree and defconfig; inspect package and file ownership. |
| Yocto layers and recipes | Metadata describes a build graph, not just a shell script. | Verify layer revision, compatibility, MACHINE, DISTRO and provider selection. |
| Buildroot versus Yocto | Choose by product, team and maintenance needs. | Compare BSP, build resources, licensing, update policy and skills in an ADR. |
| Reproducibility and manifest | Build identity connects inputs to outputs and test evidence. | Compare clean builds from pinned inputs; investigate timestamps, paths and config. |
| Init and readiness | A shell does not establish gateway readiness. | Test wrong identity, premature READY, missing config, timeout and process exit. |
| CI tiers and release gate | CI captures evidence but cannot represent untested targets. | Record host/guest/board tiers, durations, exit status and verified hashes. |
| Licenses and supply-chain evidence | Release needs provenance and license inventory. | Check manifest coverage, metadata warnings and review; don't claim compliance automatically. |

## 03 · Buildroot and output domains

Buildroot assembles a configured embedded Linux system using package infrastructure. output/host contains host utilities and the cross toolchain; staging is a link to the target sysroot used for headers and libraries; output/target resembles the rootfs contents but is not itself the deployable image. output/images contains configured deployment artifacts. Use O= for out-of-tree output; prove clean rebuilds when changing ABI/toolchain or assessing reproducibility.

## 04 · br2-external and packages

Keep board and gateway customization in a versioned br2-external tree with external.desc, Config.in, external.mk, configs and package/gateway metadata. Define version, source location and hash or a clearly labelled local source workflow. Select appropriate package infrastructure; for generic-package specify build/install operations using TARGET_CC, TARGET_CFLAGS and TARGET_DIR, not host cc. Test clean builds instead of manually patching output/target.

## 05 · Yocto layers and recipes

Yocto/OpenEmbedded organizes build inputs into layers, recipes (.bb), appends (.bbappend), classes and configuration. BitBake resolves task dependencies such as fetch, unpack, patch, configure, compile, install, package and image. MACHINE specifies target configuration, DISTRO controls distribution policy, and signatures/sstate support reuse. Respect release compatibility, layer dependencies, overrides and priority; inspect actual resolved metadata when debugging.

## 06 · Buildroot versus Yocto

Choose based on product requirements rather than ideology. Buildroot is often appropriate for a small appliance with few variants and full-image deployment. Yocto offers a richer metadata ecosystem, BSP/layer reuse and complex product policies, with greater learning, compute and maintenance costs. Neither automatically provides secure OTA or field rollback. Document team skills, vendor BSP, update architecture and long-term support in an ADR.

## 07 · Reproducibility and manifests

Pin source commits/releases, configuration, toolchain, dependencies, build host/container and build parameters. SOURCE_DATE_EPOCH helps supported tools but does not guarantee byte identity. A manifest records named artifacts and SHA-256 digests. Compare independent builds under documented conditions; a changed hash identifies different bytes, not necessarily an error. Hash verification alone does not establish origin, correctness or licensing compliance.

## 08 · Init and readiness

A booted shell only establishes one stage. The gateway must validate configuration, permissions, dependencies and sensor/storage readiness. An init system manages lifecycle, while the service defines readiness with engineering checks and a build ID. The synthetic smoke contract expects the intended identity before READY and no missing configuration. Real markers must be bound to the correct run and backed by actual checks.

## 09 · CI tiers and release gates

Separate fast host tests, image build with pinned inputs, bounded guest boot for the matching architecture and physical target qualification. Record artifacts, hashes, failure logs, timeout, pass criteria and missing tests at each tier. Cache speeds builds but is not evidence of reproducibility. CI should fail an explicitly mandatory gate when its evidence is missing or incorrect; optional target work must be reported as not run.

## 10 · Licenses and supply-chain evidence

Buildroot legal-info gathers sources, licenses and metadata within documented limitations. Yocto can generate package/license and SPDX information depending on release and configuration. An SBOM aids inventory and review, not automatic compliance. Pin dependencies and review updates, custom packages, warnings and obligations. Keep credentials or signing private keys out of images, source trees and logs; authentication needs trusted signing policy beyond an unsigned digest.

## 11 · Compute artifact and pipeline identities

Calculate identity from artifact bytes; sort manifest entries consistently and require every expected artifact. Derive smoke acceptance from identity, readiness and absence of error. Treat hashes as exact byte digests; two equal filenames do not establish equality. Pin input identity and compare the manifest entries before smoke tests. Do not reinterpret a test deadline as the physical target's measured boot time.

```formula
Artifact identity :: id = SHA256(bytes) :: Checks byte identity, not signature or origin.
Manifest :: M = sorted(name, SHA256(bytes)) :: Consistent ordering; missing expected file fails.
```

```formula
Smoke gate :: PASS = expected AND ready AND NOT error :: Fixture contract; outer runner handles deadline.
Integration gate :: Release = host AND image AND guest AND required_board :: A required untested tier leaves release unqualified.
```

## 12 · Build the scenario matrix

Use independent cases for manual output edits, wrong compiler, layer compatibility, tool selection, changed bytes, readiness ordering, guest-only tests and license warnings. Predict response and rejection evidence before execution. Distinguish configuration errors from product limitations and document which gate has failed or remains untested.

| Condition | Expected outcome | Misconception to reject |
| --- | --- | --- |
| Patch output/target | Clean build may lose edit | Commit generated output as customization. |
| Gateway compiled with host cc | Possible wrong target ABI | Compile success proves target execution. |
| Yocto layer release mismatch | Stop and verify compatibility | BitBake fixes all mismatches. |
| Appliance and vendor BSP | Choose by ADR and constraints | Compare only first build time. |
| Same filename, changed bytes | Different digest; trace inputs | Filename proves identity. |
| READY before identity or missing config | Smoke failure | Search for any READY line. |
| QEMU pass, physical board absent | GUEST PASS, HW NOT RUN | All hardware gates passed. |
| legal-info warning, package missing from SBOM | Review and complete metadata | An SBOM archive proves compliance. |

## 13 · Case: a developer edits output/target

A manual patch in generated output can disappear in a clean build or be absent from the actual filesystem image. Express customization in the recipe/package, rootfs overlay or supported hook as appropriate. Build from a fresh output directory and inspect the actual image manifest. Do not treat generated output as versioned customization.

## 14 · Case: gateway built by host cc

Successful native compilation may produce the wrong architecture, ABI or interpreter for the target. Use the build system's cross compiler and sysroot; inspect file and readelf output including ELF machine and interpreter, and validate target dependencies. Cross-compilation success is still not target runtime evidence.

## 15 · Case: Yocto layer release mismatch

Do not assume BitBake silently fixes incompatible metadata. Inspect layer branches, dependencies, release compatibility and the resolved recipe environment. Use a clean, pinned compatible layer set; stop on mismatched constraints until understood. A cached success does not prove a new metadata combination is supported.

## 16 · Case: choose a build system for an appliance and BSP

Write an ADR comparing product variants, vendor support, release lifecycle, customization, package management strategy and team costs. An appliance with a compatible vendor BSP may favor either system depending on those constraints. First build time is insufficient evidence for a multi-year maintenance decision.

## 17 · Case: same image name, different bytes

A SHA-256 change means content differs even if the filename is identical. Compare source, compiler, config, dependencies and nondeterministic metadata; record independent builds and manifest changes. An equal digest against a trusted expected value verifies byte identity, not functionality or authenticity by itself.

## 18 · Case: READY occurs before identity or CONFIG_MISSING

The smoke fixture requires the expected build identity to appear first and no configuration error; a premature READY or missing config is a failed gate. Match complete marker and run ID instead of searching for any READY substring. A real service must prove readiness, not print a convenient marker without checking dependencies.

## 19 · Case: QEMU boots but no physical board is available

Mark guest boot PASS only for the known machine, image and observed acceptance checks. A virtual controller, emulated storage and guest timing cannot establish physical wiring, sensor conversion or board-specific DDR. Record HW NOT RUN and specify the next target-level test rather than promoting guest success.

## 20 · Case: legal-info warns and SBOM lacks a custom package

Inspect the package's source/version/license metadata and the build system's warnings. Complete missing information and arrange the appropriate review before release. An archive of SBOM files is not sufficient to certify compliance, and the content hash is not a substitute for provenance or trustworthy signature verification.

## 21 · Complete C and Python fixtures

The C model recognizes exact build/readiness/configuration markers. The Python fixture constructs sorted artifact manifests and tests changes to file content and absence of a required file. Read both programs and Makefile, then run a copy and record actual output. No real Linux image is generated, no physical disk is flashed and no guest boot is asserted by these checks.

```c
/* Smoke marker contract only; no image boot. */
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>

struct smoke { bool expected, ready, error; };
static void feed(struct smoke *s,const char *line)
{
    if (!strcmp(line,"ELM_BUILD=fixture-v1")) s->expected=true;
    else if (!strcmp(line,"ELM_BUILD=other")) { s->expected=false; s->error=true; }
    else if (!strcmp(line,"ELM_READY=1") && s->expected && !s->error) s->ready=true;
    else if (!strcmp(line,"ELM_CONFIG_MISSING")) s->error=true;
}
static bool pass(struct smoke s) { return s.expected && s.ready && !s.error; }
int main(void)
{
    struct smoke a={0},b={0},c={0},d={0};
    feed(&a,"ELM_BUILD=fixture-v1"); feed(&a,"ELM_READY=1");
    assert(pass(a));
    feed(&b,"ELM_READY=1"); assert(!pass(b));
    feed(&c,"ELM_BUILD=fixture-v1"); feed(&c,"ELM_CONFIG_MISSING");
    feed(&c,"ELM_READY=1"); assert(!pass(c));
    feed(&d,"ELM_BUILD=other"); feed(&d,"ELM_READY=1"); assert(!pass(d));
    puts("PASS: expected build+readiness; missing config, mismatch and false marker rejected");
}
```

```python
"""Offline deterministic artifact manifest; no downloads or image writes."""
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory

def manifest(root, names):
    result = {}
    for name in sorted(names):
        p = root / name
        if not p.is_file():
            raise FileNotFoundError(name)
        result[name] = hashlib.sha256(p.read_bytes()).hexdigest()
    return json.dumps(result, sort_keys=True, separators=(",", ":"))

def test():
    names = ["Image", "rootfs.ext4", "service.conf"]
    with TemporaryDirectory() as aa, TemporaryDirectory() as bb:
        a, b = Path(aa), Path(bb)
        for p in (a,b):
            for name in names:
                (p/name).write_text("fixture:" + name)
        expected=manifest(a,names)
        assert expected==manifest(b,list(reversed(names)))
        (b/"service.conf").unlink()
        try:
            manifest(b,names)
        except FileNotFoundError:
            pass
        else:
            raise AssertionError("missing artifact accepted")
        (b/"service.conf").write_text("changed")
        assert expected!=manifest(b,names)
        print("PASS: repeatable manifest, missing file and changed content detected")

if __name__ == "__main__":
    test()
```

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 manifest.py
clean:
	rm -f model
```

```bash
cd labs/t42
make check
```

## 22 · Walk through markers and manifests

feed accepts the expected full identity marker, marks errors for mismatches or missing config, and sets readiness only after valid identity. pass combines the required conditions. manifest.py sorts expected names, validates files and hashes actual bytes. In a disposable copy allow premature READY or hash the filename instead of content; negative assertions must fail. For large real images use streaming digests, bounded parser input, timeouts and trusted expected file lists.

```flow
Contract | Buildroot constructs the system from configuration and package metadata.
Implementation | Metadata describes a build graph, not just a shell script.
State | Choose by product, team and maintenance needs.
Verification | Test wrong identity, premature READY, missing config, timeout and process exit.
Regression | Mutate one condition in a copy; verify independent negative oracle.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| Patch output/target | Clean build may lose edit | Rebuild from pinned package/overlay. |
| Gateway compiled with host cc | Possible wrong target ABI | Check ELF architecture/interpreter. |
| Yocto layer release mismatch | Stop and verify compatibility | Inspect revision and resolved metadata. |
| Appliance and vendor BSP | Choose by ADR and constraints | Evaluate support, update and maintenance. |

## 23 · Connect external trees, layers and guest boot

Lab 2: sketch a br2-external tree, identify host/staging/target/images, and map package dependencies; in a prepared matching checkout build only configured artifacts. In a compatible Yocto environment inspect layers and the actual recipe configuration. Lab 3: with T32-compatible kernel/rootfs and virtual machine, collect bounded serial boot and real readiness/identity evidence. Otherwise write CI pseudocode and record image/guest NOT RUN. Never write an image to a physical disk for these exercises.

## 24 · Debugging scenario: incomplete release evidence

A package build and a green smoke marker are insufficient when artifact identity or the license inventory is missing. Track source/config to generated bytes, boot/run identity and service state. Separate hypotheses about compiler, metadata and runtime. Inject a wrong marker or changed file in a copy, predict gate failure, preserve actual evidence and restore the original. Record missing target and compliance review separately.

```flow
Symptom | legal-info warning, package missing from SBOM
Unsupported claim | An SBOM archive proves compliance.
Contract | Review and complete metadata
Discriminator | Check package source/license and review warnings.
Regression | Isolate one mutation in a disposable copy and rerun the relevant independent oracle.
Evidence | Report actual tier, limitations and remaining tests.
```

## 25 · Engineering mindset

Independent: design an external tree/layer sketch and a CI matrix including timeout and negative smoke. Guided: follow the compiler, sysroot, generated image and init-service dependency. AI-assisted: challenge the claim that tar of output/target is always equivalent to a deployable rootfs image; request exact release documentation and a discriminating test. Review hash, marker, cache and error assumptions without sharing private source/logs.

## 26 · Interview and next steps

Explain host vs target vs staging, package metadata, recipe layers, tool selection, reproducibility and the difference between boot and readiness. Defend evidence tiers and license inventory limitations. Complete six sessions: build domains, package/layer sketch, configuration pinning, manifest/smoke model, guest plan and release review. T43 focuses on the service's input and persistence contract.
