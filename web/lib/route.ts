// Decides, per request, which provider and key answer: a key the user connected (sent in a header
// from their browser, never stored here) or the server's own key from the environment.
import { isClaudeModel } from "./claude";
import { CLAUDE_MODELS } from "./modelLists";
import { isOpenRouterModel, openRouterModels } from "./openrouter";

export const USER_OPENROUTER_HEADER = "x-user-openrouter-key";
export const USER_ANTHROPIC_HEADER = "x-user-anthropic-key";

export type Route =
  | { kind: "openrouter"; model: string; apiKey: string; byUser: boolean }
  | { kind: "claude"; model: string; apiKey: string; byUser: boolean };

const clean = (v: string | null) => (v && /^[\w-]{20,300}$/.test(v.trim()) ? v.trim() : null);

export function userKeys(headers: Headers) {
  return { openrouter: clean(headers.get(USER_OPENROUTER_HEADER)), anthropic: clean(headers.get(USER_ANTHROPIC_HEADER)) };
}

/** The provider for this model, or null with a reason. */
export function routeFor(requested: unknown, headers: Headers): Route | { error: string } {
  const user = userKeys(headers);
  const id = typeof requested === "string" ? requested.trim() : "";
  const serverOR = process.env.OPENROUTER_API_KEY || null;
  const serverClaude = process.env.ANTHROPIC_API_KEY || null;

  if (id && isClaudeModel(id)) {
    const key = user.anthropic ?? serverClaude;
    if (!key) return { error: "To use Claude directly, connect a Claude API key on the Connect AI page." };
    if (!user.anthropic && !CLAUDE_MODELS.some((m) => m.id === id)) return { error: "Unknown Claude model." };
    return { kind: "claude", model: id, apiKey: key, byUser: !!user.anthropic };
  }
  if (id && isOpenRouterModel(id)) {
    const key = user.openrouter ?? serverOR;
    if (!key) return { error: "To use this model, connect OpenRouter on the Connect AI page." };
    // On the server's key, only the models the owner allowed; on a user's own key, any model.
    if (!user.openrouter && !openRouterModels().some((m) => m.id === id)) return { error: "That model isn't enabled on this site." };
    return { kind: "openrouter", model: id, apiKey: key, byUser: !!user.openrouter };
  }
  // No model named: the first one available.
  if (user.openrouter || serverOR) return { kind: "openrouter", model: openRouterModels()[0].id, apiKey: (user.openrouter ?? serverOR)!, byUser: !!user.openrouter };
  if (user.anthropic || serverClaude) return { kind: "claude", model: CLAUDE_MODELS[0].id, apiKey: (user.anthropic ?? serverClaude)!, byUser: !!user.anthropic };
  return { error: "No AI connected. Open Connect AI to sign in with OpenRouter or add a Claude API key." };
}
