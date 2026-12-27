// Model lists shared by server and browser (no server-only imports here).
// OpenRouter's free endpoints come and go (it withdrew free GPT-OSS 120B and 20B in late 2026),
// so this list is only the starting point: /api/models adds every free model OpenRouter lists
// today, and a model that is down or rate limited hands over to the next free one (lib/fallback.ts).
import type { ModelOption } from "./types";

export const FREE_GROUP = "Free · OpenRouter";
export const PAID_GROUP = "Paid · OpenRouter";
export const LIVE_GROUP = "More free models (live from OpenRouter)";
export const CLAUDE_GROUP = "Claude · Anthropic API";
export const OLLAMA_CLOUD_GROUP = "Ollama Cloud";
export const OLLAMA_LOCAL_GROUP = "Ollama · on this computer (free)";
export const HF_GROUP = "Hugging Face";
export const HF_FREE_GROUP = "Hugging Face · free providers";

/** OpenRouter's router that sends each request to whichever free model is up. */
export const FREE_ROUTER = "openrouter/free";

const free = (id: string, label: string): ModelOption => ({ id, label, group: FREE_GROUP, free: true });
const paid = (id: string, label: string): ModelOption => ({ id, label, group: PAID_GROUP });

/** ":free" endpoints cost nothing but are rate limited, and their providers may log prompts. */
export const OPENROUTER_FREE_MODELS: ModelOption[] = [
  free("nvidia/nemotron-3-ultra-550b-a55b:free", "Nemotron 3 Ultra 550B"),
  free("meta/muse-glimmer-1.5:free", "Muse Glimmer 1.5 30B (Meta)"),
  free("z-ai/glm-5.3:free", "GLM 5.3"),
  free("nvidia/nemotron-3.5-super-vl:free", "Nemotron 3.5 Super"),
  free("google/gemma-4-31b-it:free", "Gemma 4 31B"),
  free("prime-intellect/intellect-4:free", "INTELLECT-4"),
  free("nvidia/nemotron-3.5-lightning:free", "Nemotron 3.5 Lightning (fast)"),
  free("google/gemma-4-26b-a4b-it:free", "Gemma 4 26B A4B (fast)"),
  free("nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", "Nemotron 3 Nano 30B (fast)"),
  free("recursive/flint-v1.1:free", "Flint 1.1 40B (fast)"),
  free(FREE_ROUTER, "Auto: any free model that's up"),
];

export const CHINA_GROUP = "Chinese models · OpenRouter (paid)";
const cn = (id: string, label: string): ModelOption => ({ id, label, group: CHINA_GROUP });

/** Qwen, DeepSeek, Kimi, GLM, Hunyuan, MiniMax and Step (OpenRouter catalogue, Dec 2026). */
export const OPENROUTER_CHINESE_MODELS: ModelOption[] = [
  // Qwen (Alibaba)
  cn("qwen/qwen4-max-20261115", "Qwen 4 Max"),
  cn("qwen/qwen3.8-max-0902", "Qwen 3.8 Max"),
  cn("qwen/qwen3.8-max-prime", "Qwen 3.8 Max Prime"),
  cn("qwen/qwen4-35b-a3b", "Qwen 4 35B A3B"),
  cn("qwen/qwen3.8-27b", "Qwen 3.8 27B"),
  // DeepSeek
  cn("deepseek/deepseek-v4-pro", "DeepSeek V4 Pro"),
  cn("deepseek/deepseek-v4.1-flash-1214", "DeepSeek V4.1 Flash (Dec)"),
  cn("deepseek/deepseek-v4-flash", "DeepSeek V4 Flash"),
  cn("deepseek/deepseek-v3.2", "DeepSeek V3.2"),
  cn("deepseek/deepseek-r1-0528", "DeepSeek R1"),
  // Kimi (Moonshot AI)
  cn("moonshotai/kimi-k3.1-pro", "Kimi K3.1 Pro"),
  cn("moonshotai/kimi-k3", "Kimi K3"),
  cn("moonshotai/kimi-k3.2-flash", "Kimi K3.2 Flash"),
  cn("moonshotai/kimi-k2.7-code", "Kimi K2.7 Code"),
  cn("moonshotai/kimi-k2.6", "Kimi K2.6"),
  // GLM (Z.ai / Zhipu)
  cn("z-ai/glm-5.4", "GLM 5.4"),
  cn("z-ai/glm-5.3", "GLM 5.3"),
  cn("z-ai/glm-5.2", "GLM 5.2"),
  cn("z-ai/glm-5", "GLM 5"),
  // Hunyuan (Tencent)
  cn("tencent/hy4", "Tencent Hy4"),
  cn("tencent/hy4-preview", "Tencent Hy4 Preview"),
  // MiniMax
  cn("minimax/minimax-m3", "MiniMax M3"),
  cn("minimax/minimax-m3.1-flash", "MiniMax M3.1 Flash"),
  // StepFun
  cn("stepfun/step-5-preview", "Step 5 Preview"),
];

