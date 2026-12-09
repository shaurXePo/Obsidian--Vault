"""SQLite index of the vault: notes, links, tags, aliases and a full-text search table."""

from __future__ import annotations

import json
import re
import sqlite3
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

from .config import db_path
from .notes import LinkResolver, Note, parse_note

SCHEMA = """
CREATE TABLE IF NOT EXISTS notes (
    path        TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    mtime       REAL NOT NULL,
    frontmatter TEXT NOT NULL,
    body        TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS links (
    src      TEXT NOT NULL,
    target   TEXT NOT NULL,
    heading  TEXT,
    alias    TEXT,
    embed    INTEGER NOT NULL DEFAULT 0,
    resolved TEXT
);
CREATE TABLE IF NOT EXISTS tags (
    path TEXT NOT NULL,
    tag  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS aliases (
    path  TEXT NOT NULL,
    alias TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS links_src      ON links(src);
CREATE INDEX IF NOT EXISTS links_resolved ON links(resolved);
CREATE INDEX IF NOT EXISTS tags_path      ON tags(path);
CREATE INDEX IF NOT EXISTS tags_tag       ON tags(tag);
CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
    title, body, path UNINDEXED, tokenize = 'unicode61 remove_diacritics 2'
);
"""


@dataclass
class RefreshResult:
    added: int = 0
    updated: int = 0
    removed: int = 0

    @property
    def changed(self) -> bool:
        return bool(self.added or self.updated or self.removed)


@dataclass
class SearchHit:
    path: str
    title: str
    snippet: str
    score: float


