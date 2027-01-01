"""Independent interval-based oracle for debounce, with deterministic noise."""
import random
import subprocess
import sys

def check(exe):
    rng = random.Random(2027)
    ns = 1_000_000
    state, now, level = 0, 0, 0
    edges, oracle = [], []
    for _ in range(1200):
        now += rng.choice([0, 1, 3, 19, 20, 21, 50])
        level ^= 1
        edges.append((now, level))
    end = now + 20
    # Compare complete stable intervals, not the C incremental FSM.
    for (start, value), (stop, _) in zip(edges, edges[1:] + [(end, 0)]):
        if stop - start >= 20 and value != state:
            state = value
            oracle.append(f'{"press" if state else "release"},{(start+20)*ns}')
    trace = "".join(f"{i},{t*ns},{v}\n" for i,(t,v) in enumerate(edges, 1))
    trace += f"end,{end*ns}\n"
    r = subprocess.run([exe], input=trace, text=True, capture_output=True, timeout=10)
    assert r.returncode == 0 and r.stdout.splitlines() == oracle
    assert len(oracle) > 0
    # Delete a line but keep original seqno: no output committed.
    missing = trace.splitlines(keepends=True)
    del missing[20]
    r = subprocess.run([exe], input="".join(missing), text=True,
                       capture_output=True, timeout=10)
    assert r.returncode == 1 and not r.stdout
    print(f"PASS: 1200 synthetic edges, {len(oracle)} interval decisions, loss rejected")

if __name__ == "__main__":
    check(sys.argv[1])
