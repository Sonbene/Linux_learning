#!/usr/bin/env python3
"""Independent fixture encoder and byte-for-byte oracle, not a timing benchmark."""
import os
import random
import subprocess
import sys
import tempfile

exe = sys.argv[1:2] or ["./collector"]
count = int(sys.argv[2]) if len(sys.argv) > 2 else 100
# Optional QEMU runner as args following count (e.g. qemu-arm -L /sysroot).
cmd = sys.argv[3:] + exe + ["5000"]
random.seed(2026)

def frame(seq, payload):
    header = bytes([len(payload), seq & 255, (seq >> 8) & 255])
    return b"\xa5" + header + payload + bytes([(-sum(header + payload)) & 255])

payloads = [bytes(random.randrange(256) for _ in range(i % 33)) for i in range(count)]
wire = b"".join(frame(i % 65536, p) for i, p in enumerate(payloads))
oracle = b"".join(f"{i % 65536} {len(p)} {p.hex()}\n".encode()
                  for i, p in enumerate(payloads))

for chunk in (1, 7, 64):
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=out, stderr=err) as p:
            for i in range(0, len(wire), chunk):
                p.stdin.write(wire[i:i + chunk])
                p.stdin.flush()
            p.stdin.close()
            assert p.wait(timeout=60) == 0
            out.seek(0)
            err.seek(0)
            assert out.read() == oracle
            assert err.read() == f"accepted={count} status=0\n".encode()
    print(f"PASS: {count} frames, producer chunk={chunk}")

def case(data, status, accepted):
    result = subprocess.run(cmd, input=data, capture_output=True, timeout=10)
    assert result.returncode == status, (data, result.returncode, result.stderr)
    assert f"accepted={accepted} status={status}\n".encode() in result.stderr

assert count > 0
first = frame(0, b"A")
case(b"", 0, 0)
case(first, 0, 1)
for n in range(1, len(first)):
    case(first[:n], 3, 0)
case(b"\xa5\x21", 3, 0)
case(first[:-1] + bytes([first[-1] ^ 1]), 3, 0)
case(first + frame(2, b"B"), 3, 1)
case(b"\xff\x00" + first, 0, 1)
for _ in range(50):
    # Noise explicitly excludes magic; independently choose one valid suffix.
    noise = bytes(random.choice([0, 1, 127, 255]) for _ in range(random.randrange(40)))
    case(noise + first, 0, 1)
with subprocess.Popen(sys.argv[3:] + exe + ["100"], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, stderr=subprocess.PIPE) as p:
    assert p.wait(timeout=10) == 4
    assert b"status=4" in p.stderr.read()
print("PASS: EOF, truncation, malformed, sequence, seeded noise and idle timeout")
