// OpenRouter: one OpenAI-compatible API for many open models (Nemotron, GPT-OSS, …).
// Set OPENROUTER_API_KEY. Optional: OPENROUTER_MODEL (default model) and OPENROUTER_MODELS
// ("id|Label,id|Label" — replaces the list people can pick from), OPENROUTER_BASE_URL (a proxy).
import { OPENROUTER_MODELS } from "./modelLists";
import type { Effort, ModelOption } from "./types";

const API = `${(process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/+$/, "")}/chat/completions`;

export const DEFAULT_MODELS = OPENROUTER_MODELS;

/** Any OpenRouter model id, e.g. "openai/gpt-oss-120b:free". Users paying with their own key may pick any. */
export const isOpenRouterModel = (id: string) => /^[a-z0-9][\w.-]*\/[\w.:-]+$/i.test(id);

export function openRouterModels(): ModelOption[] {
  const custom = (process.env.OPENROUTER_MODELS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [id, label] = s.split("|").map((x) => x.trim());
      return { id, label: label || id.split("/").pop()! };
    });
  const list = custom.length ? custom : DEFAULT_MODELS;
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

export class OpenRouterError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export type ChatChunk = { type: "text"; text: string } | { type: "reasoning"; text: string } | { type: "finish"; reason: string | null };

function explain(status: number, message: string): string {
  if (status === 401) return "OpenRouter rejected the API key. Check OPENROUTER_API_KEY.";
  if (status === 402) return "OpenRouter says the account is out of credit. Use a :free model or add credit.";
  if (status === 429) return "This model is rate limited right now (free models have tight limits). Wait a minute or pick another model.";
  return `OpenRouter error (${status}): ${message}`;
}

/** Streams a chat completion. Yields answer text, reasoning text and the finish reason. */
export async function* streamChat(opts: {
  model: string;
  messages: ChatMessage[];
  signal?: AbortSignal;
  maxTokens?: number;
  json?: boolean;
  effort?: Effort;
  /** A user's own key; falls back to OPENROUTER_API_KEY. */
  apiKey?: string | null;
}): AsyncGenerator<ChatChunk> {
  const effort = opts.effort ?? "medium";
  const maxTokens = (opts.maxTokens ?? 16000) * (effort === "extra" ? 2 : 1);
  const key = opts.apiKey || process.env.OPENROUTER_API_KEY;
  if (!key) throw new OpenRouterError("No OpenRouter key: connect OpenRouter on the Connect AI page, or set OPENROUTER_API_KEY on the server.");
  const res = await fetch(API, {
    method: "POST",
    signal: opts.signal,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "X-Title": "ResearchMind",
      ...(process.env.SITE_URL ? { "HTTP-Referer": process.env.SITE_URL } : {}),
    },
    body: JSON.stringify({
      model: opts.model,
      messages: opts.messages,
      stream: true,
      max_tokens: maxTokens,
      // OpenRouter passes this to reasoning models (GPT-OSS, Nemotron) and ignores it for others.
      reasoning: { effort: effort === "extra" ? "high" : effort },
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new OpenRouterError(explain(res.status, body.error?.message ?? res.statusText), res.status);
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
      if (!line.startsWith("data:")) continue; // ": OPENROUTER PROCESSING" keep-alives and blank lines
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      let chunk: {
        error?: { message?: string; code?: number };
        choices?: { delta?: { content?: string | null; reasoning?: string | null }; finish_reason?: string | null }[];
      };
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      if (chunk.error) throw new OpenRouterError(explain(chunk.error.code ?? 500, chunk.error.message ?? "stream error"), chunk.error.code);
      const choice = chunk.choices?.[0];
      if (choice?.delta?.reasoning) yield { type: "reasoning", text: choice.delta.reasoning };
      if (choice?.delta?.content) yield { type: "text", text: choice.delta.content };
      if (choice?.finish_reason) yield { type: "finish", reason: choice.finish_reason };
    }
  }
}
