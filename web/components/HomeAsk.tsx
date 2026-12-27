"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAvailableModels } from "@/lib/userKeys";
import type { Effort } from "@/lib/types";
import { ModelPicker } from "./ModelPicker";
import { useNotes } from "./NotesContext";

/** The home page's command bar: a question, a model and an effort, handed to /ask. */
export function HomeAsk({ empty }: { empty: boolean }) {
  const router = useRouter();
  const { models: serverModels } = useNotes();
  const models = useAvailableModels(serverModels);
  const [q, setQ] = useState("");
  const [picked, setModel] = useState("");
  const [effort, setEffort] = useState<Effort>("medium");
  const model = models.some((m) => m.id === picked) ? picked : models[0]?.id ?? "";
  return (
    <section className="command glass">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!q.trim()) return;
          const p = new URLSearchParams({ q: q.trim(), effort });
          if (model) p.set("model", model);
          router.push(`/ask?${p}`);
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={empty ? "Ask anything… (add a paper for answers from your notes)" : "Ask about your papers and notes…"} autoComplete="off" />
        <button className="btn btn-primary">Ask</button>
      </form>
      {models.length ? (
        <ModelPicker models={models} model={model} effort={effort} onModel={setModel} onEffort={setEffort} />
      ) : (
        <p className="muted small" style={{ margin: "10px 0 0" }}>
          No AI connected yet. <a href="/connect">Connect OpenRouter, Ollama or Claude →</a>
        </p>
      )}
    </section>
  );
}
