// Link handling shared by server and browser. Mirrors LinkResolver in src/researchmind/notes.py.

export function normalizeTarget(target: string): string {
  let t = target.trim().replace(/\\/g, "/");
  if (t.toLowerCase().endsWith(".md")) t = t.slice(0, -3);
  return t;
}

export function stem(path: string): string {
  const name = path.split("/").pop() ?? path;
  return name.replace(/\.md$/i, "");
}

export function noteHref(path: string, heading?: string | null): string {
  const url = "/note/" + path.replace(/\.md$/i, "").split("/").map(encodeURIComponent).join("/");
  return heading ? `${url}#${headingId(heading)}` : url;
}

export function missingHref(target: string): string {
  return "/missing/" + encodeURIComponent(target);
}

export function tagHref(tag: string): string {
  return "/tag/" + tag.split("/").map(encodeURIComponent).join("/");
}

export function safeDecode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

export function slugToPath(slug: string[]): string {
  return slug.map(safeDecode).join("/") + ".md";
}

export function headingId(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");
}

const depth = (p: string) => p.split("/").length - 1;
const nearestRoot = (a: string, b: string) => depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0);

/** Turns a [[link target]] into a note path the way Obsidian does: name, then path suffix, then alias. */
export class Resolver {
  private byPath = new Map<string, string>();
  private byStem = new Map<string, string[]>();
  private byAlias = new Map<string, string[]>();

  constructor(notes: { path: string; aliases: string[] }[]) {
    const push = (map: Map<string, string[]>, key: string, path: string) => {
      const list = map.get(key);
      if (list) list.push(path);
      else map.set(key, [path]);
    };
    for (const { path, aliases } of notes) {
      const noExt = path.replace(/\.md$/i, "");
      this.byPath.set(noExt.toLowerCase(), path);
      push(this.byStem, stem(path).toLowerCase(), path);
      for (const alias of aliases) push(this.byAlias, alias.toLowerCase(), path);
    }
  }

  resolve(target: string): string | null {
    const t = normalizeTarget(target).toLowerCase().replace(/^\/+|\/+$/g, "");
    if (!t) return null;
    const exact = this.byPath.get(t);
    if (exact) return exact;
    let matches: string[];
    if (t.includes("/")) {
      matches = [...this.byPath].filter(([key]) => key.endsWith("/" + t)).map(([, p]) => p);
    } else {
      matches = this.byStem.get(t) ?? this.byAlias.get(t) ?? [];
    }
    return matches.length ? [...matches].sort(nearestRoot)[0] : null;
  }
}

/** A heading as it reads on the page: [[target|label]] → label, [[target]] → target's name, no ** or `. */
export function plainHeading(text: string): string {
  return text
    .replace(/\[\[([^\[\]|#]*)(?:#([^\[\]|]*))?(?:\|([^\[\]]*))?\]\]/g, (_m, t: string, h?: string, a?: string) => a?.trim() || (t.trim() ? t.trim().split("/").pop()! : h ?? ""))
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .trim();
}
