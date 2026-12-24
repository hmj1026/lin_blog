import { notFound } from "next/navigation";
import { EditorialHome } from "@/components/layouts/editorial/home";
import { ClassicHome } from "@/components/layouts/classic/home";
import { getActiveLayout } from "@/lib/server/active-layout";
import { getEditorialHome } from "@/lib/server/editorial-home";

// ISR：60 秒重新驗證快取
export const revalidate = 60;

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
  if ((await getActiveLayout()).layout === "EDITORIAL") return <EditorialHome {...await getEditorialHome()} />;
  return <ClassicHome />;
}
