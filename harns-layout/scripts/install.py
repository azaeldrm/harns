import json, os, re, shutil, subprocess, sys, time
from pathlib import Path

LAYOUT = 'harns'
SHARE = Path('layouts') / LAYOUT
CHAT = 'agent-chat'
RENAMED = {
    'harness-chrome': 'harns-chrome', 'harness-tabs': 'harns-tabs', 'harness-settings': 'harns-settings',
    'harness-simulator': 'emulator', 'workspace-status-machine': 'harns-status',
    'machine-agents': 'machine-sidebar', 'harness-files': 'markdown-files', 'herdr-chat': 'agent-chat',
    'harns-emulator': 'emulator',
}
RETIRED = [*RENAMED, 'harness-pane', 'machine-stats', 'machine-metrics', 'machine-new-menu']
OLD_CACHES = ['cache/harness-files', 'cache/harness-simulator', 'cache/harns-emulator', 'cache/herdr-chat']


def fail(message):
    print(f'error: {message}', file=sys.stderr)
    sys.exit(1)


def find_app():
    app = shutil.which('herdr-app')
    if not app and os.name == 'nt' and os.environ.get('LOCALAPPDATA'):
        candidate = Path(os.environ['LOCALAPPDATA']) / 'Programs' / 'herdr-app' / 'herdr-app.exe'
        if candidate.exists():
            app = str(candidate)
    if not app:
        fail('herdr-app was not found. Install the Herdr app first.')
    return app


def herdr_home():
    configured = os.environ.get('HERDR_APP_HOME')
    return Path(configured) if configured else Path.home() / '.config' / 'herdr-app'


def same_folder(repo, home):
    try:
        return home.exists() and os.path.samefile(repo, home)
    except OSError:
        return False


def copy_tree(source, target):
    target.mkdir(parents=True, exist_ok=True)
    shutil.copytree(source, target, dirs_exist_ok=True)


def merge_programs(ours_path, theirs_path):
    ours = json.loads(ours_path.read_text(encoding='utf-8-sig'))
    if not theirs_path.exists():
        shutil.copy2(ours_path, theirs_path)
        return
    theirs = json.loads(theirs_path.read_text(encoding='utf-8-sig'))
    programs = theirs.get('programs')
    if not isinstance(programs, dict):
        programs = theirs['programs'] = {}
    for name, fields in ours.get('programs', {}).items():
        entry = programs.get(name)
        if not isinstance(entry, dict):
            entry = programs[name] = {}
        entry.update(fields)
    temp = theirs_path.with_suffix('.json.tmp')
    temp.write_text(json.dumps(theirs, indent=2) + '\n', encoding='utf-8')
    temp.replace(theirs_path)


TOGGLE_RIGHT = {'command': 'layout.toggle', 'args': {'id': 'right'}}
RENAMED_COMMANDS = {'harns-tabs.toggle-files': TOGGLE_RIGHT, 'harns-tabs.toggle-right': TOGGLE_RIGHT}
TERMINAL_KEYS = {'ctrl-b': 'terminal'}


def merge_keys(ours_path, theirs_path, backup):
    """Adds the layout's keys to keys.json's layout section, each only where that keystroke isn't bound there yet, and
    moves a keystroke still bound to a command since replaced (RENAMED_COMMANDS) to what replaced it. TERMINAL_KEYS go
    to the terminal section the same way, so a layout key like Ctrl+B still reaches the program in a focused terminal.
    Returns the keystrokes added or moved, or None when keys.json doesn't exist (Herdr writes it on its first start)."""
    if not theirs_path.exists():
        return None
    theirs = json.loads(theirs_path.read_text(encoding='utf-8-sig'))
    section = theirs.get(f'layout:{LAYOUT}')
    if not isinstance(section, dict):
        section = theirs[f'layout:{LAYOUT}'] = {}
    terminal = theirs.get('terminal')
    if not isinstance(terminal, dict):
        terminal = theirs['terminal'] = {}
    ours = json.loads(ours_path.read_text(encoding='utf-8-sig'))
    added = [key for key in ours if key not in section]
    passed = [key for key in TERMINAL_KEYS if key not in terminal]
    named = lambda binding: binding.get('command') if isinstance(binding, dict) and not binding.get('args') else binding
    renamed = [key for key, binding in section.items() if isinstance(named(binding), str) and named(binding) in RENAMED_COMMANDS]
    if not added and not renamed and not passed:
        return added
    shutil.copy2(theirs_path, backup)
    for key in added:
        section[key] = ours[key]
    for key in passed:
        terminal[key] = TERMINAL_KEYS[key]
    for key in renamed:
        section[key] = RENAMED_COMMANDS[named(section[key])]
    temp = theirs_path.with_suffix('.json.tmp')
    temp.write_text(json.dumps(theirs, indent=2) + '\n', encoding='utf-8')
    temp.replace(theirs_path)
    return added + renamed + [f'{key} (terminal)' for key in passed]


