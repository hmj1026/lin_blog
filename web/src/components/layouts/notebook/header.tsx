import { NotebookHeaderClient } from "@/components/layouts/notebook/header-client";
import { getHeaderNavigation } from "@/lib/server/header-navigation";
import type { Homepage } from "@/modules/site-appearance/client";

/** 筆記風頁首。 */
export async function NotebookHeader({ homepage }: { homepage?: Homepage } = {}) {
  return <NotebookHeaderClient {...await getHeaderNavigation(homepage)} />;
}
