import json, tempfile
from pathlib import Path

READERS = Path(__file__).resolve().parent.parent / "layouts" / "herdr-chat" / "mods" / "agent-chat" / "readers"

def parts(mode="all"):
    """Each reader file's name and text, in manifest order, filtered by `mode` (`all`, `poll`, `skills`, `daemon`)."""
    order = json.loads((READERS / "manifest.json").read_text())
    if mode == "poll": order = [f for f in order if f != "skills.py" and not f.endswith("_daemon.py")]
    elif mode == "skills": order = [f for f in order if not f.endswith("_daemon.py")]
    elif mode == "daemon": order = [f for f in order if f in ("common.py", "main.py") or f.endswith("_daemon.py")]
    elif mode != "all": raise ValueError("unknown reader mode: " + mode)
    return [(f, (READERS / f).read_text()) for f in order]

def source(mode="all"):
    """The session reader as the mod sends it: readers/*.py joined in manifest order for `mode`."""
    return "\n".join(text for _, text in parts(mode))

def bundle(mode="all"):
    """The joined reader for `mode` written to a temporary file, for running as a script."""
    f = tempfile.NamedTemporaryFile("w", suffix="-read_session.py", delete=False)
    f.write(source(mode))
    f.close()
    return Path(f.name)
