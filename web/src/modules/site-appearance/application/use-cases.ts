import { z } from "zod";
import type { RevisionContext } from "@/modules/revisions";
import { DEFAULT_SITE_LAYOUT, SITE_LAYOUTS, type SiteLayout } from "../domain";
import { DEFAULT_HOMEPAGE, homepageSchema, homeSectionSchema, navItemSchema, pickPageSwitches, type Homepage } from "../domain/homepage";
import { pickLayoutContent, readLayoutContent, resolveSelectedLayout, type LayoutContent, type LayoutContentPart } from "../domain/layout-content";
import { readStoredItems, type StoredItemProblem } from "../domain/stored-items";
import type { SiteAppearanceRepository } from "./ports";

const changeLayoutSchema = z.object({ layout: z.enum(SITE_LAYOUTS, "請選擇內建的版型") }).strict();

/** 已儲存但目前程式無法使用的內容；key 為版型、區塊或導覽項目的代號。 */
export type AppearanceProblem = StoredItemProblem & { part: LayoutContentPart | "sections" | "navItems" };

/** 站點外觀：啟用的版型、編排與版面圖片，以及編輯風的首頁與導覽。無法使用的儲存內容改用預設並呼叫 onInvalid。 */
export function createSiteAppearanceUseCases({ repo, onInvalid = () => undefined }: {
  repo: SiteAppearanceRepository;
  onInvalid?: (problem: AppearanceProblem) => void;
}) {
  async function getLayout(): Promise<SiteLayout> {
    const stored = await repo.getLayout();
    return stored === null ? DEFAULT_SITE_LAYOUT : resolveSelectedLayout(stored, onInvalid);
  }

  /** 把已儲存的首頁設定轉成目前版本的完整內容；先前版本保存的變更紀錄也用它還原。 */
  function upgradeHomepage(stored: Partial<Record<"sections" | "navItems" | keyof LayoutContent | "layout", unknown>> | null): Homepage {
    return {
      ...pickPageSwitches(stored),
      ...pickLayoutContent(stored ?? {}, onInvalid),
      sections: readStoredItems(stored?.sections, homeSectionSchema, DEFAULT_HOMEPAGE.sections, (problem) => onInvalid({ part: "sections", ...problem })),
      navItems: readStoredItems(stored?.navItems, navItemSchema, DEFAULT_HOMEPAGE.navItems, (problem) => onInvalid({ part: "navItems", ...problem })),
    };
  }

  return {
    getLayout,
    upgradeHomepage,

    /** 公開中的版型、編排、區塊補充內容與版面圖片。 */
    async getLayoutContent(): Promise<LayoutContent & { layout: SiteLayout }> {
      const [layout, stored] = await Promise.all([getLayout(), repo.getLayoutContent()]);
      return { layout, ...readLayoutContent(stored, onInvalid) };
    },

    /** 切換版型並回報前後版型，供稽核使用。 */
    async changeLayout(payload: unknown, revision: RevisionContext = { actorId: null }): Promise<{ from: SiteLayout; to: SiteLayout }> {
      const { layout } = changeLayoutSchema.parse(payload);
      const from = await getLayout();
      await repo.setLayout(layout, revision);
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
