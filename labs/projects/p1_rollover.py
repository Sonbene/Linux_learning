"""Independent stream oracle: valid sequence wraps 65535 -> 0."""
import subprocess
import sys

def packet(seq, payload):
    head = bytes([len(payload)]) + seq.to_bytes(2, "little")
    return b"\xa5" + head + payload + bytes([(-sum(head + payload)) % 256])

def main(exe):
    count = 65538
    payloads = [bytes((i % 256, 0, 0xa5)) if i % 2 else b"" for i in range(count)]
    wire = b"".join(packet(i % 65536, p) for i, p in enumerate(payloads))
    oracle = b"".join(f"{i % 65536} {len(p)} {p.hex()}\n".encode()
                      for i, p in enumerate(payloads))
    r = subprocess.run([exe, "5000"], input=wire, capture_output=True, timeout=45)
    assert r.returncode == 0 and r.stdout == oracle
    assert r.stderr == b"accepted=65538 status=0\n"
    # Same checksum-valid frame twice is still an ordering error.
    bad = packet(0, b"A") + packet(0, b"B")
    r = subprocess.run([exe, "5000"], input=bad, capture_output=True, timeout=5)
    assert r.returncode == 3 and r.stdout == b"0 1 41\n"
    print("PASS: 65538 records, sequence rollover, embedded NUL/magic and duplicate rejection")

if __name__ == "__main__":
    main(sys.argv[1])
