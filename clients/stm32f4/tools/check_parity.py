#!/usr/bin/env python3
"""Compares the firmware's output with the tty client's `-b` output (logical
order), command by command.

    python3 check_parity.py <sim> <build/main> [--all]

The simulator gets an empty flash, has the text uploaded to it through its
pseudo-terminal with upload_text.py (needs pyserial), then runs the commands
in one session. --all covers every aya in all three styles, not a sample.
"""
import os
import shlex
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
TEXT = os.path.join(HERE, "..", "..", "..", "build", "text.bin")
PROMPT = b"quran> "


def commands(every_aya):
    out = []
    for flags in ([], ["-s"], ["-b"]):
        out += [flags + ["-p", str(p)] for p in range(1, 605)]
    for flags in ([], ["-s"], ["-l"], ["-b", "-s"]):
        out += [flags + [str(s)] for s in range(1, 115)]
    out += [["-l", "-p", str(p)] for p in range(1, 605, 13 if not every_aya else 1)]
    ayas = [("1", "1"), ("2", "255"), ("2", "282"), ("114", "6"), ("9", "1"),
            ("2", "--", "-1"), ("18", "--", "-2")]
    out += [["-a", *a] for a in ayas]
    if every_aya:
        import re
        with open(os.path.join(HERE, "..", "..", "..", "build", "data.c"),
                  encoding="utf-8") as f:
            block = f.read().split(".sura_ayas = {")[1].split("},")[0]
        counts = [int(x) for x in re.findall(r"^\s*(\d+),", block, re.M)]
        assert len(counts) == 114 and sum(counts) == 6236
        for flags in ([], ["-s"], ["-b"]):
            out += [flags + ["-a", str(s + 1), str(a + 1)]
                    for s, n in enumerate(counts) for a in range(n)]
    finds = ["الله", "الرحمن الرحيم", "موسى", "ص", "ذلك الكتاب", "لا توجد هنا", "abc"]
    out += [["-f", t] for t in finds] + [["-b", "-f", "موسى"], ["-s", "-f", "نوح"]]
    out += [["-i"], ["-b", "-i"], ["-A"], ["-b", "-A"], ["-x"], ["-s", "-x"],
            ["-b", "-x"], ["36", "-s"], ["-sl", "112"]]
    # mistakes
    out += [["-p"], ["-p", "0"], ["-p", "605"], ["-a"], ["-a", "1"], ["-a", "115", "1"],
            ["-a", "1", "8"], ["-a", "1", "0"], ["-f"], ["0"], ["115"], ["abc"]]
    return out


def run_sim(sim, flash, cmds):
    env = dict(os.environ, QURAN_FLASH=flash)
    data = b"".join((shlex.join(c) + "\r").encode() for c in cmds)
    r = subprocess.run([sim], input=data, env=env, stdout=subprocess.PIPE, check=True)
    parts = r.stdout.replace(b"\r\n", b"\n").split(PROMPT)[1:]
    assert len(parts) == len(cmds) + 1, (len(parts), len(cmds))
    return [p.split(b"\n", 1)[1] for p in parts[:-1]]  # without the echo


def upload(sim, flash):
    env = dict(os.environ, QURAN_FLASH=flash)
    p = subprocess.Popen([sim, "--pty"], env=env, stderr=subprocess.PIPE, text=True)
    try:
        port = p.stderr.readline().split(": ", 1)[1].strip()
        subprocess.run([sys.executable, os.path.join(HERE, "upload_text.py"),
                        "--port", port, TEXT], check=True)
    finally:
        p.terminate()  # the simulator saves its flash on SIGTERM
        p.wait()


def main():
    sim, tty = sys.argv[1], sys.argv[2]
    with tempfile.TemporaryDirectory() as d:
        flash = os.path.join(d, "flash.bin")
        upload(sim, flash)
        cmds = commands("--all" in sys.argv)
        got = run_sim(sim, flash, cmds)
    bad = 0
    for c, g in zip(cmds, got):
        want = subprocess.run([tty, "-b", *c], stdout=subprocess.PIPE).stdout
        if g != want:
            bad += 1
            if bad <= 5:
                print("DIFFERS:", shlex.join(c), "\n  tty:", want[:200], "\n  sim:", g[:200])
    print(f"{len(cmds)} commands, {bad} differ")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
