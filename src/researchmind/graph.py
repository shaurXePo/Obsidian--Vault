"""Knowledge-graph view of the vault: notes, unwritten notes and tags as one graph."""

from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import PurePosixPath

import networkx as nx

from .index import VaultIndex


def ghost_node(target: str) -> str:
    return f"ghost:{target.lower()}"


def tag_node(tag: str) -> str:
    return f"tag:{tag}"


def build_graph(index: VaultIndex) -> nx.Graph:
    """Undirected graph. Note nodes are paths; ghost and tag nodes carry a prefix."""
    g = nx.Graph()
    for path, title in index.all_notes():
        g.add_node(path, kind="note", label=title)
    for src, target, resolved in index.all_links():
        if resolved == src:
            continue
        dst = resolved or ghost_node(target)
        if dst not in g:
            g.add_node(dst, kind="ghost", label=target)
        g.add_edge(src, dst, kind="link")
    for path, tag in index.all_tags():
        node = tag_node(tag)
        if node not in g:
            g.add_node(node, kind="tag", label=f"#{tag}")
        g.add_edge(path, node, kind="tag")
    return g


def find_path(g: nx.Graph, a: str, b: str) -> list[dict] | None:
    """Shortest chain of notes/tags from a to b. Prefers links; tags only if needed."""
    links_only = g.edge_subgraph((u, v) for u, v, k in g.edges(data="kind") if k == "link")
    for graph in (links_only, g):
        try:
            nodes = nx.shortest_path(graph, a, b)
        except (nx.NetworkXNoPath, nx.NodeNotFound):
            continue
        return [{"node": n, **g.nodes[n]} for n in nodes]
    return None


def islands(g: nx.Graph) -> list[list[str]]:
    """Groups of notes linked to each other but not to the rest, largest first."""
    notes = [n for n, kind in g.nodes(data="kind") if kind == "note"]
    links = g.edge_subgraph((u, v) for u, v, k in g.edges(data="kind") if k == "link")
    sub = nx.Graph()
    sub.add_nodes_from(notes)
    sub.add_edges_from((u, v) for u, v in links.edges() if u in sub and v in sub)
    groups = [sorted(c) for c in nx.connected_components(sub)]
    return sorted(groups, key=lambda c: (-len(c), c[0]))


@dataclass
class Related:
    path: str
    score: float
    reasons: list[str] = field(default_factory=list)


def _title(path: str) -> str:
    return PurePosixPath(path).stem


def related_notes(index: VaultIndex, path: str, limit: int = 10) -> list[Related]:
    """Rank other notes by how strongly they connect to this one, and say why."""
    scores: dict[str, float] = defaultdict(float)
    reasons: dict[str, list[str]] = defaultdict(list)

    def add(p: str, weight: float, reason: str) -> None:
        if p == path:
            return
        scores[p] += weight
        if reason not in reasons[p]:
            reasons[p].append(reason)

    outgoing = index.outgoing(path)
    out = {r for _, r in outgoing if r and r != path}
    back = set(index.backlinks(path))
    direct = out | back

    for p in direct:
        if p in out and p in back:
            add(p, 1.5, "links both ways")
        elif p in out:
            add(p, 1.0, "this note links to it")
        else:
            add(p, 1.0, "it links to this note")

    # Two steps away through a note both are connected to. A hub such as Home
    # links to everything, so going through it says little: weight by rarity.
    for mid in direct:
        neighbours = {r for _, r in index.outgoing(mid) if r} | set(index.backlinks(mid))
        weight = 0.6 / math.log2(1 + len(neighbours))
        for p in neighbours - direct:
            add(p, weight, f"via [[{_title(mid)}]]")

    for target, resolved in outgoing:
        if resolved is None:
            for p in index.linking_to_unwritten(target):
                add(p, 0.5, f"both mention [[{target}]] (not written yet)")

    for tag in index.tags_of(path):
        members = index.notes_tagged(tag, nested=False)
        # Rare tags say more than tags on everything.
        weight = 0.6 / math.log2(1 + len(members))
        for p in members:
            add(p, weight, f"shares #{tag}")

    ranked = sorted(scores, key=lambda p: (-scores[p], p))[:limit]
    return [Related(p, round(scores[p], 2), reasons[p][:3]) for p in ranked]
