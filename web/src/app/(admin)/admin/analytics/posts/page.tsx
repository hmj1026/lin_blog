import { redirect } from "next/navigation";

/** 「文章統計」已併入流量分析；保留舊網址供書籤使用。 */
export default function LegacyPostAnalyticsPage() {
  redirect("/admin/analytics");
}
