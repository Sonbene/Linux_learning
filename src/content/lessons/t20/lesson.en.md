## 01 · P3: evidence-driven button debouncing

Mechanical switches can generate several transitions during a single press or release. Incrementing a counter on every rising edge overcounts; ignoring every edge for a fixed period can suppress valid taps or leave state stuck. P3 uses a stability-duration finite-state machine on T18's validated logical trace. The host fixture tests 100 synthetic bounce clusters, exact 19/20 ms boundaries and invalid traces. It teaches contract and evidence, not a universal hardware debounce duration.

## 02 · Prerequisites and scope

Review electrical mapping and polarity (T17), event time and sequence (T18), parser validation (T19) and test methods (T16). The C program uses ordinary Linux userspace tools, make and Python fixtures; no privilege is needed for offline models. An optional guest captures gpio-sim edges. Do not connect a physical pin without correct board documentation. Review GPIO v2, libgpiod and gpio-keys binding guidance when designing a real input application.

## 03 · What bounce means mechanically and electrically

As a mechanical contact changes position, it may repeatedly make and break contact before stabilizing. External noise, capacitance, pull configuration, thresholds and cables can also produce unwanted transitions. Bounce is associated with mechanical changes while noise can occur at other times. There is no universal 20 ms window; switch, circuit, aging and environment determine behavior. A floating input or wrong mux must be fixed at its source rather than hidden by filtering.

```flow
Mechanics | Contact may close/open repeatedly.
Circuit | Pull and input sampler convert electrical levels.
GPIO event | Logical edge, timestamp and sequence.
Integrity | Validate baseline and no loss.
Debounce FSM | Commit candidate after sufficient dwell.
Application | Filtered press/release.
```

## 04 · Schematic mental model and safety

A common active-low button is biased high when released and connects to a common ground when pressed, giving logical active on raw low. This is a conceptual topology, not a wiring prescription or voltage rating. Use the actual schematic and datasheet for allowable voltage, absolute maximums, pulls and connector identity. Never set an unknown button pin to output to test it or assume a voltage tolerance. Simulation is sufficient for the algorithm lab.

## 05 · Raw edges, stable state and logical actions

Assume initial inactive 0 and W=20 ms. Rising at 100, falling 103 and rising 107 leave a pending active candidate since 107; it commits press at 127 after continuous dwell. Falling 160, rising 164 and falling 168 commit release at 188. The first rising and falling candidates were canceled by later edges. These deadlines are computed for the fixture, not observed stdout or physical switching times.

```formula
Press from final rising edge :: 107 + 20 = 127 ms :: Bounce cancels the first candidate.
Release from final falling edge :: 168 + 20 = 188 ms :: Start again at 168 ms.
```

## 06 · Comparing common debounce algorithms

A lockout accepts the first edge and ignores others during a window; it responds quickly but may accept a spurious pulse or miss release. Periodic sampling with N consecutive equal samples is simple but depends on sampling period and can miss pulses. An integrator with hysteresis trades noise tolerance for latency. Stability-duration debounce restarts its candidate timing whenever a reversal occurs and commits only after the required interval. Choose from requirements and measurement, not habit.

## 07 · State machine: stable, candidate and since

stable is the last published logical state; candidate is the latest valid observed level; since is when it began. Initialize both to zero. At an event time t, first settle the previous candidate if it differed from stable and lasted at least W, then apply the new level and set since=t. A pending candidate has deadline since+W. A later timer or complete end observation can settle it without another edge. Ordering settle before applying the next edge makes an exact-boundary pulse valid.

```formula
Continuous dwell :: elapsed = now − since :: Validate nondecreasing timestamps in the same clock.
Commit condition :: candidate ≠ stable; elapsed ≥ W :: Both predicates required; settle before next edge.
Logical deadline :: deadline = since + W :: Verified dwell makes this addition safe in the offline path; guard early timer computation.
```

```flow
Inactive | stable=candidate=0.
Rising | candidate=1; since=t.
Early falling | Cancel pending press.
Stable dwell | Commit press at deadline.
Falling while active | Pending release.
Stable inactive dwell | Commit release.
```

## 08 · Monotonic nanoseconds and integer arithmetic

All intervals must use a common clock domain, T18's monotonic event time and end marker. W=20,000,000 ns. Reject decreasing timestamps before computing unsigned now-since, otherwise underflow can appear as a huge interval. Compare integer ns for exact boundaries. In the lab, computing deadline after verifying elapsed>=W guarantees since+W does not overflow past validated now; a production timer calculated earlier needs checked addition. Wall clock and floating-point milliseconds are unsuitable for this exact comparison.

## 09 · Window and latency: quantitative trade-offs

