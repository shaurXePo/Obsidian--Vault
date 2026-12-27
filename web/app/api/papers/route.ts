// Papers: GET lists them, POST maps a new one into the graph (streams NDJSON progress, see
// IngestEvent), DELETE ?id= removes one. The PDF is read to text in the browser, so only text
// comes here (Vercel caps request bodies at 4.5 MB; papers' text is far smaller).
import type { NextRequest } from "next/server";
import { claudeError, streamClaudeText } from "@/lib/claude";
import { cookies } from "next/headers";
import { vaultNotes } from "@/lib/brain";
import { REV_COOKIE, VISITOR_COOKIE, isPublic, isVisitorId, revCookie } from "@/lib/mode";
import { MAX_PAPER_CHARS, extractJson, ingestMessages, paperId, toExtract } from "@/lib/ingest";
import { withFallback } from "@/lib/fallback";
import { isLocalModel, labelFor } from "@/lib/modelLists";
import { streamHf } from "@/lib/huggingface";
import { streamOllama } from "@/lib/ollama";
import { OpenRouterError, openRouterModels, pickEffort, streamChat } from "@/lib/openrouter";
import { fallbackChain, routeFor } from "@/lib/route";
import { paperPath } from "@/lib/paperNotes";
import { StoreError, deletePaper, listPapers, savePaper, savePaperText, storeKind } from "@/lib/papers";
import type { IngestEvent, Paper } from "@/lib/types";

export const runtime = "nodejs";
// Big reasoning models can take a few minutes on a whole paper. Vercel Hobby allows up to 300 s.
export const maxDuration = 300;

/** Ollama on a visitor's computer reads less of a paper, to fit the 32k-token window we ask for there. */
const LOCAL_PAPER_CHARS = 60_000;

/** Whose papers: the visitor's own in public mode, the site's otherwise. null = no visitor cookie yet. */
async function owner(): Promise<string | undefined | null> {
  if (!isPublic()) return undefined;
  const v = (await cookies()).get(VISITOR_COOKIE)?.value;
  return isVisitorId(v) ? v : null;
}

export async function GET() {
  const who = await owner();
  const rev = (await cookies()).get(REV_COOKIE)?.value ?? "";
  const papers = who === null ? [] : await listPapers(who ?? undefined, rev).catch(() => []);
  return Response.json({
    store: storeKind(),
    papers: papers.map(({ id, title, authors, year, uploaded, model, fileName }) => ({ id, title, authors, year, uploaded, model, fileName, path: paperPath({ title }) })),
  });
}

