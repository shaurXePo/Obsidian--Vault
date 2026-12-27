import { Suspense } from "react";
import { ConnectAI } from "@/components/ConnectAI";
import { serverHasHf } from "@/lib/huggingface";
import { serverHasOllama } from "@/lib/ollama";

export const metadata = { title: "Connect AI" };

export default function ConnectPage() {
  return (
    <div className="view">
      <h1 className="view-title">Connect AI</h1>
      <p className="muted">Use your own AI account: answers and paper maps then run on your tokens, with the models you pick.</p>
      <Suspense>
        <ConnectAI
          server={{ openrouter: !!process.env.OPENROUTER_API_KEY, claude: !!process.env.ANTHROPIC_API_KEY, gemini: !!process.env.GEMINI_API_KEY, ollama: serverHasOllama(), huggingface: serverHasHf() }}
        />
      </Suspense>
    </div>
  );
}
