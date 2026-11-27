export const DEFAULT_TIMEOUT_MS = 10_000;

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
export const isLoopback = (url: URL): boolean => LOOPBACK.has(url.hostname);

export function send(url: string | URL, init: RequestInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> {
  const headers = { "user-agent": "muse-validate", ...(init.headers as Record<string, string> | undefined) };
  return fetch(url, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
}

export function describeError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError") return "timed out";
    const cause = (error as { cause?: { code?: string; message?: string } }).cause;
    return cause?.code ?? cause?.message ?? error.message;
  }
  return String(error);
}

/** Why `url` may not be used for a production-bound request, or undefined if it is fine. */
export function schemeProblem(url: URL, allowHttp: boolean): string | undefined {
  if (url.protocol === "https:") return undefined;
  if (url.protocol === "http:" && allowHttp && isLoopback(url)) return undefined;
  if (url.protocol === "http:" && allowHttp) return "--allow-http only applies to localhost, 127.0.0.1 and [::1]";
  return "must use https:// (--allow-http permits http only for localhost during development)";
}

/** Reads at most `max` bytes. `truncated` means the body was larger. */
export async function readCapped(res: Response, max: number): Promise<{ bytes: Buffer; truncated: boolean }> {
  const chunks: Buffer[] = [];
  let total = 0;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      chunks.push(Buffer.from(value));
      if (total > max) {
        await reader.cancel();
        return { bytes: Buffer.concat(chunks).subarray(0, max), truncated: true };
      }
    }
  }
  return { bytes: Buffer.concat(chunks), truncated: false };
}

/** Parses a JSON-RPC reply that may arrive as plain JSON or as a single SSE event. */
export function parseRpcBody(contentType: string | null, text: string): unknown {
  if (!text.trim()) return undefined;
  if (contentType?.includes("text/event-stream")) {
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .find(Boolean);
    return data ? JSON.parse(data) : undefined;
  }
  return JSON.parse(text);
}
