import { z } from "zod";
import { DEFAULT_SITE_LAYOUT, SITE_LAYOUTS, type SiteLayout } from "../domain";
import type { SiteAppearanceRepository } from "./ports";

const changeLayoutSchema = z.object({ layout: z.enum(SITE_LAYOUTS, "請選擇內建的版型") }).strict();

/** 站點外觀：目前啟用的版型。 */
export function createSiteAppearanceUseCases({ repo }: { repo: SiteAppearanceRepository }) {
  const getLayout = async (): Promise<SiteLayout> => (await repo.getLayout()) ?? DEFAULT_SITE_LAYOUT;

  return {
    getLayout,

    /** 切換版型並回報前後版型，供稽核使用。 */
    async changeLayout(payload: unknown): Promise<{ from: SiteLayout; to: SiteLayout }> {
      const { layout } = changeLayoutSchema.parse(payload);
      const from = await getLayout();
      await repo.setLayout(layout);
      return { from, to: layout };
    },
  };
}
