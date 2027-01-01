"""Independent audit of T43 report counters and T44 scanner interface."""
import json
import re
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

def main(gateway, scanner):
    result = subprocess.run([gateway, "replay"], text=True, capture_output=True, timeout=30)
    assert result.returncode == 0, result.stderr
    line = next(l for l in result.stdout.splitlines() if l.startswith("REPLAY"))
    print(line)
    counters = {k: int(v) for k, v in re.findall(r"([a-z_]+)=(\d+)", line)}
    assert counters["produced"] == counters["persisted"] + counters["queued"] + counters["dropped"]
    assert counters["produced"] == 10000 and counters["persisted"] == 10000
    # Generate a segment independently of T44's Python helper.
    def row(seq, ts):
        data = struct.pack("<2sBBIQi", b"EL", 1, 1, seq, ts, 22000)
        h = 2166136261
        for b in data:
            h = ((h ^ b) * 16777619) % (2**32)
        return data + struct.pack("<I", h)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "segment"
        data = b"".join(row(i, i*100) for i in range(64)) + row(64, 6400)[:7]
        path.write_bytes(data)
        for _ in range(3):
            outcome = subprocess.check_output([sys.executable, scanner, "--scan", str(path)], text=True)
            assert json.loads(outcome) == {"count":64, "last":[63,6300], "status":"torn"}
            assert path.read_bytes() == data
    print("PASS: replay accounting, independent torn segment, three read-only scanner restarts")

if __name__ == "__main__":
    main(*sys.argv[1:])
