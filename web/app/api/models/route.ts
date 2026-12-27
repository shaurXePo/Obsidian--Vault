// The models that change over time, for the pickers: every free OpenRouter model listed today
// (beyond the built-in ones), and Ollama's catalogue. Cached for 6 hours on the server.
import { LIVE_GROUP, OPENROUTER_MODELS } from "@/lib/modelLists";
import { ollamaModels, serverHasOllama } from "@/lib/ollama";
import { liveFreeModels } from "@/lib/openrouter";

export const runtime = "nodejs";

export async function GET() {
  const [free, ollama] = await Promise.all([liveFreeModels(), ollamaModels()]);
  const known = new Set(OPENROUTER_MODELS.map((m) => m.id));
  return Response.json(
    {
      openrouterFree: free.filter((m) => !known.has(m.id)).map((m) => ({ ...m, group: LIVE_GROUP })),
      ollama,
      server: { openrouter: !!process.env.OPENROUTER_API_KEY, ollama: serverHasOllama() },
    },
    { headers: { "Cache-Control": "public, max-age=600, s-maxage=3600" } },
  );
}
