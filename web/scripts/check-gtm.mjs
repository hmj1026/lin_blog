import { pathToFileURL } from "node:url";

/** 只檢查公開容器，不執行下載的程式碼。 */
export async function checkGtm(gtmId, gaId, request = fetch) {
  if (!/^GTM-[A-Z0-9]+$/.test(gtmId) || !/^G-[A-Z0-9]+$/.test(gaId)) return 2;
  try {
    const response = await request(`https://www.googletagmanager.com/gtm.js?id=${gtmId}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status !== 200) return 2;
    const source = await response.text();
    if (!/["']resource["']\s*:\s*\{/.test(source) || !/["']tags["']\s*:\s*\[/.test(source)) return 2;
    return new RegExp(`\\b${gaId}\\b`).test(source) ? 1 : 0;
  } catch {
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [gtmId = process.env.NEXT_PUBLIC_GTM_ID, gaId = process.env.NEXT_PUBLIC_GA_ID] = process.argv.slice(2);
  const code = await checkGtm(gtmId, gaId);
  const messages = [
    "GTM 公開容器未發現相同的 GA4 ID。",
    "瀏覽會重複計算，請在 GTM 移除該 GA4 設定。",
    "無法檢查，請確認 GTM 與 GA4 ID、網路連線及公開容器內容。",
  ];
  console.log(messages[code]);
  process.exitCode = code;
}
