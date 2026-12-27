"use client";

import Link from "next/link";
import { CLAUDE_MODELS, OPENROUTER_MODELS } from "@/lib/modelLists";
import { useLiveModels, useUserKeys } from "@/lib/userKeys";
import { useNotes } from "./NotesContext";

const SHOWN = [
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", sub: "OpenRouter · free tier", via: "openrouter" },
  { id: "z-ai/glm-5.3:free", sub: "OpenRouter · free tier", via: "openrouter" },
  { id: "openai/gpt-oss-120b", sub: "OpenRouter · paid (low cost)", via: "openrouter" },
  { id: "amazon/ergo-1.0", sub: "OpenRouter · paid", via: "openrouter" },
  { id: "local", sub: "Ollama on your computer · free", via: "local" },
  { id: "ollama:gpt-oss:120b", sub: "Ollama Cloud · API key", via: "ollama" },
  { id: "hf", sub: "Hugging Face · token", via: "hf" },
  { id: "claude-sonnet-5-5", sub: "Anthropic · Claude API key", via: "anthropic" },
  { id: "claude-opus-5-5", sub: "Anthropic · Claude API key", via: "anthropic" },
] as const;

/** Which models are ready for this visitor: their own connection, the site's key, or not yet. */
export function EngineCard() {
  const keys = useUserKeys();
  const { models: server } = useNotes();
  const live = useLiveModels();
  const label = (id: string) =>
    id === "local" ? "Your own models" : id === "hf" ? "Every Hugging Face chat model" : id.startsWith("ollama:") ? "GPT-OSS 120B and more" : ([...OPENROUTER_MODELS, ...CLAUDE_MODELS].find((m) => m.id === id)?.label ?? id);
  return (
    <div className="card">
      <h2>AI engine</h2>
      <ul className="engine">
        {SHOWN.map((m) => {
          const mine = m.via === "openrouter" ? !!keys.openrouter : m.via === "local" ? !!keys.local : m.via === "ollama" ? !!keys.ollama : m.via === "hf" ? !!keys.hf : !!keys.anthropic;
          const site = server.some((s) => s.id === m.id) || (m.via === "ollama" && live.server.ollama) || (m.via === "hf" && live.server.huggingface);
          return (
            <li key={m.id}>
              <div>
                <div>{label(m.id)}</div>
                <div className="sub">{m.sub}</div>
              </div>
              <span className={`pill ${mine || site ? "live" : "dep"}`}>{mine ? "Your account" : site ? "Ready" : "Connect"}</span>
            </li>
          );
        })}
      </ul>
      <p className="muted small" style={{ margin: "8px 0 0" }}>
        Plus every free OpenRouter model listed today, with automatic backup if one is down. Effort Low · Medium · High · Extra, beside every question. <Link href="/connect">Connect your AI →</Link>
      </p>
    </div>
  );
}
