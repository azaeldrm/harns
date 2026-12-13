"""Renders the Monochrome orbs into src/shared/orbs/ with orb-frames.mjs.
Each clip has an animated WebP for Herdr's native sprite player and a still WebP for older versions.
Run after `npm run vendor:orbs` or pass individual clips as `python scripts/render-orbs.py [state-size ...]`.
"""

import json
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src' / 'shared' / 'orbs'
SCALE = 2
CLIPS = ['working-20', 'searching-20', 'solving-20', 'connecting-20', 'weaving-20', 'listening-20', 'breathing-20',
         'shaping-64']


def frames(state, size, scale, fps):
    """The clip's frames as orb-frames.mjs draws them at `scale`: its header ({ frames, side, loop }) and the raw RGBA."""
    raw = subprocess.run(['node', str(ROOT / 'scripts' / 'orb-frames.mjs'), state, str(size), str(scale), str(fps)],
                         check=True, capture_output=True).stdout
    head, _, body = raw.partition(b'\n')
    return json.loads(head), body


def delays(count, fps):
    """Each frame's delay in whole milliseconds, rounded so they add up to the loop's exact length."""
    at = [round(n * 1000 / fps) for n in range(count + 1)]
    return [b - a for a, b in zip(at, at[1:])]


def animate(clip, info, body, fps):
    """Saves the animated WebP and its first frame as a separate still."""
    side, count = info['side'], info['frames']
    step = side * side * 4
    images = [Image.frombytes('RGBA', (side, side), body[n * step:(n + 1) * step]) for n in range(count)]
    images[0].save(OUT / f'{clip}.still.webp', lossless=True, quality=100, method=6)
    path = OUT / f'{clip}.webp'
    images[0].save(path, save_all=True, append_images=images[1:], duration=delays(count, fps), loop=0, lossless=True,
                   quality=100, method=6, allow_mixed=False)
    print(f'{clip}: {count} frames, {info["loop"]:.2f} s loop, {side} px, {path.stat().st_size // 1024} KB animated')


def render(clip, fps=60):
    """Draws one clip with orb-frames.mjs and writes its animated and still images."""
    OUT.mkdir(parents=True, exist_ok=True)
    state, size = clip.rsplit('-', 1)
    info, body = frames(state, size, SCALE, fps)
    animate(clip, info, body, fps)


if __name__ == '__main__':
    for clip in sys.argv[1:] or CLIPS:
        render(clip)
    shutil.copy2(ROOT.parent / 'core' / 'orbs' / 'thinking-orbs' / 'LICENSE', OUT / 'LICENSE')
