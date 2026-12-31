import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LAYOUT_COMPONENTS } from "@/components/layouts";
import { getActiveLayout } from "@/lib/server/storefront";

// ISR：60 秒重新驗證快取
export const revalidate = 60;

/** 追蹤參數不影響首頁的標準網址。 */
export const metadata: Metadata = { alternates: { canonical: "/" } };

/** 回傳空陣列：build 不預先產生，首次請求後才快取（ADR-0008）。 */
export async function generateStaticParams() {
  return [];
}

/**
 * 首頁。`/` 由 next.config.mjs rewrite 到 `/home/index`：無參數的 `/` 會在沒有資料庫的
 * build 被預先產生，帶動態區段才能等到執行期再產生。
 */
export default async function Home({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  if (view !== "index") notFound();
  const { Home: LayoutHome } = LAYOUT_COMPONENTS[(await getActiveLayout()).layout];
  return <LayoutHome />;
}
