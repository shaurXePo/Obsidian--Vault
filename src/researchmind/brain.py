"""The brain: keeps the index fresh, answers questions and writes notes safely."""

from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path, PurePosixPath

import networkx as nx
import yaml

from .config import DAILY_FOLDER, INBOX_FOLDER, vault_path
from .graph import Related, build_graph, find_path, related_notes
from .index import RefreshResult, VaultIndex

# Characters Obsidian refuses in file names, or that break [[links]].
INVALID_TITLE_CHARS = re.compile(r'[\\/:*?"<>|#^\[\]]')
LOG_HEADING_RE = re.compile(r"^##\s+Log\s*$")


class NoteNotFound(ValueError):
    pass


class Brain:
    def __init__(self, vault: Path | None = None, db: Path | str | None = None):
        self.vault = Path(vault or vault_path()).resolve()
        if not self.vault.is_dir():
            raise FileNotFoundError(f"Vault folder not found: {self.vault}")
        self.index = VaultIndex(self.vault, db)
        self._graph: nx.Graph | None = None

    def refresh(self) -> RefreshResult:
        result = self.index.refresh()
        if result.changed:
            self._graph = None
        return result

    @property
    def graph(self) -> nx.Graph:
        if self._graph is None:
            self._graph = build_graph(self.index)
        return self._graph

    # ─── Reading ────────────────────────────────────────────────

    def resolve(self, name: str) -> str:
        path = self.index.find(name)
        if path is None:
            raise NoteNotFound(f"No note matches '{name}'. Try search_notes to find it.")
        return path

    def read(self, name: str) -> dict:
        path = self.resolve(name)
        note = self.index.note(path)
        note["text"] = (self.vault / path).read_text(encoding="utf-8", errors="replace")
        note["outgoing"] = self.index.outgoing(path)
        note["backlinks"] = self.index.backlinks(path)
        return note

    def related(self, name: str, limit: int = 10) -> list[Related]:
        return related_notes(self.index, self.resolve(name), limit)

    def connection(self, a: str, b: str) -> list[dict] | None:
        return find_path(self.graph, self.resolve(a), self.resolve(b))

    # ─── Writing ────────────────────────────────────────────────

    def _safe_folder(self, folder: str) -> Path:
        raw = folder.strip().replace("\\", "/")
        rel = PurePosixPath(raw.rstrip("/") or ".")
        if (rel.is_absolute() or raw.startswith("~") or ".." in rel.parts
                or any(p.startswith(".") for p in rel.parts)):
            raise ValueError(f"Folder must be a plain folder inside the vault, got '{folder}'.")
        target = (self.vault / rel).resolve()
        if not target.is_relative_to(self.vault):
            raise ValueError(f"Folder '{folder}' points outside the vault.")
        return target

    def create_note(self, title: str, content: str, folder: str = INBOX_FOLDER,
                    tags: list[str] | None = None, now: datetime | None = None) -> str:
        clean = re.sub(r"\s+", " ", INVALID_TITLE_CHARS.sub(" ", title)).strip().strip(".")
        if not clean:
            raise ValueError("The title is empty once characters Obsidian can't use in file names are removed.")
        self.refresh()
        existing = self.index.resolver().by_stem.get(clean.lower())
        if existing:
            # Two notes with one name would make [[links]] to it ambiguous.
            raise FileExistsError(f"A note called '{clean}' already exists ({existing[0]}). Use append_to_note instead.")

        directory = self._safe_folder(folder)
        file = directory / f"{clean}.md"
        frontmatter = {"created": (now or datetime.now()).strftime("%Y-%m-%d %H:%M"), "source": "researchmind"}
        clean_tags = [t.lstrip("#").strip() for t in tags or [] if t.lstrip("#").strip()]
        if clean_tags:
            frontmatter["tags"] = clean_tags
        text = "---\n" + yaml.safe_dump(frontmatter, sort_keys=False, allow_unicode=True) + "---\n\n" + content.strip() + "\n"

        directory.mkdir(parents=True, exist_ok=True)
        with open(file, "x", encoding="utf-8") as f:  # "x" never overwrites
            f.write(text)
        self.refresh()
        return file.relative_to(self.vault).as_posix()

    def append_to_note(self, name: str, text: str) -> str:
        path = self.resolve(name)
        file = self.vault / path
        current = file.read_text(encoding="utf-8", errors="replace")
        separator = "" if current.endswith("\n\n") else ("\n" if current.endswith("\n") else "\n\n")
        with open(file, "a", encoding="utf-8") as f:
            f.write(separator + text.strip() + "\n")
        self.refresh()
        return path

    def log_to_daily(self, text: str, now: datetime | None = None) -> str:
        """Add a timestamped line under "## Log" in today's daily note, creating it if needed."""
        now = now or datetime.now()
        day = now.strftime("%Y-%m-%d")
        file = self._safe_folder(DAILY_FOLDER) / f"{day}.md"
        entry = f"- {now.strftime('%H:%M')} " + "\n  ".join(line.strip() for line in text.strip().splitlines())

        lines = file.read_text(encoding="utf-8").splitlines() if file.exists() else [f"# {day}", "", "## Log"]
        log_at = next((i for i, line in enumerate(lines) if LOG_HEADING_RE.match(line)), None)
        if log_at is None:
            lines += ["", "## Log", entry]
        else:
            end = next((i for i in range(log_at + 1, len(lines)) if lines[i].startswith("#")), len(lines))
            while end > log_at + 1 and not lines[end - 1].strip():
                end -= 1  # keep the blank line before the next heading
            lines.insert(end, entry)

        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text("\n".join(lines) + "\n", encoding="utf-8")
        self.refresh()
        return file.relative_to(self.vault).as_posix()
