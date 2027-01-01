"""Read-only scanner of one T43 segment; fixture, not power-loss qualification."""
import json
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

WIRE = 24

def checksum(data):
    h = 2166136261
    for b in data:
        h = ((h ^ b) * 16777619) & 0xffffffff
    return h

def record(seq, ms, milli=22000):
    b = struct.pack("<2sBBIQi", b"EL", 1, 1, seq, ms, milli)
    return b + struct.pack("<I", checksum(b))

def scan(path):
    last = None
    count = 0
    with path.open("rb") as source:
        while True:
            b = source.read(WIRE)
            if not b:
                status = "clean"
                break
            if len(b) != WIRE:
                status = "torn"
                break
            magic, ver, kind, seq, ms, val, crc = struct.unpack("<2sBBIQiI", b)
            if (magic, ver, kind) != (b"EL", 1, 1) or crc != checksum(b[:20]) or not -40000 <= val <= 125000:
                status = "corrupt"
                break
            if last and (seq <= last[0] or ms < last[1]):
                status = "order"
                break
            last = (seq, ms)
            count += 1
    return {"count": count, "last": list(last) if last else None, "status": status}

def main():
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "segment"
        original = record(1, 10) + record(2, 20) + record(3, 30)[:13]
        p.write_bytes(original)
        for _ in range(10):
            actual = json.loads(subprocess.check_output(
                [sys.executable, __file__, "--scan", str(p)], text=True))
            assert actual == {"count": 2, "last": [2, 20], "status": "torn"}
            assert p.read_bytes() == original
        broken = bytearray(record(2, 20))
        broken[16] ^= 1
        p.write_bytes(record(1, 10) + broken)
        assert scan(p)["status"] == "corrupt" and scan(p)["count"] == 1
        p.write_bytes(record(2, 20) + record(1, 10))
        assert scan(p)["status"] == "order"
        p.write_bytes(record(1, 10))
        assert scan(p)["status"] == "clean"
    print("PASS: ten fresh scanner processes; torn tail, corruption and ordering")

if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--scan":
        print(json.dumps(scan(Path(sys.argv[2]))))
    else:
        main()
