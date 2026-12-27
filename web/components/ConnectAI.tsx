"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { finishOpenRouterSignIn, setUserKey, startOpenRouterSignIn, useUserKeys } from "@/lib/userKeys";
import { DEFAULT_LOCAL_URL, connectLocalOllama, setLocalOllama } from "@/lib/localOllama";

const mask = (k: string) => `${k.slice(0, 8)}…${k.slice(-4)}`;

export function ConnectAI({ server }: { server: { openrouter: boolean; claude: boolean; gemini: boolean; ollama: boolean; huggingface: boolean } }) {
  const keys = useUserKeys();
  const params = useSearchParams();
  const router = useRouter();
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [orInput, setOrInput] = useState("");
  const [claudeInput, setClaudeInput] = useState("");
  const [ollamaInput, setOllamaInput] = useState("");
  const [hfInput, setHfInput] = useState("");
  const [localUrl, setLocalUrl] = useState(DEFAULT_LOCAL_URL);
  const [checking, setChecking] = useState(false);
  const [origin, setOrigin] = useState("https://your-site");
  useEffect(() => setOrigin(window.location.origin), []);

  const connectLocal = async () => {
    setChecking(true);
    try {
      const v = await connectLocalOllama(localUrl);
      setMsg({ kind: "ok", text: `Connected to your Ollama: ${v.models.length} model${v.models.length === 1 ? "" : "s"} (${v.models.slice(0, 4).join(", ")}${v.models.length > 4 ? ", …" : ""}). They’re in every model picker now.` });
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setChecking(false);
    }
  };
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
        <p className="muted">Eleven free models (Nemotron 3 Ultra 550B, Meta’s Muse Glimmer 1.5, GLM 5.3, Gemma 4, Flint 1.1 and more), every other free model OpenRouter lists today, and paid ones like GPT-OSS 120B, DeepSeek V4, Kimi K3 and Claude. If a model is down, the next free one answers. Free models cost nothing; paid use is billed to your OpenRouter account.</p>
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

      <section className="card connect-card">
        <div className="connect-head">
          <h2>Hugging Face</h2>
          <span className={`pill ${keys.hf ? "live" : server.huggingface ? "dep" : ""}`}>
            {keys.hf ? "Your token" : server.huggingface ? "Site’s token" : "Not connected"}
          </span>
        </div>
        <p className="muted">
          Every chat model that Hugging Face’s Inference Providers serve today (DeepSeek, Qwen, GLM, Kimi, Llama, Mistral, Gemma…), listed live and refreshed every few hours. Use is billed to your Hugging Face account: PRO includes monthly credit, free accounts need to buy credit first.
        </p>
        {keys.hf ? (
          <div className="connect-row">
            <code>{mask(keys.hf)}</code>
            <button className="btn" onClick={() => setUserKey("hf", null)}>Remove</button>
          </div>
        ) : (
          <>
            <p className="muted small">
              <a href="https://huggingface.co/settings/tokens/new?ownUserPermissions=inference.serverless.write&tokenType=fineGrained" target="_blank" rel="noreferrer">
                Create a token →
              </a>{" "}
              (fine-grained, with “Make calls to Inference Providers”), then paste it here.
            </p>
            <form
              className="connect-row"
              onSubmit={(e) => {
                e.preventDefault();
                const v = hfInput.trim();
                if (!/^hf_[\w-]{20,}$/.test(v)) return setMsg({ kind: "error", text: "That doesn’t look like a Hugging Face token (they start with hf_)." });
                setUserKey("hf", v);
                setHfInput("");
                setMsg({ kind: "ok", text: "Hugging Face token saved in this browser. Its models are in every model picker now." });
              }}
            >
              <input type="password" value={hfInput} onChange={(e) => setHfInput(e.target.value)} placeholder="hf_…" autoComplete="off" />
              <button className="btn" disabled={!hfInput.trim()}>Save</button>
            </form>
          </>
        )}
      </section>

      <section className="card connect-card">
        <div className="connect-head">
          <h2>Ollama on your computer</h2>
          <span className={`pill ${keys.local ? "live" : ""}`}>{keys.local ? `${keys.local.models.length} models` : "Not connected"}</span>
        </div>
        <p className="muted">
          Free and private: open models (GPT-OSS, Gemma, Qwen, DeepSeek, Llama…) run on your own machine, and your browser talks to them directly. Needs a computer that can run the model; 16 GB of memory suits <code>gpt-oss:20b</code>.
        </p>
        {keys.local ? (
          <div className="connect-row">
            <code>{keys.local.url}</code>
            <button className="btn" disabled={checking} onClick={() => { setLocalUrl(keys.local!.url); void connectLocal(); }}>
              {checking ? "Checking…" : "Refresh models"}
            </button>
            <button className="btn" onClick={() => setLocalOllama(null)}>Disconnect</button>
          </div>
        ) : (
          <>
            <ol className="muted small steps">
              <li><span>Install Ollama from ollama.com, then pull a model: <code>ollama pull qwen4:35b-a3b</code> (about 24 GB of memory; strongest under 100B) or <code>ollama pull gpt-oss:20b</code> (16 GB)</span></li>
              <li><span>
                Let this site reach it. Quit Ollama, then start it with <code>OLLAMA_ORIGINS={origin} ollama serve</code>
                {" "}(Windows: <code>setx OLLAMA_ORIGINS {origin}</code>, then restart Ollama).
              </span></li>
              <li><span>Press Connect. If your browser asks to let this site use devices on your local network, choose Allow.</span></li>
            </ol>
            <form className="connect-row" onSubmit={(e) => { e.preventDefault(); void connectLocal(); }}>
              <input value={localUrl} onChange={(e) => setLocalUrl(e.target.value)} placeholder={DEFAULT_LOCAL_URL} autoComplete="off" />
              <button className="btn btn-primary" disabled={checking}>{checking ? "Checking…" : "Connect"}</button>
            </form>
          </>
        )}
      </section>

      <section className="card connect-card">
        <div className="connect-head">
          <h2>Ollama Cloud</h2>
          <span className={`pill ${keys.ollama ? "live" : server.ollama ? "dep" : ""}`}>
            {keys.ollama ? "Your key" : server.ollama ? "Site’s key" : "Not connected"}
          </span>
        </div>
        <p className="muted">Big open models on Ollama’s servers, no download: GPT-OSS 120B, DeepSeek V4, Kimi K3, GLM 5.3, Nemotron 3 Ultra and more. Ollama bills cloud use per token from your account’s credit; create a key at ollama.com/settings/keys.</p>
        {keys.ollama ? (
          <div className="connect-row">
            <code>{mask(keys.ollama)}</code>
            <button className="btn" onClick={() => setUserKey("ollama", null)}>Remove</button>
          </div>
        ) : (
          <form
            className="connect-row"
            onSubmit={(e) => {
              e.preventDefault();
              const v = ollamaInput.trim();
              if (!/^[\w.-]{20,300}$/.test(v)) return setMsg({ kind: "error", text: "That doesn’t look like an Ollama API key." });
              setUserKey("ollama", v);
              setOllamaInput("");
              setMsg({ kind: "ok", text: "Ollama key saved in this browser. Its cloud models are in every model picker now." });
            }}
          >
            <input type="password" value={ollamaInput} onChange={(e) => setOllamaInput(e.target.value)} placeholder="Ollama API key" autoComplete="off" />
            <button className="btn" disabled={!ollamaInput.trim()}>Save</button>
          </form>
        )}
      </section>

      <p className="muted small">
        Keys stay in this browser. Each question or upload sends the key to this site’s server, which passes it to the provider for that one request and doesn’t store it. Your own Ollama is called by your browser, not by this site. Disconnect here, or revoke the key at its provider, any time.
        {server.gemini && " This site also has Gemini set up for Ask."}
      </p>
    </div>
  );
}
