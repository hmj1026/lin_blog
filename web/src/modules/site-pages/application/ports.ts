import type { RevisionContext } from "@/modules/revisions";
import type { SitePageRecord } from "../domain/site-page";

export interface SitePagesRepository {
  get(key: "collaboration"): Promise<SitePageRecord | null>;
  save(key: "collaboration", data: SitePageRecord, revision: RevisionContext): Promise<SitePageRecord>;
}