A 19 ms active pulse with W=20 ms is filtered; exactly 20 ms is accepted under the >= policy, followed by release after another stable window. If valid taps can be only 10 ms long, this window creates false negatives. A bounce reversal after 30 ms can instead create an unwanted action. Collect representative measured traces and latency requirements before selecting W. Logical deadline is not the time an application actually gets CPU or dispatches its action.

## 10 · Integrity: knowing whether the trace contains enough evidence

The parser accepts strict T18 rows: first seq 1, every next sequence increments, nondecreasing timestamp, alternating logical 0/1 from baseline zero, and one end marker at or after the last event. Reject malformed numbers, embedded NUL, missing end and data after end. A sequence gap leaves unknown historical transitions even if the final level seems correct. Debounce cannot repair missing capture data. Stage outputs and publish only after the entire trace validates.

```flow
CSV row | Parse strict decimal and delimiters.
Sequence/time/level | Validate continuity and alternation.
FSM | Settle before each new event.
Pending output | Stage actions, not public yet.
Valid end | Settle tail; complete observation.
Publish | Emit only fully validated output.
```

## 11 · Why a missing end marker must not settle automatically

A last rising edge at 200 ms followed by file EOF does not tell us whether the line stayed active for one millisecond or one second. end at 230 ms is an observation of a quiet period sufficient to settle W=20 ms; end at 210 is not. A killed capture has no valid end and is rejected. In live capture, a timer observation plays a related role only when earlier queued events have been accounted for. End is not an artificial falling edge.

## 12 · False positives, false negatives and the oracle

A fixture can explicitly define a user action and the expected deadline independently of the FSM. A false positive is an emitted action not supported by ground truth; a false negative is a valid action missing according to requirements. Compare exact counts, order and deadlines, not merely a total that could hide offsetting errors. Physical ground truth needs independent stimulus or measurement, not the same filtered output used as both prediction and truth.

## 13 · Calculate the boundary cases by hand

For W=20 ms, events 0:1 and 19:0 with end50 yield no action. Events 0:1 and 20:0 with end40 yield press20 and release40. A single 0:1 with end19 has no output; with end20 emits press20. Events 0:1,3:0,7:1 and end30 emit press27. Two taps at 0,20,40,60 with end80 yield alternating press20/release40/press60/release80. Settle before applying a new edge; state equals the last emitted level.

| Edges (ms, logical) | End (ms) | Expected actions (ms) |
|---|---:|---|
| 0:1, 19:0 | 50 | None |
| 0:1, 20:0 | 40 | press20, release40 |
| 0:1 | 19 | None |
| 0:1 | 20 | press20 |
| 0:1, 3:0, 7:1 | 30 | press27 |
| 0:1, 20:0, 40:1, 60:0 | 80 | press20, release40, press60, release80 |

## 14 · From an offline algorithm to a real-time loop

A live implementation should wait on GPIO request fd and a monotonic timer or bounded poll timeout, arm the pending candidate deadline and process queued events in order. Before committing on timer readiness, account for pending edges timestamped at or before that deadline. Capture loss invalidates the epoch. Log both logical deadline and actual action time; scheduling delay is not eliminated by timer precision. Design explicit shutdown and initialization/resynchronization rather than spinning or sleeping through incoming events.

```c
/* Pseudocode, không phải client live hoàn chỉnh. */
while (running) {
    /* wait on GPIO request and next candidate deadline */
    /* drain queued events in sequence; validate every event */
    /* settle previous candidate with event timestamp */
    /* update candidate and set absolute deadline */
    /* on timer, account for queued events before committing */
}
```

## 15 · Complete offline FSM implementation

The parser validates unsigned decimal syntax and delimiters, rejects sign/overflow and checks the explicit getline byte length for embedded NUL. feed validates row sequence, level and time before mutating state, settles the old candidate, then records the new one. The zero-initialized state supplies the inactive baseline. Valid end settles the tail and closes the grammar. Pending actions go to a temporary file and reach stdout only after complete validation; failed input does not publish an apparently valid prefix.

