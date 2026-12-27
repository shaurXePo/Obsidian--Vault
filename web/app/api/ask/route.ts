// Ask: Graph RAG over the vault. Retrieve notes (search hits plus their graph neighbours),
// then stream the model's answer back as NDJSON events (see AskEvent in lib/types.ts).
// The model is an OpenRouter model (picked per question), Gemini or Claude: see lib/ai.ts.
import Anthropic from "@anthropic-ai/sdk";
import { ApiError as GeminiApiError, FinishReason, GoogleGenAI } from "@google/genai";
import type { NextRequest } from "next/server";
import { aiProvider, type Provider } from "@/lib/ai";
import { getBrain, toSources, type Retrieved } from "@/lib/brain";
import { claudeError, streamClaudeText } from "@/lib/claude";
import { withFallback } from "@/lib/fallback";
import { streamHf } from "@/lib/huggingface";
import { streamOllama } from "@/lib/ollama";
import { OpenRouterError, pickEffort, streamChat } from "@/lib/openrouter";
import { fallbackChain, routeFor, type Route } from "@/lib/route";
import type { Effort } from "@/lib/types";
import type { AskEvent } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_CONTEXT_CHARS = 300_000;
/** Ollama on a visitor's computer: a smaller context, so it fits the window we ask for there (32k tokens). */
const LOCAL_CONTEXT_CHARS = 60_000;

const SYSTEM_PROMPT = `You are ResearchMind, the assistant built into the owner's personal Obsidian vault — their second brain for study, projects and daily logs.

Answer from the notes provided in each message. They were picked by search and by following links in the vault's knowledge graph, and each says why it was picked. When you use a note, cite it inline as a wikilink with its exact title, like [[Spectral Radius]], so the owner can click through. If the notes don't cover something, say so plainly, then answer from general knowledge and mark that part as not from the vault. Point out connections between notes the owner may not have made, and name notes that seem worth writing.

Write in Markdown. Use $...$ and $$...$$ for maths. Be direct and match the length to the question.

Below is a map of the whole vault, for orientation; only the notes in the message have their full text.`;

interface Turn {
  role: "user" | "assistant";
  content: string;
}

function parseBody(body: unknown): { question: string; history: Turn[]; model: unknown; effort: Effort; prepare: boolean } | null {
  if (!body || typeof body !== "object") return null;
  const { question, history, model, effort, prepare } = body as { question?: unknown; history?: unknown; model?: unknown; effort?: unknown; prepare?: unknown };
  if (typeof question !== "string" || !question.trim() || question.length > 4000) return null;
  const turns = Array.isArray(history) ? history : [];
  const clean = turns
    .filter((t): t is Turn => !!t && (t.role === "user" || t.role === "assistant") && typeof t.content === "string")
    .slice(-10)
    .map((t) => ({ role: t.role, content: t.content.slice(0, 8000) }));
  return { question: question.trim(), history: clean, model, effort: pickEffort(effort), prepare: prepare === true };
}

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** Drops the lowest-ranked notes until the context fits; returns what was dropped. */
function fit(items: Retrieved[], max = MAX_CONTEXT_CHARS): { kept: Retrieved[]; dropped: Retrieved[] } {
  const kept = [...items];
  const dropped: Retrieved[] = [];
  const size = () => kept.reduce((s, r) => s + r.note.body.length, 0);
  while (kept.length > 1 && size() > max) dropped.unshift(kept.pop()!);
  return { kept, dropped };
}

function userMessage(question: string, history: Turn[], notes: Retrieved[]): string {
  const parts: string[] = [];
  if (history.length) {
    parts.push(
      "<conversation_so_far>\n" +
        history.map((t) => `${t.role === "user" ? "Owner" : "ResearchMind"}: ${t.content}`).join("\n\n") +
        "\n</conversation_so_far>",
    );
  }
  const noteXml = notes.map(({ note, why }) => {
    const edited = new Date(note.mtime * 1000).toISOString().slice(0, 10);
    return `<note title="${escapeAttr(note.title)}" path="${escapeAttr(note.path)}" tags="${escapeAttr(note.tags.join(" "))}" edited="${edited}" why="${escapeAttr(why)}">\n${note.body}\n</note>`;
  });
  parts.push(`<notes>\n${noteXml.join("\n")}\n</notes>`);
  parts.push(`Question: ${question}`);
  return parts.join("\n\n");
}

/** Gemini errors arrive as JSON nested in JSON; the innermost "message" is the readable part. */
function geminiDetail(raw: string): string {
  const found = [...raw.matchAll(/message\\*":\s*\\*"((?:[^"\\]|\\[^"])+)/g)].map((m) => m[1]);
  return found.at(-1)?.replace(/\\n/g, " ") ?? raw;
}

function errorMessage(err: unknown): string {
  if (err instanceof OpenRouterError) return err.message;
  const fromClaude = claudeError(err);
  if (fromClaude) return fromClaude;
  if (err instanceof Anthropic.AuthenticationError) return "The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.";
  if (err instanceof Anthropic.RateLimitError) return "Rate limited by the Anthropic API. Try again in a moment.";
  if (err instanceof Anthropic.APIError) return `Anthropic API error (${err.status ?? "network"}): ${err.message}`;
  if (err instanceof GeminiApiError) {
    if (err.status === 429) return "Gemini's free-tier limit was hit. Wait a minute (or until tomorrow for the daily cap) and try again.";
    const hint = err.status === 400 || err.status === 401 || err.status === 403 ? " Check GEMINI_API_KEY." : "";
    return `Gemini API error (${err.status}): ${geminiDetail(err.message)}${hint}`;
  }
  return err instanceof Error ? err.message : "Something went wrong.";
}

