"""Fake sysfs adapter + policy + request log. Never accesses real sysfs."""
import json
import re
import tempfile
from pathlib import Path

class Policy:
    def __init__(self):
        self.hot = False
        self.latched = False
        self.last = None
        self.now = 0

    def tick(self, now, path=None, reset=False):
        if now < self.now:
            self.latched = True
            return "FAULT", 0
        self.now = now
        if path is not None:
            try:
                value = path.read_bytes()
                if len(value) > 16 or not re.fullmatch(rb"-?[0-9]+\n", value):
                    raise ValueError("format")
                milli = int(value)
                if not -40000 <= milli <= 125000:
                    raise ValueError("range")
            except (OSError, ValueError):
                self.latched = True
            else:
                self.last = self.now
                if milli >= 60000:
                    self.hot = True
                elif milli <= 55000:
                    self.hot = False
                if reset and now == self.now:
                    self.latched = False
        if self.latched:
            return "FAULT", 0
        if self.last is None:
            return "STARTUP", 0
        if self.now - self.last >= 2500:
            return "STALE", 5
        return ("HOT", 60) if self.hot else ("NORMAL", 20)

def main():
    rows = [
        (0, None, False, ("STARTUP", 0)),
        (1000, b"59000\n", False, ("NORMAL", 20)),
        (2000, b"60000\n", False, ("HOT", 60)),
        (3000, b"57000\n", False, ("HOT", 60)),
        (4000, b"55000\n", False, ("NORMAL", 20)),
        (6499, None, False, ("NORMAL", 20)),
        (6500, None, False, ("STALE", 5)),
        (7000, b"22000junk\n", False, ("FAULT", 0)),
        (8000, b"22000\n", False, ("FAULT", 0)),
        (9000, b"22000\n", True, ("NORMAL", 20)),
        (10000, b"125001\n", False, ("FAULT", 0)),
    ]
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "temp1_input"
        for run in range(3):
            p = Policy()
            states = []
            for now, payload, reset, expected in rows:
                if payload is not None:
                    path.write_bytes(payload)
                result = p.tick(now, path if payload is not None else None, reset)
                assert result == expected
                states.append(result[0])
            assert p.tick(11000, path, True) == ("FAULT", 0)  # still out of range
            path.write_bytes(b"22000\n")
            assert p.tick(12000, path, True) == ("NORMAL", 20)
            assert p.tick(13000, Path(tmp) / "missing") == ("FAULT", 0)
            assert p.tick(14000, path, True) == ("NORMAL", 20)
            old = (p.now, p.last, p.hot)
            path.write_bytes(b"90000\n")
            assert p.tick(13999, path, True) == ("FAULT", 0)
            assert (p.now, p.last, p.hot) == old
            print(json.dumps({"run": run+1, "fixture": "fake-sysfs",
                              "states": states, "hardware": "NOT_RUN"}))
    print("PASS: three fresh policies; 2500ms stale, hysteresis, malformed/missing, reverse time and reset")

if __name__ == "__main__":
    main()
