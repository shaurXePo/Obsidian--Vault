// Tries models in order until one answers. A model is skipped only if it fails before it has sent
// anything (down, rate limited, withdrawn, out of credit); once it starts answering, its errors stand.
import { labelFor } from "./modelLists";
import { ProviderError, type ChatChunk } from "./sse";

const RETRY = new Set([402, 404, 408, 409, 425, 429, 500, 502, 503, 504, 529]);

/** Limits that cover a whole account, so another model on the same account would fail the same way. */
export const isAccountLimit = (err: unknown) => err instanceof ProviderError && /today's free requests|daily limit/i.test(err.message);

export function isRetryable(err: unknown, sameAccountStops = false): boolean {
  if (!(err instanceof ProviderError) || isAccountLimit(err)) return false;
  // Out of credit or a bad key: every model billed to that account fails too.
  if (sameAccountStops && (err.status === 401 || err.status === 402 || err.status === 403)) return false;
  return err.status === undefined || RETRY.has(err.status);
}

const why = (err: unknown) => {
  const s = err instanceof ProviderError ? err.status : undefined;
  return s === 429 ? "rate limited" : s === 402 ? "out of credit" : s === 404 ? "not available" : "not responding";
};

export async function* withFallback(
  chain: string[],
  run: (model: string) => AsyncGenerator<ChatChunk>,
  opts: {
    signal?: AbortSignal;
    onSwitch: (message: string, model: string) => void;
    /** Every model in the chain bills the same account (Hugging Face, Ollama Cloud): stop on credit and key errors. */
    sameAccount?: boolean;
  },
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
      if (started || last || opts.signal?.aborted || !isRetryable(err, opts.sameAccount)) throw err;
      opts.onSwitch(`${labelFor(chain[i])} was ${why(err)}, so ${labelFor(chain[i + 1])} is answering instead.`, chain[i + 1]);
    }
  }
}
