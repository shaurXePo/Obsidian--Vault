// Finds the passages of a paper's own text that best answer a question, so Ask can quote the
// paper (its numbers, definitions, methods, results) and not only the summary notes made from it.

export interface Passage {
  paperId: string;
  paperTitle: string;
  /** 1-based position of the passage in the paper, so the model can refer to it. */
  index: number;
  text: string;
}

const STOP = new Set(
  "a an and are as at be but by can do does for from how i in into is it its me my of on or our so than that the their them then there these this those to was we were what when where which who why will with you your about explain tell paper papers please".split(
    " ",
  ),
);

const tokens = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/[\s-]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));

/** Splits text into ~1,400-character passages on paragraph or sentence breaks, overlapping slightly. */
export function chunk(text: string, size = 1400, overlap = 200): string[] {
  const clean = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const out: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + size);
    if (end < clean.length) {
      const window = clean.slice(start + size * 0.6, end);
      const brk = Math.max(window.lastIndexOf("\n\n"), window.lastIndexOf(". "));
      if (brk > 0) end = start + size * 0.6 + brk + 1;
    }
    out.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return out.filter(Boolean);
}

/**
 * The best passages for the question across these papers, up to `budget` characters, BM25-ranked.
 * Each paper's opening passage (title, abstract) is always included, so broad questions
 * ("what is this paper about?", "explain the method") still get the paper's own framing.
 */
export function topPassages(question: string, papers: { id: string; title: string; text: string }[], budget: number): Passage[] {
  const q = [...new Set(tokens(question))];
  const all = papers.flatMap((p) => chunk(p.text).map((text, i) => ({ paperId: p.id, paperTitle: p.title, index: i + 1, text, toks: tokens(text) })));
  if (!all.length) return [];
  const df = new Map<string, number>();
  for (const c of all) for (const t of new Set(c.toks)) df.set(t, (df.get(t) ?? 0) + 1);
  const avg = all.reduce((s, c) => s + c.toks.length, 0) / all.length;
  const score = (c: (typeof all)[number]) => {
    const tf = new Map<string, number>();
    for (const t of c.toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    let s = 0;
    for (const t of q) {
      const f = tf.get(t);
      if (!f) continue;
      const idf = Math.log(1 + (all.length - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
      s += (idf * f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (c.toks.length / avg)));
    }
    return s;
  };
  const ranked = all.map((c) => ({ c, s: score(c) })).sort((a, b) => b.s - a.s);
  const chosen: typeof all = [];
  let used = 0;
  const take = (c: (typeof all)[number]) => {
    if (chosen.includes(c) || used + c.text.length > budget) return;
    chosen.push(c);
    used += c.text.length;
  };
  for (const p of papers) {
    const first = all.find((c) => c.paperId === p.id && c.index === 1);
    if (first) take(first);
  }
  for (const { c, s } of ranked) {
    if (s <= 0 || used >= budget) break;
    take(c);
  }
  // Paper order, then position in the paper, reads more naturally than score order.
  return chosen
    .sort((a, b) => (a.paperId === b.paperId ? a.index - b.index : papers.findIndex((p) => p.id === a.paperId) - papers.findIndex((p) => p.id === b.paperId)))
    .map(({ paperId, paperTitle, index, text }) => ({ paperId, paperTitle, index, text }));
}
