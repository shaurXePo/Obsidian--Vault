// OpenRouter: one OpenAI-compatible API for many open models (Nemotron, GLM, Gemma, GPT-OSS, …).
// Set OPENROUTER_API_KEY. Optional: OPENROUTER_MODEL (default model) and OPENROUTER_MODELS
// ("id|Label,id|Label" — replaces the list people can pick from), OPENROUTER_BASE_URL (a proxy).
import { FREE_ROUTER, OPENROUTER_FREE_MODELS, OPENROUTER_MODELS } from "./modelLists";
import { ProviderError, readChatStream, type ChatChunk, type ChatMessage } from "./sse";
import type { Effort, ModelOption } from "./types";

export { ProviderError as OpenRouterError, type ChatChunk, type ChatMessage };

export const OPENROUTER_BASE = (process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/+$/, "");

export const DEFAULT_MODELS = OPENROUTER_MODELS;

/** Any OpenRouter model id, e.g. "z-ai/glm-5.3:free". Users paying with their own key may pick any. */
export const isOpenRouterModel = (id: string) => /^[a-z0-9][\w.-]*\/[\w.:-]+$/i.test(id);

/** Free to run, so fine on the site's own key whatever the owner listed. */
export const isFreeOpenRouterModel = (id: string) => isOpenRouterModel(id) && (id.endsWith(":free") || id === FREE_ROUTER);

/**
 * The models the site's own key runs: free ones, unless the owner lists models in OPENROUTER_MODELS
 * or sets OPENROUTER_ALLOW_PAID=1. Visitors who connect their own OpenRouter account get them all.
 */
export function openRouterModels(): ModelOption[] {
  const custom = (process.env.OPENROUTER_MODELS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [id, label] = s.split("|").map((x) => x.trim());
      return { id, label: label || id.split("/").pop()!, free: isFreeOpenRouterModel(id) } as ModelOption;
    });
  const list = custom.length ? custom : process.env.OPENROUTER_ALLOW_PAID === "1" ? [...DEFAULT_MODELS] : [...OPENROUTER_FREE_MODELS];
  const preferred = process.env.OPENROUTER_MODEL?.trim();
  if (preferred && !list.some((m) => m.id === preferred)) list.unshift({ id: preferred, label: preferred.split("/").pop()! });
  return preferred ? [...list].sort((a, b) => (a.id === preferred ? -1 : b.id === preferred ? 1 : 0)) : list;
}

export function pickEffort(requested: unknown): Effort {
  return requested === "low" || requested === "high" || requested === "extra" ? requested : "medium";
}

export function pickModel(requested: unknown): ModelOption {
  const models = openRouterModels();
  return models.find((m) => m.id === requested) ?? models[0];
}

function explain(status: number, message: string): string {
  if (status === 401) return "OpenRouter rejected the API key. Reconnect on the Connect AI page.";
  if (status === 402) return "OpenRouter says the account is out of credit. Pick a free model or add credit.";
  if (status === 404) return `OpenRouter doesn't serve this model right now: ${message}`;
  if (status === 429 && /per-?day|per day|daily/i.test(message)) {
    return "You've used today's free requests on OpenRouter (50 a day across all free models; 1,000 a day once you've bought $10 of credit). They reset at midnight UTC, or pick a paid model.";
  }
  if (status === 429) return "This model is rate limited right now (free models have tight limits).";
  return `OpenRouter error (${status}): ${message}`;
}

export interface StreamOptions {
  model: string;
  /** How to ask for reasoning effort: OpenRouter's {reasoning:{effort}}, OpenAI's reasoning_effort, or not at all. */
  reasoningStyle?: "openrouter" | "openai" | "none";
  /** Values the model accepts for reasoning_effort (Hugging Face lists them per model). */
  efforts?: string[];
  /** The most output tokens the model's providers allow. */
  maxOutput?: number;
  messages: ChatMessage[];
  signal?: AbortSignal;
  maxTokens?: number;
  json?: boolean;
  effort?: Effort;
  apiKey?: string | null;
}

