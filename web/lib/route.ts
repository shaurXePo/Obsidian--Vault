// Decides, per request, which provider and key answer: a key the user connected (sent in a header
// from their browser, never stored here) or the server's own key from the environment. Also builds
// the list of backup models tried when the chosen one is down (see lib/fallback.ts).
import { isClaudeModel } from "./claude";
import { CLAUDE_MODELS, FREE_ROUTER, HF_BACKUPS, HF_PREFIX, OLLAMA_PREFIX, OPENROUTER_FREE_MODELS, isHfModel, isOllamaCloudModel } from "./modelLists";
import { serverHasHf } from "./huggingface";
import { ollamaBase, serverHasOllama } from "./ollama";
import { isFreeOpenRouterModel, isOpenRouterModel, openRouterModels } from "./openrouter";

export const USER_OPENROUTER_HEADER = "x-user-openrouter-key";
export const USER_ANTHROPIC_HEADER = "x-user-anthropic-key";
export const USER_OLLAMA_HEADER = "x-user-ollama-key";
export const USER_HF_HEADER = "x-user-hf-key";

export type Route =
  | { kind: "openrouter"; model: string; apiKey: string; byUser: boolean }
  | { kind: "claude"; model: string; apiKey: string; byUser: boolean }
  | { kind: "ollama"; model: string; apiKey: string | null; byUser: boolean }
  | { kind: "hf"; model: string; apiKey: string; byUser: boolean };

const clean = (v: string | null) => (v && /^[\w.-]{20,300}$/.test(v.trim()) ? v.trim() : null);

export function userKeys(headers: Headers) {
  return {
    openrouter: clean(headers.get(USER_OPENROUTER_HEADER)),
    anthropic: clean(headers.get(USER_ANTHROPIC_HEADER)),
    ollama: clean(headers.get(USER_OLLAMA_HEADER)),
    hf: clean(headers.get(USER_HF_HEADER)),
  };
}

/** The provider for this model, or an error saying what to connect. */
export function routeFor(requested: unknown, headers: Headers): Route | { error: string } {
  const user = userKeys(headers);
  const id = typeof requested === "string" ? requested.trim() : "";
  const serverOR = process.env.OPENROUTER_API_KEY || null;
  const serverClaude = process.env.ANTHROPIC_API_KEY || null;

  if (id.startsWith("local:")) return { error: "Models on your own computer run from your browser, not through the site. Reload the page and try again." };
  if (id && isHfModel(id)) {
    const key = user.hf ?? process.env.HF_TOKEN ?? null;
    if (!key) return { error: "To use Hugging Face models, add a Hugging Face token on the Connect AI page." };
    return { kind: "hf", model: id, apiKey: key, byUser: !!user.hf };
  }
  if (id && isOllamaCloudModel(id)) {
    // A visitor's key only ever goes to Ollama's cloud, never to a self-hosted URL.
    if (user.ollama && ollamaBase().cloud) return { kind: "ollama", model: id, apiKey: user.ollama, byUser: true };
    if (serverHasOllama()) return { kind: "ollama", model: id, apiKey: process.env.OLLAMA_API_KEY || null, byUser: false };
    return { error: "To use Ollama Cloud models, add an Ollama API key on the Connect AI page." };
  }
  if (id && isClaudeModel(id)) {
    const key = user.anthropic ?? serverClaude;
    if (!key) return { error: "To use Claude directly, connect a Claude API key on the Connect AI page." };
    if (!user.anthropic && !CLAUDE_MODELS.some((m) => m.id === id)) return { error: "Unknown Claude model." };
    return { kind: "claude", model: id, apiKey: key, byUser: !!user.anthropic };
  }
  if (id && isOpenRouterModel(id)) {
    const key = user.openrouter ?? serverOR;
    if (!key) return { error: "To use this model, connect OpenRouter on the Connect AI page." };
    // On the server's key: the models the owner listed, plus any free one (they cost nothing).
    if (!user.openrouter && !isFreeOpenRouterModel(id) && !openRouterModels().some((m) => m.id === id)) {
      return { error: "Paid models run on your own OpenRouter account: connect it on the Connect AI page, or pick a free model." };
    }
    return { kind: "openrouter", model: id, apiKey: key, byUser: !!user.openrouter };
  }
  // No model named: the first one available.
  if (user.openrouter || serverOR) return { kind: "openrouter", model: openRouterModels()[0].id, apiKey: (user.openrouter ?? serverOR)!, byUser: !!user.openrouter };
  if (user.anthropic || serverClaude) return { kind: "claude", model: CLAUDE_MODELS[0].id, apiKey: (user.anthropic ?? serverClaude)!, byUser: !!user.anthropic };
  if (user.ollama || serverHasOllama()) return routeFor(OLLAMA_PREFIX + "gpt-oss:120b", headers);
  if (user.hf || serverHasHf()) return routeFor(HF_PREFIX + HF_BACKUPS[0], headers);
  return { error: "No AI connected. Open Connect AI to sign in with OpenRouter, run Ollama, or add a Hugging Face or Claude key." };
}

/**
 * The chosen model, then backups to try if it is down or rate limited before it starts answering.
 * OpenRouter backs up onto free models only, so a fallback never costs money; Ollama Cloud onto GPT-OSS.
 */
export function fallbackChain(route: Route): string[] {
  if (route.kind === "openrouter") {
    const free = OPENROUTER_FREE_MODELS.map((m) => m.id).filter((m) => m !== route.model && m !== FREE_ROUTER);
    return [route.model, ...free.slice(0, 3), ...(route.model === FREE_ROUTER ? [] : [FREE_ROUTER])];
  }
  if (route.kind === "ollama" && ollamaBase().cloud) {
    return [route.model, ...["gpt-oss:120b", "gpt-oss:20b"].map((m) => OLLAMA_PREFIX + m).filter((m) => m !== route.model)];
  }
  if (route.kind === "hf") return [route.model, ...HF_BACKUPS.map((m) => HF_PREFIX + m).filter((m) => m !== route.model)];
  return [route.model];
}
