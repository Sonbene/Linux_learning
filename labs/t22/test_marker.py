import pathlib
import subprocess
import tempfile

with tempfile.TemporaryDirectory() as tmp:
    node = pathlib.Path(tmp) / "elm-marker"
    node.mkdir()
    (node / "compatible").write_bytes(b"edu,elm-marker\0")
    prop = node / "edu,build-id"
    def check(data, expected, ok):
        if data is None:
            prop.unlink(missing_ok=True)
        else:
            prop.write_bytes(data)
        p = subprocess.run(["./marker", tmp, str(expected)], capture_output=True)
        assert (p.returncode == 0) == ok, p
    check((42).to_bytes(4, "big"), 42, True)
    check((43).to_bytes(4, "big"), 42, False)
    check(None, 42, False)
    check(b"\0\0\x2a", 42, False)
    check(b"\0\0\0\x2a\0", 42, False)
    check((42).to_bytes(4, "little"), 42, False)
    check((1000).to_bytes(4, "big"), 42, False)
    (node / "compatible").write_bytes(b"edu,elm-marker")
    check((42).to_bytes(4, "big"), 42, False)
print("PASS: marker directory fixture, stale/missing/length/endian/range/type")
