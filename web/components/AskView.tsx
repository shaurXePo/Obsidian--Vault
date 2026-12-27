"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { noteHref } from "@/lib/links";
import type { AskEvent, Effort, Source } from "@/lib/types";
import { ModelPicker } from "./ModelPicker";
import { getUserKeys, keyHeaders, useAvailableModels } from "@/lib/userKeys";
import { streamLocalOllama } from "@/lib/localOllama";
import { streamOpenRouterFromBrowser } from "@/lib/browserOpenRouter";
import { withFallback } from "@/lib/fallback";
import { isLocalModel, isOpenRouterId, openRouterChain } from "@/lib/modelLists";
import type { ChatMessage } from "@/lib/sse";
import { Markdown } from "./Markdown";
import { useNotes } from "./NotesContext";

interface Exchange {
  question: string;
  answer: string;
  sources: Source[];
  notices: string[];
  error?: string;
  pending: boolean;
  model?: string;
  effort?: Effort;
}

const SUGGESTIONS = [
  "Summarise the papers I’ve added in plain language",
  "Which ideas connect my papers to each other?",
  "Explain the hardest concept in my vault simply",
  "Which notes should I write next?",
];

export function AskView() {
  const { ask: provider, models: serverModels } = useNotes();
  const params = useSearchParams();
  const models = useAvailableModels(serverModels);
  const [picked, setModel] = useState(() => params.get("model") ?? "");
  const model = models.some((m) => m.id === picked) ? picked : models[0]?.id ?? "";
  const [effort, setEffort] = useState<Effort>(() => { const e = params.get("effort"); return e === "low" || e === "high" || e === "extra" ? e : "medium"; });
  const modelLabel = models.find((m) => m.id === model)?.label ?? provider ?? "The AI";
  
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [input, setInput] = useState("");
  const abort = useRef<AbortController | null>(null);
  const started = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);
  const busy = exchanges.some((e) => e.pending);

  const update = (i: number, fn: (e: Exchange) => Exchange) => setExchanges((all) => all.map((e, j) => (j === i ? fn(e) : e)));

  async function ask(question: string) {
    question = question.trim();
    if (!question || busy) return;
    const history = exchanges
      .filter((e) => !e.error && e.answer)
      .flatMap((e) => [
        { role: "user" as const, content: e.question },
        { role: "assistant" as const, content: e.answer },
      ]);
    const index = exchanges.length;
    setExchanges((all) => [...all, { question, answer: "", sources: [], notices: [], pending: true, model, effort }]);
    setInput("");
    const controller = new AbortController();
    abort.current = controller;

    try {
      const ownOpenRouter = isOpenRouterId(model) ? getUserKeys().openrouter : null;
      if (isLocalModel(model) || ownOpenRouter) {
        // The site builds the prompt from your notes; your browser asks the model (your Ollama,
        // or OpenRouter on your own key), so the server's time limit can't cut the answer off.
        const res = await fetch("/api/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question, history, model, effort, prepare: true }),
          signal: controller.signal,
        });
        const prep = (await res.json().catch(() => ({}))) as { sources?: Source[]; notices?: string[]; messages?: ChatMessage[]; error?: string };
        if (!res.ok || !prep.messages) throw new Error(prep.error ?? `Request failed (${res.status})`);
        update(index, (e) => ({ ...e, sources: prep.sources ?? [], notices: prep.notices ?? [] }));
        const messages = prep.messages;
        const chunks = ownOpenRouter
          ? withFallback(
              openRouterChain(model),
              (m) => streamOpenRouterFromBrowser({ apiKey: ownOpenRouter, model: m, messages, effort, maxTokens: 16000, signal: controller.signal }),
              { signal: controller.signal, onSwitch: (message) => update(index, (e) => ({ ...e, notices: [...e.notices, message] })) },
            )
          : streamLocalOllama({ model, messages, effort, signal: controller.signal });
        for await (const chunk of chunks) {
          if (chunk.type === "text") update(index, (e) => ({ ...e, answer: e.answer + chunk.text }));
          else if (chunk.type === "finish" && chunk.reason === "length") update(index, (e) => ({ ...e, notices: [...e.notices, "The answer hit the length limit and was cut off."] }));
        }
        return;
      }
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...keyHeaders() },
        body: JSON.stringify({ question, history, model, effort }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as AskEvent;
          if (event.type === "sources") update(index, (e) => ({ ...e, sources: event.sources }));
          else if (event.type === "text") update(index, (e) => ({ ...e, answer: e.answer + event.text }));
          else if (event.type === "notice") update(index, (e) => ({ ...e, notices: [...e.notices, event.message] }));
          else if (event.type === "error") update(index, (e) => ({ ...e, error: event.message }));
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) update(index, (e) => ({ ...e, error: err instanceof Error ? err.message : String(err) }));
    } finally {
      update(index, (e) => ({ ...e, pending: false }));
      abort.current = null;
    }
  }

  useEffect(() => {
    const q = params.get("q");
    if (q && !started.current) {
      started.current = true;
      ask(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [exchanges]);
  useEffect(() => () => abort.current?.abort(), []);

  return (
    <div className="ask">
      <div className="ask-thread">
        {!exchanges.length && (
          <div className="ask-empty">
            <h1>Ask your vault</h1>
            <p className="muted">
              {modelLabel} reads the notes that match your question plus their neighbours in the graph, and cites them as [[links]].
            </p>
            {!models.length && (
              <p className="notice">
                No AI is connected yet. <Link href="/connect">Connect OpenRouter, Ollama or Claude →</Link>
              </p>
            )}
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => ask(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {exchanges.map((e, i) => (
          <div key={i} className="exchange">
            <div className="question">{e.question}</div>
            {e.model && (
              <div className="meta">
                {models.find((m) => m.id === e.model)?.label ?? e.model} · {e.effort} effort
              </div>
            )}
            {!!e.sources.length && (
              <details className="sources">
                <summary>Read {e.sources.length} notes</summary>
                <ul>
                  {e.sources.map((s) => (
                    <li key={s.path}>
                      <Link href={noteHref(s.path)} className="internal-link">
                        {s.title}
                      </Link>{" "}
                      <span className="muted">— {s.why}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <div className="answer">
              {e.answer ? <Markdown>{e.answer}</Markdown> : e.pending && !e.error && <div className="thinking">Thinking…</div>}
            </div>
            {e.notices.map((n) => (
              <div key={n} className="notice">
                {n}
              </div>
            ))}
            {e.error && <div className="error">{e.error}</div>}
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <form
        className="composer"
        onSubmit={(ev) => {
          ev.preventDefault();
          ask(input);
        }}
      >
        <textarea
          value={input}
          rows={2}
          placeholder="Ask about your notes…  (Enter to send, Shift+Enter for a new line)"
          onChange={(ev) => setInput(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" && !ev.shiftKey) {
              ev.preventDefault();
              ask(input);
            }
          }}
        />
        <div className="composer-bar">
          <ModelPicker models={models} model={model} effort={effort} onModel={setModel} onEffort={setEffort} disabled={busy} />
          {busy ? (
            <button type="button" className="btn" onClick={() => abort.current?.abort()}>
              Stop
            </button>
          ) : (
            <button type="submit" className="btn btn-primary" disabled={!input.trim()}>
              Ask ↵
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
