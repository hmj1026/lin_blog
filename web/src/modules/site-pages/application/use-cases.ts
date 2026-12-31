import { listOpenServices, servicesPageSchema } from "../domain/services-page";
import { sitePageSchema } from "../domain/site-page";
import type { SitePagesRepository } from "./ports";

/** 公開內容的讀取；寫入一律經頁面草稿（`../draft.ts`）。 */
export function createSitePagesUseCases(repository: SitePagesRepository) {
  /** 含下架的服務；給訪客看的內容一律再經 `toServicesView`。 */
  const getServices = async () => await repository.getServices() ?? servicesPageSchema.parse({});
  return {
    async getCollaboration() {
      return sitePageSchema.parse(await repository.get("collaboration") ?? {});
    },
    getServices,
    /** 已公開頁面中上架的服務，供合作聯絡表單選擇；頁面未公開時為空。 */
    async listOpenServices() {
      return listOpenServices(await getServices());
    },
  };
}