```c
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define WINDOW UINT64_C(20000000)
struct state {
    uint64_t last_seq, last_time, since;
    unsigned stable, candidate;
    unsigned presses, releases;
    bool ended;
};
static bool number(char **p, uint64_t *out, char delimiter)
{
    if (**p < '0' || **p > '9') return false;
    errno=0;
    char *end;
    uintmax_t v=strtoumax(*p,&end,10);
    if (errno || v>UINT64_MAX || *end!=delimiter) return false;
    *out=(uint64_t)v;
    *p=delimiter ? end+1 : end;
    return true;
}
static void settle(struct state *s, uint64_t now, FILE *out)
{
    if (s->candidate!=s->stable && now-s->since>=WINDOW) {
        s->stable=s->candidate;
        fprintf(out,"%s,%" PRIu64 "\n",s->stable?"press":"release",s->since+WINDOW);
        if (s->stable) ++s->presses; else ++s->releases;
    }
}
static bool feed(struct state *s,char *line,FILE *out)
{
    uint64_t seq,t,level;
    if (s->ended) return false;
    if (!strncmp(line,"end,",4)) {
        line+=4;
        if (!number(&line,&t,0) || t<s->last_time) return false;
        settle(s,t,out);
        s->ended=true;
        return true;
    }
    if (!number(&line,&seq,',') || !number(&line,&t,',') ||
        !number(&line,&level,0) || level>1 ||
        s->last_seq==UINT64_MAX || seq!=s->last_seq+1 ||
        t<s->last_time || level==s->candidate) return false;
    settle(s,t,out);
    s->last_seq=seq; s->last_time=t; s->since=t;
    s->candidate=(unsigned)level;
    return true;
}
int main(void)
{
    struct state s={0};
    char *line=NULL;
    size_t cap=0;
    ssize_t n;
    FILE *pending=tmpfile();
    if (!pending) { perror("tmpfile"); return 2; }
    unsigned long row=0;
    while ((n=getline(&line,&cap,stdin))>=0) {
        ++row;
        if (n && line[n-1]=='\n') line[--n]=0;
        if (memchr(line,0,(size_t)n) || !feed(&s,line,pending)) {
            fprintf(stderr,"invalid trace at row %lu\n",row);
            free(line); fclose(pending); return 1;
        }
    }
    free(line);
    if (ferror(stdin) || !s.ended || ferror(pending) || fflush(pending) ||
        fseek(pending,0,SEEK_SET)) {
        fputs("incomplete trace or I/O error\n",stderr);
        fclose(pending); return 1;
    }
    int c;
    while ((c=fgetc(pending))!=EOF)
        if (putchar(c)==EOF) { fclose(pending); return 2; }
    if (ferror(pending) || fclose(pending) || fflush(stdout)) return 2;
    fprintf(stderr,"press=%u release=%u\n",s.presses,s.releases);
}
```

## 16 · Test fixtures: 100 bounce clusters and failure cases

For cluster i, start=100+i*150 ms; active bounce offsets 0,3,7 and release offsets 60,64,68. Independently calculated expected deadlines are start+27 and start+88. Six hundred raw events produce 200 actions. Test short pulse, exact boundaries and invalid traces with gap, rollback, missing end, extra data, wrong first level and embedded NUL. Expect nonzero status and empty stdout for invalid input, even if earlier candidate output had been staged.

```python
import subprocess
MS = 1_000_000
def trace(events, end):
    return ''.join(f'{i},{t*MS},{v}\n' for i,(t,v) in enumerate(events,1)) + f'end,{end*MS}\n'
def run(data):
    return subprocess.run(['./debounce'], input=data, text=True, capture_output=True, timeout=5)
edges=[]; expected=[]
for i in range(100):
    t=100+i*150
    edges.extend([(t,1),(t+3,0),(t+7,1),(t+60,0),(t+64,1),(t+68,0)])
    expected += [f'press,{(t+27)*MS}', f'release,{(t+88)*MS}']
r=run(trace(edges,15100))
assert r.returncode==0 and r.stdout.splitlines()==expected and r.stderr.strip()=='press=100 release=100'
r=run(trace([(0,1),(19,0)],50))
assert r.returncode==0 and not r.stdout
r=run(trace([(0,1),(20,0),(40,1),(60,0)],80))
assert r.returncode==0 and r.stdout.splitlines()==[f'{s},{t*MS}' for s,t in [('press',20),('release',40),('press',60),('release',80)]]
for bad in ['1,0,1\n3,30000000,0\nend,60000000\n','1,10,1\n2,9,0\nend,20\n',
            '1,0,1\n', 'end,0\n1,1,1\n', '1,0,0\nend,0\n','1,0,1\x00x\nend,0\n']:
    r=run(bad)
    assert r.returncode==1 and not r.stdout
print('PASS: 100 bounce clusters, exact boundary, short pulse, six invalid traces')
```

```makefile
CC ?= cc
CFLAGS := -std=c11 -Wall -Wextra -Werror -O2
.PHONY: check clean
debounce: debounce.c
	$(CC) $(CFLAGS) $< -o $@
check: debounce
	python3 test_debounce.py
clean:
	rm -f debounce
```

## 17 · Lab 1: run the 100-cluster model

