"""Synthetic log classifier. Tagged fixtures, not arbitrary real kernel logs."""
from dataclasses import dataclass

@dataclass(frozen=True)
class Result:
    last: str
    issue: str

def classify(lines):
    accepted = ("HANDOFF", "KERNEL", "ROOT_MOUNT", "EXEC_INIT", "PID1")
    rank = {name: i for i, name in enumerate(accepted)}
    last = "UNKNOWN"
    issue = "NO_MARKER"
    for raw in lines:
        line = raw.strip()
        if line in accepted:
            if last != "UNKNOWN" and rank[line] < rank[last]:
                return Result(last, "OUT_OF_ORDER")
            last = line
            issue = "NONE"
        elif line == "ROOT_ERROR":
            return Result(last, "ROOT_ERROR")
        elif line == "INIT_EXEC_ERROR":
            return Result(last, "INIT_EXEC_ERROR")
        elif line == "CONSOLE_UNKNOWN":
            return Result(last, "CONSOLE_UNKNOWN")
        elif line:
            return Result(last, "UNRECOGNIZED")
    return Result(last, issue)

def test():
    cases = [
        ([], ("UNKNOWN", "NO_MARKER")),
        (["HANDOFF", "CONSOLE_UNKNOWN"], ("HANDOFF", "CONSOLE_UNKNOWN")),
        (["HANDOFF", "KERNEL", "ROOT_ERROR"], ("KERNEL", "ROOT_ERROR")),
        (["KERNEL", "ROOT_MOUNT", "INIT_EXEC_ERROR"], ("ROOT_MOUNT", "INIT_EXEC_ERROR")),
        (["KERNEL", "ROOT_MOUNT", "EXEC_INIT", "PID1"], ("PID1", "NONE")),
        (["ROOT_MOUNT", "KERNEL"], ("ROOT_MOUNT", "OUT_OF_ORDER")),
        (["starting kernel someday"], ("UNKNOWN", "UNRECOGNIZED")),
        (["PID1"], ("PID1", "NONE")),
    ]
    for markers, expected in cases:
        actual = classify(markers)
        assert (actual.last, actual.issue) == expected, (markers, actual)
        print(f"{actual.last}: {actual.issue}")
    print("PASS: eight synthetic boot scenarios")

if __name__ == "__main__":
    test()
