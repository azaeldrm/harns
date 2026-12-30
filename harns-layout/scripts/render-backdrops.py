"""Bake the chat's scene simulations into animated WebPs and still images."""

import json
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SCRIPTS = Path(__file__).resolve().parent
OUT = SCRIPTS.parent / 'src' / 'agent-chat' / 'scenes'
SCENES = ('sharks', 'jellyfish', 'sky', 'rain')
WIDTH, HEIGHT = 480, 480
CW, CH = 6, 13
FPS = 12
LOOP_FRAMES = 6 * FPS
BLEND_FRAMES = 12
FONT_SIZE = 10


def mono_font():
    """A JetBrains Mono face: fontconfig where there is one, else the copy installed in the system or user fonts."""
    try:
        found = subprocess.check_output(['fc-match', '-f', '%{file}', 'JetBrains Mono'], text=True, stderr=subprocess.DEVNULL).strip()
        if found and 'JetBrains' in found:
            return found
    except (OSError, subprocess.CalledProcessError):
        pass
    roots = [Path('C:/Windows/Fonts'), Path.home() / 'AppData/Local/Microsoft/Windows/Fonts',
             Path('/Library/Fonts'), Path.home() / 'Library/Fonts', Path('/usr/share/fonts')]
    for root in roots:
        if not root.is_dir():
            continue
        found = sorted(p for p in root.rglob('*') if p.suffix.lower() in ('.ttf', '.otf') and 'jetbrainsmono' in p.name.lower())
        regular = [p for p in found if 'regular' in p.name.lower()] or found
        if regular:
            return str(regular[0])
    raise SystemExit('JetBrains Mono is not installed; it is needed to draw the scene glyphs')


def picture(rows, font):
    """Draws one frame of the scene using its existing character and cell colors."""
    frame = Image.new('RGBA', (WIDTH, HEIGHT))
    draw = ImageDraw.Draw(frame)
    for row, runs in enumerate(rows):
        y = row * CH
        for run in runs:
            x = run['col'] * CW
            if run['bg']:
                draw.rectangle((x, y, x + run['len'] * CW - 1, y + CH - 1), fill=run['bg'])
            if run['fg']:
                for col, char in enumerate(run['text']):
                    if char != ' ':
                        draw.text((x + col * CW, y + 1), char, font=font, fill=run['fg'])
    return frame


def render(name, font):
    """Steps a scene offline and crossfades the end into its opening frames."""
    command = ['node', str(SCRIPTS / 'scene-previews.mjs'), '--frames', name, str(WIDTH), str(HEIGHT),
               str(CW), str(CH), str(LOOP_FRAMES + BLEND_FRAMES), str(FPS)]
    rows = subprocess.check_output(command, text=True).splitlines()
    frames = [picture(json.loads(row), font) for row in rows]
    for i in range(BLEND_FRAMES):
        frames[LOOP_FRAMES + i] = Image.blend(frames[LOOP_FRAMES + i], frames[i], (i + 1) / BLEND_FRAMES)
    frames = frames[BLEND_FRAMES:]
    times = [round(i * 1000 / FPS) for i in range(len(frames) + 1)]
    delays = [right - left for left, right in zip(times, times[1:])]
    frames[0].save(OUT / f'{name}.webp', save_all=True, append_images=frames[1:], duration=delays,
                   loop=0, lossless=True, method=4)
    frames[0].save(OUT / f'{name}.still.webp', lossless=True)


if __name__ == '__main__':
    font = ImageFont.truetype(mono_font(), FONT_SIZE)
    OUT.mkdir(parents=True, exist_ok=True)
    shutil.copy2(SCRIPTS / 'backdrop/vendor/ascii-sharks/LICENSE', OUT / 'ascii-sharks.LICENSE')
    for scene in sys.argv[1:] or SCENES:
        render(scene, font)
