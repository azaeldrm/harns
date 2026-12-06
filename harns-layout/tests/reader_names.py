"""The session reader is one program made of the files in readers/, joined: every name it uses is defined in one of them,
and none is defined in two, where the later file's would silently replace the earlier one's in both."""
import ast, builtins, sys
from reader_bundle import parts, source

tree = ast.parse(source())
defined = set(dir(builtins))
for node in ast.walk(tree):
    if isinstance(node, (ast.FunctionDef, ast.ClassDef)): defined.add(node.name)
    elif isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store): defined.add(node.id)
    elif isinstance(node, ast.arg): defined.add(node.arg)
    elif isinstance(node, (ast.Import, ast.ImportFrom)): defined.update((a.asname or a.name).split(".")[0] for a in node.names)
    elif isinstance(node, ast.ExceptHandler) and node.name: defined.add(node.name)
used = {(n.id, n.lineno) for n in ast.walk(tree) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load)}
missing = sorted({name for name, _ in used if name not in defined})
print(("PASS" if not missing else "FAIL") + " every name the session reader uses is defined somewhere in it" + ("" if not missing else ": " + ", ".join(missing)))

def top_names(text):
    """The functions, classes, imports and variables a file defines at its top level."""
    for node in ast.parse(text).body:
        if isinstance(node, (ast.FunctionDef, ast.ClassDef)): yield node.name
        elif isinstance(node, (ast.Import, ast.ImportFrom)): yield from ((a.asname or a.name).split(".")[0] for a in node.names)
        elif isinstance(node, (ast.Assign, ast.AnnAssign, ast.AugAssign)):
            yield from (n.id for n in ast.walk(node) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store))

owners = {}
for file, text in parts():
    for name in set(top_names(text)): owners.setdefault(name, []).append(file)
twice = [f"{name} ({', '.join(files)})" for name, files in sorted(owners.items()) if len(files) > 1]
print(("PASS" if not twice else "FAIL") + " no name is defined by two readers (what both use goes in common.py)" + ("" if not twice else ": " + "; ".join(twice)))
sys.exit(1 if missing or twice else 0)
