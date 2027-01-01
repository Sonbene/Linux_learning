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
