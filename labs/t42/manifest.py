"""Offline deterministic artifact manifest; no downloads or image writes."""
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory

def manifest(root, names):
    result = {}
    for name in sorted(names):
        p = root / name
        if not p.is_file():
            raise FileNotFoundError(name)
        result[name] = hashlib.sha256(p.read_bytes()).hexdigest()
    return json.dumps(result, sort_keys=True, separators=(",", ":"))

def test():
    names = ["Image", "rootfs.ext4", "service.conf"]
    with TemporaryDirectory() as aa, TemporaryDirectory() as bb:
        a, b = Path(aa), Path(bb)
        for p in (a,b):
            for name in names:
                (p/name).write_text("fixture:" + name)
        expected=manifest(a,names)
        assert expected==manifest(b,list(reversed(names)))
        (b/"service.conf").unlink()
        try:
            manifest(b,names)
        except FileNotFoundError:
            pass
        else:
            raise AssertionError("missing artifact accepted")
        (b/"service.conf").write_text("changed")
        assert expected!=manifest(b,names)
        print("PASS: repeatable manifest, missing file and changed content detected")

if __name__ == "__main__":
    test()
