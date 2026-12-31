import { prisma } from "@/lib/db";
import { siteAppearanceUseCases as reads } from "@/modules/site-appearance";
import { homepageSchema } from "@/modules/site-appearance/domain/homepage";
import { writeHomepage } from "@/modules/site-appearance/draft";
import type { SiteLayout } from "@/modules/site-appearance/client";
import type { RevisionContext } from "@/modules/revisions";

/** 模組的讀取，加上鋪陳公開首頁用的寫入：與草稿發布走同一個寫入，略過草稿。 */
export const siteAppearanceUseCases = {
  ...reads,

  async updateHomepage(content: unknown, revision: RevisionContext = { actorId: null }) {
    const homepage = homepageSchema.parse(content);
    await prisma.$transaction(async (tx) => { await writeHomepage(tx, homepage, revision); });
    return homepage;
  },

  /** 只改公開版型。 */
  async changeLayout({ layout }: { layout: SiteLayout }, revision: RevisionContext = { actorId: null }) {
    const homepage = await reads.getHomepage();
    await prisma.$transaction(async (tx) => { await writeHomepage(tx, { ...homepage, layout }, revision); });
  },
};
