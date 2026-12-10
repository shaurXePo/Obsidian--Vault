"use client";

import Link from "next/link";
import { CLAUDE_MODELS, OPENROUTER_MODELS } from "@/lib/modelLists";
import { useUserKeys } from "@/lib/userKeys";
import { useNotes } from "./NotesContext";

const SHOWN = [
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", sub: "OpenRouter · free tier", via: "openrouter" },
  { id: "openai/gpt-oss-20b:free", sub: "OpenRouter · free tier", via: "openrouter" },
  { id: "openai/gpt-oss-120b", sub: "OpenRouter · paid (low cost)", via: "openrouter" },
  { id: "amazon/ergo-1.0", sub: "OpenRouter · paid", via: "openrouter" },
  { id: "claude-sonnet-5-5", sub: "Anthropic · Claude API key", via: "anthropic" },
  { id: "claude-opus-5-5", sub: "Anthropic · Claude API key", via: "anthropic" },
] as const;

/** Which models are ready for this visitor: their own connection, the site's key, or not yet. */
export function EngineCard() {
  const keys = useUserKeys();
  const { models: server } = useNotes();
  const label = (id: string) => [...OPENROUTER_MODELS, ...CLAUDE_MODELS].find((m) => m.id === id)?.label.replace(" (free)", "") ?? id;
  return (
    <div className="card">
      <h2>AI engine</h2>
      <ul className="engine">
        {SHOWN.map((m) => {
          const mine = m.via === "openrouter" ? !!keys.openrouter : !!keys.anthropic;
          const site = server.some((s) => s.id === m.id);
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
        Effort Low · Medium · High · Extra, beside every question. <Link href="/connect">Connect your AI →</Link>
      </p>
    </div>
  );
}
