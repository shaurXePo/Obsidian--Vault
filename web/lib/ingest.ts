// Paper → knowledge graph: the prompt, and checking what the model sends back.
// Pure (no I/O), so the preview page can bundle it too.
import type { ChatMessage } from "./openrouter";
import type { ConceptKind, PaperExtract } from "./types";

/** About 30k tokens: fits the 131k context of GPT-OSS with plenty of room to answer. */
export const MAX_PAPER_CHARS = 120_000;

const KINDS: ConceptKind[] = ["method", "model", "concept", "dataset", "metric", "task", "theorem", "tool"];

const SCHEMA = `{
  "title": "the paper's exact title",
  "authors": ["First Author", "..."],
  "year": 2025,
  "venue": "conference or journal, or null",
  "tldr": "one sentence: what the paper does and why it matters",
  "summary": "4-6 sentences in plain language for a student new to the topic",
  "sections": [
    { "heading": "Introduction", "summary": "2-4 sentences on what this part says", "concepts": ["names from concepts below"] }
  ],
  "concepts": [
    { "name": "Short Name", "kind": "method | model | concept | dataset | metric | task | theorem | tool",
      "explanation": "2-4 sentences: what it is and its role in this paper; $math$ allowed",
      "existing": "exact title of a note from the vault list that means the same thing, or null" }
  ],
  "relations": [ { "source": "concept name", "target": "concept name", "label": "short verb phrase, e.g. extends, is evaluated on, replaces" } ],
  "references": [ { "title": "cited paper title", "year": 2020, "why": "why it is cited, a few words" } ],
  "questions": ["a question that checks real understanding of the paper"]
}`;

export function ingestMessages(text: string, fileName: string, vaultTitles: string[]): ChatMessage[] {
  const system = `You turn research papers into a knowledge graph inside a student's Obsidian vault, so they can understand the paper by following links between its ideas.

Read the paper and reply with ONE JSON object and nothing else (no Markdown fences, no comments), in exactly this shape:
${SCHEMA}

Rules:
- sections: 4-10, following the paper's real structure (merge tiny ones).
- concepts: 8-25 of the ideas a reader must understand: the paper's own contributions, the methods and models it builds on, datasets, metrics and key results. Names are short and canonical ("Transformer", "Spectral Radius"), never sentences, never with [ ] | # characters.
- If a concept is the same thing as a note in the vault list, put that note's exact title in "existing"; otherwise null. Do not force matches.
- relations: 6-30, only between names in "concepts".
- references: up to 15 of the most important cited works.
- questions: 3-5.
- Every explanation must be correct for this paper. If something is unclear from the text, say less rather than guess.`;
  const user = `Notes already in the vault:\n${vaultTitles.slice(0, 400).map((t) => `- ${t}`).join("\n") || "(none)"}\n\nPaper file: ${fileName}\n\n<paper>\n${text}\n</paper>`;
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/** Collapses whitespace and drops characters a note name can't hold. */
const name = (v: unknown) => (typeof v === "string" ? v.replace(/[\[\]|#]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) : "");
const str = (v: unknown, max = 2000) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const year = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseInt(v, 10) : NaN;
  return Number.isInteger(n) && n > 1600 && n < 2200 ? n : null;
};

/** The first complete {...} in the model's reply, ignoring fences and reasoning around it. */
export function extractJson(reply: string): unknown {
  const text = reply.replace(/```(?:json)?/gi, "");
  const start = text.indexOf("{");
  if (start < 0) throw new Error("The model didn't return any JSON.");
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return JSON.parse(text.slice(start, i + 1));
  }
  throw new Error("The model's JSON was cut off. Try again, or use a larger model.");
}

/** Checks and tidies the model's JSON. Throws if there's too little to build a graph from. */
export function toExtract(value: unknown, fallbackTitle: string, vaultTitles: string[]): PaperExtract {
  const v = obj(value);
  const vault = new Map(vaultTitles.map((t) => [t.toLowerCase(), t]));

  const seen = new Set<string>();
  const concepts = arr(v.concepts)
    .map(obj)
    .map((c) => {
      const kind = str(c.kind).toLowerCase() as ConceptKind;
      const existing = name(c.existing);
      return {
        name: name(c.name),
        kind: KINDS.includes(kind) ? kind : ("concept" as ConceptKind),
        explanation: str(c.explanation, 1500),
        existing: existing && existing.toLowerCase() !== "null" ? vault.get(existing.toLowerCase()) ?? null : null,
      };
    })
    .filter((c) => c.name && !seen.has(c.name.toLowerCase()) && seen.add(c.name.toLowerCase()))
    .slice(0, 40);
  if (concepts.length < 2) throw new Error("The model found too few concepts to build a graph. Try again or pick a larger model.");
  const known = new Map(concepts.map((c) => [c.name.toLowerCase(), c.name]));
  const canon = (n: unknown) => known.get(name(n).toLowerCase());

  return {
    title: name(v.title) || name(fallbackTitle.replace(/\.[a-z0-9]+$/i, "")) || "Untitled paper",
    authors: arr(v.authors).map((a) => str(a, 120)).filter(Boolean).slice(0, 30),
    year: year(v.year),
    venue: str(v.venue, 160) && str(v.venue).toLowerCase() !== "null" ? str(v.venue, 160) : null,
    tldr: str(v.tldr, 500),
    summary: str(v.summary, 3000),
    sections: arr(v.sections)
      .map(obj)
      .map((s) => ({
        heading: name(s.heading),
        summary: str(s.summary, 1500),
        concepts: arr(s.concepts).map(canon).filter((c): c is string => !!c),
      }))
      .filter((s) => s.heading)
      .slice(0, 14),
    concepts,
    relations: arr(v.relations)
      .map(obj)
      .map((r) => ({ source: canon(r.source), target: canon(r.target), label: str(r.label, 60) || "relates to" }))
      .filter((r): r is { source: string; target: string; label: string } => !!r.source && !!r.target && r.source !== r.target)
      .slice(0, 50),
    references: arr(v.references)
      .map(obj)
      .map((r) => ({ title: name(r.title), year: year(r.year), why: str(r.why, 200) }))
      .filter((r) => r.title)
      .slice(0, 20),
    questions: arr(v.questions).map((q) => str(q, 400)).filter(Boolean).slice(0, 8),
  };
}

export function paperId(title: string): string {
  const slug = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "paper";
  return `${slug}-${Math.random().toString(36).slice(2, 8)}`;
}
