// Server-side access to the vault: the exported snapshot (data/brain.json) merged with any
// uploaded papers. Lookup, search and retrieval for Ask.
import { readFileSync } from "node:fs";
import path from "node:path";
import { cache } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { addToTimeline, buildBrain, toRaw } from "./graph";
import { Resolver } from "./links";
import { papersToNotes } from "./paperNotes";
import { REV_COOKIE, VISITOR_COOKIE, isPublic, isVisitorId } from "./mode";
import { listPapers } from "./papers";
import type { BrainData, Note, NoteRef, Paper, Source } from "./types";

const EMPTY: BrainData = {
  version: 1,
  generated: new Date(0).toISOString(),
  notes: [],
  graph: { nodes: [], edges: [] },
  tags: [],
  overview: { counts: { notes: 0, links: 0, unwritten_links: 0, tags: 0 }, hubs: [], unwritten: [], orphans: [], clusters: 0 },
  timeline: [],
};

/**
 * The vault snapshot (data/brain.json, written by `npm run sync`). Read at runtime so a build
 * without it (e.g. from GitHub, where it's git-ignored) still works; empty in public mode.
 */
function loadSnapshot(): BrainData {
  if (isPublic()) return EMPTY;
  try {
    return JSON.parse(readFileSync(path.join(process.cwd(), "data", "brain.json"), "utf8")) as BrainData;
  } catch {
    return EMPTY;
  }
}

const snapshot = loadSnapshot();

const STOPWORDS = new Set(
  ("a an and are as at be but by can do does for from how i if in into is it its me my of on or our so that the their " +
    "them then there these they this to was we what when where which who why will with you your about between vs").split(" "),
);

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

interface Doc {
  note: Note;
  titleTokens: string[];
  bodyTokens: string[];
}

export interface SearchHit {
  path: string;
  title: string;
  snippet: string;
  score: number;
}

export interface Retrieved {
  note: Note;
  why: string;
}

/** Terms match whole words or, from three letters on, word prefixes ("eigen" finds "eigenvalues"). */
function matches(token: string, term: string) {
  return token === term || (term.length >= 3 && token.startsWith(term));
}

