"use client";
// Ollama on the visitor's own computer, called straight from their browser: free, private, and
// nothing goes through this site's server except the prompt it builds. Ollama must allow this
// site's origin (OLLAMA_ORIGINS), and Chrome may ask to allow access to devices on the local network.
import { LOCAL_PREFIX } from "./modelLists";
import { ProviderError, type ChatChunk, type ChatMessage } from "./sse";
import type { Effort } from "./types";

const STORE = "researchmind-ollama-local";
export const LOCAL_EVENT = "researchmind-keys";
export const DEFAULT_LOCAL_URL = "http://localhost:11434";

export interface LocalOllama {
  url: string;
  models: string[];
}

export function getLocalOllama(): LocalOllama | null {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "null") as LocalOllama | null;
    return v && typeof v.url === "string" && Array.isArray(v.models) ? v : null;
  } catch {
    return null;
  }
}

export function setLocalOllama(v: LocalOllama | null) {
  try {
    if (v) localStorage.setItem(STORE, JSON.stringify(v));
    else localStorage.removeItem(STORE);
  } catch {
    // storage blocked
  }
  window.dispatchEvent(new Event(LOCAL_EVENT));
}

const unreachable = (url: string) =>
  `Couldn't reach Ollama at ${url}. Check that Ollama is running, and that it allows this site: set OLLAMA_ORIGINS=${window.location.origin} and restart Ollama. If your browser asks to let this site use devices on your local network, choose Allow. (Safari blocks this; use Chrome, Edge or Firefox.)`;

export function normaliseUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim() || DEFAULT_LOCAL_URL);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** Checks Ollama answers and lists the models pulled on it. */
export async function connectLocalOllama(rawUrl: string): Promise<LocalOllama> {
  const url = normaliseUrl(rawUrl);
  if (!url) throw new Error("That isn't a web address. It's usually http://localhost:11434.");
  let res: Response;
  try {
    res = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(8000) });
  } catch {
    throw new Error(unreachable(url));
  }
  if (!res.ok) throw new Error(`Ollama at ${url} answered ${res.status}.`);
  const body = (await res.json()) as { models?: { name?: string; model?: string }[] };
  const models = (body.models ?? []).map((m) => m.name ?? m.model ?? "").filter((n) => n && !/embed/i.test(n));
  if (!models.length) throw new Error("Ollama is running but has no chat models yet. In a terminal, run: ollama pull gpt-oss:20b");
  const value = { url, models };
  setLocalOllama(value);
  return value;
}

/** Streams a chat from the visitor's Ollama (its native API, so we can ask for a bigger context window). */
export async function* streamLocalOllama(opts: {
  model: string;
  messages: ChatMessage[];
  effort: Effort;
  json?: boolean;
  signal?: AbortSignal;
}): AsyncGenerator<ChatChunk> {
  const local = getLocalOllama();
  if (!local) throw new ProviderError("Your Ollama isn't connected. Open Connect AI to connect it.");
  const model = opts.model.startsWith(LOCAL_PREFIX) ? opts.model.slice(LOCAL_PREFIX.length) : opts.model;
  // GPT-OSS takes a thinking level; other thinking models think by default.
  const think = /^gpt-oss/.test(model) ? { think: opts.effort === "extra" ? "high" : opts.effort } : {};
  let res: Response;
  try {
    res = await fetch(`${local.url}/api/chat`, {
      method: "POST",
      signal: opts.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: opts.messages,
        stream: true,
        ...think,
        ...(opts.json ? { format: "json" } : {}),
        options: { num_ctx: 32768 },
      }),
    });
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    throw new ProviderError(unreachable(local.url));
  }
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ProviderError(`Your Ollama said: ${body.error ?? res.statusText}`, res.status);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      let chunk: { message?: { content?: string; thinking?: string }; done?: boolean; done_reason?: string; error?: string };
      try {
        chunk = JSON.parse(line);
      } catch {
        continue;
      }
      if (chunk.error) throw new ProviderError(`Your Ollama said: ${chunk.error}`);
      if (chunk.message?.thinking) yield { type: "reasoning", text: chunk.message.thinking };
      if (chunk.message?.content) yield { type: "text", text: chunk.message.content };
      if (chunk.done) yield { type: "finish", reason: chunk.done_reason === "length" ? "length" : "stop" };
    }
  }
}
