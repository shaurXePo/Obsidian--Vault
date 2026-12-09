"""Snapshot the brain as one JSON file for the web app (which can't read the vault)."""

from __future__ import annotations

import json
import re
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

from .brain import Brain
from .config import DAILY_FOLDER
from .graph import islands, related_notes
from .notes import parse_note

DAILY_NAME_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
LOG_HEADING_RE = re.compile(r"^##\s+Log\s*$")
LOG_ENTRY_RE = re.compile(r"^-\s+(?:(\d{1,2}:\d{2})\s+)?(.*)$")


def daily_log(body: str) -> list[dict]:
    """The "- HH:MM text" entries under "## Log", with indented continuation lines."""
    entries: list[dict] = []
    in_log = False
    for line in body.splitlines():
        if line.startswith("#"):
            in_log = bool(LOG_HEADING_RE.match(line))
            continue
        if not in_log or not line.strip():
            continue
        match = LOG_ENTRY_RE.match(line)
        if match:
            entries.append({"time": match.group(1), "text": match.group(2).strip()})
        elif entries and line.startswith((" ", "\t")):
            entries[-1]["text"] += "\n" + line.strip()
    return entries


def snapshot(brain: Brain, related_limit: int = 8) -> dict:
    brain.refresh()
    ix = brain.index
    g = brain.graph

    notes = []
    days: dict[str, dict] = defaultdict(lambda: {"daily": None, "log": [], "edited": []})
    for path, title in ix.all_notes():
        note = ix.note(path)
        parsed = parse_note(note["body"], path)  # body has no frontmatter; tags come from the index
        edited = datetime.fromtimestamp(note["mtime"])
        notes.append({
            "path": path,
            "title": title,
            "folder": str(PurePosixPath(path).parent) if "/" in path else "",
            "tags": note["tags"],
            "aliases": ix.aliases_of(path),
            "frontmatter": note["frontmatter"],
            "body": note["body"],
            "mtime": note["mtime"],
            "headings": parsed.headings,
            "links": [{"target": t, "resolved": r} for t, r in ix.outgoing(path)],
            "backlinks": ix.backlinks(path),
            "related": [
                {"path": r.path, "score": r.score, "reasons": r.reasons}
                for r in related_notes(ix, path, related_limit)
            ],
        })

        days[edited.strftime("%Y-%m-%d")]["edited"].append(path)
        parent = str(PurePosixPath(path).parent)
        if parent == DAILY_FOLDER and DAILY_NAME_RE.match(title):
            days[title]["daily"] = path
            days[title]["log"] = daily_log(note["body"])

    degree = dict(g.degree())
    graph = {
        "nodes": [
            {"id": n, "kind": data["kind"], "label": data["label"], "degree": degree.get(n, 0)}
            for n, data in g.nodes(data=True)
        ],
        "edges": [{"source": u, "target": v, "kind": k} for u, v, k in g.edges(data="kind")],
    }

    return {
        "version": 1,
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "notes": notes,
        "graph": graph,
        "tags": ix.tag_counts(),
        "overview": {
            "counts": ix.counts(),
            "hubs": ix.hubs(10),
            "unwritten": ix.unwritten(20),
            "orphans": ix.orphans(),
            "clusters": len([c for c in islands(g) if len(c) > 1]),
        },
        "timeline": [{"date": d, **days[d]} for d in sorted(days, reverse=True)],
    }


def export(brain: Brain, out: Path) -> dict:
    data = snapshot(brain)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, default=str), encoding="utf-8")
    tmp.replace(out)  # the web dev server never sees a half-written file
    return data
