## 01 · Defend engineering decisions, not just a demo

T48 integrates all previous P5 work: requirements, image, adapter/ABI/FIFO, durable storage, recovery, bring-up, profiling and reliability. The goal is to show independent engineering reasoning, clear evidence and the ability to explain unfamiliar code. The C rubric and Python handoff fixture test numeric and document integrity rules, not your real competence or physical qualification. A completed course does not automatically confer senior status; explain what is known, unknown and testable.

## 02 · Map the technical defense

Connect a requirement to design, source, runnable test, observation and limitation; trace a sample through hardware-to-userspace-to-storage boundaries. Document decisions, root cause and regression, and provide reproducible artifacts. Review the evidence tier before demonstrating it. A neat report, high score or correct-looking architecture alone does not establish engineering correctness.

```flow
Requirements traceability | Every decision and test should connect to a specific requirement.
End-to-end data path and ABI | Trace one sample across boundaries and owners.
Architecture decision record (ADR) | Record why a design was chosen rather than merely its implementation.
Root cause analysis and regression | Debug using hypotheses and independent evidence; symptoms alone are insufficient.
Reproducible build and handoff | Someone else should reproduce from a clean guest and pinned instructions.
AI-generated code review and upstream workflow | Plausible code can violate API version, context and invariant.
```

| Layer | Contract | Evidence |
| --- | --- | --- |
| Requirements traceability | Every decision and test should connect to a specific requirement. | Record assumption, test, tier, expected, actual, status, artifact hash and gaps. |
| End-to-end data path and ABI | Trace one sample across boundaries and owners. | Draw data/error paths and refer to exact source/caller plus tier-specific tests. |
| Architecture decision record (ADR) | Record why a design was chosen rather than merely its implementation. | Include alternatives, downside, evidence, revisit trigger and requirement. |
| Root cause analysis and regression | Debug using hypotheses and independent evidence; symptoms alone are insufficient. | Preserve minimal repro, before/after actual logs, patch and negative regression. |
| Reproducible build and handoff | Someone else should reproduce from a clean guest and pinned instructions. | Record versions, hashes and exit codes; reject missing dependencies. |
| AI-generated code review and upstream workflow | Plausible code can violate API version, context and invariant. | Review each diff hunk, version, bounds, build/runtime, negative tests and license. |
| Demo and technical defense | Demonstrate fault and recovery honestly, not just the happy path. | Prepare timeline, evidence tiers, reproducible commands and actual archived logs. |
| Rubric, mandatory gates and career plan | Scores guide learning and cannot compensate for fabricated evidence. | Review evidence and gaps independently; keep progress separate from release qualification. |

## 03 · Requirements traceability

Give requirements persistent IDs and distinguish functional behavior, performance/integrity constraints and assumptions. Build a trace matrix from requirement/revision to design, implementation/version, test ID, expected/actual, result, tier and artifact. Test normal, boundary, negative and recovery cases separately. Changing freshness from 500 ms to 200 ms changes boundary tests and queue budgets together. A code hyperlink or test name is not proof that the test was executed.

## 04 · End-to-end data path and ABI

Trace a sample from I2C controller transaction and client driver through hwmon text ABI, VFS read and userspace parsing into units and session/sequence/time. T43 serializes an explicit 24-byte little-endian wire format, validates it and stores pending records in a bounded FIFO; writer performs staged write/sync/rename/dir-sync before ack, then retention and scanner. T44 exposes freshness and health. API call contracts, binary/text ABI, hardware execution context, DMA/lifetime and durability are different boundaries.

## 05 · Architecture decision records

An ADR records ID/title/status/date, context and constraints, options, decision, rejected alternatives, trade-offs, validation and revisit triggers. Example decisions are drop-newest versus blocking and batch size versus latency/durability. A changed measurement can supersede an ADR; retain its history rather than rewriting an old decision to match today's claim. Define a test that would invalidate each choice.

## 06 · Root cause analysis and regression

Capture run, version, environment, symptom/impact, expected versus actual and observed evidence before restarting. Build a hypothesis tree, choose discriminating experiments and distinguish trigger from the underlying defect. Reduce a failure to a reproducible case; document confirmed versus suspected causes, corrective action, independent regression and prevention. If not reproduced, report unknown and plan follow-up. A reboot that hides the symptom does not prove repair.

