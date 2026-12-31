import type { RevisionContext } from "@/modules/revisions";
import type { SiteLayout } from "../domain";
import type { Homepage } from "../domain/homepage";

export interface SiteAppearanceRepository {
  /** 回傳版型代號與未經驗證的選用紀錄；尚未選擇版型時為 null。 */
  getLayout(): Promise<{ layoutKey: string; selection: unknown } | null>;
  setLayout(layout: SiteLayout, revision: RevisionContext): Promise<void>;
  /** 回傳未經驗證的儲存內容；尚未設定的部分為 null。 */
  getHomepage(): Promise<{ sections: unknown; navItems: unknown } | null>;
  /** 回傳未經驗證的編排、區塊補充內容與版面圖片。 */
  getLayoutContent(): Promise<{ arrangements: unknown; sectionExtras: unknown; placements: unknown } | null>;
  saveHomepage(homepage: Homepage, revision: RevisionContext): Promise<void>;
}