export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const who = await owner();
  if (who === null) return Response.json({ deleted: false });
  try {
    const deleted = await deletePaper(id, who);
    return Response.json({ deleted }, { headers: { "Set-Cookie": revCookie() } });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't delete." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const who = await owner();
  if (who === null) return Response.json({ error: "Your browser blocked the site’s cookie, so uploads can’t be kept. Allow cookies for this site and reload." }, { status: 400 });
  if (storeKind() === "none") {
    return Response.json({ error: "Uploads need a database: in Vercel → Storage, add Upstash for Redis (free) to this project, then redeploy." }, { status: 503 });
  }
  const body = (await request.json().catch(() => null)) as {
    fileName?: unknown;
    text?: unknown;
    pages?: unknown;
    model?: unknown;
    effort?: unknown;
    /** Local Ollama, step 1: send back the prompt; the browser runs it on the visitor's Ollama. */
    prepare?: unknown;
    /** Local Ollama, step 2: what their model wrote, to check and save. */
    reply?: unknown;
  } | null;
  const fullText = typeof body?.text === "string" ? body.text.replace(/\u0000/g, "").trim() : "";
  const fileName = typeof body?.fileName === "string" ? body.fileName.slice(0, 200) : "paper.pdf";
  if (fullText.length < 500) {
    return Response.json({ error: "Not enough text in that file. Scanned PDFs (images of pages) have no text to read." }, { status: 400 });
  }
  const vaultTitles = vaultNotes.map((n) => n.title);
  // The visitor's browser runs the model (their own Ollama, or OpenRouter on their own key), so no
  // server time limit applies: step 1 hands it the prompt, step 2 checks and saves what it wrote.
  if (typeof body?.model === "string" && (body.prepare === true || typeof body.reply === "string")) {
    return browserStep(body.model, fullText, fileName, body, vaultTitles, who ?? undefined);
  }

  const route = routeFor(body?.model, request.headers);
  if ("error" in route) return Response.json({ error: route.error }, { status: 503 });
  const model = { id: route.model, label: labelFor(route.model, openRouterModels()) };
  const effort = pickEffort(body?.effort);
  const truncated = fullText.length > MAX_PAPER_CHARS;
  const text = truncated ? fullText.slice(0, MAX_PAPER_CHARS) : fullText;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: IngestEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        if (truncated) send({ type: "notice", message: `Long paper: the model reads the first ${MAX_PAPER_CHARS.toLocaleString("en")} of ${fullText.length.toLocaleString("en")} characters.` });
        send({ type: "status", message: `Asking ${model.label} to map the paper…` });
        let reply = "";
        let lastSent = 0;
        let reasoning = false;
        const onText = (t: string) => {
          if (!reply) send({ type: "status", message: "Writing the graph…" });
          reply += t;
          if (reply.length - lastSent > 400) send({ type: "progress", chars: (lastSent = reply.length) });
        };
        const [system, user] = ingestMessages(text, fileName, vaultTitles);
        if (route.kind === "claude") {
          send({ type: "status", message: `${model.label} is reading and reasoning…` });
          const { stop } = await streamClaudeText({ apiKey: route.apiKey, model: route.model, system: system.content, user: user.content, effort, maxTokens: 24000, signal: request.signal, onText });
          if (stop === "max_tokens") send({ type: "notice", message: "The model ran out of room; trying to use what it wrote." });
        } else {
          const stream = route.kind === "ollama" ? streamOllama : route.kind === "hf" ? streamHf : streamChat;
          const chunks = withFallback(
            fallbackChain(route),
            (m) => stream({ model: m, apiKey: route.apiKey, messages: [system, user], signal: request.signal, maxTokens: 24000, effort }),
            {
              signal: request.signal,
              sameAccount: route.kind === "hf" || route.kind === "ollama",
              onSwitch: (message, next) => {
                send({ type: "notice", message });
                model.id = next;
                model.label = labelFor(next, openRouterModels());
              },
            },
          );
          for await (const chunk of chunks) {
            if (chunk.type === "reasoning" && !reasoning) {
              reasoning = true;
              send({ type: "status", message: `${model.label} is reading and reasoning…` });
            } else if (chunk.type === "text") onText(chunk.text);
            else if (chunk.type === "finish" && chunk.reason === "length") send({ type: "notice", message: "The model ran out of room; trying to use what it wrote." });
          }
        }
        send({ type: "status", message: "Checking the result…" });
        const extract = toExtract(extractJson(reply), fileName, vaultTitles);
        const paper: Paper = {
          ...extract,
          id: paperId(extract.title),
          uploaded: new Date().toISOString(),
          model: model.id,
          fileName,
          pages: typeof body?.pages === "number" ? body.pages : null,
          chars: fullText.length,
          truncated,
        };
        await savePaper(paper, who ?? undefined);
        await savePaperText(paper.id, fullText, who ?? undefined).catch((err) => console.error("Couldn’t keep the paper’s text:", err));
        send({ type: "done", id: paper.id, path: paperPath(paper), title: paper.title });
      } catch (err) {
        if (!request.signal.aborted) {
          const message = claudeError(err) ?? (err instanceof OpenRouterError || err instanceof StoreError || err instanceof Error ? err.message : "Something went wrong.");
          send({ type: "error", message: err instanceof SyntaxError ? "The model returned broken JSON. Try again or pick a larger model." : message });
        }
      } finally {
        try {
          controller.close();
        } catch {
          // client went away
        }
      }
    },
  });
  // The cookie marks this browser's paper list as changed (the save happens during the stream).
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "Set-Cookie": revCookie() } });
}

/** A model run by the visitor's browser: step 1 returns the prompt, step 2 checks and saves the reply. */
async function browserStep(
  modelId: string,
  fullText: string,
  fileName: string,
  body: { pages?: unknown; prepare?: unknown; reply?: unknown },
  vaultTitles: string[],
  who: string | undefined,
): Promise<Response> {
  const max = isLocalModel(modelId) ? LOCAL_PAPER_CHARS : MAX_PAPER_CHARS;
  const truncated = fullText.length > max;
  const text = truncated ? fullText.slice(0, max) : fullText;
  if (body.prepare === true) {
    return Response.json({
      messages: ingestMessages(text, fileName, vaultTitles),
      notice: truncated ? `Long paper: the model reads the first ${max.toLocaleString("en")} of ${fullText.length.toLocaleString("en")} characters.` : null,
    });
  }
  if (typeof body.reply !== "string" || !body.reply.trim()) return Response.json({ error: "Your model sent back nothing." }, { status: 400 });
  try {
    const extract = toExtract(extractJson(body.reply.slice(0, 400_000)), fileName, vaultTitles);
    const paper: Paper = {
      ...extract,
      id: paperId(extract.title),
      uploaded: new Date().toISOString(),
      model: modelId.slice(0, 120),
      fileName,
      pages: typeof body.pages === "number" ? body.pages : null,
      chars: fullText.length,
      truncated,
    };
    await savePaper(paper, who);
    await savePaperText(paper.id, fullText, who).catch((err) => console.error("Couldn’t keep the paper’s text:", err));
    return Response.json({ id: paper.id, path: paperPath(paper), title: paper.title }, { headers: { "Set-Cookie": revCookie() } });
  } catch (err) {
    const message = err instanceof SyntaxError ? "Your model returned broken JSON. Try again or pick a larger model." : err instanceof Error ? err.message : "Couldn't save the paper.";
    return Response.json({ error: message }, { status: 422 });
  }
}
