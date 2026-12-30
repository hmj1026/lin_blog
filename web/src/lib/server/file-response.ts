import { Readable } from "stream";
import { NextResponse } from "next/server";
import { fileResponseHeaders } from "@/lib/media/file-type";

type StoredStream = { stream: Readable | ReadableStream; contentType?: string; contentLength?: number };

/** 將儲存空間的檔案轉為回應；快取標頭由呼叫端決定。 */
export function fileResponse({ stream, contentType, contentLength }: StoredStream, mimeType: string) {
  const body = stream instanceof Readable ? Readable.toWeb(stream) as unknown as ReadableStream : stream;
  return new NextResponse(body, {
    headers: {
      ...fileResponseHeaders(contentType || mimeType),
      ...(contentLength ? { "Content-Length": String(contentLength) } : {}),
    },
  });
}