Before running, derive the first cluster and deadlines on paper; compare exact output with the fixture oracle. In a separate copy, change W to 10 ms and expect old-contract tests to fail. Do not update expected results without changing the requirement explicitly. Add end19/end20 boundary tests and a late gap after a valid prefix. Capture output and status; these are host synthetic tests, not board measurements.

```bash
cd labs/t20
make check
```

## 18 · Lab 2: run your own trace and debug timestamps

The example timeline should produce press,127000000 and release,188000000, with one of each in the summary. The invalid trace should fail without stdout. Confirm 1 ms=1,000,000 ns, then test decreasing time, negative numeric text, repeated level and partial input. Calculate state after each row instead of guessing from a final count. Record expected and actual in the journal and distinguish synthetic time from measured time.

```bash
printf '1,100000000,1\n2,103000000,0\n3,107000000,1\n4,160000000,0\n5,164000000,1\n6,168000000,0\nend,200000000\n' >one.csv
./debounce <one.csv
printf '1,100000000,1\n3,160000000,0\nend,200000000\n' >gap.csv
./debounce <gap.csv
```

## 19 · Lab 3: gpio-sim T18-to-debounce pipeline

In the designated VM, capture 20 slow logical edges using T18, with continuous sequence and a valid quiet-tail end marker. Check completion and integrity before feeding the trace to T20. Expected ten presses and ten releases only if alternating edges stay stable for at least W. A shorter measured interval or gap must be handled according to contract, not forced into expected count. Release request and cleanup simulator; without a VM use synthetic fixtures and label evidence accordingly.

```bash
cd labs/t20
make check
./debounce <../t18/trace.csv >filtered.csv
wc -l filtered.csv
head filtered.csv
```

## 20 · Debugging several increments for one button press

If one physical press is suspected to create two rising edges, inspect the validated raw trace and draw the candidate timeline. A gap prevents trustworthy inference; address capture first. If continuous short reversals are present, apply the chosen stability rule and compare against independent ground truth. If raw level is already stable but action increments twice, investigate duplicate dispatch or application state instead. If valid quick taps are lost, test window boundaries and requirements.

## 21 · Debugging a long hold that emits only on release

A broken live loop that calls settle only when the next event arrives delays a press until release, even if it reports the earlier logical deadline. Draw rising t, pending deadline t+W, no more edges, timer wake and validated commit. Offline processing can compute deadlines retrospectively using later events/end, but live processing must arrange a timer or equivalent observation. Test held input and actual action delay; handle suspension and queue loss explicitly.

## 22 · Independent challenge: policies for two different buttons

Suppose a UI must detect valid taps of at least 15 ms and bounce lasts up to 8 ms, while a separate configuration action requires 50 ms stability. Propose windows and explicitly analyze trade-offs. Make ten fixtures including boundary, quick consecutive taps, long hold, gap and incomplete capture. Parameterize W with units and validated bounds. Define what happens when it changes during a pending candidate; retain old W, restart timing or reject the change, but make the contract unambiguous.

## 23 · Comparing P3 with a production driver

For a normal key input, Linux gpio-keys may supply debounce, wakeup and input-event reporting through the input subsystem. Do not raw-request a line owned by gpio-keys. Hard real-time counters or waveform requirements may belong in dedicated timer/capture hardware, kernel support or another controller. Software filtering cannot repair inappropriate electrical behavior. P3 demonstrates algorithm design and reproducible verification, not an obligation to replace standard subsystems.

## 24 · Engineering mindset

Before executing a fixture, calculate each deadline and count. Review AI-generated debounce algorithms for unsigned underflow, ignored sequence gaps, wall clock, double inversion, missing timers on holds and fixed lockout assumptions. Ask for a counterexample and a specific test, including exact >=W and lost input. W=20 ms is not universal; require measurements and latency criteria. Explain when a simpler standard subsystem is preferable to custom logic.

## 25 · Interview, checklist and self-assessment

Explain bounce versus noise and capture loss, raw versus logical edge, candidate/stable state, monotonic clocks, exact boundary, end marker, live timer and false-positive/negative metrics. Preserve model fixtures, expected/actual comparisons and environment. Complete quizzes and flashcards. Mark hardware measurements pending unless actually collected; a simulated or host test cannot qualify a physical button.

## 26 · Summary and next steps

P3 connects GPIO identity, event capture, validated input, sysfs configuration design and a deterministic finite-state machine. The filter preserves the invariant that stable is the last emitted state, with an optional pending candidate that must meet continuous dwell before commit. Verify this by induction across event/end transitions. Review Linux GPIO UAPI, libgpiod and gpio-keys documentation. T21 explores pinctrl and board mapping, keeping hardware assumptions and evidence explicit.
