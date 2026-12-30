import { z } from "zod";
import type { RevisionContext } from "@/modules/revisions";
import { DEFAULT_SITE_LAYOUT, isSiteLayout, SITE_LAYOUTS, type SiteLayout } from "../domain";
import { DEFAULT_HOMEPAGE, homepageSchema, homeSectionSchema, navItemSchema, pickPageSwitches, type Homepage } from "../domain/homepage";
import { readStoredItems, type StoredItemProblem } from "../domain/stored-items";
import type { SiteAppearanceRepository } from "./ports";

const changeLayoutSchema = z.object({ layout: z.enum(SITE_LAYOUTS, "請選擇內建的版型") }).strict();

/** 已儲存但目前程式無法使用的內容；key 為版型、區塊或導覽項目的代號。 */
export type AppearanceProblem = StoredItemProblem & { part: "layout" | keyof Homepage };

/** 站點外觀：啟用的版型，以及編輯風的首頁與導覽。無法使用的儲存內容改用預設並呼叫 onInvalid。 */
export function createSiteAppearanceUseCases({ repo, onInvalid = () => undefined }: {
  repo: SiteAppearanceRepository;
  onInvalid?: (problem: AppearanceProblem) => void;
}) {
  async function getLayout(): Promise<SiteLayout> {
    const stored = await repo.getLayout();
    if (stored === null) return DEFAULT_SITE_LAYOUT;
    if (isSiteLayout(stored)) return stored;
    onInvalid({ part: "layout", key: stored, reason: "unknown" });
    return DEFAULT_SITE_LAYOUT;
  }

  /** 把已儲存的首頁設定轉成目前版本的完整內容；先前版本保存的變更紀錄也用它還原。 */
  function upgradeHomepage(stored: { sections?: unknown; navItems?: unknown } | null): Homepage {
    return {
      ...pickPageSwitches(stored),
      sections: readStoredItems(stored?.sections, homeSectionSchema, DEFAULT_HOMEPAGE.sections, (problem) => onInvalid({ part: "sections", ...problem })),
      navItems: readStoredItems(stored?.navItems, navItemSchema, DEFAULT_HOMEPAGE.navItems, (problem) => onInvalid({ part: "navItems", ...problem })),
    };
  }

  return {
    getLayout,
    upgradeHomepage,

    /** 切換版型並回報前後版型，供稽核使用。 */
    async changeLayout(payload: unknown): Promise<{ from: SiteLayout; to: SiteLayout }> {
      const { layout } = changeLayoutSchema.parse(payload);
      const from = await getLayout();
      await repo.setLayout(layout);
      return { from, to: layout };
    },

    /** 區塊與導覽；頁面開關的公開值在站點設定，不在這裡。 */
    getHomepage: async (): Promise<Homepage> => upgradeHomepage(await repo.getHomepage()),

    async updateHomepage(payload: unknown, revision: RevisionContext = { actorId: null }): Promise<Homepage> {
      const homepage = homepageSchema.parse(payload);
      await repo.saveHomepage(homepage, revision);
      return homepage;
    },
  };
}
