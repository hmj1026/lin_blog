import NextAuth from "next-auth";
import { authOptions } from "@/lib/auth";

// 公開快取不受影響：公開頁不讀登入狀態（ADR-0008）

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const handler = (NextAuth as any)(authOptions);

export async function GET(req: Request, context: { params: Promise<{ nextauth: string[] }> }) {
  const params = await context.params;
  return handler(req, { params } as unknown as { params: { nextauth: string[] } });
}

export async function POST(req: Request, context: { params: Promise<{ nextauth: string[] }> }) {
  const params = await context.params;
  return handler(req, { params } as unknown as { params: { nextauth: string[] } });
}
