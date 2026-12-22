import { readFileSync } from "node:fs";
import path from "node:path";

/** 只供受控 provider 保存本機 E2E 合成信件，位於已忽略的工作產物目錄。 */
export const NEWSLETTER_CAPTURE_PATH = path.resolve(__dirname, "../../../../.artifacts/newsletter-e2e-mail.jsonl");

/** 從實際交給受控 provider 的 HTML 取得片段憑證，不捏造 DB token。 */
export function capturedNewsletterToken(email: string, purpose: "confirm" | "manage"): string {
  const lines = readFileSync(NEWSLETTER_CAPTURE_PATH, "utf8").trim().split("\n");
  for (const line of lines.reverse()) {
    const message = JSON.parse(line) as { to: string[]; html: string };
    if (!message.to.includes(email)) continue;
    const token = message.html.match(new RegExp(`/newsletter/${purpose}#([A-Za-z0-9_-]+)`))?.[1];
    if (token) return token;
  }
  throw new Error("Controlled provider did not capture the expected service Email");
}
