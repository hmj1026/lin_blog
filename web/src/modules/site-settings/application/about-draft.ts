import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { badRequest } from "@/lib/errors";
import { aboutContentSchema } from "@/lib/validations/site-setting.schema";

const MAX_TITLE = 200;
const MAX_CONTENT = 1_000_000;
const MAX_SANITIZE_PASSES = 5;

export type AboutDraft = {
  aboutTitle: string | null;
  aboutContent: string;
  aboutAllowRawHtml: boolean;
  aboutShowRawHtmlToc: boolean;
  /** 以下欄位在較早儲存的草稿中不存在，發布時保留目前值。 */
  aboutSeoTitle?: string | null;
  aboutSeoDescription?: string | null;
  aboutHideTitle?: boolean;
};

/** 檢查結構與長度，並依內容模式消毒：預覽不可執行草稿帶入的指令碼。 */
export function parseAboutDraft(payload: unknown): AboutDraft {
  const { aboutTitle, aboutContent, aboutAllowRawHtml, aboutShowRawHtmlToc, ...optional } = aboutContentSchema.parse(payload);
  if ((aboutTitle?.length ?? 0) > MAX_TITLE) throw badRequest(`標題最多 ${MAX_TITLE} 個字`);
  if ((aboutContent?.length ?? 0) > MAX_CONTENT) throw badRequest("內容過長");
  return {
    aboutTitle: aboutTitle ?? null,
    aboutContent: sanitizeUntilStable(aboutContent ?? "", aboutAllowRawHtml),
    aboutAllowRawHtml,
    aboutShowRawHtmlToc,
    ...optional,
  };
}

/**
 * 少數畸形的巢狀標籤清理一次後仍會再改變，存下這種結果就永遠通不過發布時的一致性檢查。
 */
function sanitizeUntilStable(content: string, allowRawHtml: boolean): string {
  let current = sanitizeContentByMode(content, allowRawHtml);
  for (let attempt = 0; attempt < MAX_SANITIZE_PASSES; attempt++) {
    const next = sanitizeContentByMode(current, allowRawHtml);
    if (next === current) return current;
    current = next;
  }
  throw badRequest("內容的標籤結構無法整理，請修正巢狀錯誤的標籤後再儲存");
}

/** 發布的必須就是預覽過的內容：清理規則更新後，舊草稿再清理的結果可能不同。 */
export function parsePublishableAbout(content: unknown): AboutDraft {
  const draft = parseAboutDraft(content);
  if (draft.aboutContent !== (content as AboutDraft).aboutContent) {
    throw badRequest("草稿內容在目前的清理規則下會改變，請修改任一內容讓草稿重新儲存並預覽後再發布");
  }
  return draft;
}
