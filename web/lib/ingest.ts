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
  "summary": "5-8 sentences in plain language for a student new to the topic: the problem, the idea, how it works, what it achieves",
  "contributions": ["each main contribution, one specific sentence"],
  "method": ["the approach as ordered steps, each specific enough to reimplement (inputs, operations, outputs)"],
  "equations": [ { "name": "e.g. GCN propagation rule", "latex": "H^{(l+1)} = \\sigma(...)", "meaning": "what each symbol is and why it matters" } ],
  "results": [ { "finding": "a concrete result with its numbers, e.g. 81.5% accuracy on Cora vs 75.7% for Planetoid", "detail": "setting: dataset, metric, baselines" } ],
  "limitations": ["a limitation, assumption or open question, stated or clearly implied by the paper"],
  "sections": [
    { "heading": "Introduction", "summary": "2-4 sentences on what this part says",
      "points": ["3-6 key points with specifics: numbers, definitions, design choices"],
      "concepts": ["names from concepts below"] }
  ],
  "concepts": [
    { "name": "Short Name", "kind": "method | model | concept | dataset | metric | task | theorem | tool",
      "definition": "1-2 precise sentences: what it is, in general",
      "intuition": "1-3 plain sentences: the idea behind it, an analogy if it helps",
      "formula": "its key formula in LaTeX without $ signs, or null",
      "example": "a small concrete example or use, or null",
      "explanation": "2-4 sentences: its role in THIS paper",
      "prerequisites": ["names of other concepts in this list to understand first"],
      "existing": "exact title of a note from the vault list that means the same thing, or null" }
  ],
  "relations": [ { "source": "concept name", "target": "concept name", "label": "short verb phrase, e.g. extends, is evaluated on, replaces" } ],
  "readingOrder": ["concept names in the order to learn them, foundations first"],
  "references": [ { "title": "cited paper title", "year": 2020, "why": "why it is cited, a few words" } ],
  "questions": ["a question that checks real understanding of the paper"]
}`;

export function ingestMessages(text: string, fileName: string, vaultTitles: string[]): ChatMessage[] {
  const system = `You turn research papers into a knowledge graph inside a student's Obsidian vault, so they can understand the paper by following links between its ideas.

Read the paper and reply with ONE JSON object and nothing else (no Markdown fences, no comments), in exactly this shape:
${SCHEMA}

Rules:
- Be specific and detailed, like an expert's study notes: real numbers, real symbols, real design choices. Vague lines ("the method performs well") are useless.
- contributions 2-6; method 3-10 steps; equations 0-8 (the ones that define the method, copied faithfully from the paper); results 2-10 with the paper's own numbers; limitations 2-6.
- sections: 4-12, following the paper's real structure (merge tiny ones), each with 3-6 points.
- concepts: 10-30 of the ideas a reader must understand: the paper's own contributions, the methods and models it builds on, the background it assumes, datasets, metrics and key results. Names are short and canonical ("Transformer", "Spectral Radius"), never sentences, never with [ ] | # characters. Fill definition and intuition for every concept; formula and example when there is one.
- prerequisites and readingOrder use only names from "concepts".
- If a concept is the same thing as a note in the vault list, put that note's exact title in "existing"; otherwise null. Do not force matches.
- relations: 8-40, only between names in "concepts", with precise labels.
- references: up to 15 of the most important cited works.
- questions: 3-5.
- Every statement must be correct for this paper. Never invent numbers or results; if something is unclear from the text, say less rather than guess.`;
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
/** An optional text field: undefined when missing, empty or "null". */
const opt = (v: unknown, max: number, isLatex = false) => {
  const s = isLatex ? str(v, max).replace(/^\$+|\$+$/g, "").trim() : str(v, max);
  return s && s.toLowerCase() !== "null" ? s : undefined;
};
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
        definition: opt(c.definition, 800),
        intuition: opt(c.intuition, 800),
        formula: opt(c.formula, 600, true),
        example: opt(c.example, 800),
        rawPrereqs: arr(c.prerequisites),
      };
    })
    .filter((c) => c.name && !seen.has(c.name.toLowerCase()) && seen.add(c.name.toLowerCase()))
    .slice(0, 40);
  if (concepts.length < 2) throw new Error("The model found too few concepts to build a graph. Try again or pick a larger model.");
  const known = new Map(concepts.map((c) => [c.name.toLowerCase(), c.name]));
  const canon = (n: unknown) => known.get(name(n).toLowerCase());
  const lines = (v: unknown, max: number, len = 600) => arr(v).map((x) => str(x, len)).filter(Boolean).slice(0, max);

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
        points: lines(s.points, 8, 500),
        concepts: arr(s.concepts).map(canon).filter((c): c is string => !!c),
      }))
      .filter((s) => s.heading)
      .slice(0, 14),
    concepts: concepts.map(({ rawPrereqs, ...c }) => {
      const prerequisites = [...new Set(rawPrereqs.map(canon).filter((x): x is string => !!x && x !== c.name))];
      return { ...c, ...(prerequisites.length ? { prerequisites } : {}) };
    }),
    contributions: lines(v.contributions, 8),
    method: lines(v.method, 14, 800),
    equations: arr(v.equations)
      .map(obj)
      .map((e) => ({ name: str(e.name, 120), latex: str(e.latex, 600).replace(/^\$+|\$+$/g, ""), meaning: str(e.meaning, 800) }))
      .filter((e) => e.latex)
      .slice(0, 10),
    results: arr(v.results)
      .map(obj)
      .map((r) => ({ finding: str(r.finding, 500), detail: str(r.detail, 400) }))
      .filter((r) => r.finding)
      .slice(0, 12),
    limitations: lines(v.limitations, 8),
    readingOrder: [...new Set(arr(v.readingOrder).map(canon).filter((x): x is string => !!x))],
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
