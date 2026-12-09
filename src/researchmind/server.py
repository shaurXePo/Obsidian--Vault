"""MCP server: gives Claude (or any MCP client) your vault as long-term memory."""

from __future__ import annotations

import functools
from datetime import datetime
from pathlib import PurePosixPath

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations

from .brain import Brain
from .graph import islands

mcp = MCPServer(
    "researchmind",
    instructions=(
        "ResearchMind is the user's second brain: an Obsidian vault of Markdown notes joined by "
        "[[wikilinks]] and #tags, covering their projects, studies and daily work. Search it before "
        "answering questions about the user's own projects, notes or past work, and cite notes as "
        "[[Note Title]]. Write only when the user asks, except log_to_daily for a one-line summary "
        "of finished work when the user wants their work logged."
    ),
)

_brain: Brain | None = None

READ = ToolAnnotations(read_only_hint=True, open_world_hint=False)
# Writes only ever add: new files, or text appended to existing ones.
WRITE = ToolAnnotations(read_only_hint=False, destructive_hint=False, open_world_hint=False)


def tool(annotations: ToolAnnotations):
    """Register an MCP tool whose expected failures reach the model as readable errors.

    MCP hides the message of any exception except ToolError, so a missing note
    would otherwise show up only as "Error executing tool read_note".
    """
    def register(fn):
        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            try:
                return fn(*args, **kwargs)
            except (ValueError, FileExistsError, FileNotFoundError) as e:
                raise ToolError(str(e)) from e

        mcp.tool(annotations=annotations)(wrapper)
        return wrapper

    return register


def brain() -> Brain:
    global _brain
    if _brain is None:
        _brain = Brain()
    _brain.refresh()  # cheap: only re-reads files edited since the last call
    return _brain


def _link(path: str) -> str:
    return f"[[{PurePosixPath(path).stem}]]"


def _clamp(n: int, low: int = 1, high: int = 50) -> int:
    return max(low, min(high, n))


@tool(READ)
def search_notes(query: str, limit: int = 10) -> str:
    """Full-text search over every note. Titles, aliases and tags rank above body text;
    partial words match ("spec" finds "spectral"). Returns notes with a matching snippet."""
    hits = brain().index.search(query, _clamp(limit))
    if not hits:
        return f"No notes match '{query}'."
    lines = [f"{len(hits)} note(s) matching '{query}':", ""]
    for h in hits:
        lines.append(f"- {_link(h.path)} ({h.path})\n  {h.snippet.strip()}")
    return "\n".join(lines)


@tool(READ)
def read_note(note: str) -> str:
    """Read a whole note by title, path or [[link]], with its tags, the notes it links to,
    and its backlinks (notes that link to it)."""
    n = brain().read(note)
    outgoing = [f"{_link(r)}" if r else f"[[{t}]] (not written yet)" for t, r in n["outgoing"]]
    parts = [
        f"# {n['title']}",
        f"Path: {n['path']}",
        f"Modified: {datetime.fromtimestamp(n['mtime']):%Y-%m-%d %H:%M}",
        f"Tags: {', '.join('#' + t for t in n['tags']) or 'none'}",
        f"Links to: {', '.join(outgoing) or 'nothing'}",
        f"Linked from: {', '.join(_link(p) for p in n['backlinks']) or 'nothing'}",
        "",
        "---",
        n["text"],
    ]
    return "\n".join(parts)


@tool(READ)
def related_notes(note: str, limit: int = 10) -> str:
    """Notes most connected to this one through links, shared tags, shared unwritten
    links and two-step paths, each with the reasons it is related."""
    b = brain()
    path = b.resolve(note)
    related = b.related(path, _clamp(limit))
    if not related:
        return f"{_link(path)} has no connections yet. Add [[links]] or #tags to connect it."
    lines = [f"Notes related to {_link(path)}:", ""]
    for r in related:
        lines.append(f"- {_link(r.path)} (score {r.score}): {'; '.join(r.reasons)}")
    return "\n".join(lines)


@tool(READ)
def find_connection(from_note: str, to_note: str) -> str:
    """How two notes are connected: the shortest chain of links (or tags, if no link chain exists)."""
    b = brain()
    chain = b.connection(from_note, to_note)
    if chain is None:
        return f"No connection between '{from_note}' and '{to_note}' yet."
    steps = []
    for step in chain:
        if step["kind"] == "note":
            steps.append(_link(step["node"]))
        elif step["kind"] == "tag":
            steps.append(step["label"])
        else:
            steps.append(f"[[{step['label']}]] (not written yet)")
    return " → ".join(steps)


@tool(READ)
def list_notes(folder: str = "", tag: str = "", limit: int = 30) -> str:
    """List notes, most recently edited first, optionally only in a folder or with a tag
    (a tag also matches its child tags, so "ml" includes "ml/optimizers")."""
    rows = brain().index.recent(_clamp(limit, high=200), folder=folder, tag=tag)
    if not rows:
        return "No notes found."
    return "\n".join(f"- {_link(p)} ({p}, edited {datetime.fromtimestamp(m):%Y-%m-%d %H:%M})" for p, m in rows)


@tool(READ)
def vault_overview() -> str:
    """The shape of the whole vault: size, most-linked hub notes, tags, unwritten notes
    people link to, orphan notes and disconnected islands. Good first call to get oriented."""
    b = brain()
    ix = b.index
    c = ix.counts()
    groups = [g for g in islands(b.graph) if len(g) > 1]
    lines = [
        f"Vault: {b.vault}",
        f"{c['notes']} notes, {c['links']} links, {c['tags']} tags, {c['unwritten_links']} links to notes not written yet.",
        "",
        "Hub notes (most linked to): " + (", ".join(f"{_link(p)} ({n})" for p, n in ix.hubs(10)) or "none"),
        "Tags: " + (", ".join(f"#{t} ({n})" for t, n in ix.tag_counts()[:20]) or "none"),
        "Wanted (linked but not written): " + (", ".join(f"[[{t}]] ({n})" for t, n in ix.unwritten(10)) or "none"),
        "Orphans (no links in or out): " + (", ".join(_link(p) for p in ix.orphans()) or "none"),
        f"Linked clusters: {len(groups)}"
        + (" — largest: " + ", ".join(_link(p) for p in groups[0][:8]) if groups else ""),
    ]
    return "\n".join(lines)


@tool(WRITE)
def create_note(title: str, content: str, folder: str = "Inbox", tags: list[str] | None = None) -> str:
    """Create a new Markdown note. Never overwrites: fails if a note with that title exists.
    Use [[Note Title]] in content to link to other notes. Returns the new note's path."""
    path = brain().create_note(title, content, folder, tags)
    return f"Created {_link(path)} at {path}."


@tool(WRITE)
def append_to_note(note: str, text: str) -> str:
    """Add text to the end of an existing note, leaving what is already there untouched."""
    path = brain().append_to_note(note, text)
    return f"Appended to {_link(path)} ({path})."


@tool(WRITE)
def log_to_daily(text: str) -> str:
    """Add a timestamped entry under "## Log" in today's daily note (Daily/YYYY-MM-DD.md),
    creating the note if needed. For short records of what was done, decided or learned."""
    path = brain().log_to_daily(text)
    return f"Logged to {_link(path)}."


def main() -> None:
    mcp.run()  # stdio transport, which Claude Code uses for local servers


if __name__ == "__main__":
    main()
