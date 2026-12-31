import type { ServicesPage } from "../domain/services-page";
import type { SitePageRecord } from "../domain/site-page";

export interface SitePagesRepository {
  get(key: "collaboration"): Promise<SitePageRecord | null>;
  getServices(): Promise<ServicesPage | null>;
}
