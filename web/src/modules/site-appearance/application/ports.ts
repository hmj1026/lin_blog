import type { RevisionContext } from "@/modules/revisions";
import type { SiteLayout } from "../domain";
import type { Homepage } from "../domain/homepage";

export interface SiteAppearanceRepository {
  /** 尚未選擇版型時回傳 null。 */
  getLayout(): Promise<SiteLayout | null>;
  setLayout(layout: SiteLayout): Promise<void>;
  /** 回傳未經驗證的儲存內容；尚未設定的部分為 null。 */
  getHomepage(): Promise<{ sections: unknown; navItems: unknown } | null>;
  saveHomepage(homepage: Homepage, revision: RevisionContext): Promise<void>;
}
