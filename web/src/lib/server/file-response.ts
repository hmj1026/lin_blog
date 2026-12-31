import { Readable } from "stream";
import { NextResponse } from "next/server";
import { fileResponseHeaders } from "@/lib/media/file-type";
import { abortableStream } from "@/lib/server/abortable-stream";

type StoredStream = { stream: Readable | ReadableStream; contentType?: string; contentLength?: number };

/**
 * 將儲存空間的檔案轉為回應；快取標頭由呼叫端決定。
 * 連線在開始傳送前就中斷時，Next.js 不會讀取也不會關閉內容，因此以請求的 signal 關閉檔案。
 */
export function fileResponse({ stream, contentType, contentLength }: StoredStream, mimeType: string, signal: AbortSignal) {
  const source = abortableStream(stream, signal);
  if (signal.aborted) return new NextResponse(null, { status: 499 });
  return new NextResponse(Readable.toWeb(source) as unknown as ReadableStream, {
    headers: {
      ...fileResponseHeaders(contentType || mimeType),
      ...(contentLength ? { "Content-Length": String(contentLength) } : {}),
    },
  });
}
