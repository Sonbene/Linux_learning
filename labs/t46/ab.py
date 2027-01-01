"""Measure real local host calls to /dev/null, not real sensor or disk."""
import json
import subprocess

rows = []
for pair in range(3):
    for mode in ("AB" if pair % 2 == 0 else "BA"):
        row = json.loads(subprocess.check_output(["./model", mode], text=True))
        assert row["records"] == 4096 and row["bytes"] == 98304
        assert row["dropped"] == 0 and row["p99_ns"] <= row["max_ns"]
        assert row["queue_peak"] == (1 if mode == "A" else 16)
        assert row["write_calls"] >= 4096 // row["queue_peak"]
        rows.append(row)
        print(json.dumps(dict(pair=pair+1, **row)))
assert len({r["hash"] for r in rows}) == 1
print("PASS: three A/B pairs, equal content/count, loss=0; no timing performance claim")
