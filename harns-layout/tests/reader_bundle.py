import json, tempfile
from pathlib import Path

READERS = Path(__file__).resolve().parent.parent / "layouts" / "herdr-chat" / "mods" / "agent-chat" / "readers"

def parts():
    """Each reader file's name and text, in manifest order."""
    return [(f, (READERS / f).read_text()) for f in json.loads((READERS / "manifest.json").read_text())]

def source():
    """The session reader as the mod sends it: readers/*.py joined in manifest order."""
    return "\n".join(text for _, text in parts())

def bundle():
    """The joined reader written to a temporary file, for running as a script."""
    f = tempfile.NamedTemporaryFile("w", suffix="-read_session.py", delete=False)
    f.write(source())
    f.close()
    return Path(f.name)
