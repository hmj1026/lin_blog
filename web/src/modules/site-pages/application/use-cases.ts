import { sitePageSchema } from "../domain/site-page";
import type { SitePagesRepository } from "./ports";

/** 公開內容的讀取；寫入一律經頁面草稿（`../draft.ts`）。 */
export function createSitePagesUseCases(repository: SitePagesRepository) {
  return {
    async getCollaboration() {
      return sitePageSchema.parse(await repository.get("collaboration") ?? {});
    },
  };
}