def back_up_if_changed(target, new, backup):
    """Keeps a copy of `target` as `backup` before `new` replaces it, only when their contents differ."""
    if not target.exists():
        return False
    if target.read_bytes().replace(b'\r\n', b'\n') == new.read_bytes().replace(b'\r\n', b'\n'):
        return False
    shutil.copy2(target, backup)
    return True


def write_layout(new, target):
    """Writes the layout `new` as `target`, keeping the theme the installed one wears: harns puts the chosen colours on as
    it starts, which an install beside an open Herdr doesn't make it do."""
    shutil.copy2(new, target.with_suffix('.json.tmp'))
    try:
        theme = json.loads(target.read_text(encoding='utf-8-sig')).get('theme')
    except (OSError, ValueError, AttributeError):
        theme = None
    if theme:
        layout = json.loads(new.read_text(encoding='utf-8-sig'))
        if layout.get('theme') != theme:
            target.with_suffix('.json.tmp').write_text(json.dumps({**layout, 'theme': theme}, indent=2) + '\n', encoding='utf-8')
    target.with_suffix('.json.tmp').replace(target)


def used_elsewhere(home, name):
    """Whether another installed layout still uses the mod (its own herdr-chat layout, say): that one keeps it."""
    pattern = re.compile(r'"mod":\s*"' + re.escape(name) + '"')
    return any(pattern.search(p.read_text(encoding='utf-8', errors='ignore'))
               for p in (home / 'layouts').glob('*.json') if p.name != f'{LAYOUT}.json')


def retire(home):
    """Removes the mods older harns installs added that harns no longer has, unless another installed layout still uses
    one, and the caches only they wrote (a file still in use, like a running dock helper, stays until the next run).
    Returns the mods removed."""
    removed = [name for name in RETIRED if (home / 'mods' / name).is_dir() and not used_elsewhere(home, name)]
    for name in removed:
        shutil.rmtree(home / 'mods' / name)
    for cache in OLD_CACHES:
        shutil.rmtree(home / cache, ignore_errors=True)
    return removed


def carry_over(home, backup):
    """Moves a renamed mod's saved state to its new name, where the new one has none yet, and points keys.json's
    bindings at the new names (keeping a copy of keys.json first, as `backup`). Returns what it moved and rebound."""
    moved = []
    olds = sorted((old for old in RENAMED if (home / 'data' / old).is_dir()),
                  key=lambda old: (home / 'data' / old).stat().st_mtime, reverse=True)
    for old in olds:
        new = RENAMED[old]
        if not (home / 'data' / new).exists():
            shutil.copytree(home / 'data' / old, home / 'data' / new)
            moved.append(f'{old} -> {new}')
    rebound = []
    keys_path = home / 'keys.json'
    if keys_path.exists():
        keys = json.loads(keys_path.read_text(encoding='utf-8-sig'))

        def rename(action):
            """"machine-agents.next-machine" (or {"action": ...}) names the old mod."""
            if isinstance(action, dict):
                return {**action, 'action': rename(action.get('action'))} if 'action' in action else action
            if isinstance(action, str) and '.' in action and action.split('.', 1)[0] in RENAMED:
                mod, command = action.split('.', 1)
                rebound.append(action)
                return f'{RENAMED[mod]}.{command}'
            return action

        for section in keys.values():
            if isinstance(section, dict):
                for stroke, action in list(section.items()):
                    section[stroke] = rename(action)
        if rebound:
            shutil.copy2(keys_path, backup)
            temp = keys_path.with_suffix('.json.tmp')
            temp.write_text(json.dumps(keys, indent=2) + '\n', encoding='utf-8')
            temp.replace(keys_path)
    return moved, rebound


