"""Builds every share folder's mods/ from src/: each listing gets a copy of the mods it ships, with the shared code and
art they need copied in. src/ is the only place to edit; a listing's mods/ is generated (and committed, since herdr.dev
and an agent installing a listing read it from the repository).

What the layout shares with the Android app lives in the monorepo's core/ (CORE, ../core): pure model code, probes, the
session readers, the icon set and the orb engine. A mod still gets each file it imports or names, as from src/shared:
an imported shared file comes from the first of SHARED_DIRS that has it (`./hash.js` → the first folder with hash.js);
the vendored engines kept in core/ by the name a mod imports them under (`./vendor/<name>/`) are CORE_VENDOR; and the
files that live in core/ but ship inside a mod's own folder are MOD_CORE, as (core path, path in the mod).

    python scripts/package.py           write them
    python scripts/package.py --check   fail if any is stale (npm test runs this)
"""
import math
import re
import shutil
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SRC = REPO / 'src'
SHARED = SRC / 'shared'
CORE = REPO.parent / 'core'
SHARED_DIRS = [SHARED, CORE / 'model', CORE / 'probes']
CORE_VENDOR = {'thinking-orbs': CORE / 'orbs' / 'thinking-orbs'}
MOD_CORE = {
    'agent-chat': [('readers', 'readers'), ('model/chat', 'model'), ('model/harnesses', 'harnesses')],
    'machine-sidebar': [('model/sidebar/past-sessions.js', 'past-sessions.js'),
                        ('scripts/past_sessions.py', 'past_sessions.py')],
}

LISTINGS = {
    'layouts/harns': ['harns-chrome', 'harns-tabs', 'harns-settings', 'markdown-files', 'emulator',
                      'machine-sidebar', 'harns-status', 'harns-stats', 'harns-toast', 'agent-chat'],
    'layouts/herdr-chat': ['agent-chat'],
    'mods/agent-chat': ['agent-chat'],
    'mods/markdown-files': ['markdown-files'],
}

SKIP = shutil.ignore_patterns('__pycache__', '*.pyc', 'gpui-kit.d.ts', 'jsconfig.json', '*.error')

ICONS = CORE / 'icons'


