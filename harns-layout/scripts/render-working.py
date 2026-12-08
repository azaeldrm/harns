"""Renders what harns shows while an agent works as animated WebPs in src/shared/working/, lossless, 30 frames a second,
for a herdr that plays them natively (`image(src).sprite()`, see src/shared/working.js):

- `ring-<colour>.webp`: the icon set's spinner turning once every 900 ms, in each colour harns's themes show work in, at
  three times the 12 px it's shown at.
- `veil.webp`: the themes' background fading between clear and 45% and back every 1.6 s, eased as herdr eases a `loop`.
  Over text on that background it looks like the text fading between full and 55%. Its shape is the 800 x 40 it's shown
  at: herdr keeps a picture's proportions.

Run after changing a theme's working or background colour, with the lists in working.js: `python
scripts/render-working.py`."""

import json
import math
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src' / 'shared' / 'working'
THEMES = ROOT / 'layouts' / 'harns' / 'themes'
FPS = 30
SIDE = 36
"""The ring's side in pixels."""
FINE = 16
"""How many times larger the ring is drawn before it's scaled down, which smooths its edges."""
BOOST = 0.642
"""The power herdr's drawing of a light svg raises its coverage to: the circle's 24% shows as 40%."""


def rgb(color):
    """A `#rrggbb` colour's channels."""
    return tuple(int(color[i:i + 2], 16) for i in (1, 3, 5))


def save(name, images, length):
    """Saves frames as one endless animated WebP `length` ms long, each delay a whole number of milliseconds."""
    at = [round(n * length / len(images)) for n in range(len(images) + 1)]
    path = OUT / f'{name}.webp'
    images[0].save(path, save_all=True, append_images=images[1:], duration=[b - a for a, b in zip(at, at[1:])], loop=0,
                   lossless=True, quality=100, method=6, exact=True, allow_mixed=False)
    print(f'{name}: {len(images)} frames, {path.stat().st_size} bytes')


def ring(turn):
    """The spinner's coverage (core/icons/spinner-tight.svg) `turn` of the way round: a faint circle, a quarter of it
    solid with round ends, as herdr shows it."""
    unit = SIDE * FINE / 24
    middle, radius, half = 12 * unit, 9.4 * unit, 1.6 * unit
    mask = Image.new('L', (SIDE * FINE, SIDE * FINE), 0)
    draw = ImageDraw.Draw(mask)
    box = [middle - radius - half, middle - radius - half, middle + radius + half, middle + radius + half]
    start = turn * 360 - 90
    draw.ellipse(box, outline=round(0.24 * 255), width=round(2 * half))
    draw.arc(box, start, start + 90, fill=255, width=round(2 * half))
    for angle in (start, start + 90):
        x, y = middle + radius * math.cos(math.radians(angle)), middle + radius * math.sin(math.radians(angle))
        draw.ellipse([x - half, y - half, x + half, y + half], fill=255)
    return mask.resize((SIDE, SIDE), Image.Resampling.BOX).point([round(255 * (v / 255) ** BOOST) for v in range(256)])


def rings(colors, length=900):
    """Saves the ring in each colour."""
    count = round(length * FPS / 1000)
    masks = [ring(n / count) for n in range(count)]
    for color in colors:
        frames = []
        for mask in masks:
            frame = Image.new('RGBA', mask.size, (*rgb(color), 0))
            frame.putalpha(mask)
            frames.append(frame)
        save(f'ring-{color[1:]}', frames, length)


def veil(color, length=1600, lowest=0.55):
    """Saves the veil."""
    count = round(length * FPS / 1000)
    frames = []
    for n in range(count):
        x = 1 - abs(1 - 2 * n / count)
        eased = 4 * x ** 3 if x < 0.5 else 1 - (2 - 2 * x) ** 3 / 2
        frames.append(Image.new('RGBA', (100, 5), (*rgb(color), round(255 * (1 - lowest) * (1 - eased)))))
    save('veil', frames, length)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    themes = [json.loads(path.read_text(encoding='utf-8'))['colors'] for path in sorted(THEMES.glob('*.json'))]
    rings(sorted({theme['working'].lower() for theme in themes}))
    (background,) = {theme['background'].lower() for theme in themes}
    veil(background)
