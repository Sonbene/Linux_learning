"""Read-only check of one teaching Kbuild artifact set; not boot proof."""
import argparse
from pathlib import Path
import tempfile

SYMBOL = "CONFIG_ELM_PLATFORM_LAB"
MODULE = "drivers/misc/elm_platform.ko"

def audit(root, expected):
    lines = (root / ".config").read_text().splitlines()
    values = [line.split("=", 1)[1] for line in lines if line.startswith(SYMBOL + "=")]
    if "# " + SYMBOL + " is not set" in lines:
        values.append("n")
    if values != [expected]:
        raise ValueError("config mismatch")
    builtin = MODULE in (root / "modules.builtin").read_text().splitlines()
    order = (root / "modules.order").read_text().splitlines()
    # Linux builds may list .o or .ko depending on kbuild version.
    modular = any(x in order for x in (MODULE, MODULE[:-3] + ".o"))
    exists = (root / MODULE).is_file()
    if expected == "y" and not (builtin and not modular and not exists):
        raise ValueError("built-in artifact mismatch; use clean output")
    if expected == "m" and not (modular and exists and not builtin):
        raise ValueError("module artifact mismatch")
    if expected == "n" and (modular or builtin or exists):
        raise ValueError("unexpected or stale artifact")
    return expected

def test():
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        (root / MODULE).parent.mkdir(parents=True)
        for val in ("y", "m", "n"):
            (root / ".config").write_text(
                SYMBOL + "=" + val + "\n" if val != "n" else "# " + SYMBOL + " is not set\n")
            (root / "modules.order").write_text(MODULE + "\n" if val == "m" else "")
            (root / "modules.builtin").write_text(MODULE + "\n" if val == "y" else "")
            (root / MODULE).unlink(missing_ok=True)
            if val == "m":
                (root / MODULE).write_bytes(b"synthetic module, not ELF")
            assert audit(root, val) == val
            try:
                audit(root, "m" if val != "m" else "y")
            except ValueError:
                pass
            else:
                raise AssertionError("bad config accepted")
        (root / MODULE).write_bytes(b"stale")
        try:
            audit(root, "n")
        except ValueError:
            pass
        else:
            raise AssertionError("stale artifact accepted")
    print("PASS: synthetic y/m/n artifact evidence and stale detection")

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--test", action="store_true")
    p.add_argument("root", nargs="?", type=Path)
    p.add_argument("expected", nargs="?", choices=["y", "m", "n"])
    args = p.parse_args()
    if args.test:
        test()
    elif args.root is not None and args.expected is not None:
        try:
            print("PASS: evidence consistent with", audit(args.root, args.expected))
        except (OSError, ValueError) as exc:
            p.exit(1, "FAIL: " + str(exc) + "\n")
    else:
        p.error("use --test or ROOT y|m|n")