export const OPENROUTER_PAID_MODELS: ModelOption[] = [
  paid("openai/gpt-oss-120b", "GPT-OSS 120B"),
  paid("openai/gpt-oss-20b", "GPT-OSS 20B"),
  paid("nvidia/nemotron-3-ultra-550b-a55b", "Nemotron 3 Ultra 550B"),
  paid("meta/muse-glimmer-1.5", "Muse Glimmer 1.5 30B"),
  paid("thinkingmachines/inkling-2-mini", "Inkling 2 Mini 26B"),
  paid("amazon/ergo-1.0", "Amazon Ergo"),
  paid("amazon/nova-2-lite-v1", "Amazon Nova 2 Lite"),
  paid("anthropic/claude-sonnet-5.5", "Claude Sonnet 5.5"),
  paid("anthropic/claude-opus-5.5", "Claude Opus 5.5"),
  ...OPENROUTER_CHINESE_MODELS,
];

export const OPENROUTER_MODELS: ModelOption[] = [...OPENROUTER_FREE_MODELS, ...OPENROUTER_PAID_MODELS];

/** Claude straight from the Anthropic API. */
export const CLAUDE_MODELS: ModelOption[] = [
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", group: CLAUDE_GROUP },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", group: CLAUDE_GROUP },
];

/** An OpenRouter model id, e.g. "z-ai/glm-5.3:free". */
export const isOpenRouterId = (id: string) => /^[a-z0-9][\w.-]*\/[\w.:-]+$/i.test(id);

/**
 * The chosen OpenRouter model, then free backups to try if it is down, rate limited or out of
 * credit before it starts answering. Backups are always free, so a fallback never costs money.
 */
export function openRouterChain(model: string): string[] {
  const free = OPENROUTER_FREE_MODELS.map((m) => m.id).filter((m) => m !== model && m !== FREE_ROUTER);
  return [model, ...free.slice(0, 3), ...(model === FREE_ROUTER ? [] : [FREE_ROUTER])];
}

/* ---------- Ollama ---------- */

/** Ollama Cloud models are "ollama:<name>"; models on the visitor's own computer are "local:<name>". */
export const OLLAMA_PREFIX = "ollama:";
export const LOCAL_PREFIX = "local:";
export const isOllamaCloudModel = (id: string) => id.startsWith(OLLAMA_PREFIX) && /^[\w.:/-]{1,120}$/.test(id.slice(OLLAMA_PREFIX.length));
export const isLocalModel = (id: string) => id.startsWith(LOCAL_PREFIX);

const OLLAMA_LABELS: Record<string, string> = {
  "gpt-oss:120b": "GPT-OSS 120B",
  "gpt-oss:20b": "GPT-OSS 20B",
  "deepseek-v4.1-flash": "DeepSeek V4.1 Flash",
  "deepseek-v4-pro:0813": "DeepSeek V4 Pro",
  "kimi-k3": "Kimi K3",
  "glm-5.3": "GLM 5.3",
  "nemotron-3-ultra": "Nemotron 3 Ultra",
  "nemotron-3-super": "Nemotron 3 Super",
  "mistral-large-4": "Mistral Large 4",
  "minimax-m3": "MiniMax M3",
  "gemma4:31b": "Gemma 4 31B",
};

/** Used when Ollama's live list can't be fetched. */
export const OLLAMA_CLOUD_DEFAULTS = ["gpt-oss:120b", "gpt-oss:20b", "deepseek-v4.1-flash", "deepseek-v4-pro:0813", "kimi-k3", "glm-5.3", "minimax-m3", "nemotron-3-ultra", "gemma4:31b"];

export const ollamaLabel = (name: string) => OLLAMA_LABELS[name] ?? name;

export const ollamaCloudOption = (name: string): ModelOption => ({ id: OLLAMA_PREFIX + name, label: ollamaLabel(name), group: OLLAMA_CLOUD_GROUP });
export const localOption = (name: string): ModelOption => ({ id: LOCAL_PREFIX + name, label: name, group: OLLAMA_LOCAL_GROUP, free: true });

/* ---------- Hugging Face Inference Providers ---------- */

/** Hugging Face models are "hf:<owner>/<name>", e.g. "hf:deepseek-ai/DeepSeek-V4.1-Flash". */
export const HF_PREFIX = "hf:";
export const isHfModel = (id: string) => id.startsWith(HF_PREFIX) && /^[\w.-]+\/[\w.:-]+$/.test(id.slice(HF_PREFIX.length));
/** Tried, in order, if a Hugging Face model is down (billed to the same Hugging Face account). */
export const HF_BACKUPS = ["deepseek-ai/DeepSeek-V4.1-Flash", "Qwen/Qwen4-35B-A3B"];

/** A label for any model id, for notices and the paper's "mapped by" line. */
export function labelFor(id: string, extra: ModelOption[] = []): string {
  const m = [...extra, ...OPENROUTER_MODELS, ...CLAUDE_MODELS].find((x) => x.id === id);
  if (m) return m.label + (m.free && m.group === FREE_GROUP ? " (free)" : "");
  if (isOllamaCloudModel(id)) return `${ollamaLabel(id.slice(OLLAMA_PREFIX.length))} (Ollama Cloud)`;
  if (isLocalModel(id)) return `${id.slice(LOCAL_PREFIX.length)} (your Ollama)`;
  if (isHfModel(id)) return `${id.slice(HF_PREFIX.length).split("/").pop()} (Hugging Face)`;
  return id;
}
