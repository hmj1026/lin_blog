import { escapeHtmlAttribute } from "@/lib/media/media-insert";
import type { NewsletterCredentialPurpose, TransactionalEmailMessage } from "./ports";

/** 建立只把 opaque token 放在 fragment 的 confirmation／management URL。 */
export function buildNewsletterActionUrl(input: {
  siteUrl: string;
  purpose: NewsletterCredentialPurpose;
  token: string;
}): string {
  const path = input.purpose === "confirmation" ? "/newsletter/confirm" : "/newsletter/manage";
  const url = new URL(path, new URL(input.siteUrl).origin);
  url.hash = input.token;
  return url.toString();
}

/** 名稱會進入信件主旨：控制字元與換行換成空白，不能多出信件標頭。 */
function normalizeSiteName(name: string) {
  return name.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ").trim();
}

/** 渲染 source-controlled `zh-TW` HTML + plain-text 交易信。 */
export function renderNewsletterTransactionalEmail(input: {
  purpose: NewsletterCredentialPurpose;
  to: string;
  actionUrl: string;
  privacyEmail: string;
  siteName: string;
}): TransactionalEmailMessage {
  const siteName = normalizeSiteName(input.siteName);
  const isConfirmation = input.purpose === "confirmation";
  const subject = `${isConfirmation ? "確認" : "管理"} ${siteName} Newsletter 訂閱`;
  const heading = isConfirmation ? "請確認你的 Newsletter 訂閱" : "管理你的 Newsletter 訂閱";
  const actionLabel = isConfirmation ? "前往確認頁" : "前往管理頁";
  const explanation = isConfirmation
    ? `確認後，你最多每週會收到一次 ${siteName} 新文章摘要。`
    : "請在管理頁明確確認後取消訂閱；單純開啟連結不會改變訂閱狀態。";
  const safeActionUrl = escapeHtmlAttribute(input.actionUrl);
  const safePrivacyEmail = escapeHtmlAttribute(input.privacyEmail);

  return Object.freeze({
    to: input.to,
    subject,
    html: `<!doctype html><html lang="zh-TW"><body><main><h1>${escapeHtmlAttribute(heading)}</h1><p>${escapeHtmlAttribute(explanation)}</p><p><a href="${safeActionUrl}">${actionLabel}</a></p><p>若你未提出此要求，可忽略本信。隱私問題請聯絡 ${safePrivacyEmail}。</p></main></body></html>`,
    text: `${heading}\n\n${explanation}\n\n${actionLabel}：${input.actionUrl}\n\n若你未提出此要求，可忽略本信。隱私問題請聯絡 ${input.privacyEmail}。`,
  });
}

/** 固定管理者測試模板，不含訂閱憑證或動態操作連結。 */
export function renderNewsletterTestEmail(to: string, siteName: string): TransactionalEmailMessage {
  const heading = `${normalizeSiteName(siteName)} Newsletter 寄信測試`;
  const explanation = "這封信只用於管理者驗證寄信設定，不會建立訂閱。請人工核對收件、垃圾郵件與 Reply-To；服務商接受不代表實際到信。";
  return { to, subject: heading, html: `<!doctype html><html lang="zh-TW"><body><main><h1>${escapeHtmlAttribute(heading)}</h1><p>${explanation}</p></main></body></html>`, text: `${heading}\n\n${explanation}` };
}
