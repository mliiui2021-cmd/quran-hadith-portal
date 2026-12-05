// One place for every Gemini call: the model list, timeouts, and
// streaming.
//
// Google retires free-tier model IDs regularly (gemini-2.0-flash was
// shut down in June 2026, which silently broke AI answers until the
// list was updated), so each call tries the models in order and moves
// on when one is gone (404) or out of quota (429).
//
// Every request has a hard timeout: a stalled call must fail fast and
// fall back to the sources-only answer instead of hanging until the
// hosting platform kills the function.

export const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash-lite"];

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export interface GenOptions {
  temperature?: number;
  maxOutputTokens?: number;
  // Time allowed for each model attempt. For streaming, this covers
  // the wait for the first piece of text; the whole stream gets
  // STREAM_TOTAL_MS.
  timeoutMs?: number;
  // geminiGenerate only: stop trying further models after this long
  // in total, so a rescue step cannot multiply its timeout per model.
  deadlineMs?: number;
}

const STREAM_TOTAL_MS = 50_000;

export function hasGeminiKey(): boolean {
  return !!process.env.GEMINI_API_KEY;
}

function requestInit(prompt: string, opts: GenOptions, signal: AbortSignal): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY ?? "" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: opts.temperature ?? 0.2, maxOutputTokens: opts.maxOutputTokens ?? 800 },
    }),
    signal,
  };
}

interface GeminiChunk {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
}

function chunkText(data: GeminiChunk): string {
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
}

// Whole answer in one response.
export async function geminiGenerate(prompt: string, opts: GenOptions = {}): Promise<string> {
  if (!hasGeminiKey()) throw new Error("no-key");
  let lastError: Error | null = null;
  const deadline = Date.now() + (opts.deadlineMs ?? Infinity);
  for (const model of GEMINI_MODELS) {
    const left = deadline - Date.now();
    if (left <= 0) break;
    let res: Response;
    try {
      res = await fetch(
        `${BASE}/${model}:generateContent`,
        requestInit(prompt, opts, AbortSignal.timeout(Math.min(opts.timeoutMs ?? 25_000, left)))
      );
    } catch (e) {
      // timeout or network failure — try the next model
      lastError = e instanceof Error && e.name === "TimeoutError" ? new Error(`Gemini timed out (${model})`) : (e as Error);
      continue;
    }
    if (!res.ok) {
      lastError = new Error(`Gemini returned ${res.status} (${model})`);
      if (res.status === 404 || res.status === 429 || res.status >= 500) continue;
      throw lastError; // e.g. 400/403: a bad key or request — another model will not help
    }
    try {
      const text = chunkText((await res.json()) as GeminiChunk).trim();
      if (text) return text;
      lastError = new Error(`Gemini returned an empty answer (${model})`);
    } catch (e) {
      lastError = e as Error;
    }
  }
  throw lastError ?? new Error("Gemini failed");
}

// Streamed answer: yields pieces of text as Gemini writes them. Falls
// through to the next model only while nothing has been yielded yet —
// once text has gone out, a failure ends the stream with an error.
export async function* geminiStream(prompt: string, opts: GenOptions = {}): AsyncGenerator<string> {
  if (!hasGeminiKey()) throw new Error("no-key");
  let lastError: Error | null = null;
  for (const model of GEMINI_MODELS) {
    const ctrl = new AbortController();
    const total = setTimeout(() => ctrl.abort(new Error(`Gemini timed out (${model})`)), STREAM_TOTAL_MS);
    const first = setTimeout(
      () => ctrl.abort(new Error(`Gemini did not start answering in time (${model})`)),
      opts.timeoutMs ?? 20_000
    );
    let yielded = false;
    try {
      const res = await fetch(`${BASE}/${model}:streamGenerateContent?alt=sse`, requestInit(prompt, opts, ctrl.signal));
      if (!res.ok || !res.body) {
        lastError = new Error(`Gemini returned ${res.status} (${model})`);
        if (res.status === 404 || res.status === 429 || res.status >= 500) continue;
        break; // e.g. 400/403: a bad key or request — another model will not help
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith("data:")) continue;
          let text = "";
          try {
            text = chunkText(JSON.parse(line.slice(5).trim()) as GeminiChunk);
          } catch {
            continue; // a partial or non-JSON line — skip it
          }
          if (text) {
            if (!yielded) clearTimeout(first);
            yielded = true;
            yield text;
          }
        }
      }
      if (yielded) return;
      lastError = new Error(`Gemini returned an empty answer (${model})`);
    } catch (e) {
      const err = ctrl.signal.aborted && ctrl.signal.reason instanceof Error ? ctrl.signal.reason : (e as Error);
      if (yielded) throw err; // text already went out — cannot switch models now
      lastError = err;
    } finally {
      clearTimeout(total);
      clearTimeout(first);
    }
  }
  throw lastError ?? new Error("Gemini failed");
}
