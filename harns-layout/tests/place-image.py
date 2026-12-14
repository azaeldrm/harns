"""place-image.py puts a first message's image here, on a Unix machine and on a Windows one, with `hc` played by a
script that runs the Unix side for real and keeps what the Windows side was sent."""
import base64, json, os, subprocess, sys, tempfile, time
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "src" / "agent-chat" / "place-image.py"
failed = 0

def check(name, got, want):
    global failed
    ok = got == want
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else ": got %r" % (got,)))
    if not ok: failed += 1

HC = """#!%s
import json, os, subprocess, sys
args, box = sys.argv[1:], os.environ["FAKE"]
with open(box + "/calls", "a") as f: f.write(json.dumps(args) + "\\n")
if args[:2] == ["file", "write"]:
    open(box + "/written", "wb").write(sys.stdin.buffer.read()); sys.exit(0)
command = args[args.index("--on") + 2:]
if os.environ.get("DOWN"): sys.exit("box isn't connected")
if command[0] == "powershell.exe":
    print("C:\\\\Users\\\\a\\\\AppData\\\\Local\\\\harns\\\\files\\\\new-chat" if command[-1].startswith("Join-Path") else os.environ["SIZE"]); sys.exit(0)
data = sys.stdin.buffer.read()
if os.environ.get("CUT"): data = data[:3]
sys.exit(subprocess.run(command, input=data, env={**os.environ, "HOME": box, "XDG_STATE_HOME": ""}).returncode)
""" % sys.executable

with tempfile.TemporaryDirectory() as at:
    box, data = Path(at), bytes(range(256)) * 4
    (box / "bin").mkdir()
    (box / "bin" / "hc").write_text(HC)
    (box / "bin" / "hc").chmod(0o755)
    source = box / "mw7ortabc-shot.png"
    source.write_bytes(data)

    def place(machine, windows="0", **env):
        """The script's exit code, the path it printed and its error."""
        env = {**os.environ, "PATH": f"{box}/bin:{os.environ['PATH']}", "FAKE": at, "XDG_STATE_HOME": f"{at}/here", "SIZE": str(len(data)), **env}
        r = subprocess.run([sys.executable, "-I", str(SCRIPT), str(source), machine, windows], capture_output=True, text=True, env=env)
        return r.returncode, r.stdout.strip(), r.stderr.strip()

    folder = box / "here" / "harns" / "files" / "new-chat"
    folder.mkdir(parents=True)
    old = folder / "old.png"
    old.write_bytes(b"x")
    os.utime(old, (time.time() - 40 * 86400,) * 2)
    code, path, _ = place("")
    check("on this computer it's copied into harns's state folder", (code, path, Path(path).read_bytes() == data), (0, str(folder / source.name), True))
    check("and images over a month old go", old.exists(), False)

    code, path, _ = place("box")
    check("another machine gets it whole, whatever its bytes", (code, path, Path(path).read_bytes() == data), (0, f"{at}/.local/state/harns/files/new-chat/{source.name}", True))
    check("a cut transfer fails rather than sending half an image", place("box", CUT="1")[0::2], (1, "the image didn't arrive whole"))
    check("a machine that isn't connected says so", place("box", DOWN="1")[0::2], (1, "box isn't connected"))

    (box / "calls").unlink()
    code, path, _ = place("win", "1")
    want = "C:\\Users\\a\\AppData\\Local\\harns\\files\\new-chat\\" + source.name
    check("a Windows machine's path is one of its own", (code, path), (0, want))
    check("it's sent as text and decoded there", base64.b64decode((box / "written").read_bytes()) == data, True)
    calls = [json.loads(line) for line in (box / "calls").read_text().splitlines()]
    check("beside where it ends up", calls[1], ["file", "write", "--on", "win", want + ".b64"])
    check("and one that isn't whole there fails", place("win", "1", SIZE="3")[0::2], (1, "the image didn't arrive whole"))

sys.exit(1 if failed else 0)
