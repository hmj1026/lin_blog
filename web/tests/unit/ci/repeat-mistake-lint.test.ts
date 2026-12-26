// @vitest-environment node
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint();

/** 以專案實際的 ESLint 設定檢查一段程式，只回傳 no-restricted-syntax 的訊息。 */
async function lint(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((item) => item.ruleId === "no-restricted-syntax").map((item) => item.message);
}

describe("重複錯誤的 lint 規則", () => {
  // 錯誤寫法皆取自修正前的程式碼；括號內為修正提交
  it.each([
    ["讀取失敗只回傳預設值（3125182）", "src/lib/x.ts", "export async function f(q: () => Promise<number>) { try { return await q(); } catch { return 0; } }", "logger.error"],
    ["匯入失敗一律回報格式錯誤（3125182）", "src/app/api/x/route.ts", "export async function POST(r: Request) { try { const b = await r.json(); return save(b); } catch { return jsonError(\"無效的 JSON\", 400); } }", "handleApiError"],
    ["忽略 Promise 失敗", "src/components/x.tsx", "void send().catch(() => {});", "logger.error"],
    ["把瀏覽器錯誤原文顯示給使用者（e322b5f）", "src/components/admin/x-client.tsx", "async function f() { try { await save(); } catch (error) { setMessage(error instanceof Error ? error.message : \"儲存失敗\"); } }", "requestErrorMessage"],
    ["把資料庫錯誤原文回給使用者", "src/modules/x/application/use-cases.ts", "async function f() { try { await save(); } catch (error) { results.errors.push(error instanceof Error ? error.message : \"unknown\"); } }", "ApiException"],
    ["自行拼接文章連結（0795991）", "src/components/x.tsx", "export const href = (slug: string) => `/blog/${slug}`;", "postPath"],
    ["自行拼接案例連結（0845d0d）", "src/components/x.tsx", "export const href = (slug: string) => `/cases/${slug}`;", "casePath"],
    ["自行拼接生活分類連結", "src/components/x.tsx", "export const href = (slug: string) => `/life/${slug}`;", "lifePath"],
    ["自行計算總頁數（93043a4）", "src/modules/x/application/use-cases.ts", "export const f = (total: number, pageSize: number) => Math.max(1, Math.ceil(total / pageSize));", "loadPage"],
    ["自行選擇消毒函式（3ca92af）", "src/modules/x/application/use-cases.ts", "import { sanitizePostHtml } from \"@/lib/utils/sanitize\";", "sanitizeContentByMode"],
    ["以執行環境的時區組日期（cf8b68f）", "src/lib/x.ts", "export const f = (date: Date) => `${date.getHours()}`;", "formatTaipeiDateTime"],
    ["以瀏覽器時區顯示時間", "src/components/x.tsx", "export const f = (at: string) => new Date(at).toLocaleString(\"zh-TW\");", "formatTaipeiDateTime"],
    ["以 UTC 日期當成發布日", "src/lib/frontend/x.ts", "export const f = (at: Date) => at.toISOString().slice(0, 10);", "formatTaipeiDate"],
    ["頁面繞過讀取入口（0643857）", "src/app/(admin)/admin/x/page.tsx", "import { postsUseCases } from \"@/modules/posts\";", "@/lib/server-queries"],
    ["匯入其他模組的內部檔案", "src/modules/x/infrastructure/prisma/x.ts", "import { lock } from \"@/modules/newsletter/infrastructure/prisma/delivery-locks\";", "index.ts"],
    ["API 自行組回應格式", "src/app/api/x/route.ts", "export const GET = () => Response.json({ success: true, count: 1 });", "jsonOk"],
    ["API 路由直接攔截 Prisma 唯一鍵錯誤碼（7b19bed）", "src/app/api/categories/route.ts", "export const isDup = (e: { code?: string }) => e.code === \"P2002\";", "infrastructure/prisma/"],
    ["lib/server 直接攔截 Prisma 查無資料錯誤碼（7b19bed）", "src/lib/server/write-errors.ts", "export const isMissing = (e: { code?: string }) => e.code === \"P2025\";", "infrastructure/prisma/"],
    ["丟掉按鈕操作的 Promise", "src/components/admin/x-client.tsx", "export const X = () => <Button onClick={() => void save()} />;", "onClick={() => save()}"],
    ["按鈕在 hydration 前可點擊（a30e372）", "src/components/x.tsx", "export const X = () => <button type=\"button\" onClick={toggle}>選單</button>;", "PlainButton"],
    ["後台自行寫表格（1186b7d）", "src/components/admin/x-client.tsx", "export const X = () => <table className=\"min-w-full\" />;", "AdminTable"],
    ["快取頁攔截讀取錯誤（55ea93a）", "src/app/(frontend)/blog/[slug]/page.tsx", "async function f() { try { return await load(); } catch (error) { logger.error(\"x\"); return null; } }", "ADR-0008"],
    ["共用導覽攔截讀取錯誤（55ea93a）", "src/components/layouts/classic/navbar.tsx", "async function f() { try { return await load(); } catch (error) { logger.error(\"x\"); return null; } }", "ADR-0008"],
    ["分開量測元素（6d0055c）", "tests/e2e/x.spec.ts", "const box = await nav.boundingBox();", "readBoxes"],
    ["hydration 前移動焦點（d65e960、8ca4e73）", "tests/e2e/x.spec.ts", "await trigger.focus();", "focusWhenHydrated"],
    ["hydration 前按鍵", "tests/e2e/x.spec.ts", "await page.getByRole(\"button\").press(\"Enter\");", "pressWhenHydrated"],
    ["固定等待（6876f54）", "tests/e2e/x.spec.ts", "await page.waitForTimeout(500);", "expect.poll"],
    ["以網路閒置判斷可互動（3187a51）", "tests/e2e/x.spec.ts", "await page.waitForLoadState(\"networkidle\");", "waitForNoPendingRequests"],
  ])("擋下：%s，並指名該用的做法", async (_name, file, code, instead) => {
    const messages = await lint(file, code);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(instead);
  });

  it.each([
    ["記錄後回傳預設值", "src/lib/x.ts", "export async function f(q: () => Promise<number>) { try { return await q(); } catch { logger.error(\"x.load_failed\"); return 0; } }"],
    ["請求內容不是 JSON", "src/app/api/x/route.ts", "export async function POST(r: Request) { let b; try { b = await r.json(); } catch { return jsonError(\"無效的 JSON\", 400); } return save(b); }"],
    ["錯誤原文只寫進日誌", "src/lib/x.ts", "export const f = (error: unknown) => logger.error(\"x.failed\", { message: error instanceof Error ? error.message : String(error) });"],
    ["在畫面上顯示錯誤", "src/components/x.tsx", "async function f() { try { await send(); } catch { setState(\"failed\"); } }"],
    ["API route 呼叫 use case 寫入", "src/app/api/x/route.ts", "import { postsUseCases } from \"@/modules/posts\";"],
    ["排程 API 的固定格式", "src/app/api/cron/publish-scheduled/route.ts", "export const GET = () => Response.json({ success: true });"],
    ["自行判斷 hydration 的按鈕", "src/components/x.tsx", "export const X = () => <button disabled={!ready} onClick={toggle} />;"],
    ["由伺服器處理的表單送出", "src/components/x.tsx", "export const X = () => <button type=\"submit\">搜尋</button>;"],
    ["只給螢幕閱讀器的表格", "src/components/admin/x-chart.tsx", "export const X = () => <table className=\"sr-only\" />;"],
    ["內容管線使用消毒函式", "src/lib/content-pipeline/index.ts", "import { sanitizePostHtml } from \"@/lib/utils/sanitize\";"],
    ["數字的千分位", "src/components/x.tsx", "export const f = (count: number) => count.toLocaleString();"],
    ["日期格式的唯一出處", "src/lib/format.ts", "export const f = (date: Date) => date.toISOString().slice(0, 10);"],
    ["焦點就位後的鍵盤操作", "tests/e2e/x.spec.ts", "await page.keyboard.press(\"Tab\");"],
    ["其他路徑的字串", "src/components/x.tsx", "export const href = (id: string) => `/admin/posts/${id}`;"],
    ["後台案例管理路徑", "src/components/admin/x.tsx", "export const href = (id: string) => `/admin/cases/${id}`;"],
    ["模組 Prisma 層轉換錯誤碼", "src/modules/posts/infrastructure/prisma/x.ts", "export const isDup = (e: { code?: string }) => e.code === \"P2002\";"],
  ])("不誤報：%s", async (_name, file, code) => {
    expect(await lint(file, code)).toEqual([]);
  });
});
