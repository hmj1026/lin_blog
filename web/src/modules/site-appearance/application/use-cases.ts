import { z } from "zod";
import type { RevisionContext } from "@/modules/revisions";
import { DEFAULT_SITE_LAYOUT, SITE_LAYOUTS, type SiteLayout } from "../domain";
import { DEFAULT_HOMEPAGE, homepageSchema, homeSectionsSchema, navItemsSchema, type Homepage } from "../domain/homepage";
import type { SiteAppearanceRepository } from "./ports";

const changeLayoutSchema = z.object({ layout: z.enum(SITE_LAYOUTS, "請選擇內建的版型") }).strict();

/** 站點外觀：啟用的版型，以及編輯風的首頁與導覽。儲存內容無效時改用預設並呼叫 onInvalid。 */
export function createSiteAppearanceUseCases({ repo, onInvalid = () => undefined }: {
  repo: SiteAppearanceRepository;
  onInvalid?: (part: keyof Homepage) => void;
}) {
  /** 驗證一部分的儲存內容；兩部分各自回退，避免一處損壞就失去全部設定。 */
  function readPart<T>(part: keyof Homepage, schema: z.ZodType<T>, stored: unknown, fallback: T): T {
    if (stored == null) return fallback;
    const parsed = schema.safeParse(stored);
    if (parsed.success) return parsed.data;
    onInvalid(part);
    return fallback;
  }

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

    async getHomepage(): Promise<Homepage> {
      const stored = await repo.getHomepage();
      return {
        sections: readPart("sections", homeSectionsSchema, stored?.sections, DEFAULT_HOMEPAGE.sections),
        navItems: readPart("navItems", navItemsSchema, stored?.navItems, DEFAULT_HOMEPAGE.navItems),
      };
    },

    async updateHomepage(payload: unknown, revision: RevisionContext = { actorId: null }): Promise<Homepage> {
      const homepage = homepageSchema.parse(payload);
      await repo.saveHomepage(homepage, revision);
      return homepage;
    },
  };
}