class VaultIndex:
    def __init__(self, vault: Path, db: Path | str | None = None):
        self.vault = Path(vault)
        if db is None:
            db = db_path(self.vault)
        if str(db) != ":memory:":
            Path(db).parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(db), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(SCHEMA)
        self._resolver: LinkResolver | None = None

    def close(self) -> None:
        self.conn.close()

    # ─── Keeping the index in sync with the files ───────────────

    def note_files(self) -> dict[str, Path]:
        files = {}
        for file in self.vault.rglob("*.md"):
            rel = file.relative_to(self.vault)
            if any(part.startswith(".") for part in rel.parts):
                continue  # .obsidian, .trash, .researchmind, ...
            if file.is_file():
                files[rel.as_posix()] = file
        return files

    def refresh(self) -> RefreshResult:
        """Re-read only the notes whose modification time changed."""
        result = RefreshResult()
        on_disk = self.note_files()
        stored = {r["path"]: r["mtime"] for r in self.conn.execute("SELECT path, mtime FROM notes")}

        with self.conn:
            for path in stored.keys() - on_disk.keys():
                self._delete(path)
                result.removed += 1
            for path, file in on_disk.items():
                try:
                    mtime = file.stat().st_mtime
                    if stored.get(path) == mtime:
                        continue
                    text = file.read_text(encoding="utf-8", errors="replace")
                except OSError:
                    continue  # vanished or unreadable; the next refresh sorts it out
                if path in stored:
                    self._delete(path)
                    result.updated += 1
                else:
                    result.added += 1
                self._insert(parse_note(text, path, mtime))
            if result.changed:
                self._resolve_links()
        return result

    def _insert(self, note: Note) -> None:
        c = self.conn
        c.execute(
            "INSERT INTO notes (path, title, mtime, frontmatter, body) VALUES (?, ?, ?, ?, ?)",
            (note.path, note.title, note.mtime, json.dumps(note.frontmatter, default=str), note.body),
        )
        c.executemany(
            "INSERT INTO links (src, target, heading, alias, embed) VALUES (?, ?, ?, ?, ?)",
            [(note.path, l.target, l.heading, l.alias, int(l.embed)) for l in note.links],
        )
        c.executemany("INSERT INTO tags (path, tag) VALUES (?, ?)", [(note.path, t) for t in note.tags])
        c.executemany("INSERT INTO aliases (path, alias) VALUES (?, ?)", [(note.path, a) for a in note.aliases])
        # Aliases and tags go in the heavily weighted title column so they rank like titles.
        searchable_title = " ".join([note.title, *note.aliases, *note.tags])
        c.execute(
            "INSERT INTO notes_fts (title, body, path) VALUES (?, ?, ?)",
            (searchable_title, note.body, note.path),
        )

    def _delete(self, path: str) -> None:
        for table, column in (("notes", "path"), ("links", "src"), ("tags", "path"),
                              ("aliases", "path"), ("notes_fts", "path")):
            self.conn.execute(f"DELETE FROM {table} WHERE {column} = ?", (path,))

    def _resolve_links(self) -> None:
        self._resolver = None
        resolver = self.resolver()
        rows = self.conn.execute("SELECT rowid, target FROM links").fetchall()
        self.conn.executemany(
            "UPDATE links SET resolved = ? WHERE rowid = ?",
            [(resolver.resolve(r["target"]), r["rowid"]) for r in rows],
        )

    def resolver(self) -> LinkResolver:
        if self._resolver is None:
            aliases = defaultdict(list)
            for r in self.conn.execute("SELECT path, alias FROM aliases"):
                aliases[r["path"]].append(r["alias"])
            paths = [r["path"] for r in self.conn.execute("SELECT path FROM notes")]
            self._resolver = LinkResolver((p, aliases[p]) for p in paths)
        return self._resolver

    # ─── Looking things up ──────────────────────────────────────

    def find(self, name: str) -> str | None:
        """A note path from a path, a title, or anything a [[link]] could say."""
        name = name.strip()
        if name.startswith("[[") and name.endswith("]]"):
            name = name[2:-2].split("|")[0].split("#")[0]
        for candidate in (name, f"{name}.md"):
            if self.conn.execute("SELECT 1 FROM notes WHERE path = ?", (candidate,)).fetchone():
                return candidate
        return self.resolver().resolve(name)

    def note(self, path: str) -> dict | None:
        row = self.conn.execute("SELECT * FROM notes WHERE path = ?", (path,)).fetchone()
        if row is None:
            return None
        return {
            "path": row["path"],
            "title": row["title"],
            "mtime": row["mtime"],
            "frontmatter": json.loads(row["frontmatter"]),
            "body": row["body"],
            "tags": self.tags_of(path),
        }

    def search(self, query: str, limit: int = 10) -> list[SearchHit]:
        terms = re.findall(r"\w+", query)
        if not terms:
            return []
        # Quoting every term keeps FTS5 syntax (C++, AND, quotes...) from breaking the query;
        # the trailing * makes each one a prefix match so "spec" finds "spectral".
        quoted = [f'"{t}"*' for t in terms]
        hits = self._match(" ".join(quoted), limit)
        if not hits and len(terms) > 1:
            hits = self._match(" OR ".join(quoted), limit)
        return hits

    def _match(self, fts_query: str, limit: int) -> list[SearchHit]:
        rows = self.conn.execute(
            """
            SELECT n.path, n.title,
                   snippet(notes_fts, 1, '«', '»', ' … ', 14) AS snippet,
                   bm25(notes_fts, 10.0, 1.0, 0.0) AS score
            FROM notes_fts JOIN notes n ON n.path = notes_fts.path
            WHERE notes_fts MATCH ?
            ORDER BY score
            LIMIT ?
            """,
            (fts_query, limit),
        ).fetchall()
        # «» marks matches (notes already use ** for bold); one line keeps lists readable.
        return [SearchHit(r["path"], r["title"], " ".join(r["snippet"].split()), -r["score"]) for r in rows]

    def outgoing(self, path: str) -> list[tuple[str, str | None]]:
        """(target as written, resolved path or None) for each distinct link in a note."""
        rows = self.conn.execute(
            "SELECT target, resolved FROM links WHERE src = ? ORDER BY rowid", (path,),
        )
        seen: dict[str, tuple[str, str | None]] = {}
        for r in rows:
            seen.setdefault((r["resolved"] or r["target"]).lower(), (r["target"], r["resolved"]))
        return list(seen.values())

    def backlinks(self, path: str) -> list[str]:
        rows = self.conn.execute(
            "SELECT DISTINCT src FROM links WHERE resolved = ? AND src != ? ORDER BY src", (path, path),
        )
        return [r["src"] for r in rows]

    def linking_to_unwritten(self, target: str) -> list[str]:
        rows = self.conn.execute(
            "SELECT DISTINCT src FROM links WHERE resolved IS NULL AND lower(target) = lower(?) ORDER BY src",
            (target,),
        )
        return [r["src"] for r in rows]

    def tags_of(self, path: str) -> list[str]:
        return [r["tag"] for r in self.conn.execute("SELECT tag FROM tags WHERE path = ? ORDER BY rowid", (path,))]

    def aliases_of(self, path: str) -> list[str]:
        return [r["alias"] for r in self.conn.execute("SELECT alias FROM aliases WHERE path = ? ORDER BY rowid", (path,))]

    def notes_tagged(self, tag: str, nested: bool = True) -> list[str]:
        """Notes with this tag; nested=True also includes child tags (#ml finds #ml/optim)."""
        tag = tag.lstrip("#").lower()
        if nested:
            escaped = tag.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            rows = self.conn.execute(
                "SELECT DISTINCT path FROM tags WHERE tag = ? OR tag LIKE ? ESCAPE '\\' ORDER BY path",
                (tag, escaped + "/%"),
            )
        else:
            rows = self.conn.execute("SELECT DISTINCT path FROM tags WHERE tag = ? ORDER BY path", (tag,))
        return [r["path"] for r in rows]

    def tag_counts(self) -> list[tuple[str, int]]:
        rows = self.conn.execute(
            "SELECT tag, COUNT(DISTINCT path) AS n FROM tags GROUP BY tag ORDER BY n DESC, tag",
        )
        return [(r["tag"], r["n"]) for r in rows]

    def recent(self, limit: int = 20, folder: str = "", tag: str = "") -> list[tuple[str, float]]:
        paths = None
        if tag:
            paths = set(self.notes_tagged(tag))
        folder = folder.strip("/")
        out = []
        for r in self.conn.execute("SELECT path, mtime FROM notes ORDER BY mtime DESC, path"):
            if folder and not r["path"].startswith(folder + "/"):
                continue
            if paths is not None and r["path"] not in paths:
                continue
            out.append((r["path"], r["mtime"]))
            if len(out) >= limit:
                break
        return out

    def hubs(self, limit: int = 10) -> list[tuple[str, int]]:
        rows = self.conn.execute(
            """
            SELECT resolved, COUNT(DISTINCT src) AS n FROM links
            WHERE resolved IS NOT NULL AND resolved != src
            GROUP BY resolved ORDER BY n DESC, resolved LIMIT ?
            """,
            (limit,),
        )
        return [(r["resolved"], r["n"]) for r in rows]

    def unwritten(self, limit: int = 10) -> list[tuple[str, int]]:
        """Notes that are linked to but don't exist yet, most wanted first."""
        rows = self.conn.execute(
            """
            SELECT MIN(target) AS target, COUNT(DISTINCT src) AS n FROM links
            WHERE resolved IS NULL GROUP BY lower(target) ORDER BY n DESC, target LIMIT ?
            """,
            (limit,),
        )
        return [(r["target"], r["n"]) for r in rows]

    def orphans(self) -> list[str]:
        rows = self.conn.execute(
            """
            SELECT path FROM notes n
            WHERE NOT EXISTS (SELECT 1 FROM links WHERE src = n.path AND resolved IS NOT NULL AND resolved != n.path)
              AND NOT EXISTS (SELECT 1 FROM links WHERE resolved = n.path AND src != n.path)
            ORDER BY path
            """,
        )
        return [r["path"] for r in rows]

    def all_notes(self) -> list[tuple[str, str]]:
        return [(r["path"], r["title"]) for r in self.conn.execute("SELECT path, title FROM notes ORDER BY path")]

    def all_links(self) -> list[tuple[str, str, str | None]]:
        return [(r["src"], r["target"], r["resolved"]) for r in self.conn.execute("SELECT src, target, resolved FROM links")]

    def all_tags(self) -> list[tuple[str, str]]:
        return [(r["path"], r["tag"]) for r in self.conn.execute("SELECT path, tag FROM tags")]

    def counts(self) -> dict[str, int]:
        one = lambda sql: self.conn.execute(sql).fetchone()[0]
        return {
            "notes": one("SELECT COUNT(*) FROM notes"),
            "links": one("SELECT COUNT(*) FROM links WHERE resolved IS NOT NULL"),
            "unwritten_links": one("SELECT COUNT(*) FROM links WHERE resolved IS NULL"),
            "tags": one("SELECT COUNT(DISTINCT tag) FROM tags"),
        }
