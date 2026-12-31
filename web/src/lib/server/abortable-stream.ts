import { Readable } from "stream";

/** 統一為 Node 串流，並在 signal 中止時關閉來源（檔案或遠端連線）；已中止時立即關閉。 */
export function abortableStream(stream: Readable | ReadableStream, signal: AbortSignal): Readable {
  const source = stream instanceof Readable ? stream : Readable.fromWeb(stream as Parameters<typeof Readable.fromWeb>[0]);
  const close = () => { source.destroy(); };
  if (signal.aborted) close();
  else {
    signal.addEventListener("abort", close, { once: true });
    source.once("close", () => signal.removeEventListener("abort", close));
  }
  return source;
}
