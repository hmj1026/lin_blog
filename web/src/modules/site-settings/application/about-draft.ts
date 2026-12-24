import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { badRequest } from "@/lib/errors";
import { aboutContentSchema } from "@/lib/validations/site-setting.schema";

const MAX_TITLE = 200;
const MAX_CONTENT = 1_000_000;

export type AboutDraft = {
  aboutTitle: string | null;
  aboutContent: string;
  aboutAllowRawHtml: boolean;
  aboutShowRawHtmlToc: boolean;
};

/** 檢查結構與長度，並依內容模式消毒：預覽不可執行草稿帶入的指令碼。 */
export function parseAboutDraft(payload: unknown): AboutDraft {
  const { aboutTitle, aboutContent, aboutAllowRawHtml, aboutShowRawHtmlToc } = aboutContentSchema.parse(payload);
  if ((aboutTitle?.length ?? 0) > MAX_TITLE) throw badRequest(`標題最多 ${MAX_TITLE} 個字`);
  if ((aboutContent?.length ?? 0) > MAX_CONTENT) throw badRequest("內容過長");
  return {
    aboutTitle: aboutTitle ?? null,
    aboutContent: sanitizeContentByMode(aboutContent ?? "", aboutAllowRawHtml),
    aboutAllowRawHtml,
    aboutShowRawHtmlToc,
  };
}
