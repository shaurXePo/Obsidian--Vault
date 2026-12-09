"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { noteHref } from "@/lib/links";
import type { Effort, IngestEvent, ModelOption } from "@/lib/types";
import { ModelPicker } from "./ModelPicker";
import Link from "next/link";
import { keyHeaders, useAvailableModels } from "@/lib/userKeys";

const MAX_FILE_MB = 40;

/** PDF → text in the browser (pdf.js via unpdf), so only text goes to the server. */
async function readFileText(file: File): Promise<{ text: string; pages: number | null }> {
  if (/\.(md|txt|markdown|tex)$/i.test(file.name) || file.type.startsWith("text/")) return { text: await file.text(), pages: null };
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
  const { text, totalPages } = await extractText(pdf, { mergePages: true });
  return { text, pages: totalPages };
}

type Line = { kind: "status" | "notice" | "error" | "done"; text: string };

export function PaperUpload({ models: serverModels }: { models: ModelOption[] }) {
  const models = useAvailableModels(serverModels);
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [picked, setModel] = useState("");
  const model = models.some((m) => m.id === picked) ? picked : models[0]?.id ?? "";
  const [effort, setEffort] = useState<Effort>("medium");
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [written, setWritten] = useState(0);
  const [over, setOver] = useState(false);

  const log = (kind: Line["kind"], text: string) => setLines((l) => [...l, { kind, text }]);

  function pick(f: File | undefined | null) {
    if (!f) return;
    if (f.size > MAX_FILE_MB * 1024 * 1024) return setLines([{ kind: "error", text: `That file is over ${MAX_FILE_MB} MB.` }]);
    setFile(f);
    setLines([]);
  }

  async function start() {
    if (!file || busy) return;
    setBusy(true);
    setLines([]);
    setWritten(0);
    const controller = new AbortController();
    abort.current = controller;
    try {
      log("status", `Reading ${file.name}…`);
      const { text, pages } = await readFileText(file);
      if (text.trim().length < 500) throw new Error("Found almost no text. Is this a scanned PDF? Those are images, with no text to read.");
      log("status", `Read ${pages ? `${pages} pages, ` : ""}${text.length.toLocaleString("en")} characters.`);
      const res = await fetch("/api/papers", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...keyHeaders() },
        body: JSON.stringify({ fileName: file.name, text, pages, model, effort }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Upload failed (${res.status})`);
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let done: Extract<IngestEvent, { type: "done" }> | null = null;
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        buffer += value;
        const parts = buffer.split("\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          if (!part.trim()) continue;
          const e = JSON.parse(part) as IngestEvent;
          if (e.type === "status" || e.type === "notice") log(e.type, e.message);
          else if (e.type === "progress") setWritten(e.chars);
          else if (e.type === "error") throw new Error(e.message);
          else if (e.type === "done") done = e;
        }
      }
      if (!done) throw new Error("The connection closed before the paper was saved. Try again.");
      log("done", `Mapped “${done.title}”. Opening it…`);
      document.cookie = `rm_rev=${Date.now()}; Path=/; SameSite=Lax; Max-Age=31536000`; // fresh paper list on the next page
      setFile(null);
      router.push(noteHref(done.path));
      router.refresh();
    } catch (err) {
      if (!controller.signal.aborted) log("error", err instanceof Error ? err.message : String(err));
      else log("notice", "Stopped.");
    } finally {
      setBusy(false);
      abort.current = null;
    }
  }

  return (
    <div className="upload">
      <div
        className={`dropzone ${over ? "over" : ""} ${file ? "has-file" : ""}`}
        role="button"
        tabIndex={0}
        onClick={() => !busy && input.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !busy && input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!busy) pick(e.dataTransfer.files[0]);
        }}
      >
        <input ref={input} type="file" accept=".pdf,.txt,.md,.tex,application/pdf,text/plain" hidden onChange={(e) => pick(e.target.files?.[0])} />
        {file ? (
          <>
            <b>{file.name}</b>
            <span className="muted small">{(file.size / 1024 / 1024).toFixed(1)} MB · click to choose another</span>
          </>
        ) : (
          <>
            <b>Drop a paper here</b>
            <span className="muted small">or click to choose · PDF, .txt or .md</span>
          </>
        )}
      </div>
      <div className="upload-row">
        <ModelPicker models={models} model={model} effort={effort} onModel={setModel} onEffort={setEffort} disabled={busy} />
        {busy ? (
          <button type="button" onClick={() => abort.current?.abort()}>
            Stop
          </button>
        ) : (
          <button type="button" disabled={!file || !models.length} onClick={start}>
            Map this paper
          </button>
        )}
      </div>
      {!models.length && (
        <p className="notice">
          Connect an AI to map papers: <Link href="/connect">sign in with OpenRouter or add a Claude key →</Link>
        </p>
      )}
      {!!lines.length && (
        <ul className="upload-log">
          {lines.map((l, i) => (
            <li key={i} className={l.kind}>
              {l.text}
            </li>
          ))}
          {busy && written > 0 && <li className="status">{written.toLocaleString("en")} characters of graph written…</li>}
        </ul>
      )}
      <p className="muted small">Free models are rate limited and their providers may log what you send, so don’t upload anything confidential.</p>
    </div>
  );
}