interface StreamArgs {
  route?: Route;
  model: string;
  apiKey?: string;
  user: string;
  vaultMap: string;
  effort: Effort;
  signal: AbortSignal;
  send: (event: AskEvent) => void;
}

async function streamClaude({ model, apiKey, user, vaultMap, effort, signal, send }: StreamArgs) {
  const { stop } = await streamClaudeText({
    apiKey: apiKey ?? process.env.ANTHROPIC_API_KEY ?? "",
    model,
    system: SYSTEM_PROMPT,
    cachedSystem: vaultMap,
    user,
    effort,
    signal,
    onText: (text) => send({ type: "text", text }),
  });
  if (stop === "refusal") send({ type: "notice", message: "Claude declined to answer this one." });
  else if (stop === "max_tokens") send({ type: "notice", message: "The answer hit the length limit and was cut off." });
}

async function streamGemini({ model, user, vaultMap, signal, send }: StreamArgs) {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const response = await ai.models.generateContentStream({
    model,
    contents: user,
    config: { systemInstruction: `${SYSTEM_PROMPT}\n\n${vaultMap}`, maxOutputTokens: 16000, abortSignal: signal },
  });
  let finish: FinishReason | undefined;
  let blocked: string | undefined;
  for await (const chunk of response) {
    if (chunk.text) send({ type: "text", text: chunk.text });
    finish = chunk.candidates?.[0]?.finishReason ?? finish;
    blocked = chunk.promptFeedback?.blockReason ?? blocked;
  }
  if (blocked) send({ type: "notice", message: `Gemini blocked this question (${blocked}).` });
  else if (finish === FinishReason.MAX_TOKENS) send({ type: "notice", message: "The answer hit the length limit and was cut off." });
  else if (finish && finish !== FinishReason.STOP) send({ type: "notice", message: `Gemini stopped early (${finish}).` });
}

/** OpenRouter or Ollama Cloud, with backup models if the chosen one is down. */
async function streamOpenAIStyle({ route, model, apiKey, user, vaultMap, effort, signal, send }: StreamArgs) {
  let finish: string | null = null;
  const messages = [
    { role: "system" as const, content: `${SYSTEM_PROMPT}\n\n${vaultMap}` },
    { role: "user" as const, content: user },
  ];
  const stream = route?.kind === "ollama" ? streamOllama : route?.kind === "hf" ? streamHf : streamChat;
  const chain = route ? fallbackChain(route) : [model];
  for await (const chunk of withFallback(chain, (m) => stream({ model: m, signal, effort, apiKey, messages }), {
    signal,
    onSwitch: (message) => send({ type: "notice", message }),
  })) {
    // Reasoning tokens are skipped: the page shows "Thinking…" until the answer starts.
    if (chunk.type === "text") send({ type: "text", text: chunk.text });
    else if (chunk.type === "finish") finish = chunk.reason;
  }
  if (finish === "length") send({ type: "notice", message: "The answer hit the length limit and was cut off." });
  else if (finish === "content_filter") send({ type: "notice", message: "The provider filtered this answer." });
}

const STREAMERS: Record<Provider["id"] | "ollama" | "hf", (args: StreamArgs) => Promise<void>> = {
  claude: streamClaude,
  gemini: streamGemini,
  openrouter: streamOpenAIStyle,
  ollama: streamOpenAIStyle,
  hf: streamOpenAIStyle,
};

export async function POST(request: NextRequest) {
  const parsed = parseBody(await request.json().catch(() => null));
  if (!parsed) return Response.json({ error: "Send {question, history?}." }, { status: 400 });

  // The visitor's browser runs the model (their Ollama, or OpenRouter on their own key): hand it the prompt.
  if (parsed.prepare) {
    const brain = await getBrain();
    const local = typeof parsed.model === "string" && parsed.model.startsWith("local:");
    const { kept, dropped } = fit(brain.retrieve(parsed.question), local ? LOCAL_CONTEXT_CHARS : MAX_CONTEXT_CHARS);
    return Response.json({
      sources: toSources(kept),
      notices: dropped.length ? [`Left out to fit your model's context: ${dropped.map((d) => d.note.title).join(", ")}.`] : [],
      messages: [
        { role: "system", content: `${SYSTEM_PROMPT}\n\n${brain.vaultMap()}` },
        { role: "user", content: userMessage(parsed.question, parsed.history, kept) },
      ],
    });
  }
  // A model and key the user connected, or the server's own; Gemini only from the server.
  const route = routeFor(parsed.model, request.headers);
  const gemini = aiProvider()?.id === "gemini" && (!parsed.model || parsed.model === aiProvider()?.model) ? aiProvider() : null;
  if ("error" in route && !gemini) return Response.json({ error: route.error }, { status: 503 });
  const providerId: Provider["id"] | "ollama" | "hf" = "error" in route ? "gemini" : route.kind;
  const model = "error" in route ? gemini!.model : route.model;
  const apiKey = "error" in route ? undefined : (route.apiKey ?? undefined);

  const brain = await getBrain();
  const { kept, dropped } = fit(brain.retrieve(parsed.question));
  const user = userMessage(parsed.question, parsed.history, kept);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AskEvent) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      send({ type: "sources", sources: toSources(kept) });
      if (dropped.length) {
        send({ type: "notice", message: `Left out to fit the context: ${dropped.map((d) => d.note.title).join(", ")}.` });
      }
      try {
        await STREAMERS[providerId]({ route: "error" in route ? undefined : route, model, apiKey, user, vaultMap: brain.vaultMap(), effort: parsed.effort, signal: request.signal, send });
        send({ type: "done" });
      } catch (err) {
        if (!request.signal.aborted) send({ type: "error", message: errorMessage(err) });
      } finally {
        try {
          controller.close();
        } catch {
          // already closed because the client went away
        }
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
