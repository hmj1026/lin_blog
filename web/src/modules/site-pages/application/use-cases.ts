import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { sitePageSchema } from "../domain/site-page";
import type { SitePagesRepository } from "./ports";

export function createSitePagesUseCases(repository: SitePagesRepository) {
  return {
    async getCollaboration() {
      return sitePageSchema.parse(await repository.get("collaboration") ?? {});
    },
    async updateCollaboration(payload: unknown) {
      const data = sitePageSchema.parse(payload);
      if (data.content !== null) {
        data.content = sanitizeContentByMode(data.content, data.allowRawHtml);
      }
      return sitePageSchema.parse(await repository.save("collaboration", data));
    },
  };
}
