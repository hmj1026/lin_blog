import type { RevisionContext } from "@/modules/revisions";
import type { SiteLayout } from "../domain";
import type { Homepage } from "../domain/homepage";

export interface SiteAppearanceRepository {
  /** 回傳未經驗證的版型代號；尚未選擇版型時為 null。 */
  getLayout(): Promise<string | null>;
  setLayout(layout: SiteLayout): Promise<void>;
  /** 回傳未經驗證的儲存內容；尚未設定的部分為 null。 */
  getHomepage(): Promise<{ sections: unknown; navItems: unknown } | null>;
  saveHomepage(homepage: Homepage, revision: RevisionContext): Promise<void>;
}
