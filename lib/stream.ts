// Streamed API responses as NDJSON: one JSON object per line, sent as
// soon as it is ready. The Ask routes send the source passages first
// (a couple of seconds) and then the AI answer piece by piece, so the
// visitor reads results while the answer is still being written,
// instead of staring at a spinner for the whole AI call.

export type Send = (event: Record<string, unknown>) => void;

export function ndjsonResponse(run: (send: Send) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send: Send = (event) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          open = false; // the visitor went away
        }
      };
      try {
        await run(send);
      } catch (e) {
        send({ type: "error", error: e instanceof Error ? e.message : "Something went wrong" });
      } finally {
        open = false;
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