def main():
    switch = '--no-switch' not in sys.argv[1:]
    chat = '--no-chat' not in sys.argv[1:]
    repo = Path(__file__).resolve().parent.parent
    share = repo / SHARE
    home = herdr_home()
    app = find_app()

    if subprocess.run([sys.executable, str(repo / 'scripts' / 'package.py')]).returncode != 0:
        fail('Building the share folders failed (scripts/package.py).')
    mods = sorted(p.name for p in (share / 'mods').iterdir() if p.is_dir() and (chat or p.name != CHAT))

    if not same_folder(repo, home):
        stamp = time.strftime('%Y%m%d-%H%M%S')
        for mod in mods:
            copy_tree(share / 'mods' / mod, home / 'mods' / mod)
        moved, rebound = carry_over(home, home / f'keys.json.before-install-{stamp}')
        if moved:
            print(f'Kept renamed mods\' saved state: {", ".join(moved)}')
        if rebound:
            print(f'Pointed keys at the renamed mods: {", ".join(rebound)}')
        removed = retire(home)
        if removed:
            print(f'Removed mods harns no longer uses: {", ".join(removed)}')
        (home / 'themes').mkdir(parents=True, exist_ok=True)
        for theme in sorted((share / 'themes').glob('*.json')):
            shutil.copy2(theme, home / 'themes' / theme.name)
        copy_tree(share / 'brand-assets', home / 'brand-assets')

        layouts = home / 'layouts'
        layouts.mkdir(parents=True, exist_ok=True)
        layout_target = layouts / f'{LAYOUT}.json'
        back_up_if_changed(layout_target, share / 'layouts' / f'{LAYOUT}.json',
                           layouts / f'{LAYOUT}.json.before-install-{stamp}')
        shutil.copy2(share / 'layouts' / f'{LAYOUT}.svg', layouts / f'{LAYOUT}.svg')
        (layouts / f'{LAYOUT}.png').unlink(missing_ok=True)
        write_layout(share / 'layouts' / f'{LAYOUT}.json', layout_target)

        merge_programs(share / 'programs.json', home / 'programs.json')

        added = merge_keys(share / 'layouts' / f'{LAYOUT}.keys.json', home / 'keys.json', home / f'keys.json.before-install-{stamp}')
        if added is None:
            print(f'note: {home / "keys.json"} does not exist yet. Open Herdr once, then run this again for the layout\'s keys.')
        elif added:
            print(f'Added the layout\'s keys to keys.json: {", ".join(added)}')

    checked = mods + ([CHAT] if CHAT not in mods and (home / 'mods' / CHAT).is_dir() else [])
    for mod in checked:
        result = subprocess.run([app, 'check', str(home / 'mods' / mod)], capture_output=True, text=True)
        if result.returncode != 0:
            print(result.stdout + result.stderr, file=sys.stderr)
            fail(f'herdr-app check failed for mods/{mod}')
    print(f'Checked {len(checked)} mods in {home / "mods"}')

    layout = (share / 'layouts' / f'{LAYOUT}.json').read_text(encoding='utf-8')
    needed = sorted(set(re.findall(r'"mod":\s*"([^"]+)"', layout)))
    missing = [mod for mod in needed if not (home / 'mods' / mod).is_dir()]
    if missing:
        where = f' {CHAT} is installed without --no-chat.' if CHAT in missing else ''
        if any(mod != CHAT for mod in missing):
            where += ' The others are Herdr\'s own: open Herdr once so it writes them.'
        print('warning: the layout also uses mods that are not installed: ' + ', '.join(missing) + '.' + where +
              ' Install them, then run this again. Not switching, or the layout would show errors in their place.',
              file=sys.stderr)

    if switch and not missing:
        if subprocess.run([app, 'do', 'layout.switch', '--name', LAYOUT], stdout=subprocess.DEVNULL).returncode != 0:
            fail(f'Switching to the {LAYOUT} layout failed.')
        print(f'Switched to {LAYOUT}. ctrl-shift-l switches back.')

    status = subprocess.run([app, 'status'], capture_output=True, text=True)
    print(status.stdout.strip() or status.stderr.strip())


if __name__ == '__main__':
    main()
