import { V9HeaderClient } from "@/components/layouts/v9/header-client";
import { V9StylesLoader } from "@/components/layouts/v9/styles-loader";
import { getHeaderNavigation } from "@/lib/server/storefront";
import type { Homepage } from "@/modules/site-appearance/client";

/** 沒有 JavaScript 時選單按鈕無法使用，改為直接列出導覽。 */
const WITHOUT_SCRIPT = ".v9-bar{flex-wrap:wrap}.v9-nav{display:flex;width:100%;justify-content:flex-start}.v9-toggle{display:none}";

/** V9 頁首；草稿預覽也經過這裡，版型的樣式與字型因此由它載入。homepage 只由草稿預覽傳入。 */
export async function V9Header({ homepage }: { homepage?: Homepage } = {}) {
  return (
    <>
      <V9StylesLoader />
      <V9HeaderClient {...await getHeaderNavigation(homepage)} />
      <noscript><style>{`@media (max-width: 860px){${WITHOUT_SCRIPT}}`}</style></noscript>
    </>
  );
}
