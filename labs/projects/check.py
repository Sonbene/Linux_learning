#!/usr/bin/env python3
"""Run fixed, reviewed project tests on a disposable copy; emit host-only evidence."""
import argparse
import datetime as dt
import hashlib
import json
import os
import platform
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
LABS = HERE.parent
PROJECTS = {
    "p1": ("t07", "t08"),
    "p2": ("t12", "t13", "t14", "t15", "t16"),
    "p3": ("t17", "t18", "t19", "t20", "t26"),
    "p4": ("t29", "t30", "t35", "t36"),
    "p5": ("t41", "t42", "t43", "t44", "t45", "t46", "t47", "t48"),
}
LIMITATIONS = {
    "p1": ["No physical serial device", "No cross-architecture guest qualification", "No RSS or memory-check claim"],
    "p2": ["No module loaded", "No actual uaccess/waitqueue or kernel warning check"],
    "p3": ["No GPIO request or physical edge captured", "No HW debounce or timing"],
    "p4": ["No physical hwmon sensor or PWM", "No 30-minute soak or boot qualification"],
    "p5": ["No target firmware boot, fault injection, real rollback or signature", "No eight-hour soak or real-time bound"],
}

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("project", choices=[*PROJECTS, "all"])
    ap.add_argument("--report", type=Path, help="Create JSON report (never overwrite)")
    args = ap.parse_args()
    projects = list(PROJECTS) if args.project == "all" else [args.project]
    if args.report and args.report.exists():
        ap.error("report already exists; choose a new path")
    source_hash = hashlib.sha256()
    rows = []
    start = dt.datetime.now(dt.timezone.utc).isoformat()
    with tempfile.TemporaryDirectory(prefix="elm-project-") as tmp:
        root = Path(tmp)
        names = sorted({n for p in projects for n in PROJECTS[p]} | {"projects"})
        for name in names:
            # Copy only plain source files from the distributed lab package.
            dest = root / name
            dest.mkdir()
            for p in sorted((LABS / name).iterdir()):
                if p.is_file() and not p.is_symlink() and (p.name == "Makefile" or p.suffix in
                    {".c", ".h", ".py", ".sh", ".md", ".dts", ".dtsi", ".dtso"}):
                    src = p.read_bytes()
                    source_hash.update(f"{name}/{p.name}\0".encode())
                    source_hash.update(hashlib.sha256(src).digest())
                    shutil.copy2(p, dest / p.name)
        def run(project, name, folder, argv):
            begun = time.monotonic()
            try:
                r = subprocess.run(argv, cwd=root/folder, capture_output=True,
                                   text=True, errors="replace", timeout=120,
                                   env={**os.environ, "LC_ALL":"C"})
                out = r.stdout + r.stderr
                rc = r.returncode
            except subprocess.TimeoutExpired:
                out, rc = "TIMEOUT at 120s", 124
            except OSError as e:
                out, rc = str(e), 127
            # Do not expose temporary absolute paths in portfolio evidence.
            out = out.replace(str(root), "<work>")
            rows.append({"project":project, "step":name, "environment":"HOST",
                         "command":argv, "cwd":folder, "exit_code":rc,
                         "duration_ms":round((time.monotonic()-begun)*1000),
                         "status":"PASS" if rc == 0 else "FAIL", "output":out[-16000:]})
            print(f'{project} {name}: {rows[-1]["status"]}', flush=True)
            return rc == 0
        for project in projects:
            print(f"=== {project.upper()} ===", flush=True)
            success = True
            for name in PROJECTS[project]:
                # Every included Makefile check is host-only. No module, dt overlay,
                # /dev/gpiochip, hardware or boot action is executed.
                success = run(project, name+"-check", name, ["make", "check"]) and success
            if not success:
                continue
            if project == "p1":
                run(project, "rollover", "projects", ["python3","p1_rollover.py","../t07/collector"])
            elif project == "p2":
                if run(project, "compile-snapshot", "projects",
                       ["cc","-std=c11","-Wall","-Wextra","-Werror","-O2","-pthread",
                        "-I../t12","p2_snapshot.c","-o","p2_snapshot"]):
                    run(project, "snapshot-1000", "projects", ["./p2_snapshot"])
            elif project == "p3":
                run(project, "replay-1200", "projects", ["python3","p3_replay.py","../t20/debounce"])
            elif project == "p4":
                run(project, "fake-sysfs-pipeline", "projects", ["python3","p4_pipeline.py"])
            elif project == "p5":
                run(project, "reconcile", "projects",
                    ["python3","p5_reconcile.py","../t43/gateway","../t44/recover.py"])
    report = {"schema":1, "scope":"HOST teaching fixtures", "started_utc":start,
              "finished_utc":dt.datetime.now(dt.timezone.utc).isoformat(),
              "os":platform.system(), "kernel":platform.release(),
              "arch":platform.machine(), "python":platform.python_version(),
              "source_digest_sha256":source_hash.hexdigest(), "results":rows,
              "limitations":{p:LIMITATIONS[p] for p in projects},
              "qualification":"NOT_RUN: target/board/product gates require independent evidence"}
    if args.report:
        with args.report.open("x", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=2)
            f.write("\n")
        print("Report written; inspect and redact before sharing.")
    return 0 if rows and all(r["status"] == "PASS" for r in rows) else 1

if __name__ == "__main__":
    sys.exit(main())
