// Builds a BrainData (links, backlinks, graph, related notes, overview) from raw notes.
// A TypeScript port of graph.py / index.py / export.py, so the vault snapshot and uploaded
// papers can be merged into one graph on the server without re-running the Python exporter.
// Pure: no I/O, so the preview page can bundle it too.
import { Resolver, normalizeTarget } from "./links";
import type { BrainData, GraphEdge, GraphNode, Note, RawNote, RelatedNote, TimelineDay } from "./types";

const FENCED_CODE = /^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm;
const INLINE_CODE = /`[^`\n]+`/g;
const COMMENT = /%%[\s\S]*?%%/g;
const WIKILINK = /(!?)\[\[([^\[\]|#]*)(?:#([^\[\]|]*))?(?:\|([^\[\]]*))?\]\]/g;
const HEADING = /^#{1,6}[ \t]+(.+?)[ \t#]*$/gm;
const ATTACHMENT = /\.(png|jpe?g|gif|svg|webp|bmp|pdf|mp3|mp4|webm|wav|ogg|m4a|mov|canvas|excalidraw)$/i;

function visibleText(body: string): string {
  return body.replace(FENCED_CODE, " ").replace(INLINE_CODE, " ").replace(COMMENT, " ");
}

/** Link targets in a Markdown body, as parse_note finds them (code and %% comments %% ignored). */
export function parseLinks(body: string): string[] {
  const out: string[] = [];
  for (const m of visibleText(body).matchAll(WIKILINK)) {
    const target = normalizeTarget(m[2] ?? "");
    if (target && !ATTACHMENT.test(target)) out.push(target);
  }
  return out;
}

export function parseHeadings(body: string): string[] {
  return [...visibleText(body).matchAll(HEADING)].map((m) => m[1].trim());
}

/** Turns a note from brain.json back into a raw note, keeping its links as written. */
export function toRaw(note: Note): RawNote {
  const { path, title, folder, tags, aliases, frontmatter, body, mtime, headings } = note;
  return { path, title, folder, tags, aliases, frontmatter, body, mtime, headings, links: note.links.map((l) => l.target) };
}

const ghostId = (target: string) => `ghost:${target.toLowerCase()}`;
const tagId = (tag: string) => `tag:${tag}`;

export function buildBrain(raw: RawNote[], opts: { generated?: string; timeline?: TimelineDay[]; relatedLimit?: number } = {}): BrainData {
  const resolver = new Resolver(raw);
  const paths = new Set(raw.map((n) => n.path));

  // Distinct outgoing links per note, keyed like index.outgoing (resolved path, else target).
  const outgoing = new Map<string, { target: string; resolved: string | null }[]>();
  for (const n of raw) {
    const seen = new Map<string, { target: string; resolved: string | null }>();
    for (const target of n.links) {
      const resolved = resolver.resolve(target);
      const key = (resolved ?? target).toLowerCase();
      if (!seen.has(key)) seen.set(key, { target, resolved });
    }
    outgoing.set(n.path, [...seen.values()]);
  }

  const backlinks = new Map<string, Set<string>>();
  const unwrittenFrom = new Map<string, { target: string; srcs: Set<string> }>();
  for (const [src, links] of outgoing) {
    for (const { target, resolved } of links) {
      if (resolved && resolved !== src) {
        if (!backlinks.has(resolved)) backlinks.set(resolved, new Set());
        backlinks.get(resolved)!.add(src);
      } else if (!resolved) {
        const key = target.toLowerCase();
        const entry = unwrittenFrom.get(key) ?? { target, srcs: new Set<string>() };
        if (target < entry.target) entry.target = target;
        entry.srcs.add(src);
        unwrittenFrom.set(key, entry);
      }
    }
  }

  const tagMembers = new Map<string, Set<string>>();
  for (const n of raw) for (const t of n.tags) {
    if (!tagMembers.has(t)) tagMembers.set(t, new Set());
    tagMembers.get(t)!.add(n.path);
  }

  /* ---- graph ---- */
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const addEdge = (a: string, b: string, kind: GraphEdge["kind"]) => {
    const key = a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
    if (!edges.has(key)) edges.set(key, { source: a, target: b, kind });
  };
  for (const n of raw) nodes.set(n.path, { id: n.path, kind: "note", label: n.title, degree: 0 });
  for (const [src, links] of outgoing) {
    for (const { target, resolved } of links) {
      if (resolved === src) continue;
      const dst = resolved ?? ghostId(target);
      if (!nodes.has(dst)) nodes.set(dst, { id: dst, kind: "ghost", label: target, degree: 0 });
      addEdge(src, dst, "link");
    }
  }
  for (const n of raw) for (const t of n.tags) {
    const id = tagId(t);
    if (!nodes.has(id)) nodes.set(id, { id, kind: "tag", label: `#${t}`, degree: 0 });
    addEdge(n.path, id, "tag");
  }
  for (const e of edges.values()) {
    nodes.get(e.source)!.degree++;
    nodes.get(e.target)!.degree++;
  }

  /* ---- related notes (port of related_notes) ---- */
  const outResolved = (p: string) => new Set((outgoing.get(p) ?? []).map((l) => l.resolved).filter((r): r is string => !!r && r !== p));
  const back = (p: string) => backlinks.get(p) ?? new Set<string>();
  const title = (p: string) => (p.split("/").pop() ?? p).replace(/\.md$/i, "");

  function related(path: string, limit: number): RelatedNote[] {
    const scores = new Map<string, number>();
    const reasons = new Map<string, string[]>();
    const add = (p: string, w: number, reason: string) => {
      if (p === path || !Number.isFinite(w)) return;
      scores.set(p, (scores.get(p) ?? 0) + w);
      const r = reasons.get(p) ?? [];
      if (!r.includes(reason)) r.push(reason);
      reasons.set(p, r);
    };
    const out = outResolved(path);
    const bk = back(path);
    const direct = new Set([...out, ...bk]);
    for (const p of direct) {
      if (out.has(p) && bk.has(p)) add(p, 1.5, "links both ways");
      else if (out.has(p)) add(p, 1.0, "this note links to it");
      else add(p, 1.0, "it links to this note");
    }
    for (const mid of direct) {
      const nb = new Set([...(outgoing.get(mid) ?? []).map((l) => l.resolved).filter((r): r is string => !!r), ...back(mid)]);
      const w = 0.6 / Math.log2(1 + Math.max(nb.size, 1));
      for (const p of nb) if (!direct.has(p)) add(p, w, `via [[${title(mid)}]]`);
    }
    for (const { target, resolved } of outgoing.get(path) ?? []) {
      if (resolved) continue;
      for (const p of unwrittenFrom.get(target.toLowerCase())?.srcs ?? []) add(p, 0.5, `both mention [[${target}]] (not written yet)`);
    }
    for (const t of raw.find((n) => n.path === path)?.tags ?? []) {
      const members = tagMembers.get(t) ?? new Set<string>();
      const w = 0.6 / Math.log2(1 + Math.max(members.size, 1));
      for (const p of members) add(p, w, `shares #${t}`);
    }
    return [...scores.keys()]
      .sort((a, b) => scores.get(b)! - scores.get(a)! || (a < b ? -1 : 1))
      .slice(0, limit)
      .map((p) => ({ path: p, score: Math.round(scores.get(p)! * 100) / 100, reasons: reasons.get(p)!.slice(0, 3) }));
  }

  const limit = opts.relatedLimit ?? 8;
  const notes: Note[] = raw.map((n) => ({
    path: n.path,
    title: n.title,
    folder: n.folder,
    tags: n.tags,
    aliases: n.aliases,
    frontmatter: n.frontmatter,
    body: n.body,
    mtime: n.mtime,
    headings: n.headings,
    links: outgoing.get(n.path)!,
    backlinks: [...back(n.path)].sort(),
    related: related(n.path, limit),
  }));

  /* ---- overview ---- */
  const hubs = [...backlinks]
    .map(([p, srcs]) => [p, srcs.size] as [string, number])
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 10);
  const unwritten = [...unwrittenFrom.values()]
    .map((u) => [u.target, u.srcs.size] as [string, number])
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 20);
  const orphans = raw.filter((n) => !outResolved(n.path).size && !back(n.path).size).map((n) => n.path).sort();
  const tags = [...tagMembers].map(([t, m]) => [t, m.size] as [string, number]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));

  // Clusters: groups of 2+ notes joined by note-to-note links.
  const parent = new Map([...paths].map((p) => [p, p]));
  const find = (p: string): string => (parent.get(p) === p ? p : (parent.set(p, find(parent.get(p)!)), parent.get(p)!));
  for (const [src, links] of outgoing) for (const { resolved } of links) if (resolved && resolved !== src) parent.set(find(src), find(resolved));
  const sizes = new Map<string, number>();
  for (const p of paths) sizes.set(find(p), (sizes.get(find(p)) ?? 0) + 1);

  let links = 0, unresolved = 0;
  for (const l of outgoing.values()) for (const x of l) x.resolved ? links++ : unresolved++;

  return {
    version: 1,
    generated: opts.generated ?? new Date().toISOString(),
    notes,
    graph: { nodes: [...nodes.values()], edges: [...edges.values()] },
    tags,
    overview: {
      counts: { notes: raw.length, links, unwritten_links: unresolved, tags: tagMembers.size },
      hubs,
      unwritten,
      orphans,
      clusters: [...sizes.values()].filter((s) => s > 1).length,
    },
    timeline: opts.timeline ?? [],
  };
}

/** Adds notes to the day they were made on (UTC), keeping the vault's own timeline. */
export function addToTimeline(base: TimelineDay[], items: { path: string; mtime: number }[]): TimelineDay[] {
  const days = new Map(base.map((d) => [d.date, { ...d, edited: [...d.edited] }]));
  for (const { path, mtime } of items) {
    const date = new Date(mtime * 1000).toISOString().slice(0, 10);
    const day = days.get(date) ?? { date, daily: null, log: [], edited: [] };
    if (!day.edited.includes(path)) day.edited.push(path);
    days.set(date, day);
  }
  return [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}
