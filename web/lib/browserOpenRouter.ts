"use client";
// OpenRouter called straight from the visitor's browser with their own key (OpenRouter allows this).
// Nothing then runs on this site's server while the model works, so a slow model reading a long
// paper isn't cut off by the server's 5-minute limit.
import { ProviderError, readChatStream, type ChatChunk, type ChatMessage } from "./sse";
import type { Effort } from "./types";

function explain(status: number, message: string): string {
  if (status === 401) return "OpenRouter rejected your key. Reconnect on the Connect AI page.";
  if (status === 402) return "Your OpenRouter account is out of credit for this model.";
  if (status === 404) return `OpenRouter doesn't serve this model right now: ${message}`;
  if (status === 429 && /per-?day|per day|daily/i.test(message)) {
    return "You've used today's free requests on OpenRouter (50 a day across all free models; 1,000 a day once you've bought $10 of credit). They reset at midnight UTC, or pick a paid model.";
  }
  if (status === 429) return "This model is rate limited right now (free models allow 20 a minute).";
  return `OpenRouter error (${status}): ${message}`;
}

export async function* streamOpenRouterFromBrowser(opts: {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  effort: Effort;
  maxTokens: number;
  signal?: AbortSignal;
}): AsyncGenerator<ChatChunk> {
  let res: Response;
  try {
    res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      signal: opts.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.apiKey}`,
        "X-Title": "ResearchMind",
        "HTTP-Referer": window.location.origin,
      },
      body: JSON.stringify({
        model: opts.model,
        messages: opts.messages,
        stream: true,
        max_tokens: opts.maxTokens * (opts.effort === "extra" ? 2 : 1),
        reasoning: { effort: opts.effort === "extra" ? "high" : opts.effort },
      }),
    });
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    throw new ProviderError("Couldn't reach OpenRouter. Check your internet connection.", 503);
  }
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new ProviderError(explain(res.status, body.error?.message ?? res.statusText), res.status);
  }
  yield* readChatStream(res.body, explain);
}
