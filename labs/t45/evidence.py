"""Validate run identity and evidence *shape*, never certify a board."""
from copy import deepcopy

def issues(runs, tier):
    failures = []
    if tier not in ("SIM", "HW") or len(runs) != 3:
        return ["required tier and three runs"]
    ids = set()
    for r in runs:
        if r["boot"] in ids:
            failures.append("duplicate boot")
        ids.add(r["boot"])
        if r["tier"] != tier or r["board"] != "fixture-revA" or r["image"] != "fixture-v1":
            failures.append("identity mismatch")
        if not all(r.get(k) for k in ("power", "console", "live_dt", "binding", "sample")):
            failures.append("missing layer")
        if tier == "HW" and not r.get("actual_capture"):
            failures.append("no physical capture")
    return failures

def main():
    runs = [dict(boot=f"synthetic-{i}", tier="SIM", board="fixture-revA",
                 image="fixture-v1", power="model only", console="fixture",
                 live_dt="fixture", binding="fixture", sample="synthetic") for i in range(3)]
    assert not issues(runs, "SIM")
    assert issues(runs, "HW")
    wrong = deepcopy(runs)
    wrong[1]["image"] = "other"
    assert "identity mismatch" in issues(wrong, "SIM")
    wrong = deepcopy(runs)
    wrong[2]["boot"] = wrong[0]["boot"]
    assert "duplicate boot" in issues(wrong, "SIM")
    del wrong[0]["sample"]
    assert "missing layer" in issues(wrong, "SIM")
    print("PASS: three synthetic runs; missing layer, identity and duplicate rejected; HW not qualified")

if __name__ == "__main__":
    main()
