#!/usr/bin/env python3
"""Deterministic synthetic rising/falling-edge CSV, not a hardware capture."""
import argparse
import csv
import io
from pathlib import Path


def sample(cycles=100, period=1000000, high=500000):
    rows = [(0, 1)]
    for i in range(cycles):
        # Deterministic alternating timing offset in ns; full periods remain fixed.
        rows.append((i * period + high + (100 if i % 2 else -100), 0))
        rows.append(((i + 1) * period, 1))
    return rows


def measure(rows):
    if len(rows) < 201 or len(rows) % 2 != 1:
        raise ValueError("need >=100 complete cycles ending in a rising edge")
    if any(level != (1 if i % 2 == 0 else 0) for i, (_, level) in enumerate(rows)):
        raise ValueError("edge sequence")
    if any(a[0] >= b[0] for a, b in zip(rows, rows[1:])):
        raise ValueError("nonmonotonic timestamp")
    periods, highs = [], []
    for i in range(0, len(rows)-2, 2):
        rise, fall, next_rise = (r[0] for r in rows[i:i+3])
        periods.append(next_rise-rise)
        highs.append(fall-rise)
    return periods, highs


def audit(rows, period=1000000, high=500000, tol=200):
    periods, highs = measure(rows)
    ok = all(abs(p-period) <= tol and abs(h-high) <= tol
             for p,h in zip(periods, highs))
    print(f"cycles={len(periods)} period_ns={min(periods)}..{max(periods)} "
          f"high_ns={min(highs)}..{max(highs)} result={'PASS' if ok else 'FAIL'}")
    return ok


def test():
    assert audit(sample())
    assert not audit(sample(high=510000))
    try:
        measure(sample()[:-1])
    except ValueError as e:
        print("negative:", e)
    else:
        raise AssertionError("missing edge accepted")
    print("PASS: synthetic capture oracle")


def parse(text):
    rows = csv.DictReader(io.StringIO(text))
    return [(int(r["time_ns"]), int(r["level"])) for r in rows]


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--test", action="store_true")
    p.add_argument("--generate", type=Path)
    p.add_argument("--audit", type=Path)
    args = p.parse_args()
    if args.test:
        test()
    elif args.generate:
        with args.generate.open("x") as f:
            w = csv.writer(f)
            w.writerow(["time_ns", "level"])
            w.writerows(sample())
    elif args.audit:
        raise SystemExit(not audit(parse(args.audit.read_text())))
    else:
        p.error("choose --test, --generate or --audit")
