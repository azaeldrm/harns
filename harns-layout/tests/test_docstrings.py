"""No comments in the layout's Python, only docstrings, as ESLint's harns/docstrings-only has it for JavaScript."""
import tokenize
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent


def comments(path):
    """A file's comments as (line, text), without its shebang."""
    with open(path, encoding="utf-8") as f:
        return [(t.start[0], t.string) for t in tokenize.generate_tokens(f.readline)
                if t.type == tokenize.COMMENT and not (t.start[0] == 1 and t.string.startswith("#!"))]


class Docstrings(unittest.TestCase):
    def test_no_comments(self):
        """What a docstring can't hold goes in RECIPE.md or the commit message. `# noqa` is for a lint rule."""
        files = [p for folder in ("src", "scripts", "tests") for p in (REPO / folder).rglob("*.py")]
        self.assertGreater(len(files), 20)
        found = [f"{p.relative_to(REPO).as_posix()}:{line} {text}" for p in files for line, text in comments(p) if not text.startswith("# noqa")]
        self.assertEqual(found, [], "move these into the docstring of the function, class or file")


if __name__ == "__main__":
    unittest.main()
