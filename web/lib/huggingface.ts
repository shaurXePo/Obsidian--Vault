// Hugging Face Inference Providers: one OpenAI-compatible router in front of every model that some
// provider (Together, Fireworks, Novita, Cerebras, …) serves. Billed to the Hugging Face account
// whose token is used: a visitor's own (sent from their browser) or the site's HF_TOKEN.
// Free accounts need to buy credits; PRO accounts get monthly credits included.
import { HF_FREE_GROUP, HF_GROUP, HF_PREFIX } from "./modelLists";
import { streamCompletions, type StreamOptions } from "./openrouter";
import type { ChatChunk } from "./sse";
import type { ModelOption } from "./types";

const ROUTER = (process.env.HF_BASE_URL || "https://router.huggingface.co/v1").replace(/\/+$/, "");

interface HfProvider {
  status?: string;
  context_length?: number;
  is_free?: boolean;
  max_completion_tokens?: number;
}

interface HfModel {
  id: string;
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  reasoning?: { supported_efforts?: string[] };
  providers?: HfProvider[];
}

interface Catalogue {
  at: number;
  options: ModelOption[];
  meta: Map<string, { efforts: string[]; maxOutput?: number }>;
}

let cache: Catalogue | null = null;

/** Every chat model some provider serves right now, cached 6 hours. */
export async function hfCatalogue(): Promise<Catalogue> {
  if (cache && Date.now() - cache.at < 6 * 3600_000) return cache;
  try {
    const res = await fetch(`${ROUTER}/models`, { signal: AbortSignal.timeout(6000), cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { data?: HfModel[] };
    const meta: Catalogue["meta"] = new Map();
    const free: ModelOption[] = [];
    const rest: ModelOption[] = [];
    for (const m of body.data ?? []) {
      const live = (m.providers ?? []).filter((p) => !p.status || p.status === "live");
      const textOut = m.architecture?.output_modalities?.includes("text") ?? true;
      if (!live.length || !textOut || !/^[\w.-]+\/[\w.-]+$/.test(m.id)) continue;
      const caps = live.map((p) => p.max_completion_tokens).filter((n): n is number => typeof n === "number" && n > 0);
      meta.set(m.id, { efforts: m.reasoning?.supported_efforts ?? [], maxOutput: caps.length ? Math.max(...caps) : undefined });
      const isFree = live.some((p) => p.is_free);
      const context = Math.max(0, ...live.map((p) => p.context_length ?? 0));
      const option: ModelOption = {
        id: HF_PREFIX + m.id,
        label: `${m.id}${context ? ` · ${context >= 1_000_000 ? `${Math.round(context / 1_000_000)}M` : `${Math.round(context / 1000)}k`}` : ""}`,
        group: isFree ? HF_FREE_GROUP : HF_GROUP,
        free: isFree,
      };
      (isFree ? free : rest).push(option);
    }
    cache = { at: Date.now(), options: [...free, ...rest], meta };
  } catch {
    // Keep what we had; try again in 30 minutes.
    cache = { at: Date.now() - 5.5 * 3600_000, options: cache?.options ?? [], meta: cache?.meta ?? new Map() };
  }
  return cache;
}

export const serverHasHf = () => !!process.env.HF_TOKEN;

function explain(status: number, message: string): string {
  if (status === 401 || status === 403) return "Hugging Face rejected the token. It needs the “Make calls to Inference Providers” permission (Connect AI page).";
  if (status === 402) return "Your Hugging Face account has no inference credit left. Add credit at huggingface.co/settings/billing, or pick another model.";
  if (status === 404) return `Hugging Face has no provider serving this model right now: ${message}`;
  if (status === 429) return "Hugging Face is rate limiting this account. Try again in a minute or pick another model.";
  return `Hugging Face error (${status}): ${message}`;
}

export async function* streamHf(opts: StreamOptions): AsyncGenerator<ChatChunk> {
  const model = opts.model.startsWith(HF_PREFIX) ? opts.model.slice(HF_PREFIX.length) : opts.model;
  const info = (await hfCatalogue()).meta.get(model);
  const key = opts.apiKey || process.env.HF_TOKEN;
  yield* streamCompletions({
    ...opts,
    model,
    url: `${ROUTER}/chat/completions`,
    explain,
    headers: key ? { Authorization: `Bearer ${key}` } : {},
    reasoningStyle: "openai",
    efforts: info?.efforts,
    maxOutput: info?.maxOutput,
  });
}
