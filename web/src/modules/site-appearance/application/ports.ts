import type { SiteLayout } from "../domain";

export interface SiteAppearanceRepository {
  /** 尚未選擇版型時回傳 null。 */
  getLayout(): Promise<SiteLayout | null>;
  setLayout(layout: SiteLayout): Promise<void>;
}
