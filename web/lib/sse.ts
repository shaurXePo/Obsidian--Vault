// Reads an OpenAI-style chat completions stream (server-sent events). OpenRouter and Ollama's
// /v1 endpoint both send this. Safe for server and browser.

export type ChatChunk =
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "finish"; reason: string | null };

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** An AI provider said no. `status` is the HTTP status (or the stream's error code) when known. */
export class ProviderError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export async function* readChatStream(body: ReadableStream<Uint8Array<ArrayBuffer>>, explain: (status: number, message: string) => string): AsyncGenerator<ChatChunk> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue; // keep-alive comments and blank lines
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      let chunk: {
        error?: { message?: string; code?: number | string };
        choices?: { delta?: { content?: string | null; reasoning?: string | null; reasoning_content?: string | null }; finish_reason?: string | null }[];
      };
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      if (chunk.error) {
        const code = typeof chunk.error.code === "number" ? chunk.error.code : 500;
        throw new ProviderError(explain(code, chunk.error.message ?? "stream error"), code);
      }
      const choice = chunk.choices?.[0];
      const reasoning = choice?.delta?.reasoning ?? choice?.delta?.reasoning_content;
      if (reasoning) yield { type: "reasoning", text: reasoning };
      if (choice?.delta?.content) yield { type: "text", text: choice.delta.content };
      if (choice?.finish_reason) yield { type: "finish", reason: choice.finish_reason };
    }
  }
}