function snippet(body: string, terms: string[], width = 180): string {
  const flat = body.replace(/^---[\s\S]*?---\s*/, "").replace(/\s+/g, " ").trim();
  const lower = flat.toLowerCase();
  let at = -1;
  for (const term of terms) {
    const i = lower.search(new RegExp(`(?<![\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u"));
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  const start = Math.max(0, at - 60);
  const text = flat.slice(start, start + width);
  return (start > 0 ? "…" : "") + text + (start + width < flat.length ? "…" : "");
}

export class Brain {
  readonly data: BrainData;
  readonly papers: Paper[];
  readonly resolver: Resolver;
  private byPath: Map<string, Note>;
  private docs: Doc[];
  private avgLen: number;

  constructor(data: BrainData, papers: Paper[] = []) {
    this.data = data;
    this.papers = papers;
    this.byPath = new Map(data.notes.map((n) => [n.path, n]));
    this.resolver = new Resolver(data.notes);
    this.docs = data.notes.map((note) => ({
      note,
      titleTokens: tokenize([note.title, ...note.aliases, ...note.tags].join(" ")),
      bodyTokens: tokenize(note.body),
    }));
    this.avgLen = this.docs.reduce((s, d) => s + d.bodyTokens.length, 0) / Math.max(this.docs.length, 1) || 1;
  }

  get notes() { return this.data.notes; }
  get overview() { return this.data.overview; }
  get tags() { return this.data.tags; }
  get timeline() { return this.data.timeline; }
  get graph() { return this.data.graph; }
  get generated() { return this.data.generated; }

  getNote(path: string): Note | undefined {
    return this.byPath.get(path);
  }

  title(path: string): string {
    return this.byPath.get(path)?.title ?? path.replace(/\.md$/i, "").split("/").pop()!;
  }

  refs(): NoteRef[] {
    return this.data.notes.map(({ path, title, aliases, tags, folder, mtime }) => ({ path, title, aliases, tags, folder, mtime }));
  }

  notesTagged(tag: string): Note[] {
    const t = tag.toLowerCase();
    return this.data.notes.filter((n) => n.tags.some((x) => x === t || x.startsWith(t + "/"))).sort((a, b) => b.mtime - a.mtime);
  }

  recent(limit = 10): Note[] {
    return [...this.data.notes].sort((a, b) => b.mtime - a.mtime).slice(0, limit);
  }

  private termScore(doc: Doc, term: string): number {
    const docs = this.docs;
    const tf = doc.bodyTokens.filter((t) => matches(t, term)).length;
    const inTitle = doc.titleTokens.some((t) => matches(t, term));
    if (!tf && !inTitle) return 0;
    const df = docs.filter((d) => d.bodyTokens.some((t) => matches(t, term)) || d.titleTokens.some((t) => matches(t, term))).length;
    const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
    const k1 = 1.2, b = 0.75;
    const body = (tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * doc.bodyTokens.length) / this.avgLen));
    return idf * (body + (inTitle ? 3 : 0));
  }

  /**
   * BM25 over title (boosted) and body. Mode "all" (the search box) needs every term and falls back
   * to "any" when nothing matches; "any" (questions for Ask) just ranks, since filler words rarely match.
   */
  search(query: string, limit = 20, mode: "all" | "any" = "all"): SearchHit[] {
    const terms = [...new Set(tokenize(query))];
    if (!terms.length) return [];
    const run = (requireAll: boolean) =>
      this.docs
        .map((doc) => {
          const scores = terms.map((t) => this.termScore(doc, t));
          if (requireAll ? scores.some((s) => s === 0) : scores.every((s) => s === 0)) return null;
          return { doc, score: scores.reduce((a, b) => a + b, 0) };
        })
        .filter((x): x is { doc: Doc; score: number } => x !== null)
        .sort((a, b) => b.score - a.score);
    let found = run(mode === "all");
    if (!found.length && mode === "all" && terms.length > 1) found = run(false);
    return found.slice(0, limit).map(({ doc, score }) => ({
      path: doc.note.path,
      title: doc.note.title,
      snippet: snippet(doc.note.body, terms),
      score: Math.round(score * 100) / 100,
    }));
  }

  /** Search hits, then their strongest graph neighbours, so the model sees the notes around the answer too. */
  retrieve(question: string, max = 8): Retrieved[] {
    const picked = new Map<string, string>();
    const hits = this.search(question, 5, "any");
    for (const hit of hits) picked.set(hit.path, `matches the question (score ${hit.score})`);
    for (const hit of hits) {
      for (const rel of this.getNote(hit.path)?.related.slice(0, 2) ?? []) {
        if (picked.size >= max) break;
        if (!picked.has(rel.path)) picked.set(rel.path, `linked from [[${this.title(hit.path)}]]: ${rel.reasons.join(", ")}`);
      }
    }
    if (!picked.size) {
      const home = this.resolver.resolve("Home");
      if (home) picked.set(home, "the vault's home note (nothing matched the question directly)");
      for (const [hub] of this.data.overview.hubs.slice(0, 3)) {
        if (!picked.has(hub)) picked.set(hub, "one of the most-linked notes (nothing matched directly)");
      }
    }
    return [...picked]
      .slice(0, max)
      .map(([path, why]) => ({ note: this.getNote(path)!, why }))
      .filter((r) => r.note);
  }

  /** A compact, stable map of the whole vault. It goes in the cached part of the system prompt. */
  vaultMap(): string {
    const lines = [`Vault snapshot exported ${this.data.generated}. ${this.data.notes.length} notes.`, "", "All notes (path — tags):"];
    for (const n of [...this.data.notes].sort((a, b) => a.path.localeCompare(b.path))) {
      lines.push(`- ${n.path}${n.tags.length ? " — #" + n.tags.join(" #") : ""}`);
    }
    if (this.data.overview.hubs.length) {
      lines.push("", "Most-linked notes: " + this.data.overview.hubs.map(([p, c]) => `${this.title(p)} (${c})`).join(", "));
    }
    if (this.data.overview.unwritten.length) {
      lines.push("Linked but not yet written: " + this.data.overview.unwritten.map(([t]) => t).join(", "));
    }
    return lines.join("\n");
  }
}

export function toSources(items: Retrieved[]): Source[] {
  return items.map(({ note, why }) => ({ path: note.path, title: note.title, why }));
}

/** The vault's own notes, from the snapshot: what new papers' concepts get linked to. */
export const vaultNotes = snapshot.notes;

/** Merges the snapshot with uploaded papers into one graph. */
export function mergeBrain(papers: Paper[]): Brain {
  if (!papers.length) return new Brain(snapshot);
  const paperRaw = papersToNotes(papers, snapshot.notes);
  const data = buildBrain([...snapshot.notes.map(toRaw), ...paperRaw], {
    generated: snapshot.generated,
    timeline: addToTimeline(snapshot.timeline, paperRaw.filter((n) => n.tags.includes("paper"))),
  });
  return new Brain(data, papers);
}

const memo = new Map<string, Brain>();

/**
 * The brain for this request: snapshot + papers. Papers are read per request (one cheap store call)
 * so an upload shows up at once; the merge is memoised until the set of papers changes.
 */
export const getBrain = cache(async (): Promise<Brain> => {
  await connection();
  let papers: Paper[] = [];
  const jar = await cookies();
  const visitor = isPublic() ? jar.get(VISITOR_COOKIE)?.value : undefined;
  const rev = jar.get(REV_COOKIE)?.value ?? "";
  try {
    papers = isPublic() && !isVisitorId(visitor) ? [] : await listPapers(visitor, rev);
  } catch (err) {
    console.error("Couldn't load papers:", err);
  }
  const key = (visitor ?? "") + "#" + papers.map((p) => p.id + p.uploaded).join("|");
  let brain = memo.get(key);
  if (!brain) {
    brain = mergeBrain(papers);
    memo.set(key, brain);
    if (memo.size > 50) memo.delete(memo.keys().next().value!);
  }
  return brain;
});