function reasoningParams(opts: StreamOptions, effort: Effort): Record<string, unknown> {
  const want = effort === "extra" ? "high" : effort;
  const style = opts.reasoningStyle ?? "openrouter";
  // Reasoning models (GPT-OSS, Nemotron, …) use this; others ignore it.
  if (style === "openrouter") return { reasoning: { effort: want } };
  if (style === "none" || !opts.efforts?.length) return {};
  // The nearest level the model supports, e.g. "high" when it offers only low and high.
  const order = ["minimal", "low", "medium", "high", "xhigh"];
  const target = effort === "extra" && opts.efforts.includes("xhigh") ? "xhigh" : want;
  const distance = (e: string) => Math.abs(order.indexOf(e) - order.indexOf(target));
  // Nearest level; on a tie, the higher one (Medium → High when only Low and High exist).
  const pick = [...opts.efforts].sort((a, b) => distance(a) - distance(b) || order.indexOf(b) - order.indexOf(a))[0];
  return { reasoning_effort: pick };
}

/** POSTs an OpenAI-style streaming chat completion and yields its chunks. */
export async function* streamCompletions(
  opts: StreamOptions & { url: string; headers: Record<string, string>; explain: (status: number, message: string) => string },
): AsyncGenerator<ChatChunk> {
  const effort = opts.effort ?? "medium";
  const res = await fetch(opts.url, {
    method: "POST",
    signal: opts.signal,
    headers: { "Content-Type": "application/json", ...opts.headers },
    body: JSON.stringify({
      model: opts.model,
      messages: opts.messages,
      stream: true,
      max_tokens: Math.min((opts.maxTokens ?? 16000) * (effort === "extra" ? 2 : 1), opts.maxOutput ?? Infinity),
      ...reasoningParams(opts, effort),
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
    }),
  }).catch((err) => {
    if (opts.signal?.aborted) throw err;
    throw new ProviderError(opts.explain(503, err instanceof Error ? err.message : "network error"), 503);
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    let message = res.statusText;
    try {
      const body = JSON.parse(text) as { error?: { message?: string } | string };
      message = (typeof body.error === "string" ? body.error : body.error?.message) ?? message;
    } catch {
      if (text) message = text.slice(0, 200);
    }
    throw new ProviderError(opts.explain(res.status, message), res.status);
  }
  yield* readChatStream(res.body, opts.explain);
}

/** Streams an OpenRouter chat completion: answer text, reasoning text and the finish reason. */
export function streamChat(opts: StreamOptions): AsyncGenerator<ChatChunk> {
  const key = opts.apiKey || process.env.OPENROUTER_API_KEY;
  if (!key) throw new ProviderError("No OpenRouter key: connect OpenRouter on the Connect AI page, or set OPENROUTER_API_KEY on the server.");
  return streamCompletions({
    ...opts,
    url: `${OPENROUTER_BASE}/chat/completions`,
    explain,
    headers: {
      Authorization: `Bearer ${key}`,
      "X-Title": "ResearchMind",
      ...(process.env.SITE_URL ? { "HTTP-Referer": process.env.SITE_URL } : {}),
    },
  });
}

/* ---------- today's free models, straight from OpenRouter ---------- */

let liveCache: { at: number; models: ModelOption[] } | null = null;

/** Every free OpenRouter model with room for a paper, cached for 6 hours. Empty if OpenRouter can't be reached. */
export async function liveFreeModels(): Promise<ModelOption[]> {
  if (liveCache && Date.now() - liveCache.at < 6 * 3600_000) return liveCache.models;
  try {
    const res = await fetch(`${OPENROUTER_BASE}/models`, { signal: AbortSignal.timeout(5000), cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { data?: { id: string; name?: string; context_length?: number; pricing?: { prompt?: string; completion?: string } }[] };
    const models = (body.data ?? [])
      // Only ":free" ids: the site's own key may run those whatever the owner listed (see lib/route.ts).
      .filter((m) => isFreeOpenRouterModel(m.id) && m.pricing?.prompt === "0" && m.pricing?.completion === "0")
      .filter((m) => (m.context_length ?? 0) >= 32_000 && !/guard|toolcall|embed|moderation/i.test(m.id))
      .map((m) => ({
        id: m.id,
        label: (m.name ?? m.id).replace(/\s*\(free\)\s*$/i, "").replace(/^[^:]+:\s*/, ""),
        free: true,
      }));
    liveCache = { at: Date.now(), models };
    return models;
  } catch {
    return liveCache?.models ?? [];
  }
}