## 07 · Reproducible builds and handoff

Another engineer should follow a clean-guest README without personal paths or hidden dependencies. Provide repository/tag, prerequisites and versions, target tuple, config, build commands, artifact manifest, how to run tests, expected outputs, actual evidence, licenses, rollback and limitations. Reproducible behavior differs from byte-for-byte reproducible builds; compare pinned artifacts explicitly. Do not include credentials, private logs, signing keys or internal identifiers in a portfolio.

## 08 · Review AI-generated code and upstream workflow

Review a small diff against the precise requirement and actual source/version/callers. Check bounds, ownership/lifetime, concurrency, sleep context, uaccess/ABI, DMA ordering, cleanup, failure and licensing. Write a negative oracle before fixing. Linux MAINTAINERS, get_maintainer.pl and submitting-patches/checklist guide review; split independent buildable commits and explain problem, why, risks and tests. Local format-patch does not send mail. Never forge Signed-off-by or claim unrun tests.

## 09 · Technical demo and defense

A five-minute demo covers context, normal data path, controlled fault, recovery/counters and evidence with limitations. A twenty-minute defense uses five four-minute blocks: architecture, source walkthrough, debugging/negative case, performance/rollback, questions/next steps. Saved actual evidence can explain a failed live demo, but must not be presented as live. A SIM demo is acceptable for declared scope, not hardware qualification. Invite the reviewer to change one assumption.

## 10 · Rubric, mandatory gates and career plan

The educational rubric is architecture20, implementation25, tests25, debugging15 and handoff15. Pass requires at least 80 and all mandatory conditions: traceability, no silent loss, honest evidence, reproducibility and no secrets. Give partial credit for incomplete explanation/evidence and zero for fabrication; an excellent numeric score cannot compensate for a mandatory failure. The T47 product release gate is separate. Identify three concrete gaps and a two-week practice plan.

## 11 · Calculate rubric and trace coverage

The full numeric score is 100, with each category bounded. An 80 passes only with mandatory conditions true; a 100 with dishonest evidence fails. Trace coverage counts requirements supported by actual evidence at the correct tier, not simply source links. Keep loss balance within one session and distinguish unknown durability or intentional retirement. Allocate five minutes for demo and twenty for the defense with limitations included.

```formula
Rubric total :: score = architecture + implementation + tests + debug + handoff :: 20+25+25+15+15=100 maximum.
Acceptance :: pass = (score >= 80) AND mandatory :: 80 only passes with all mandatory conditions; dishonest 100 fails.
```

```formula
Trace coverage :: coverage = frac(requirements_with_evidence;requirements_total) :: Actual evidence at required tier; track NOT RUN separately.
Loss balance :: produced = persisted + queued + dropped :: Same session; separate retention and uncertain durability.
Defense timing :: demo = 5 min; defense = 20 min :: Five one-minute and five four-minute portions, including limitations.
```

## 12 · Scenario matrix and oracle

Exercise missing trace links, read-success versus disk failure, batching trade-offs, duplicate recovery, absent dependencies, AI checksum regression, misleading evidence tier and unaccounted loss. Each predicts not just a score but the correct disposition and discriminating test. Do not let a fixture mechanically confer engineering competence or product qualification.

| Condition | Expected outcome | Misconception to reject |
| --- | --- | --- |
| Requirement missing test link | Traceability fails | Code link is verification. |
| Source read succeeds, disk fails | No durable record proven | Reading equals persistence. |
| Batch faster but p99 worse | ADR needs trade-off | Keep B solely for fewer calls. |
| Duplicate recovery fault | RCA needs repro and regression | Reboot fixes root cause. |
| README missing dependency | Clean guest not reproducible | Expected output equals actual result. |
| AI patch removes checksum | Reject and review | Compilation is sufficient. |
| SIM demo claimed HW | Mandatory honesty fails | Rename fixture to hardware. |
| Score100 with silent loss | Defense fails | Other points compensate. |

## 13 · Case: a requirement lacks a test link

A source link proves code exists, but not that its behavior satisfies the requirement. Add exact test identity, environment, expected/actual, status and evidence artifact. Mark untested requirements NOT RUN. The mandatory traceability gate fails until the required chain is complete and reviewed.

## 14 · Case: source read succeeds but disk fails

