"""Parse Obsidian-flavoured Markdown: frontmatter, [[wikilinks]], #tags and headings."""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import PurePosixPath
from typing import Iterable

import yaml

FRONTMATTER_RE = re.compile(r"\A---[ \t]*\n(.*?\n)?---[ \t]*(?:\n|\Z)", re.DOTALL)
FENCED_CODE_RE = re.compile(r"^[ \t]*(```|~~~)[^\n]*\n.*?^[ \t]*\1[ \t]*$", re.DOTALL | re.MULTILINE)
INLINE_CODE_RE = re.compile(r"`[^`\n]+`")
COMMENT_RE = re.compile(r"%%.*?%%", re.DOTALL)
WIKILINK_RE = re.compile(r"(!?)\[\[([^\[\]|#]*)(?:#([^\[\]|]*))?(?:\|([^\[\]]*))?\]\]")
MD_LINK_URL_RE = re.compile(r"\]\([^)]*\)")
# A tag needs at least one non-digit, and must not follow a word char, "/" or "#" (URLs, headings).
TAG_RE = re.compile(r"(?<![\w/#&])#([\w/-]*[^\W\d][\w/-]*)")
HEADING_RE = re.compile(r"^#{1,6}[ \t]+(.+?)[ \t#]*$", re.MULTILINE)

ATTACHMENT_SUFFIXES = {
    ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".bmp", ".pdf", ".mp3", ".wav",
    ".ogg", ".m4a", ".mp4", ".webm", ".mov", ".canvas", ".excalidraw", ".base",
}


@dataclass(frozen=True)
class WikiLink:
    target: str
    heading: str | None = None
    alias: str | None = None
    embed: bool = False


@dataclass
class Note:
    path: str  # vault-relative, POSIX separators, ends in .md
    title: str
    body: str  # Markdown without the frontmatter
    frontmatter: dict = field(default_factory=dict)
    tags: list[str] = field(default_factory=list)
    aliases: list[str] = field(default_factory=list)
    links: list[WikiLink] = field(default_factory=list)
    headings: list[str] = field(default_factory=list)
    mtime: float = 0.0


def normalize_target(target: str) -> str:
    t = target.strip().replace("\\", "/")
    if t.lower().endswith(".md"):
        t = t[:-3]
    return t


def is_attachment(target: str) -> bool:
    return PurePosixPath(target).suffix.lower() in ATTACHMENT_SUFFIXES


def split_frontmatter(text: str) -> tuple[dict, str]:
    match = FRONTMATTER_RE.match(text)
    if not match:
        return {}, text
    try:
        data = yaml.safe_load(match.group(1) or "") or {}
    except yaml.YAMLError:
        data = {}
    if not isinstance(data, dict):
        data = {}
    return data, text[match.end():]


def _unique(items: Iterable[str]) -> list[str]:
    seen: dict[str, None] = {}
    for item in items:
        if item:
            seen.setdefault(item, None)
    return list(seen)


def _frontmatter_list(value, split_spaces: bool) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        pattern = r"[,\s]+" if split_spaces else r"\s*,\s*"
        return [v for v in re.split(pattern, value.strip()) if v]
    if isinstance(value, (list, tuple)):
        return [str(v).strip() for v in value if v is not None and str(v).strip()]
    return [str(value)]


def parse_note(text: str, path: str, mtime: float = 0.0) -> Note:
    frontmatter, body = split_frontmatter(text)

    # Links and tags inside code or %% comments %% don't count, as in Obsidian.
    visible = FENCED_CODE_RE.sub(" ", body)
    visible = INLINE_CODE_RE.sub(" ", visible)
    visible = COMMENT_RE.sub(" ", visible)

    links = []
    for match in WIKILINK_RE.finditer(visible):
        embed, target, heading, alias = match.groups()
        target = normalize_target(target or "")
        if not target or is_attachment(target):
            continue
        links.append(WikiLink(
            target=target,
            heading=(heading or "").strip() or None,
            alias=(alias or "").strip() or None,
            embed=bool(embed),
        ))

    # "[[#Heading]]" and "[text](#anchor)" would otherwise look like tags.
    tag_text = MD_LINK_URL_RE.sub(" ", WIKILINK_RE.sub(" ", visible))
    fm_tags = _frontmatter_list(frontmatter.get("tags", frontmatter.get("tag")), split_spaces=True)
    tags = _unique(
        [t.lstrip("#").lower() for t in fm_tags]
        + [m.group(1).lower() for m in TAG_RE.finditer(tag_text)]
    )

    aliases = _unique(_frontmatter_list(
        frontmatter.get("aliases", frontmatter.get("alias")), split_spaces=False,
    ))

    return Note(
        path=path,
        title=PurePosixPath(path).stem,
        body=body,
        frontmatter=frontmatter,
        tags=tags,
        aliases=aliases,
        links=links,
        headings=[m.group(1).strip() for m in HEADING_RE.finditer(visible)],
        mtime=mtime,
    )


class LinkResolver:
    """Turns a [[link target]] into a note path the way Obsidian does.

    A bare name matches a file name anywhere in the vault (falling back to
    frontmatter aliases); a name with a "/" matches a path, or the end of one.
    Ties go to the note nearest the vault root, then alphabetically.
    """

    def __init__(self, notes: Iterable[tuple[str, Iterable[str]]]):
        self.by_path: dict[str, str] = {}
        self.by_stem: dict[str, list[str]] = defaultdict(list)
        self.by_alias: dict[str, list[str]] = defaultdict(list)
        for path, aliases in notes:
            stem_path = path[:-3] if path.lower().endswith(".md") else path
            self.by_path[stem_path.lower()] = path
            self.by_stem[PurePosixPath(stem_path).name.lower()].append(path)
            for alias in aliases:
                self.by_alias[alias.lower()].append(path)

    def resolve(self, target: str) -> str | None:
        t = normalize_target(target).lower().strip("/")
        if not t:
            return None
        if t in self.by_path:
            return self.by_path[t]
        if "/" in t:
            matches = [p for key, p in self.by_path.items() if key.endswith("/" + t)]
        else:
            matches = self.by_stem.get(t) or self.by_alias.get(t) or []
        if not matches:
            return None
        return min(matches, key=lambda p: (p.count("/"), p))
