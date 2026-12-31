import { badRequest } from "@/lib/errors";
import { sanitizeContentByMode } from "./index";

const MAX_TITLE = 200;
const MAX_CONTENT = 1_000_000;
const MAX_SANITIZE_PASSES = 5;

type PageBody = { title?: string | null; content?: string | null; allowRawHtml: boolean };

/** 固定頁面草稿的內文：檢查長度，並依內容模式消毒，預覽不可執行草稿帶入的指令碼。 */
export function sanitizePageBody({ title, content, allowRawHtml }: PageBody): string | null {
  if ((title?.length ?? 0) > MAX_TITLE) throw badRequest(`標題最多 ${MAX_TITLE} 個字`);
  if ((content?.length ?? 0) > MAX_CONTENT) throw badRequest("內容過長");
  return content == null ? null : sanitizeUntilStable(content, allowRawHtml);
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
export function assertPreviewedBody(previewed: string | null, sanitized: string | null): void {
  if (previewed !== sanitized) {
    throw badRequest("草稿內容在目前的清理規則下會改變，請修改任一內容讓草稿重新儲存並預覽後再發布");
  }
}
