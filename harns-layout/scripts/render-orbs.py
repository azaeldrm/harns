"""Renders the orbs Monochrome shows into src/shared/orbs/: each a loop of 60 frames a second, drawn by
scripts/orb-frames.mjs from the vendored thinking-orbs engine at twice the size it's shown, saved lossless in two forms.

- An animated WebP (`<state>-<size>.webp`), which herdr plays natively where it has `image(src).sprite()`. Its frames'
  delays are whole milliseconds that add up to the loop's length (17, 17, 16, ...).
- For a herdr without it, sprite sheets laid out left to right in rows, each row a WebP of its own
  (`<state>-<size>/<row>.webp`: herdr draws a picture slid upwards in its window a little narrower than its size, so a
  sheet of several rows drifted), with src/shared/orb-clips.js telling orbs.js each clip's frames and columns. There an
  animated picture starts over whenever its view redraws, while orbs.js shows a sheet's frame by the clock. Home's large
  orb has no sheet and is drawn live (live-orb.js): herdr placed a big sheet a pixel or two off from frame to frame, and
  it shook.

The engine's licence goes with them. Run after `npm run vendor:orbs`, or with clips to render only those:
`python scripts/render-orbs.py [state-size ...]`."""

import json
import math
import re
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src' / 'shared' / 'orbs'
TABLE = ROOT / 'src' / 'shared' / 'orb-clips.js'
SCALE = 2
WIDEST = 2048
"""How many times its size each orb is drawn, and the widest a sheet may be: herdr draws a 4096 px wide picture a
little narrower than its size, which moved an orb a few pixels along each row of its sheet."""

SHEETS = ['working-20', 'searching-20', 'solving-20', 'connecting-20', 'weaving-20', 'listening-20', 'breathing-20']
"""Each clip that has sheets too, as `<state>-<size>`: the working states, needing you (also the logo) and idle in the
sidebar and chat."""

CLIPS = [*SHEETS, 'shaping-64']
"""Every clip: those, and Home's large orb."""


def frames(state, size, scale, fps):
    """The clip's frames as orb-frames.mjs draws them at `scale`: its header ({ frames, side, loop }) and the raw RGBA."""
    raw = subprocess.run(['node', str(ROOT / 'scripts' / 'orb-frames.mjs'), state, str(size), str(scale), str(fps)],
                         check=True, capture_output=True).stdout
    head, _, body = raw.partition(b'\n')
    return json.loads(head), body


def tile(info, body):
    """The frames laid out left to right in rows at most WIDEST wide, every row as wide: the row sheets and the columns."""
    side, count = info['side'], info['frames']
    cols = min(count, WIDEST // side)
    sheets = [Image.new('RGBA', (cols * side, side), (0, 0, 0, 0)) for _ in range(math.ceil(count / cols))]
    step = side * side * 4
    for n in range(count):
        frame = Image.frombytes('RGBA', (side, side), body[n * step:(n + 1) * step])
        sheets[n // cols].paste(frame, ((n % cols) * side, 0))
    return sheets, cols


def delays(count, fps):
    """Each frame's delay in whole milliseconds, rounded so they add up to the loop's exact length."""
    at = [round(n * 1000 / fps) for n in range(count + 1)]
    return [b - a for a, b in zip(at, at[1:])]


def animate(clip, info, body, fps):
    """Saves the frames as the clip's animated WebP."""
    side, count = info['side'], info['frames']
    step = side * side * 4
    images = [Image.frombytes('RGBA', (side, side), body[n * step:(n + 1) * step]) for n in range(count)]
    path = OUT / f'{clip}.webp'
    images[0].save(path, save_all=True, append_images=images[1:], duration=delays(count, fps), loop=0, lossless=True,
                   quality=100, method=6, allow_mixed=False)
    print(f'{clip}: {count} frames, {info["loop"]:.2f} s loop, {side} px, {path.stat().st_size // 1024} KB animated')


def render(clip, fps=60):
    """Draws one clip with orb-frames.mjs and saves it in its forms, answering its row of the table, if it has sheets."""
    OUT.mkdir(parents=True, exist_ok=True)
    state, size = clip.rsplit('-', 1)
    info, body = frames(state, size, SCALE, fps)
    animate(clip, info, body, fps)
    if clip not in SHEETS:
        return {}
    sheets, cols = tile(info, body)
    folder = OUT / clip
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir()
    for row, sheet in enumerate(sheets):
        sheet.save(folder / f'{row}.webp', lossless=True, quality=100, method=6)
    size = sum(path.stat().st_size for path in folder.iterdir())
    print(f'{clip}: {cols}x{len(sheets)} sheets, {size // 1024} KB')
    return {clip: {'frames': info['frames'], 'cols': cols, 'rows': len(sheets), 'fps': fps}}


def write_table(rows):
    """Writes orb-clips.js, keeping the rows of clips not rendered this time."""
    table = {}
    if TABLE.exists():
        table = json.loads(re.search(r'= (\{.*\});', TABLE.read_text(encoding='utf-8'), re.S).group(1))
    table.update(rows)
    table = {clip: row for clip, row in table.items() if clip in SHEETS}
    body = json.dumps(dict(sorted(table.items())), indent=2)
    TABLE.write_text('/**\n * Each orb clip of src/shared/orbs as scripts/render-orbs.py laid it out, by `<state>-<size>`: how many frames it\n'
                     ' * holds, in how many columns and row sheets, at how many frames a second. Written by that script: don\'t edit.\n */\n'
                     f'export const ORB_CLIPS = {body};\n', encoding='utf-8', newline='\r\n')


if __name__ == '__main__':
    write_table({name: row for clip in sys.argv[1:] or CLIPS for name, row in render(clip).items()})
    shutil.copy2(ROOT.parent / 'core' / 'orbs' / 'thinking-orbs' / 'LICENSE', OUT / 'LICENSE')