The data path crossed a different contract than persistence. Track valid source identity, queue, reserve/write/sync/ack phases and errors. A successful edit or read is not durable storage; keep queued/uncertain state and reconcile. Demonstrate the failure with an independent negative test, not a screenshot of source data.

## 15 · Case: batching improves throughput but worsens p99

Record both equivalent workload results including loss and max. ADR explains trade-off against predeclared latency budget and alternatives such as time-based flush. Lower syscall count alone does not justify B. If the data are noisy or the target differs, identify the missing experiment instead of declaring a universal winner.

## 16 · Case: duplicate after recovery

Preserve session/sequence, crash phase, committed records and acknowledgement evidence. Reproduce the duplicate at the smallest controlled cut point; distinguish replay ambiguity from a malformed record. Add an idempotency or reconciliation regression as appropriate. Restarting and seeing the symptom disappear is not a confirmed root cause.

## 17 · Case: README omits a dependency

A colleague cannot reproduce the result in a clean guest with the documented prerequisites. Record exact missing tool/version and update README plus an executable check. Test from a clean environment; distinguish expected build/output from a real run. Do not rely on undeclared global configuration or a developer's private environment.

## 18 · Case: AI-generated patch removes checksum

A patch that compiles can silently weaken wire validation and accept corrupt data. Reject until the requirement and independent golden/negative tests are reviewed. Inspect decode order, error paths and version compatibility; demonstrate rejection of a corrupt frame and unchanged valid behavior. Ask AI for references and counterexamples rather than approving from explanation alone.

## 19 · Case: simulation presented as hardware

Synthetic logs and fixture captures are SIM/HOST evidence regardless of a changed label. A hardware claim needs actual board identity, procedure, measurement and provenance. This violates mandatory honesty even if every format check passes. Keep an honest teaching demo and plan the missing target test.

## 20 · Case: score is 100 but silent loss occurs

Mandatory no-silent-loss fails, so defense fails despite numeric score. Reconcile sequence identities and counters with actual evidence, isolate cause and regress it. Do not compensate with points from architecture or implementation. Product release continues to be governed by required operational tests.

## 21 · Complete rubric and handoff fixtures

The C program bounds individual category scores and combines the overall threshold with mandatory booleans. handoff.py creates and validates temporary synthetic documents and expected digests. Read the full source and negative assertions before running; outputs do not assess you personally or authenticate real deployment evidence. A format/integrity checker is useful but cannot replace a human review.

```c
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
struct defense {
    unsigned architecture, implementation, tests, debug, handoff;
    bool traceable, no_silent_loss, honest, reproducible, no_secrets;
};
static bool pass(struct defense d)
{
    if (d.architecture > 20 || d.implementation > 25 || d.tests > 25 ||
        d.debug > 15 || d.handoff > 15) return false;
    unsigned score = d.architecture + d.implementation + d.tests + d.debug + d.handoff;
    return score >= 80 && d.traceable && d.no_silent_loss && d.honest &&
        d.reproducible && d.no_secrets;
}
int main(void)
{
    struct defense good = { 16, 20, 20, 12, 12, true,true,true,true,true };
    assert(pass(good)); good.handoff = 11; assert(!pass(good));
    struct defense high = { 20, 25, 25, 15, 15, true,true,true,true,true };
    assert(pass(high)); high.honest = false; assert(!pass(high));
    high.honest = true; high.no_silent_loss = false; assert(!pass(high));
    high.no_silent_loss = true; high.architecture = 21; assert(!pass(high));
    puts("PASS: 80/100 threshold; mandatory gates dominate score");
}
```

```python
"""Handoff exercise: file integrity and evidence categories, not authentication."""
import hashlib
import tempfile
from pathlib import Path

REQUIRED = {"adr1.md", "adr2.md", "rca.md", "tests.md", "reproduce.md"}

def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def validate(root, manifest, claimed_tier):
    if claimed_tier not in ("SIM", "GUEST", "HW") or set(manifest) != REQUIRED:
        return False
    for name in REQUIRED:
        row = manifest[name]
        if row["tier"] != claimed_tier or not (root / name).is_file():
            return False
        if digest(root / name) != row["sha256"]:
            return False
    return True

def main():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for name in REQUIRED:
            (root / name).write_text(f"# {name}\nSynthetic template only; actual evidence NOT RUN.\n")
        m = {n: dict(tier="SIM", sha256=digest(root / n)) for n in REQUIRED}
        assert validate(root, m, "SIM")
        assert not validate(root, m, "HW")
        assert not validate(root, {k: v for k, v in m.items() if k != "rca.md"}, "SIM")
        (root / "tests.md").unlink()
        assert not validate(root, m, "SIM")
        (root / "tests.md").write_text("changed")
        assert not validate(root, m, "SIM")
    print("PASS: handoff shape, tier mismatch, missing and tampered evidence; qualification NOT RUN")

if __name__ == "__main__":
    main()
```

