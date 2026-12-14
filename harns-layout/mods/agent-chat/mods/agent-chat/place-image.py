"""Puts an image on the machine a new agent will start on, for its first message: `hc put` needs a terminal to put it
beside, and there's none yet. It lands in harns/files/new-chat under that machine's state folder, where the session
readers know it as an attached image (PLACED in core/readers/common.py), and images put there over a month ago go.
PowerShell takes no binary input, so a Windows machine gets it as base64 text (`hc file write`) and decodes it there.

    place-image.py <file> <machine, "" for this computer> <1 when that machine runs Windows, else 0>

Prints the image's path there. `hc exec` and `hc file write` carry it to another machine.
"""
import base64, os, shutil, subprocess, sys, time

KEEP_DAYS = 30

UNIX = """umask 077; d="${XDG_STATE_HOME:-$HOME/.local/state}/harns/files/new-chat"; mkdir -p "$d" || exit 1
find "$d" -type f -mtime +%d -delete 2>/dev/null
cat > "$d/$1" && [ "$(wc -c < "$d/$1")" -eq "$2" ] || { echo "the image didn't arrive whole" >&2; exit 1; }
printf '%%s\\n' "$d/$1"
""" % KEEP_DAYS

WINDOWS_FOLDER = "Join-Path $env:LOCALAPPDATA 'harns\\files\\new-chat'"
WINDOWS_DECODE = """$ErrorActionPreference = 'Stop'; $p = '%s'
Get-ChildItem -LiteralPath (Split-Path $p) -File | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-%d) } | Remove-Item -Force
[IO.File]::WriteAllBytes($p, [Convert]::FromBase64String([IO.File]::ReadAllText("$p.b64"))); Remove-Item -Force -LiteralPath "$p.b64"
(Get-Item -LiteralPath $p).Length"""


def hc(args, data=None):
    """What `hc` prints for `args`, fed `data`; ends with its own error when it fails."""
    r = subprocess.run(["hc"] + args, input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=100)
    if r.returncode: sys.exit((r.stderr or r.stdout).decode("utf-8", "replace").strip() or "hc couldn't reach the machine")
    return r.stdout.decode("utf-8", "replace").strip()


def here(source, name):
    """Copies the image on this computer."""
    base = os.environ.get("LOCALAPPDATA") if os.name == "nt" else os.environ.get("XDG_STATE_HOME")
    folder = os.path.join(base or os.path.expanduser("~/.local/state"), "harns", "files", "new-chat")
    os.makedirs(folder, mode=0o700, exist_ok=True)
    for old in os.scandir(folder):
        if old.is_file() and old.stat().st_mtime < time.time() - KEEP_DAYS * 86400: os.unlink(old.path)
    path = os.path.join(folder, name)
    shutil.copyfile(source, path)
    return path


def there(source, name, machine, windows):
    """Sends the image to another machine."""
    with open(source, "rb") as f: data = f.read()
    if not windows:
        return hc(["exec", "-i", "--on", machine, "sh", "-c", UNIX, "sh", name, str(len(data))], data).splitlines()[-1]
    shell = ["exec", "--on", machine, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command"]
    path = hc(shell + [WINDOWS_FOLDER]).splitlines()[-1].strip() + "\\" + name
    hc(["file", "write", "--on", machine, path + ".b64"], base64.b64encode(data))
    if hc(shell + [WINDOWS_DECODE % (path.replace("'", "''"), KEEP_DAYS)]).split()[-1:] != [str(len(data))]: sys.exit("the image didn't arrive whole")
    return path


if __name__ == "__main__":
    source, machine, windows = sys.argv[1:4]
    name = os.path.basename(source)
    try: print(there(source, name, machine, windows == "1") if machine else here(source, name))
    except (OSError, subprocess.TimeoutExpired) as e: sys.exit(str(e))
