import type { SitePageRecord } from "../domain/site-page";

export interface SitePagesRepository {
  get(key: "collaboration"): Promise<SitePageRecord | null>;
}
