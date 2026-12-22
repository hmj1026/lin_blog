import { redirect } from "next/navigation";
import { endPreview } from "@/lib/server/draft-preview";

// 結束草稿文章與版型的預覽，回到一般 ISR 快取路徑。
export async function GET() {
  await endPreview();
  redirect("/");
}
