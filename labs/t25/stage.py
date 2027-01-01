"""Read-only release gate + synthetic fixtures. Never writes block devices."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile

def token(s):
    if not isinstance(s, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+-]{0,79}", s):
        raise ValueError("invalid board/release token")
    return s

def required(release):
    return {"kernel.img", "board.dtb", "kernel.config",
            f"lib/modules/{token(release)}/elm_platform.ko", "lib/firmware/elm.bin"}

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()

def files(root):
    if not root.is_dir() or root.is_symlink():
        raise ValueError("expected ordinary staging directory")
    result = set()
    for path in root.rglob("*"):
        if path.is_symlink() or not (path.is_file() or path.is_dir()):
            raise ValueError("unsupported entry: " + str(path))
        if path.is_file():
            result.add(path.relative_to(root).as_posix())
    return result

def verify(root, board, release):
    board, release = token(board), token(release)
    actual = files(root)
    need = required(release)
    if actual != need | {"manifest.json"}:
        raise ValueError("missing or unexpected artifact")
    m = json.loads((root / "manifest.json").read_text())
    if (not isinstance(m, dict) or m.get("schema") != 1 or
        m.get("board") != board or m.get("release") != release or
        not isinstance(m.get("sha256"), dict) or set(m["sha256"]) != need):
        raise ValueError("manifest contract mismatch")
    for name in sorted(need):
        if digest(root / name) != m["sha256"][name]:
            raise ValueError("hash mismatch: " + name)
    return len(need)

def fixture(root, board, release):
    # Must be a new, ordinary directory. Only synthetic bytes.
    root.mkdir(parents=False, exist_ok=False)
    for name in required(release):
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(f"SYNTHETIC {board} {release} {name}\n".encode())
    manifest = {"schema": 1, "board": board, "release": release,
                "sha256": {n: digest(root / n) for n in sorted(required(release))}}
    (root / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")

def test():
    with tempfile.TemporaryDirectory() as td:
        base = Path(td)
        a, b = base / "A", base / "B"
        fixture(a, "demo-r1", "6.12-elm-a")
        fixture(b, "demo-r1", "6.12-elm-b")
        assert verify(a, "demo-r1", "6.12-elm-a") == 5
        assert verify(b, "demo-r1", "6.12-elm-b") == 5
        def reject(path, board, release):
            try:
                verify(path, board, release)
            except (OSError, ValueError):
                return
            raise AssertionError("invalid set accepted")
        bad = base / "bad"
        shutil.copytree(b, bad)
        shutil.copyfile(a / "board.dtb", bad / "board.dtb")
        reject(bad, "demo-r1", "6.12-elm-b")
        (bad / "kernel.img").unlink()
        reject(bad, "demo-r1", "6.12-elm-b")
        reject(a, "demo-r2", "6.12-elm-a")
        reject(b, "demo-r1", "6.12-elm-a")
        restored = base / "restored"
        shutil.copytree(a, restored)
        assert verify(restored, "demo-r1", "6.12-elm-a") == 5
        (restored / "extra").touch()
        reject(restored, "demo-r1", "6.12-elm-a")
    print("PASS: A/B manifests, swapped DTB, missing, wrong board/release, extra, restore")

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--test", action="store_true")
    p.add_argument("root", nargs="?", type=Path)
    p.add_argument("board", nargs="?")
    p.add_argument("release", nargs="?")
    a = p.parse_args()
    if a.test:
        test()
    elif a.root and a.board and a.release:
        try:
            print("PASS:", verify(a.root, a.board, a.release), "artifact hashes")
        except (OSError, ValueError) as exc:
            p.exit(1, "FAIL: " + str(exc) + "\n")
    else:
        p.error("use --test or ROOT BOARD RELEASE")