def write(path, text):
    """Generated text gets the system's line endings, as the files copied from src/ have in a checkout, so a build on
    Windows leaves git seeing nothing changed.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding='utf-8')


IMPORT = re.compile(r"""(?:from\s*|import\s*\(\s*)["'](\.{1,2}/[^"']+\.js)["']""")


def share_imports(dest):
    """Copies in each file of src/shared that the mod imports but doesn't have (`./layout.js`, `../hash.js` from a
    subfolder: always the mod's own top folder), then what those import, until nothing is missing; a shared file that
    imports from `./vendor/<name>/` brings that whole folder of src/shared/vendor, its licence with it. So a mod carries
    exactly the shared code it uses."""
    while True:
        wanted, vendored = set(), set()
        for js in dest.rglob('*.js'):
            if 'vendor' in js.relative_to(dest).parts:
                continue
            for rel in IMPORT.findall(js.read_text(encoding='utf-8')):
                target = (js.parent / rel).resolve()
                if target.exists():
                    continue
                if target.parent == dest.resolve() and shared_file(target.name):
                    wanted.add(target.name)
                parts = target.relative_to(dest.resolve()).parts if target.is_relative_to(dest.resolve()) else ()
                if len(parts) > 2 and parts[0] == 'vendor' and vendor_dir(parts[1]):
                    vendored.add(parts[1])
        if not wanted and not vendored:
            return
        for name in wanted:
            shutil.copy2(shared_file(name), dest / name)
        for name in vendored:
            shutil.copytree(vendor_dir(name), dest / 'vendor' / name, dirs_exist_ok=True)


def shared_file(name):
    """The shared file a mod imports as `./<name>`: from src/shared, else core/model or core/probes; None if none has it."""
    return next((folder / name for folder in SHARED_DIRS if (folder / name).is_file()), None)


def vendor_dir(name):
    """A vendored engine's folder, by the name a mod imports it under: core/ keeps thinking-orbs, src/shared the rest."""
    folder = CORE_VENDOR.get(name, SHARED / 'vendor' / name)
    return folder if folder.is_dir() else None


def icon_names(template, available):
    """The icons an icon path's name can be: `pin` is itself; `chevron-${open ? "down" : "right"}` is each choice its
    expression spells out; a name an expression gives without spelling it (`${glyph}`) can be any icon."""
    choices = ['']
    for literal, expression in re.findall(r'([^$]*)(?:\$\{([^}]*)\})?', template):
        options = re.findall(r'"([a-z0-9-]*)"|\'([a-z0-9-]*)\'', expression) if expression else []
        if expression and not options:
            pattern = re.compile(''.join('.+' if part.startswith('${') else re.escape(part)
                                         for part in re.split(r'(\$\{[^}]*\})', template)) + '$')
            return {icon for icon in available if pattern.match(icon)}
        options = [a or b for a, b in options] if options else ['']
        choices = [c + literal + o for c in choices for o in options]
    return set(choices)


def share_icons(name, dest):
    """Copies into the mod's icons/ the icons of src/shared/icons it loads (`mods/<name>/icons/<icon>.svg`): the ones
    it names, each choice where it picks one as it runs, and all of them where it builds a name it doesn't spell out
    (`${glyph}`, or the folder kept in a constant and named elsewhere)."""
    folder = f'mods/{name}/icons'
    available = {p.stem for p in ICONS.glob('*.svg')}
    named = set()
    for js in dest.rglob('*.js'):
        if 'vendor' in js.relative_to(dest).parts:
            continue
        text = js.read_text(encoding='utf-8')
        for at in re.finditer(re.escape(folder), text):
            path = re.match(r'/((?:[^\n`"\'$]|\$\{[^}]*\})+?)\.svg', text[at.end():])
            named |= icon_names(path.group(1), available) if path else available
    icons = [ICONS / f'{icon}.svg' for icon in sorted(named)]
    for icon in icons:
        if not icon.is_file():
            sys.exit(f'{name} loads {folder}/{icon.name}, which src/shared/icons does not have')
        (dest / 'icons').mkdir(exist_ok=True)
        shutil.copy2(icon, dest / 'icons' / icon.name)


def share_orbs(name, dest):
    """Copies into the mod's orbs/ the clips of src/shared/orbs it shows, each as the animated WebP and the row sheets it
    has, with the engine's licence: each state named in
    quotes on a line of its own code showing an orb (`this.orbs.orb("connecting")`), and every working state
    when such a line picks one with `workState`."""
    own = [js for js in (SRC / name).rglob('*.js')] + [js for source, _ in MOD_CORE.get(name, [])
                                                        for js in ((CORE / source).rglob('*.js') if (CORE / source).is_dir()
                                                                   else [CORE / source]) if js.suffix == '.js']
    code = '\n'.join(line for js in own for line in js.read_text(encoding='utf-8').splitlines()
                     if '.orb(' in line)
    working = re.search(r'WORK_STATES\s*=\s*\[([^\]]*)\]', shared_file('orb-states.js').read_text(encoding='utf-8'))
    states = set(re.findall(r'"([a-z]+)"', working.group(1))) if 'workState(' in code else set()
    clips = [clip for clip in sorted((SHARED / 'orbs').iterdir())
             if '-' in clip.name and (clip.name.rsplit('-', 1)[0] in states or f'"{clip.name.rsplit("-", 1)[0]}"' in code)]
    (dest / 'orbs').mkdir(exist_ok=True)
    for clip in clips:
        if clip.is_dir():
            shutil.copytree(clip, dest / 'orbs' / clip.name, dirs_exist_ok=True)
        else:
            shutil.copy2(clip, dest / 'orbs' / clip.name)
    shutil.copy2(SHARED / 'orbs' / 'LICENSE', dest / 'orbs' / 'LICENSE')


def draw_pies(dest):
    """Writes pies/pie-<share>.svg, the chat's health pie from empty to full in steps of 5%: the phone's ContextPie, a
    wedge clockwise from 12 o'clock inside a faint outline, in one color for herdr to tint."""
    (dest / 'pies').mkdir()
    for share in range(0, 101, 5):
        angle = min(share / 100, 0.999) * 2 * math.pi
        x, y = 12 + 8 * math.sin(angle), 12 - 8 * math.cos(angle)
        wedge = f'<path d="M12 12V4A8 8 0 {int(angle > math.pi)} 1 {x:.2f} {y:.2f}Z" fill="currentColor"/>' if share else ''
        write(dest / 'pies' / f'pie-{share}.svg',
              '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">'
              f'<circle cx="12" cy="12" r="9.5" stroke="currentColor" stroke-width="1.5" stroke-opacity=".3"/>{wedge}</svg>\n')


def build_mod(name, dest):
    """One mod as it ships: its src/ folder, the shared code it imports, and what it takes from src/shared besides:
    the orb clips when it shows orbs, the spinner and pulse when it shows work, and the chat's health pies, drawn
    here."""
    shutil.copytree(SRC / name, dest, ignore=SKIP)
    for source, inside in MOD_CORE.get(name, []):
        if (CORE / source).is_dir():
            shutil.copytree(CORE / source, dest / inside, ignore=SKIP, dirs_exist_ok=True)
        else:
            shutil.copy2(CORE / source, dest / inside)
    share_imports(dest)
    share_icons(name, dest)
    if (dest / 'orbs.js').is_file():
        share_orbs(name, dest)
    if (dest / 'working.js').is_file():
        shutil.copytree(SHARED / 'working', dest / 'working')
    if name == 'agent-chat':
        draw_pies(dest)
    if name == 'machine-sidebar':
        shutil.copytree(SHARED / 'rings', dest / 'stats' / 'rings')
        for icon in ('cpu.svg', 'ram.svg', 'gpu.svg', 'board.svg', 'usage.svg'):
            shutil.copy2(CORE / 'icons' / 'app' / icon, dest / 'stats' / icon)


def build(into):
    """Every listing's mods/ under `into` (a folder standing for the repository)."""
    for listing, mods in LISTINGS.items():
        for name in mods:
            build_mod(name, into / listing / 'mods' / name)


def files(folder):
    """A built mod's files, without the editor files and caches `herdr-app check` and Python leave (gitignored)."""
    junk = lambda p: p.name in ('gpui-kit.d.ts', 'jsconfig.json') or p.suffix in ('.pyc', '.error') or '__pycache__' in p.parts
    return {p.relative_to(folder).as_posix(): p for p in folder.rglob('*') if p.is_file() and not junk(p)} if folder.is_dir() else {}


def same(a, b):
    """Compared as committed: text without the line endings a checkout may add; vendored copies byte for byte."""
    x, y = a.read_bytes(), b.read_bytes()
    return x == y or (b'\0' not in x[:1024] and x.replace(b'\r\n', b'\n') == y.replace(b'\r\n', b'\n'))


def main():
    check = '--check' in sys.argv[1:]
    with tempfile.TemporaryDirectory() as directory:
        fresh = Path(directory)
        build(fresh)
        stale = []
        for listing in LISTINGS:
            want, have = files(fresh / listing / 'mods'), files(REPO / listing / 'mods')
            stale += [f'{listing}/mods/{name}' for name in sorted(set(want) | set(have))
                      if name not in want or name not in have or not same(want[name], have[name])]
        if check:
            if stale:
                print('Share folders out of date with src/ (run python scripts/package.py):\n  ' + '\n  '.join(stale[:20])
                      + (f'\n  ...and {len(stale) - 20} more' if len(stale) > 20 else ''), file=sys.stderr)
                sys.exit(1)
            print(f'Share folders match src/: {", ".join(LISTINGS)}')
            return
        for listing in LISTINGS:
            target = REPO / listing / 'mods'
            shutil.rmtree(target, ignore_errors=True)
            shutil.copytree(fresh / listing / 'mods', target)
        print(f'Built {", ".join(LISTINGS)}' + (f' ({len(stale)} files changed)' if stale else ' (no changes)'))


if __name__ == '__main__':
    main()
