// Shape of data/brain.json, written by `researchmind export` (src/researchmind/export.py).

export interface NoteLink {
  target: string;
  resolved: string | null;
}

export interface RelatedNote {
  path: string;
  score: number;
  reasons: string[];
}

export interface Note {
  path: string;
  title: string;
  folder: string;
  tags: string[];
  aliases: string[];
  frontmatter: Record<string, unknown>;
  body: string;
  mtime: number;
  headings: string[];
  links: NoteLink[];
  backlinks: string[];
  related: RelatedNote[];
}

export interface GraphNode {
  id: string;
  kind: "note" | "ghost" | "tag";
  label: string;
  degree: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  kind: "link" | "tag";
}

export interface LogEntry {
  time: string | null;
  text: string;
}

export interface TimelineDay {
  date: string;
  daily: string | null;
  log: LogEntry[];
  edited: string[];
}

export interface BrainData {
  version: number;
  generated: string;
  notes: Note[];
  graph: { nodes: GraphNode[]; edges: GraphEdge[] };
  tags: [string, number][];
  overview: {
    counts: { notes: number; links: number; unwritten_links: number; tags: number };
    hubs: [string, number][];
    unwritten: [string, number][];
    orphans: string[];
    clusters: number;
  };
  timeline: TimelineDay[];
}

/** The small per-note summary the browser gets for the explorer, palette and link resolution. */
export interface NoteRef {
  path: string;
  title: string;
  aliases: string[];
  tags: string[];
  folder: string;
  mtime: number;
}

export interface Source {
  path: string;
  title: string;
  why: string;
}

/** One line of the /api/ask NDJSON stream. */
export type AskEvent =
  | { type: "sources"; sources: Source[] }
  | { type: "text"; text: string }
  | { type: "notice"; message: string }
  | { type: "error"; message: string }
  | { type: "done" };

/* ---------- uploaded papers ---------- */

/** A note before linking: what buildBrain needs to work out links, backlinks, the graph and related notes. */
export interface RawNote {
  path: string;
  title: string;
  folder: string;
  tags: string[];
  aliases: string[];
  frontmatter: Record<string, unknown>;
  body: string;
  mtime: number;
  headings: string[];
  /** Link targets as written, e.g. "Spectral Radius" or "Papers/X/X". */
  links: string[];
}

export type ConceptKind = "method" | "model" | "concept" | "dataset" | "metric" | "task" | "theorem" | "tool";

export interface PaperConcept {
  name: string;
  kind: ConceptKind;
  /** Its role in this paper. */
  explanation: string;
  /** Title of an existing vault note this concept is, if the model found one. */
  existing: string | null;
  /** Richer fields (papers mapped since Dec 2026); older papers lack them. */
  definition?: string;
  intuition?: string;
  /** LaTeX, without $ delimiters. */
  formula?: string;
  example?: string;
  /** Concept names (from this paper) to understand first. */
  prerequisites?: string[];
}

/** What the model extracts from a paper (validated by lib/ingest.ts). */
export interface PaperExtract {
  title: string;
  authors: string[];
  year: number | null;
  venue: string | null;
  tldr: string;
  summary: string;
  sections: { heading: string; summary: string; concepts: string[]; points?: string[] }[];
  concepts: PaperConcept[];
  relations: { source: string; target: string; label: string }[];
  references: { title: string; year: number | null; why: string }[];
  questions: string[];
  /** Richer fields (papers mapped since Dec 2026); older papers lack them. */
  contributions?: string[];
  method?: string[];
  equations?: { name: string; latex: string; meaning: string }[];
  results?: { finding: string; detail: string }[];
  limitations?: string[];
  /** Concept names in the order to learn them, prerequisites first. */
  readingOrder?: string[];
}

/** A stored paper: the extract plus where it came from. */
export interface Paper extends PaperExtract {
  id: string;
  uploaded: string;
  model: string;
  fileName: string;
  pages: number | null;
  chars: number;
  truncated: boolean;
}

export interface ModelOption {
  id: string;
  label: string;
  /** Heading the model sits under in the picker, e.g. "Free · OpenRouter". */
  group?: string;
  /** Costs nothing to run (OpenRouter ":free" endpoints, Ollama on your own computer). */
  free?: boolean;
}

/** How hard the model thinks. "extra" = high reasoning effort with a bigger token budget. */
export type Effort = "low" | "medium" | "high" | "extra";
export const EFFORTS: Effort[] = ["low", "medium", "high", "extra"];

/** One line of the /api/papers NDJSON stream. */
export type IngestEvent =
  | { type: "status"; message: string }
  | { type: "progress"; chars: number }
  | { type: "notice"; message: string }
  | { type: "error"; message: string }
  | { type: "done"; id: string; path: string; title: string };
