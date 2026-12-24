import { EditorialHeaderClient } from "@/components/layouts/editorial/header-client";
import { getHeaderNavigation } from "@/lib/server/header-navigation";
import type { Homepage } from "@/modules/site-appearance/client";

/** 編輯風頁首。 */
export async function EditorialHeader({ homepage }: { homepage?: Homepage } = {}) {
  return <EditorialHeaderClient {...await getHeaderNavigation(homepage)} />;
}
