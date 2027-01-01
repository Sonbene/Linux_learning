# Learning experience: progressive reading and experiments

## Research and decisions

The learner is a junior embedded engineer who needs to explain internal mechanisms, predict behavior, then independently reproduce the result. T11 remains the content-quality standard. Preserve all 48 lessons and all five projects, rather than replacing detailed text with summaries.

- [Dunlosky et al. (2013), Improving Students' Learning With Effective Learning Techniques](https://doi.org/10.1177/1529100612453266): practice testing and distributed practice are high-utility strategies. Quick recall reuses the real lesson flashcards and existing scheduler; it does not award lesson or quiz credit.
- [National Academies, How People Learn II (2018)](https://doi.org/10.17226/24783): prior knowledge, context, feedback and self-regulated learning matter. Provide a reading overview with prerequisites, tiny steps, self-checks and links to actual labs.
- Progressive presentation and signaling: reveal one flow step or up to five section headings at a time, but keep complete reading available; do not hide necessary caveats, change the authored order or equate reading with competence. No efficacy scores are claimed.
- Technical verification uses [dup(2)](https://man7.org/linux/man-pages/man2/dup.2.html), [kernel circular buffers](https://docs.kernel.org/6.12/core-api/circular-buffers.html), [kernel hacking](https://docs.kernel.org/6.12/kernel-hacking/hacking.html), and the upstream references in the simulator catalog. Simulators are deliberately simplified, deterministic models, not hardware measurements or actual Linux execution.

## Implementation

The default is full lesson reading. Chunks are derived from Markdown H2 headings, with introductory and practice groups. Section search normalizes Vietnamese accents and searches original content. Section marks are user self-assessments, not objective mastery; stable heading-derived keys distinguish unmarked, needs review, and self-explained. Keep headings stable across copy edits whenever possible. Old JSON backups lack the optional lessonStudy field and load with an empty map. Review scheduling uses the existing flashcard state, so both review surfaces stay in sync.

Code offers line numbers and line wrap without changing the copied source. Flow diagrams support full view and guided step view. All seven models run locally, support keyboard-operable controls, and link to lessons and published documentation. Context and limitations are shown alongside controls. The learner should predict, operate, explain, and validate in the lab separately.

The workshop covers FD/OFD, vchar write, ring buffers, bitmask, illustrative flat page mapping, synthetic debounce trace, and ideal PWM. Pure model functions are separated from React for tests. No network, runtime kernel execution or hardware I/O is needed. The existing language and offline model apply; English technical explanations use available local translation, not a claimed complete manual translation.