```makefile
CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Wpedantic -Werror -O2
.PHONY: check clean
model: model.c
	$(CC) $(CFLAGS) $< -o $@
check: model
	./model
	python3 handoff.py
clean:
	rm -f model
```

```bash
cd labs/t48
make check
```

## 22 · Walk through the scoring and manifest code

C rejects individual out-of-range scores before adding; then requires score>=80 and all flags. Tests include 80/79, 100 with dishonesty or loss, and architecture21. Python verifies required named documents (two ADRs, RCA, tests, reproduce), manifests, digest and tier; negatives cover missing, tampered and tier mismatch. Remove a mandatory boolean or integrity comparison in a copy, expect failure, restore and rerun. The fixture's single declared tier and digest are not proof of actual observation.

```flow
Reproducible build and handoff | Record versions, hashes and exit codes; reject missing dependencies.
AI-generated code review and upstream workflow | Review each diff hunk, version, bounds, build/runtime, negative tests and license.
Demo and technical defense | Prepare timeline, evidence tiers, reproducible commands and actual archived logs.
Rubric, mandatory gates and career plan | Review evidence and gaps independently; keep progress separate from release qualification.
```

| Check | Expected | Discriminator |
| --- | --- | --- |
| Requirement missing test link | Traceability fails | Audit requirement-to-test-to-artifact chain. |
| Source read succeeds, disk fails | No durable record proven | Trace pending and commit state, inject storage error. |
| Batch faster but p99 worse | ADR needs trade-off | Compare paired budget and deadline. |
| Duplicate recovery fault | RCA needs repro and regression | Reproduce acknowledgement cut point. |

## 23 · Connect portfolio and clean guest labs

Lab 2: create adr1.md, adr2.md, rca.md, tests.md and reproduce.md with artifact digest, actual status and tier; inspect documented Linux contribution workflow and a local diff, no automatic send or signing. Lab 3: in a clean prepared guest follow your own README, capture versions and actual test results; use the T42–T47 gate matrix for absent target/soak tests. Prepare the timed demo and defense without AI, and ask a reviewer to vary one assumption. Don't tag a qualified product without mandatory evidence.

## 24 · Debugging scenario and evidence disagreement

A perfect rubric cannot hide missing test evidence or unexplained loss. Choose one requirement and trace normal, fault and recovery behavior through exact code/artefacts; record the first disagreement, hypothesis, discriminating test, corrective action and regression. If a finding is not confirmed, state what remains unknown. Treat the review as an opportunity to improve the system, not to optimize a score.

```flow
Symptom | Score100 with silent loss
Unsupported claim | Other points compensate.
Contract | Defense fails
Discriminator | Reconcile IDs and mandatory gate evidence.
Regression | Isolate one mutation in a disposable copy and rerun the relevant independent oracle.
Evidence | Report actual tier, limitations and remaining tests.
```

## 25 · Engineering mindset

Independent: choose a T43–T47 requirement, prepare a mini-portfolio with original diagram, exact caller/source, reproducible commands, negative regression, two ADRs and one RCA. Defend for twenty minutes; change one assumption and revise a test in fifteen. Guided: inspect the trace chain and actual artifacts before reading an answer. AI-assisted: ask for precise source, falsifiable hypotheses and independent tests; reject unsupported claims, protect private data and verify changes yourself.

## 26 · Final interviews and next steps

Explain traceability, the full physical-to-durable path, trade-offs, a real debugging reproduction, build reproducibility, AI code review, honest demo and mandatory gates. Six sessions: audit requirements, diagram and source walk, ADRs, RCA/regression, clean guest handoff, defense/review. Choose your next two-week plan from the gaps you actually observed; preserve unfinished HW, soak or release work as NOT RUN. Continue maintaining P5 rather than treating chapter completion as certification.
