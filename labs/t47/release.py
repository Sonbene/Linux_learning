"""Educational release gate; no actual soak, deployment, or signature verification."""
import hashlib
import tempfile
from pathlib import Path

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def gate(results, required):
    return all(results.get(k) == "PASS" for k in required)

def trend(rows):
    # Example fixed criteria for one synthetic workload, not universal limits.
    return all(row["unexplained_loss"] == 0 and row["rss_kib"] <= 8192 for row in rows)

def main():
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "fixture.img"
        p.write_bytes(b"candidate version 1")
        expected = digest(p)
        assert digest(p) == expected
        p.write_bytes(b"candidate version 2")
        assert digest(p) != expected
    rows = [dict(hour=i, rss_kib=2048+i*32, unexplained_loss=0) for i in range(9)]
    assert trend(rows)
    rows[-1]["unexplained_loss"] = 1
    assert not trend(rows)
    required = ("host", "guest", "hardware", "soak_8h", "signature", "rollback")
    results = dict(host="PASS", guest="NOT_RUN", hardware="NOT_RUN",
                   soak_8h="NOT_RUN", signature="NOT_RUN", rollback="NOT_RUN")
    assert not gate(results, required)
    pretend = dict.fromkeys(required, "PASS")
    assert gate(pretend, required)
    pretend["soak_8h"] = "FAIL"
    assert not gate(pretend, required)
    print("PASS: tamper, unexplained loss, missing and failed gate detected; release NOT qualified")

if __name__ == "__main__":
    main()
