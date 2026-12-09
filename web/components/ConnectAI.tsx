"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { finishOpenRouterSignIn, setUserKey, startOpenRouterSignIn, useUserKeys } from "@/lib/userKeys";

const mask = (k: string) => `${k.slice(0, 8)}…${k.slice(-4)}`;

export function ConnectAI({ server }: { server: { openrouter: boolean; claude: boolean; gemini: boolean } }) {
  const keys = useUserKeys();
  const params = useSearchParams();
  const router = useRouter();
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [orInput, setOrInput] = useState("");
  const [claudeInput, setClaudeInput] = useState("");
  const handled = useRef(false);

  // Back from OpenRouter with ?code=…
  useEffect(() => {
    const code = params.get("code");
    if (!code || handled.current) return;
    handled.current = true;
    finishOpenRouterSignIn(code)
      .then(() => setMsg({ kind: "ok", text: "OpenRouter connected. Its models now appear in every model picker." }))
      .catch((e) => setMsg({ kind: "error", text: e instanceof Error ? e.message : String(e) }))
      .finally(() => router.replace("/connect"));
  }, [params, router]);

  const save = (which: "openrouter" | "anthropic", value: string, valid: RegExp, done: () => void) => {
    const v = value.trim();
    if (!valid.test(v)) return setMsg({ kind: "error", text: which === "openrouter" ? "That doesn’t look like an OpenRouter key (they start with sk-or-)." : "That doesn’t look like a Claude API key (they start with sk-ant-)." });
    setUserKey(which, v);
    done();
    setMsg({ kind: "ok", text: `${which === "openrouter" ? "OpenRouter" : "Claude"} key saved in this browser.` });
  };

  return (
    <div className="connect">
      {msg && <p className={msg.kind === "ok" ? "notice ok" : "notice error"}>{msg.text}</p>}

      <section className="card connect-card">
        <div className="connect-head">
          <h2>OpenRouter</h2>
          <span className={`pill ${keys.openrouter ? "live" : server.openrouter ? "dep" : ""}`}>
            {keys.openrouter ? "Your account" : server.openrouter ? "Site’s key" : "Not connected"}
          </span>
        </div>
        <p className="muted">GPT-OSS 120B and 20B, Nemotron 3 Ultra 550B (free versions included), and Claude through OpenRouter. Use is billed to your OpenRouter account; free models cost nothing.</p>
        {keys.openrouter ? (
          <div className="connect-row">
            <code>{mask(keys.openrouter)}</code>
            <button className="btn" onClick={() => setUserKey("openrouter", null)}>Disconnect</button>
          </div>
        ) : (
          <>
            <button className="btn btn-primary" onClick={() => startOpenRouterSignIn(`${window.location.origin}/connect`)}>
              Sign in with OpenRouter
            </button>
            <form className="connect-row" onSubmit={(e) => { e.preventDefault(); save("openrouter", orInput, /^sk-or-[\w-]{20,}$/, () => setOrInput("")); }}>
              <input type="password" value={orInput} onChange={(e) => setOrInput(e.target.value)} placeholder="…or paste a key: sk-or-v1-…" autoComplete="off" />
              <button className="btn" disabled={!orInput.trim()}>Save</button>
            </form>
          </>
        )}
      </section>

      <section className="card connect-card">
        <div className="connect-head">
          <h2>Claude (Anthropic API)</h2>
          <span className={`pill ${keys.anthropic ? "live" : server.claude ? "dep" : ""}`}>
            {keys.anthropic ? "Your key" : server.claude ? "Site’s key" : "Not connected"}
          </span>
        </div>
        <p className="muted">Claude Sonnet 5.5 and Opus 5.5 directly. Needs an API key from the Claude Console with credit on it; a Claude Pro or Max plan doesn’t include API use.</p>
        {keys.anthropic ? (
          <div className="connect-row">
            <code>{mask(keys.anthropic)}</code>
            <button className="btn" onClick={() => setUserKey("anthropic", null)}>Remove</button>
          </div>
        ) : (
          <form className="connect-row" onSubmit={(e) => { e.preventDefault(); save("anthropic", claudeInput, /^sk-ant-[\w-]{20,}$/, () => setClaudeInput("")); }}>
            <input type="password" value={claudeInput} onChange={(e) => setClaudeInput(e.target.value)} placeholder="sk-ant-…" autoComplete="off" />
            <button className="btn" disabled={!claudeInput.trim()}>Save</button>
          </form>
        )}
      </section>

      <p className="muted small">
        Keys stay in this browser. Each question or upload sends the key to this site’s server, which passes it to the provider for that one request and doesn’t store it. Disconnect here, or revoke the key at its provider, any time.
        {server.gemini && " This site also has Gemini set up for Ask."}
      </p>
    </div>
  );
}
