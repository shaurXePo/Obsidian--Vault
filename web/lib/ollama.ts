// Ollama through this site's server: Ollama Cloud with an API key (a visitor's own, or OLLAMA_API_KEY),
// or, when you run ResearchMind yourself, your own Ollama server at OLLAMA_BASE_URL
// (e.g. http://localhost:11434/v1, no key needed). Models on a visitor's own computer don't come
// through here: their browser talks to their Ollama directly (lib/localOllama.ts).
import { OLLAMA_CLOUD_DEFAULTS, OLLAMA_PREFIX, ollamaCloudOption } from "./modelLists";

const SELF_HOSTED_GROUP = "Ollama · this site’s server";
import { streamCompletions, type StreamOptions } from "./openrouter";
import type { ChatChunk } from "./sse";
import type { ModelOption } from "./types";

const CLOUD = "https://ollama.com/v1";

/** The OpenAI-compatible base URL the server calls, and whether it is Ollama's cloud. */
export function ollamaBase(): { url: string; cloud: boolean } {
  const url = (process.env.OLLAMA_BASE_URL || CLOUD).replace(/\/+$/, "");
  return { url, cloud: url === CLOUD };
}

/** The server can run Ollama models without a visitor's key: a site key, or a self-hosted Ollama. */
export const serverHasOllama = () => !!process.env.OLLAMA_API_KEY || !ollamaBase().cloud;

function explain(status: number, message: string): string {
  if (status === 401 || status === 403) return "Ollama rejected the API key. Check it on the Connect AI page (keys are at ollama.com/settings/keys).";
  if (status === 402) return "Ollama says this account has no credit left for cloud models.";
  if (status === 404) return `Ollama doesn't have this model: ${message}`;
  if (status === 429) return "Ollama is rate limiting this account right now. Try again in a minute or pick another model.";
  return `Ollama error (${status}): ${message}`;
}

export function streamOllama(opts: StreamOptions): AsyncGenerator<ChatChunk> {
  const { url } = ollamaBase();
  const key = opts.apiKey || process.env.OLLAMA_API_KEY;
  return streamCompletions({
    ...opts,
    model: opts.model.startsWith(OLLAMA_PREFIX) ? opts.model.slice(OLLAMA_PREFIX.length) : opts.model,
    url: `${url}/chat/completions`,
    explain,
    headers: key ? { Authorization: `Bearer ${key}` } : {},
  });
}

let cache: { at: number; models: ModelOption[] } | null = null;

/** The models Ollama offers (its cloud catalogue, or what a self-hosted Ollama has pulled), cached 6 hours. */
export async function ollamaModels(): Promise<ModelOption[]> {
  if (cache && Date.now() - cache.at < 6 * 3600_000) return cache.models;
  const { url, cloud } = ollamaBase();
  try {
    const res = await fetch(`${url.replace(/\/v1$/, "")}/api/tags`, { signal: AbortSignal.timeout(5000), cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { models?: { name?: string; model?: string }[] };
    const names = (body.models ?? []).map((m) => m.name ?? m.model ?? "").filter((n) => n && !/embed/i.test(n));
    if (!names.length) throw new Error("empty");
    // Familiar strong models first, then the rest as Ollama lists them.
    names.sort((a, b) => rank(a) - rank(b));
    cache = { at: Date.now(), models: names.map((n) => (cloud ? ollamaCloudOption(n) : { ...ollamaCloudOption(n), group: SELF_HOSTED_GROUP })) };
  } catch {
    cache = { at: Date.now() - 5.5 * 3600_000, models: cloud ? OLLAMA_CLOUD_DEFAULTS.map(ollamaCloudOption) : [] }; // retry in 30 min
  }
  return cache.models;
}

const rank = (name: string) => {
  const i = OLLAMA_CLOUD_DEFAULTS.indexOf(name);
  return i < 0 ? 100 : i;
};
