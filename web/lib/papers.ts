// Where uploaded papers are kept.
//  - Upstash Redis (free tier; add it in Vercel → Storage → Upstash for Redis, which sets
//    KV_REST_API_URL and KV_REST_API_TOKEN), or UPSTASH_REDIS_REST_URL / _TOKEN set by hand.
//  - Otherwise, when running locally, JSON files in web/data/papers/ (git-ignored).
// On Vercel without Redis there is nowhere to write, so uploads are refused with a clear message.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Paper } from "./types";

const BASE_KEY = "researchmind:papers";
const BASE_DIR = path.join(process.cwd(), "data", "papers");
/** In public mode each visitor's papers live apart and expire after 90 days without an upload. */
const VISITOR_TTL_S = 90 * 24 * 3600;
const keyFor = (visitor?: string) => (visitor ? `${BASE_KEY}:${visitor}` : BASE_KEY);
const dirFor = (visitor?: string) => (visitor ? path.join(BASE_DIR, visitor) : BASE_DIR);

function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

export type StoreKind = "redis" | "local" | "none";

export function storeKind(): StoreKind {
  if (redisConfig()) return "redis";
  // Serverless hosts have no lasting disk to write to.
  return process.env.VERCEL || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME ? "none" : "local";
}

export class StoreError extends Error {}

async function redis<T>(command: (string | number)[]): Promise<T> {
  const cfg = redisConfig()!;
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
  if (!res.ok || body.error) throw new StoreError(`Paper store error: ${body.error ?? res.status}`);
  return body.result as T;
}

function parse(json: string): Paper | null {
  try {
    const p = JSON.parse(json) as Paper;
    return p && typeof p.id === "string" && typeof p.title === "string" ? p : null;
  } catch {
    return null;
  }
}

// Link prefetching renders many pages per visit; a short cache keeps that to one store read.
// Uploads and removals on this server clear it at once; other server instances catch up within CACHE_MS.
const CACHE_MS = 15_000;
const cached = new Map<string, { at: number; papers: Paper[] }>();

export async function listPapers(visitor?: string, rev = ""): Promise<Paper[]> {
  const slot = `${visitor ?? ""}|${rev}`;
  const hit = cached.get(slot);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.papers;
  const papers = await readPapers(visitor);
  cached.set(slot, { at: Date.now(), papers });
  if (cached.size > 500) cached.delete(cached.keys().next().value!);
  return papers;
}

async function readPapers(visitor?: string): Promise<Paper[]> {
  const kind = storeKind();
  const KEY = keyFor(visitor);
  const LOCAL_DIR = dirFor(visitor);
  let papers: (Paper | null)[] = [];
  if (kind === "redis") {
    const flat = await redis<string[]>(["HGETALL", KEY]);
    for (let i = 1; i < flat.length; i += 2) papers.push(parse(flat[i]));
  } else if (kind === "local") {
    const files = await readdir(LOCAL_DIR).catch(() => [] as string[]);
    papers = await Promise.all(files.filter((f) => f.endsWith(".json")).map(async (f) => parse(await readFile(path.join(LOCAL_DIR, f), "utf8"))));
  }
  return papers.filter((p): p is Paper => !!p).sort((a, b) => (a.uploaded < b.uploaded ? 1 : -1));
}

const safeId = (id: string) => /^[a-z0-9-]{1,80}$/.test(id);

export async function savePaper(paper: Paper, visitor?: string): Promise<void> {
  if (!safeId(paper.id)) throw new StoreError("Bad paper id.");
  const KEY = keyFor(visitor);
  const LOCAL_DIR = dirFor(visitor);
  const kind = storeKind();
  if (kind === "none") {
    throw new StoreError("Uploads need somewhere to be saved: in Vercel → Storage, add Upstash for Redis (free) to this project, then redeploy.");
  }
  if (kind === "redis") {
    await redis(["HSET", KEY, paper.id, JSON.stringify(paper)]);
    if (visitor) await redis(["EXPIRE", KEY, VISITOR_TTL_S]);
  }
  else {
    await mkdir(LOCAL_DIR, { recursive: true });
    await writeFile(path.join(LOCAL_DIR, `${paper.id}.json`), JSON.stringify(paper, null, 2));
  }
}

/* ---------- full text, kept apart so the paper list stays light ---------- */

const TEXT_KEY = "researchmind:ptext";
const MAX_TEXT_CHARS = 300_000;
const textKeyFor = (visitor?: string) => (visitor ? `${TEXT_KEY}:${visitor}` : TEXT_KEY);

/** Keeps a paper's extracted text, so Ask can quote the paper itself and not only its notes. */
export async function savePaperText(id: string, text: string, visitor?: string): Promise<void> {
  if (!safeId(id) || !text) return;
  const body = text.slice(0, MAX_TEXT_CHARS);
  const kind = storeKind();
  if (kind === "redis") {
    await redis(["HSET", textKeyFor(visitor), id, body]);
    if (visitor) await redis(["EXPIRE", textKeyFor(visitor), VISITOR_TTL_S]);
  } else if (kind === "local") {
    await mkdir(dirFor(visitor), { recursive: true });
    await writeFile(path.join(dirFor(visitor), `${id}.txt`), body);
  }
}

/** The full texts of these papers that have one (papers mapped before texts were kept have none). */
export async function getPaperTexts(ids: string[], visitor?: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const wanted = ids.filter(safeId);
  if (!wanted.length) return out;
  const kind = storeKind();
  if (kind === "redis") {
    const values = await redis<(string | null)[]>(["HMGET", textKeyFor(visitor), ...wanted]);
    wanted.forEach((id, i) => values?.[i] && out.set(id, values[i]!));
  } else if (kind === "local") {
    await Promise.all(
      wanted.map(async (id) => {
        const text = await readFile(path.join(dirFor(visitor), `${id}.txt`), "utf8").catch(() => null);
        if (text) out.set(id, text);
      }),
    );
  }
  return out;
}

export async function deletePaper(id: string, visitor?: string): Promise<boolean> {
  if (!safeId(id)) return false;
  const KEY = keyFor(visitor);
  const LOCAL_DIR = dirFor(visitor);
  const kind = storeKind();
  if (kind === "redis") {
    await redis(["HDEL", textKeyFor(visitor), id]).catch(() => 0);
    return (await redis<number>(["HDEL", KEY, id])) > 0;
  }
  if (kind === "local") {
    await rm(path.join(LOCAL_DIR, `${id}.txt`), { force: true });
    const file = path.join(LOCAL_DIR, `${id}.json`);
    const existed = await readFile(file).then(() => true, () => false);
    await rm(file, { force: true });
    return existed;
  }
  return false;
}
