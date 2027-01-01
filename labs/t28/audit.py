#!/usr/bin/env python3
"""Audit synthetic snapshots. Not a parser for kernel debugfs text."""
import argparse
import json
from pathlib import Path

EXPECTED = {
    "init": ("gpio", "up"),
    "default": ("uart", "none"),
    "sleep": ("gpio", "up"),
}
PADS = {"TX", "RX"}


def check(snapshot):
    errors = []
    state = snapshot.get("requested_state")
    if state not in EXPECTED:
        return ["unknown state"]
    if snapshot.get("release") != "t28-fixture-a":
        errors.append("wrong release identity")
    if snapshot.get("live_state") != state:
        errors.append("live state differs")
    rows = snapshot.get("pads", [])
    if len(rows) != len(PADS) or {r.get("pad") for r in rows} != PADS:
        errors.append("missing or duplicated pad")
    mux, bias = EXPECTED[state]
    for row in rows:
        expected_bias = "up" if state == "default" and row.get("pad") == "RX" else bias
        if row.get("owners") != ["bus"]:
            errors.append(f"{row.get('pad')}: owner conflict")
        if (row.get("mux"), row.get("bias")) != (mux, expected_bias):
            errors.append(f"{row.get('pad')}: mux/bias mismatch")
    return errors


def fixture(state):
    return {"release": "t28-fixture-a",
            "requested_state": state, "live_state": state,
            "pads": [{"pad": p, "owners": ["bus"],
                      "mux": EXPECTED[state][0],
                      "bias": "up" if state == "default" and p == "RX"
                      else EXPECTED[state][1]}
                     for p in sorted(PADS)]}


def test():
    for state in EXPECTED:
        assert check(fixture(state)) == []
    bad = fixture("default")
    bad["pads"][0]["owners"].append("hog")
    bad["pads"][1]["mux"] = "gpio"
    assert len(check(bad)) == 2
    print("negative:", "; ".join(check(bad)))
    bad["pads"][0]["owners"] = ["bus"]
    bad["pads"][1]["mux"] = "uart"
    assert check(bad) == []
    bad["live_state"] = "sleep"
    assert check(bad) == ["live state differs"]
    bad["release"] = "t28-fixture-b"
    assert len(check(bad)) == 2
    print("PASS: synthetic snapshot identities, owner/mux mismatch and repair")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--test", action="store_true")
    parser.add_argument("--sample", choices=EXPECTED)
    parser.add_argument("--audit", type=Path)
    args = parser.parse_args()
    if args.test:
        test()
    elif args.sample:
        print(json.dumps(fixture(args.sample), indent=2))
    elif args.audit:
        errors = check(json.loads(args.audit.read_text()))
        print("; ".join(errors) if errors else "PASS: synthetic contract")
        raise SystemExit(bool(errors))
    else:
        parser.error("choose --test, --sample or --audit")
