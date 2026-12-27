// The models that change over time, for the pickers: every free OpenRouter model listed today
// (beyond the built-in ones), and Ollama's catalogue. Cached for 6 hours on the server.
import { LIVE_GROUP, OPENROUTER_MODELS } from "@/lib/modelLists";
import { hfCatalogue, serverHasHf } from "@/lib/huggingface";
import { ollamaModels, serverHasOllama } from "@/lib/ollama";
import { liveFreeModels } from "@/lib/openrouter";

export const runtime = "nodejs";

export async function GET() {
  const [free, ollama, hf] = await Promise.all([liveFreeModels(), ollamaModels(), hfCatalogue()]);
  const known = new Set(OPENROUTER_MODELS.map((m) => m.id));
  return Response.json(
    {
      openrouterFree: free.filter((m) => !known.has(m.id)).map((m) => ({ ...m, group: LIVE_GROUP })),
      ollama,
      huggingface: hf.options,
      server: { openrouter: !!process.env.OPENROUTER_API_KEY, ollama: serverHasOllama(), huggingface: serverHasHf() },
    },
    { headers: { "Cache-Control": "public, max-age=600, s-maxage=3600" } },
  );
}
