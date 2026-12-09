import os
from pathlib import Path

import pytest

from researchmind.brain import Brain

NOTES = {
    "A.md": """---
tags: [ML, optim]
aliases: Note A
---
# Alpha

Links to [[B]], [[Ghost Idea]] and [[C#Details|see C]]. Tagged #muon.
Embeds a picture ![[diagram.png]] and a URL https://example.com/page#frag.

```python
x = "[[NotALink]]"  # #notatag
```
And `[[AlsoNot]]` inline code.
""",
    "Folder/B.md": "# Bee\n\nBack to [[A|the first note]] and onward to [[Folder/Deep/E]].\n#ml/optim\n",
    "C.md": "---\naliases: [Cee, Sea]\n---\n## Details\n\nNothing links out. Spectral radius lives here.\n",
    "D.md": "An orphan note about eigenvalues.\n",
    "Folder/Deep/E.md": "Mentions [[Ghost Idea]] too. #muon\n",
    ".obsidian/hidden.md": "Should never be indexed [[A]].\n",
}


def write_vault(root: Path, notes: dict[str, str]) -> None:
    for rel, text in notes.items():
        file = root / rel
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding="utf-8")


def touch_later(file: Path) -> None:
    """Bump the mtime explicitly; editing twice within a second can keep it unchanged."""
    st = file.stat()
    os.utime(file, (st.st_atime, st.st_mtime + 5))


@pytest.fixture
def vault(tmp_path: Path) -> Path:
    root = tmp_path / "vault"
    write_vault(root, NOTES)
    return root


@pytest.fixture
def brain(vault: Path) -> Brain:
    b = Brain(vault, db=":memory:")
    b.refresh()
    return b
