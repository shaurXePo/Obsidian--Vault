// Model lists shared by server and browser (no server-only imports here).
import type { ModelOption } from "./types";

/** OpenRouter models. ":free" endpoints cost nothing but are rate limited, and the provider may log prompts. */
export const OPENROUTER_MODELS: ModelOption[] = [
  // OpenRouter withdrew the free GPT-OSS 120B endpoint (Dec 2026): only the paid one is listed.
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra 550B (free)" },
  { id: "openai/gpt-oss-20b:free", label: "GPT-OSS 20B (free)" },
  { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B" },
  { id: "nvidia/nemotron-3-ultra-550b-a55b", label: "Nemotron 3 Ultra 550B" },
  { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B" },
  { id: "amazon/ergo-1.0", label: "Amazon Ergo" },
  { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5 (via OpenRouter)" },
  { id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5 (via OpenRouter)" },
];

/** Claude straight from the Anthropic API. */
export const CLAUDE_MODELS: ModelOption[] = [
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
];
