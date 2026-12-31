import { assertPreviewedBody, sanitizePageBody } from "@/lib/content-pipeline/page-body";
import { badRequest } from "@/lib/errors";
import { aboutContentSchema } from "@/lib/validations/site-setting.schema";

export type AboutDraft = {
  aboutTitle: string | null;
  aboutContent: string;
  aboutAllowRawHtml: boolean;
  aboutShowRawHtmlToc: boolean;
  /** 以下欄位在較早儲存的草稿中不存在，發布時保留目前值。 */
  aboutSeoTitle?: string | null;
  aboutSeoDescription?: string | null;
  aboutHideTitle?: boolean;
  aboutExcerpt?: string | null;
  aboutPortrait?: string | null;
  aboutPortraitAlt?: string | null;
};

/** 檢查結構與長度，並依內容模式消毒。 */
export function parseAboutDraft(payload: unknown): AboutDraft {
  const { aboutTitle, aboutContent, aboutAllowRawHtml, aboutShowRawHtmlToc, ...optional } = aboutContentSchema.parse(payload);
  return {
    aboutTitle: aboutTitle ?? null,
    aboutContent: sanitizePageBody({ title: aboutTitle, content: aboutContent, allowRawHtml: aboutAllowRawHtml }) ?? "",
    aboutAllowRawHtml,
    aboutShowRawHtmlToc,
    ...optional,
  };
}

/** 發布前的完整驗證。 */
export function parsePublishableAbout(content: unknown): AboutDraft {
  const draft = parseAboutDraft(content);
  assertPreviewedBody((content as AboutDraft).aboutContent, draft.aboutContent);
  assertPortraitAlt(draft);
  return draft;
}

/** 公開的人物圖片必須有替代文字。 */
export function assertPortraitAlt({ aboutPortrait, aboutPortraitAlt }: Pick<AboutDraft, "aboutPortrait" | "aboutPortraitAlt">) {
  if (aboutPortrait && !aboutPortraitAlt) throw badRequest("人物圖片替代文字：請填寫替代文字");
}
