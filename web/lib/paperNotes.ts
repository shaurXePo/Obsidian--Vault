// Turns uploaded papers into vault-style notes: one note per paper, one per section, and one per
// concept in a shared Concepts/ folder, so papers that use the same idea meet in the graph.
// Concepts that already exist in the vault link to that note instead of getting a new one.
// Pure: no I/O, so the preview page can bundle it too.
import { Resolver } from "./links";
import { parseHeadings, parseLinks } from "./graph";
import type { ConceptKind, Paper, RawNote } from "./types";

export const PAPERS_FOLDER = "Papers";
export const CONCEPTS_FOLDER = "Concepts";

const KIND_TITLES: Record<ConceptKind, string> = {
  method: "Methods",
  model: "Models & architectures",
  concept: "Concepts",
  theorem: "Theorems & results",
  dataset: "Datasets",
  metric: "Metrics",
  task: "Tasks",
  tool: "Tools",
};
const KIND_ORDER = Object.keys(KIND_TITLES) as ConceptKind[];

/** A file-name-safe version of a title: no characters Obsidian can't use in a note name. */
export function safeName(text: string): string {
  const s = text.replace(/[\\/:*?"<>|#^\[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim();
  return s || "Untitled";
}

const stemOf = (path: string) => (path.split("/").pop() ?? path).replace(/\.md$/i, "");
const link = (path: string, label?: string) => {
  const target = path.replace(/\.md$/i, "");
  const text = (label ?? stemOf(path)).replace(/[\[\]|]/g, " ");
  return text === stemOf(path) && !target.includes("/") ? `[[${target}]]` : `[[${target}|${text}]]`;
};
const firstSentence = (s: string) => (s.match(/^.*?[.!?](\s|$)/)?.[0] ?? s).trim();

export function paperPath(p: Pick<Paper, "title">): string {
  const name = safeName(p.title);
  return `${PAPERS_FOLDER}/${name}/${name}.md`;
}

interface ConceptEntry {
  name: string;
  kind: ConceptKind;
  path: string;
  /** General description, from the first paper that gave one. */
  definition?: string;
  intuition?: string;
  formula?: string;
  example?: string;
  /** Role per paper path. */
  from: { paper: string; explanation: string; sections: string[] }[];
  related: { label: string; target: string }[];
  prerequisites: string[];
}

const KIND_LABEL: Record<ConceptKind, string> = {
  method: "method",
  model: "model / architecture",
  concept: "concept",
  theorem: "theorem / result",
  dataset: "dataset",
  metric: "metric",
  task: "task",
  tool: "tool",
};

/**
 * @param papers uploaded papers, any order
 * @param vault  the vault's own notes, used to link concepts to notes that already exist
 */
export function papersToNotes(papers: Paper[], vault: { path: string; aliases: string[] }[]): RawNote[] {
  const vaultResolver = new Resolver(vault);
  const vaultPaths = new Set(vault.map((n) => n.path));
  const notes: RawNote[] = [];
  const concepts = new Map<string, ConceptEntry>();
  const sorted = [...papers].sort((a, b) => (a.uploaded < b.uploaded ? -1 : 1));

  // Two papers with the same title get distinct folders.
  const usedPaperPaths = new Set<string>();
  const paperPaths = new Map<string, string>();
  for (const p of sorted) {
    let path = paperPath(p);
    for (let i = 2; usedPaperPaths.has(path); i++) path = paperPath({ title: `${p.title} (${i})` });
    usedPaperPaths.add(path);
    paperPaths.set(p.id, path);
  }

  // Where each concept name points: an existing vault note, or a note in Concepts/.
  function conceptTarget(name: string, existing: string | null): string {
    for (const candidate of [existing, name]) {
      if (!candidate) continue;
      const hit = vaultResolver.resolve(candidate);
      if (hit && vaultPaths.has(hit)) return hit;
    }
    return `${CONCEPTS_FOLDER}/${safeName(name)}.md`;
  }

  for (const p of sorted) {
    const path = paperPaths.get(p.id)!;
    const folder = path.slice(0, path.lastIndexOf("/"));
    const mtime = Date.parse(p.uploaded) / 1000 || Date.now() / 1000;
    const byName = new Map<string, string>(); // lower-case concept name -> target path
    for (const c of p.concepts) byName.set(c.name.toLowerCase(), conceptTarget(c.name, c.existing));
    const target = (name: string) => byName.get(name.toLowerCase());

    const sectionPaths = p.sections.map((s, i) => `${folder}/Sections/${i + 1}. ${safeName(s.heading)}.md`);
    const conceptSections = new Map<string, string[]>();
    p.sections.forEach((s, i) => {
      for (const c of s.concepts) {
        const t = target(c);
        if (t) conceptSections.set(t, [...(conceptSections.get(t) ?? []), sectionPaths[i]]);
      }
    });

    /* ---- section notes ---- */
    p.sections.forEach((s, i) => {
      const prev = i > 0 ? `← ${link(sectionPaths[i - 1], p.sections[i - 1].heading)}` : "";
      const next = i < p.sections.length - 1 ? `${link(sectionPaths[i + 1], p.sections[i + 1].heading)} →` : "";
      const mentioned = s.concepts.map((c) => target(c)).filter((t): t is string => !!t);
      const body = [
        `# ${s.heading}`,
        "",
        `Part ${i + 1} of ${link(path, p.title)}.`,
        "",
        s.summary,
        "",
        s.points?.length ? `## Key points\n${s.points.map((x) => `- ${x}`).join("\n")}\n` : "",
        mentioned.length ? `## Ideas in this part\n${[...new Set(mentioned)].map((t) => `- ${link(t)}`).join("\n")}\n` : "",
        [prev, next].filter(Boolean).join(" · "),
        "",
      ].join("\n");
      notes.push(raw(sectionPaths[i], body, ["paper-section"], { paper: p.title }, mtime));
    });

    /* ---- concepts (collected; written after all papers) ---- */
    for (const c of p.concepts) {
      const t = target(c.name)!;
      if (vaultPaths.has(t)) continue;
      const key = t.toLowerCase();
      const entry = concepts.get(key) ?? { name: c.name, kind: c.kind, path: t, from: [], related: [], prerequisites: [] };
      entry.definition ??= c.definition;
      entry.intuition ??= c.intuition;
      entry.formula ??= c.formula;
      entry.example ??= c.example;
      for (const pre of c.prerequisites ?? []) {
        const pt = target(pre);
        if (pt && pt !== t && !entry.prerequisites.includes(pt)) entry.prerequisites.push(pt);
      }
      entry.from.push({ paper: path, explanation: c.explanation, sections: conceptSections.get(t) ?? [] });
      concepts.set(key, entry);
    }
    for (const r of p.relations) {
      const a = target(r.source), b = target(r.target);
      if (!a || !b || a === b) continue;
      const entry = concepts.get(a.toLowerCase());
      if (entry && !entry.related.some((x) => x.target === b && x.label === r.label)) entry.related.push({ label: r.label, target: b });
    }

    /* ---- the paper note ---- */
    const meta = [
      p.authors.length ? `**Authors:** ${p.authors.join(", ")}` : "",
      p.year ? `**Year:** ${p.year}` : "",
      p.venue ? `**Venue:** ${p.venue}` : "",
    ].filter(Boolean).join(" · ");
    const byKind = new Map<ConceptKind, string[]>();
    const connections: string[] = [];
    for (const c of p.concepts) {
      const t = target(c.name)!;
      const line = `- ${link(t, c.name)} — ${firstSentence(c.definition || c.explanation)}`;
      if (vaultPaths.has(t)) connections.push(line);
      else byKind.set(c.kind, [...(byKind.get(c.kind) ?? []), line]);
    }
    const relationLines = p.relations
      .map((r) => {
        const a = target(r.source), b = target(r.target);
        return a && b && a !== b ? `- ${link(a, r.source)} → *${r.label}* → ${link(b, r.target)}` : "";
      })
      .filter(Boolean);
    const body = [
      `# ${p.title}`,
      "",
      meta,
      "",
      p.tldr ? `> ${p.tldr}\n` : "",
      "## Summary",
      p.summary,
      "",
      p.contributions?.length ? `## Contributions\n${p.contributions.map((x) => `- ${x}`).join("\n")}\n` : "",
      p.method?.length ? `## Method, step by step\n${p.method.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n` : "",
      p.equations?.length
        ? `## Key equations\n${p.equations.map((e) => `**${e.name || "Equation"}**\n$$${e.latex}$$\n${e.meaning}`).join("\n\n")}\n`
        : "",
      p.results?.length ? `## Results\n${p.results.map((r) => `- **${r.finding}**${r.detail ? ` — ${r.detail}` : ""}`).join("\n")}\n` : "",
      p.limitations?.length ? `## Limitations and open questions\n${p.limitations.map((x) => `- ${x}`).join("\n")}\n` : "",
      p.readingOrder?.length
        ? `## Reading path\nLearn these in order, foundations first:\n${p.readingOrder
            .map((n) => target(n))
            .filter((t): t is string => !!t)
            .map((t, i) => `${i + 1}. ${link(t)}`)
            .join("\n")}\n`
        : "",
      p.sections.length ? `## Structure\n${p.sections.map((s, i) => `${i + 1}. ${link(sectionPaths[i], s.heading)} — ${firstSentence(s.summary)}`).join("\n")}\n` : "",
      byKind.size ? "## Key ideas" : "",
      ...KIND_ORDER.filter((k) => byKind.has(k)).map((k) => `### ${KIND_TITLES[k]}\n${byKind.get(k)!.join("\n")}\n`),
      connections.length ? `## Connects to your notes\n${connections.join("\n")}\n` : "",
      relationLines.length ? `## How the ideas fit together\n${relationLines.join("\n")}\n` : "",
      p.questions.length ? `## Check your understanding\n${p.questions.map((q) => `- [ ] ${q}`).join("\n")}\n` : "",
      p.references.length
        ? `## Key references\n${p.references.map((r) => `- [[${safeName(r.title)}]]${r.year ? ` (${r.year})` : ""}${r.why ? ` — ${r.why}` : ""}`).join("\n")}\n`
        : "",
      "---",
      `*Mapped by \`${p.model}\` on ${p.uploaded.slice(0, 10)} from \`${p.fileName}\`${p.pages ? `, ${p.pages} pages` : ""}${p.truncated ? " (long paper: only the first part was read)" : ""}.*`,
      "",
    ].join("\n");
    notes.push(
      raw(path, body, ["paper"], {
        paper_id: p.id,
        authors: p.authors,
        year: p.year ?? undefined,
        venue: p.venue ?? undefined,
        model: p.model,
        source: p.fileName,
      }, mtime),
    );
  }

  for (const c of concepts.values()) {
    const body = [
      `# ${c.name}`,
      "",
      `*${KIND_LABEL[c.kind]}*`,
      "",
      c.definition ? `## What it is\n${c.definition}\n` : "",
      c.intuition ? `## Intuition\n${c.intuition}\n` : "",
      c.formula ? `## Formula\n$$${c.formula}$$\n` : "",
      c.example ? `## Example\n${c.example}\n` : "",
      c.prerequisites.length ? `## Learn first\n${c.prerequisites.map((t) => `- ${link(t)}`).join("\n")}\n` : "",
      ...c.from.flatMap((f) => [
        `## In ${link(f.paper)}`,
        f.explanation,
        f.sections.length ? `\nDiscussed in ${[...new Set(f.sections)].map((s) => link(s, stemOf(s).replace(/^\d+\.\s*/, ""))).join(", ")}.` : "",
        "",
      ]),
      c.related.length ? `## Related ideas\n${c.related.map((r) => `- *${r.label}* ${link(r.target)}`).join("\n")}\n` : "",
    ].join("\n");
    const mtime = Math.max(...c.from.map((f) => notes.find((n) => n.path === f.paper)?.mtime ?? 0));
    // Tagged by kind (#concept/method, #concept/dataset…); plain concepts just #concept.
    notes.push(raw(c.path, body, c.kind === "concept" ? ["concept"] : ["concept", `concept/${c.kind}`], { kind: c.kind }, mtime));
  }
  return notes;
}

function raw(path: string, body: string, tags: string[], frontmatter: Record<string, unknown>, mtime: number): RawNote {
  const clean = Object.fromEntries(Object.entries({ tags, ...frontmatter }).filter(([, v]) => v !== undefined && v !== null));
  return {
    path,
    title: stemOf(path),
    folder: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "",
    tags,
    aliases: [],
    frontmatter: clean,
    body,
    mtime,
    headings: parseHeadings(body),
    links: parseLinks(body),
  };
}
