// Which model answers Ask (and maps uploaded papers). AI_PROVIDER ("openrouter" | "gemini" | "claude")
// forces one; otherwise OpenRouter if OPENROUTER_API_KEY is set, then Gemini, then Claude.
import { CLAUDE_MODELS } from "./modelLists";
import { openRouterModels } from "./openrouter";
import type { ModelOption } from "./types";

export type Provider =
  | { id: "openrouter"; label: string; model: string; models: ModelOption[] }
  | { id: "gemini"; label: string; model: string; models: ModelOption[] }
  | { id: "claude"; label: string; model: string; models: ModelOption[] };

export const CLAUDE_MODEL = "claude-opus-5-5";
export const GEMINI_DEFAULT_MODEL = "gemini-flash-latest";

export function aiProvider(): Provider | null {
  const forced = process.env.AI_PROVIDER?.toLowerCase();
  const models = process.env.OPENROUTER_API_KEY ? openRouterModels() : [];
  const openrouter: Provider | null = models.length ? { id: "openrouter", label: "AI", model: models[0].id, models } : null;
  const geminiModel = process.env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
  const gemini: Provider | null = process.env.GEMINI_API_KEY
    ? { id: "gemini", label: "Gemini", model: geminiModel, models: [{ id: geminiModel, label: "Gemini" }] }
    : null;
  const claude: Provider | null = process.env.ANTHROPIC_API_KEY
    ? { id: "claude", label: "Claude", model: CLAUDE_MODELS[0].id, models: CLAUDE_MODELS }
    : null;
  if (forced === "openrouter") return openrouter;
  if (forced === "claude") return claude;
  if (forced === "gemini") return gemini;
  return openrouter ?? gemini ?? claude;
}

