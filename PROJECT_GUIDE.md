# Integrated engineering projects P1–P5

Complete all 48 standalone lessons at your pace; these five integrative projects let you combine mechanisms and demonstrate actual engineering evidence. They do not unlock or overwrite lesson progress. Each project has an original Vietnamese textbook-style guide (architecture, diagrams, formulas, C/Python fixtures, failure analysis, expected outputs, and engineering review), stable milestone IDs, progressive hints, independent challenges, resource links and local evidence forms.

| Project | Focus | Lessons | Milestones |
|---|---|---|---:|
| P1 | Stream collector, framing, timeout, sequence rollover, cross-build | T02–T09 | 6 |
| P2 | Character device, versioned ABI, snapshot and synchronization | T09–T16 | 6 |
| P3 | GPIO event replay, loss, debounce and raw measurements | T17–T26 | 6 |
| P4 | I²C/hwmon, LED PWM, freshness, fault policy and boot | T21–T36 | 6 |
| P5 | Gateway, bounded storage, recovery, health and release | T37–T48 | 8 |

## Start
Download labs.zip on the site, unpack in a dedicated Linux/WSL2/VM working directory. From the root containing labs/:
```sh
python3 labs/projects/check.py all --report all-host-run.json
python3 labs/projects/check.py p2 --report p2-host-run.json
```
Requires Python 3, make, C compiler, pthread, and the ordinary teaching-lab toolchain. The script uses temporary work directories; report paths must not exist. The checks run fixed local teaching code, not arbitrary commands, do not load a module, do not access actual hardware, and make no claim about target timing or persistence after abrupt power loss. Read individual project guides in the web app before modifying a fixture. Archive your own source changes separately.

## Evidence contract
- Review = documented design and review, not executable qualification.
- HOST = executable test or measurement on a named Linux host, with explicit limitations.
- GUEST = experiment in a disposable VM with the matching kernel/config/image.
- HW = measured results on named physical board with correct voltage and verified wiring. Never extrapolate from HOST or GUEST.
- Record a prediction, actual results, artifact name/log and reflection. Mark PASS only when the written criteria are met. Editing a record resets it to NOT_RUN; FAIL is valid evidence of learning.
- The app's project progress is self-reported, not remotely validated. Export a Markdown report then redact logs before sharing. The host runner's JSON is independent and never marks your progress automatically.
- Save regular JSON backups through Settings. Existing v1 backups gain an empty projectWork map; nothing else is reset.
- No real hardware, VM boot, kernel loading or soak qualification is performed by the host runner. Use the related lessons for target-specific setup and acceptance.

## Maintenance
`src/content/projects/p*/guide.md` is the reading; `project.json` has metadata, resources and stable milestones. Runtime Zod validation checks schema and references. Keep exact embedded code consistent with the corresponding fixture in `labs/projects/`. Rebuild public/labs.zip from the root when lab files change; add checks to tests/projects.test.ts and run the complete suite. Avoid inventing video matches, measurements, output or qualification.
