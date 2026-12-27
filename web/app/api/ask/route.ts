// Ask: Graph RAG over the vault. Retrieve notes (search hits plus their graph neighbours),
// then stream the model's answer back as NDJSON events (see AskEvent in lib/types.ts).
// The model is an OpenRouter model (picked per question), Gemini or Claude: see lib/ai.ts.
import Anthropic from "@anthropic-ai/sdk";
import { ApiError as GeminiApiError, FinishReason, GoogleGenAI } from "@google/genai";
import type { NextRequest } from "next/server";
import { aiProvider, type Provider } from "@/lib/ai";
import { cookies } from "next/headers";
import { getBrain, toSources, type Brain, type Retrieved } from "@/lib/brain";
import { VISITOR_COOKIE, isPublic, isVisitorId } from "@/lib/mode";
import { paperPath } from "@/lib/paperNotes";
import { getPaperTexts } from "@/lib/papers";
import { topPassages, type Passage } from "@/lib/passages";
import { claudeError, streamClaudeText } from "@/lib/claude";
import { withFallback } from "@/lib/fallback";
import { streamHf } from "@/lib/huggingface";
import { streamOllama } from "@/lib/ollama";
import { OpenRouterError, pickEffort, streamChat } from "@/lib/openrouter";
import { fallbackChain, routeFor, type Route } from "@/lib/route";
import type { Effort } from "@/lib/types";
import type { AskEvent } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_CONTEXT_CHARS = 300_000;
/** Ollama on a visitor's computer: a smaller context, so it fits the window we ask for there (32k tokens). */
const LOCAL_CONTEXT_CHARS = 60_000;

const SYSTEM_PROMPT = `You are ResearchMind, an expert research assistant. The user uploads research papers, which are mapped into linked notes (one per paper, one per section, one per key concept), and asks you about them. Answer the way a top expert in the field would: directly, accurately, with depth and real insight.

Each message may contain:
- <paper_excerpts>: passages of the papers' own text, picked for the question. They are the authority on what a paper says: its definitions, method, numbers and results.
- <notes>: the mapped notes (summaries and explanations) chosen by search and the knowledge graph.

How to answer:
1. Lead with the answer. Never open with what is missing or with "your notes don't say…".
2. Ground claims about a paper in the excerpts and notes. Cite notes inline as wikilinks with their exact titles, like [[Spectral Radius]], and excerpts as (Paper title, §n) using the passage number.
3. Use your own expertise freely and without asking permission: background, intuition, derivations, worked examples, comparisons with other work, strengths and weaknesses, implications, and what the user should read or try next. That is what makes the answer useful. Don't label ordinary expert explanation as "not from the notes".
4. Be honest about this paper's specifics only where it matters: if the user asks for a detail of the paper (a number, a hyperparameter, a result) that the excerpts don't contain, say so in one short clause and give the best expert answer around it (typical values, how to find it). Never invent figures, results or quotes and attribute them to the paper.
5. If the question isn't about the papers at all, simply answer it as an expert.

Write in Markdown with headings or lists only when they help. Use $...$ and $$...$$ for maths. Match the length to the question: thorough for "explain", brief for quick facts.

Below is a map of the whole vault for orientation; only the notes and excerpts in the message have their full text.`;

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

/** Characters of the papers' own text to include, beside the notes. */
const PASSAGE_CHARS = 36_000;
const LOCAL_PASSAGE_CHARS = 14_000;

/**
 * Passages from the papers the question is about: those whose notes were retrieved, or every
 * paper when there are only a few. Also says which of them have no saved text (mapped before
 * ResearchMind kept papers' text), so the answer can suggest mapping them again.
 */
async function paperExcerpts(brain: Brain, question: string, history: Turn[], kept: Retrieved[], budget: number): Promise<{ passages: Passage[]; missing: string[] }> {
  if (!brain.papers.length) return { passages: [], missing: [] };
  const folderOf = (title: string) => paperPath({ title }).replace(/[^/]+$/, "");
  const hit = brain.papers.filter((p) => kept.some((r) => r.note.path.startsWith(folderOf(p.title))));
  const papers = hit.length ? hit : brain.papers.length <= 3 ? brain.papers : [];
  if (!papers.length) return { passages: [], missing: [] };
  const visitor = isPublic() ? (await cookies()).get(VISITOR_COOKIE)?.value : undefined;
  if (isPublic() && !isVisitorId(visitor)) return { passages: [], missing: [] };
  const texts = await getPaperTexts(papers.map((p) => p.id), visitor).catch(() => new Map<string, string>());
  // A follow-up ("and the results?") is searched together with the previous question.
  const lastQuestion = [...history].reverse().find((t) => t.role === "user")?.content ?? "";
  const withText = papers.filter((p) => texts.has(p.id)).map((p) => ({ id: p.id, title: p.title, text: texts.get(p.id)! }));
  return {
    passages: topPassages(`${question} ${lastQuestion}`, withText, budget),
    missing: papers.filter((p) => !texts.has(p.id)).map((p) => p.title),
  };
}

const missingNotice = (titles: string[]) =>
  `Answers about ${titles.map((t) => `“${t}”`).join(", ")} use only its notes: it was mapped before ResearchMind kept papers’ full text. Remove it and map it again for answers that quote the paper itself.`;

function userMessage(question: string, history: Turn[], notes: Retrieved[], passages: Passage[] = []): string {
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
  if (passages.length) {
    const xml = passages.map((p) => `<excerpt paper="${escapeAttr(p.paperTitle)}" passage="${p.index}">\n${p.text}\n</excerpt>`);
    parts.push(`<paper_excerpts>\n${xml.join("\n")}\n</paper_excerpts>`);
  }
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
    sameAccount: route?.kind === "hf" || route?.kind === "ollama",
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
    const { passages, missing } = await paperExcerpts(brain, parsed.question, parsed.history, kept, local ? LOCAL_PASSAGE_CHARS : PASSAGE_CHARS);
    return Response.json({
      sources: toSources(kept),
      notices: [
        ...(dropped.length ? [`Left out to fit your model's context: ${dropped.map((d) => d.note.title).join(", ")}.`] : []),
        ...(missing.length ? [missingNotice(missing)] : []),
      ],
      messages: [
        { role: "system", content: `${SYSTEM_PROMPT}\n\n${brain.vaultMap()}` },
        { role: "user", content: userMessage(parsed.question, parsed.history, kept, passages) },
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
  const { passages, missing } = await paperExcerpts(brain, parsed.question, parsed.history, kept, PASSAGE_CHARS);
  const user = userMessage(parsed.question, parsed.history, kept, passages);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AskEvent) => controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      send({ type: "sources", sources: toSources(kept) });
      if (dropped.length) {
        send({ type: "notice", message: `Left out to fit the context: ${dropped.map((d) => d.note.title).join(", ")}.` });
      }
      if (missing.length) send({ type: "notice", message: missingNotice(missing) });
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
