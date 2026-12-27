// Tries models in order until one answers. A model is skipped only if it fails before it has sent
// anything (down, rate limited, withdrawn, out of credit); once it starts answering, its errors stand.
import { labelFor } from "./modelLists";
import { ProviderError, type ChatChunk } from "./sse";

const RETRY = new Set([402, 404, 408, 409, 425, 429, 500, 502, 503, 504, 529]);

export function isRetryable(err: unknown): boolean {
  return err instanceof ProviderError && (err.status === undefined || RETRY.has(err.status));
}

const why = (err: unknown) => {
  const s = err instanceof ProviderError ? err.status : undefined;
  return s === 429 ? "rate limited" : s === 402 ? "out of credit" : s === 404 ? "not available" : "not responding";
};

export async function* withFallback(
  chain: string[],
  run: (model: string) => AsyncGenerator<ChatChunk>,
  opts: { signal?: AbortSignal; onSwitch: (message: string, model: string) => void },
): AsyncGenerator<ChatChunk> {
  for (let i = 0; i < chain.length; i++) {
    let started = false;
    try {
      for await (const chunk of run(chain[i])) {
        started = true;
        yield chunk;
      }
      return;
    } catch (err) {
      const last = i === chain.length - 1;
      if (started || last || opts.signal?.aborted || !isRetryable(err)) throw err;
      opts.onSwitch(`${labelFor(chain[i])} was ${why(err)}, so ${labelFor(chain[i + 1])} is answering instead.`, chain[i + 1]);
    }
  }
}
