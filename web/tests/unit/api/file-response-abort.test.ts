import http from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fileResponse } from "@/lib/server/file-response";

const CHUNK = Buffer.alloc(64 * 1024, 7);
let server: http.Server | undefined;
afterEach(() => { server?.closeAllConnections(); server?.close(); });

/** 送出 chunks 塊資料的來源，並回報是否已關閉。 */
function source(kind: "Node" | "Web", chunks: number) {
  let sent = 0;
  const closed = vi.fn();
  if (kind === "Node") {
    const stream = new Readable({ read() { this.push(sent++ < chunks ? CHUNK : null); } });
    stream.on("close", closed);
    return { stream, closed };
  }
  return {
    stream: new ReadableStream({ pull(controller) { if (sent++ < chunks) controller.enqueue(CHUNK); else controller.close(); }, cancel: closed }),
    closed,
  };
}

/** 真正的 HTTP 伺服器：連線中斷時觸發 request.signal；handler 可先等待，模擬取得檔案前就斷線。 */
async function serve(stream: Readable | ReadableStream, beforeResponse?: (aborted: Promise<void>) => Promise<void>) {
  server = http.createServer(async (_req, res) => {
    const controller = new AbortController();
    const aborted = new Promise<void>((resolve) => { controller.signal.addEventListener("abort", () => resolve()); });
    res.on("close", () => { if (!res.writableFinished) controller.abort(); });
    await beforeResponse?.(aborted);
    const response = fileResponse({ stream }, "image/png", controller.signal);
    // 與 Next.js 相同：斷線後不會再讀取回應內容
    if (controller.signal.aborted || !response.body) return;
    await pipeline(Readable.fromWeb(response.body as never), res).catch(() => {});
  });
  await new Promise<void>((resolve) => { server!.listen(0, resolve); });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe.each(["Node", "Web"] as const)("讀檔途中斷線（%s 串流）", (kind) => {
  it("取得檔案前就已斷線時，立即關閉檔案", async () => {
    const { stream, closed } = source(kind, 1000);
    const client = new AbortController();
    const url = await serve(stream, async (aborted) => { client.abort(); await aborted; });

    await expect(fetch(url, { signal: client.signal })).rejects.toThrow();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  });

  it("傳送途中斷線時關閉檔案", async () => {
    const { stream, closed } = source(kind, 100_000);
    const client = new AbortController();
    const response = await fetch(await serve(stream), { signal: client.signal });
    await response.body!.getReader().read();
    expect(closed).not.toHaveBeenCalled();

    client.abort();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  });

  it("回應已建立但尚未開始傳送時斷線，也會關閉檔案", async () => {
    const { stream, closed } = source(kind, 1000);
    const controller = new AbortController();
    fileResponse({ stream }, "image/png", controller.signal);

    controller.abort();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  });

  it("正常完成的請求取得完整內容", async () => {
    const response = await fetch(await serve(source(kind, 20).stream));
    expect((await response.arrayBuffer()).byteLength).toBe(20 * CHUNK.length);
  });
});
