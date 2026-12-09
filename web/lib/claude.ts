// Claude through the Anthropic API, with either the server's key or a key a user connected.
import Anthropic from "@anthropic-ai/sdk";
import type { Effort } from "./types";

export { CLAUDE_MODELS } from "./modelLists";

export const isClaudeModel = (id: string) => /^claude-[a-z0-9-]+$/.test(id);

const EFFORT: Record<Effort, "low" | "medium" | "high" | "xhigh"> = { low: "low", medium: "medium", high: "high", extra: "xhigh" };

/** Streams Claude's answer text. `cachedSystem` is a long, stable block worth prompt-caching. */
export async function streamClaudeText(opts: {
  apiKey: string;
  model: string;
  system: string;
  cachedSystem?: string;
  user: string;
  effort: Effort;
  maxTokens?: number;
  signal?: AbortSignal;
  onText: (text: string) => void;
}): Promise<{ stop: string | null }> {
  const response = new Anthropic({ apiKey: opts.apiKey }).beta.messages.stream(
    {
      model: opts.model,
      max_tokens: (opts.maxTokens ?? 16000) * (opts.effort === "extra" ? 2 : 1),
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: EFFORT[opts.effort] },
      system: [
        { type: "text", text: opts.system },
        ...(opts.cachedSystem ? [{ type: "text" as const, text: opts.cachedSystem, cache_control: { type: "ephemeral" as const } }] : []),
      ],
      messages: [{ role: "user", content: opts.user }],
    },
    { signal: opts.signal },
  );
  response.on("text", opts.onText);
  const final = await response.finalMessage();
  return { stop: final.stop_reason };
}

export function claudeError(err: unknown): string | null {
  if (err instanceof Anthropic.AuthenticationError) return "The Claude API key was rejected. Check it on the Connect AI page.";
  if (err instanceof Anthropic.PermissionDeniedError) return "That Claude API key can't use this model.";
  if (err instanceof Anthropic.RateLimitError) return "Claude is rate limited right now. Try again in a moment.";
  if (err instanceof Anthropic.APIError) return `Claude API error (${err.status ?? "network"}): ${err.message}`;
  return null;
}
