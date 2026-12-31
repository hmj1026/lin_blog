import { test, expect, type APIRequestContext } from "@playwright/test";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { loginAsAdmin, login, SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { capturedNewsletterToken } from "./helpers/newsletter-mail";
import { DEFERRED_NOTICE_VERSION } from "../../src/modules/newsletter/domain/request-policy";
import { gotoSettled } from "./helpers/streaming";

/**
 * E2E：後台訂閱關係名單（唯讀）RBAC 與功能
 *
 * 對應 openspec/changes/add-reader-discovery-and-subscriptions 任務 9.6。
 *
 * 涵蓋：
 * - ADMIN：預設 confirmed、狀態 counts/filter、confirmed growth、搜尋/分頁 URL，且無 mutation/export。
 * - EDITOR：頁面重導向（`/admin/subscribers` → `/admin`），畫面不得閃現訂閱關係資料；
 *   直接 GET `/api/admin/subscribers` 回傳 403，body 不含姓名/Email/total。
 * - 匿名：頁面重導向至 `/login`；直接 GET API 回傳 401，body 不含姓名/Email/total。
 *
 * 資料種子策略：提出訂閱申請會經過 newsletter 專用限流（design.md D4，process-local，
 * 每來源 10 分鐘 5 次），與 `newsletter-subscribe.spec.ts` 共用同一個
 * sourceKey（本地測試請求無 `x-forwarded-for`，一律正規化為 `"unknown"`）。
 * 為了不消耗該限流額度、避免跨檔案互相干擾，這裡改以 Prisma 直連同一顆
 * dev DB（web/.env 指向的 `DATABASE_URL`）建立/清理 `NewsletterSubscription` 列，
 * 完全繞過公開訂閱 API，符合「唯讀後台名單」的測試意圖。
 */

async function findRoleId(request: APIRequestContext, roleKey: string): Promise<string> {
  const res = await request.get("/api/roles");
  expect(res.ok(), `讀取角色列表失敗：${res.status()}`).toBeTruthy();
  const json = await res.json();
  const role = (json.data.roles as Array<{ id: string; key: string }>).find((r) => r.key === roleKey);
  if (!role) throw new Error(`找不到角色 ${roleKey}`);
  return role.id;
}

test.describe.configure({ mode: "serial" });

test.describe("admin-subscribers", () => {
  const runId = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const searchableName = `E2E Subscription Findable ${runId}`;
  const searchableEmail = `e2e-subscription-findable-${runId}@example.com`;
  const otherBEmail = `e2e-subscription-other-b-${runId}@example.com`;
  const pendingEmail = `e2e-subscription-pending-${runId}@example.com`;
  const unsubscribedEmail = `e2e-subscription-unsubscribed-${runId}@example.com`;
  const seededEmails: string[] = [];
  let editorUserId = "";
  let editorEmail = "";
  const editorPassword = "e2e-editor-pw-123";

  const prisma = createPrismaClient(loadDatabaseUrl());

  test.beforeAll(async ({ browser }) => {
    // Pagination 在 totalPages <= 1 時會完全隱藏（web/src/components/pagination.tsx），
    // 因此不再依賴種滿 20+ 筆資料；下方分頁測試強制 URL 使用 `?pageSize=1`，
    // 無論種子資料筆數為何都能保證產生多頁。
    const now = new Date();
    const rows = [
      { name: searchableName, email: searchableEmail, status: "CONFIRMED" as const, confirmedAt: now },
      { name: `E2E Subscription Other A ${runId}`, email: `e2e-subscription-other-a-${runId}@example.com`, status: "CONFIRMED" as const, confirmedAt: now },
      { name: `E2E Subscription Other B ${runId}`, email: otherBEmail, status: "CONFIRMED" as const, confirmedAt: now },
      { name: null, email: pendingEmail, status: "PENDING" as const },
      { name: null, email: unsubscribedEmail, status: "UNSUBSCRIBED" as const, lastUnsubscribedAt: now },
    ];
    for (const row of rows) {
      await prisma.newsletterSubscription.create({ data: row });
      seededEmails.push(row.email);
    }

    const context = await browser.newContext();
    const page = await context.newPage();
    await loginAsAdmin(page);

    const editorRoleId = await findRoleId(page.request, "EDITOR");
    editorEmail = `e2e-subscribers-editor-${runId}@example.com`;
    const createRes = await page.request.post("/api/users", {
      headers: SAME_ORIGIN,
      data:{ email: editorEmail, password: editorPassword, name: "E2E Editor", roleId: editorRoleId },
    });
    expect(createRes.ok(), `建立 EDITOR 測試帳號失敗：${createRes.status()}`).toBeTruthy();
    const created = await createRes.json();
    editorUserId = created.data.id;

    await context.close();
  });

  test.afterAll(async ({ browser }) => {
    await prisma.newsletterSubscription.deleteMany({ where: { email: { in: seededEmails } } });
    await prisma.$disconnect();

    if (editorUserId) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await loginAsAdmin(page);
      await page.request.delete(`/api/users/${editorUserId}`, { headers: SAME_ORIGIN });
      await context.close();
    }
  });

  test.describe("ADMIN", () => {
    // 這支 spec 屬於 chromium-authed project，page fixture 已帶共用 admin
    // storageState，不需要再各自呼叫 loginAsAdmin()。
    test("延後收集經管理者測試與批次補寄後，由讀者明確確認及取消", async ({ page }) => {
      const email = `e2e-batch-${runId}@example.test`;
      const original = await prisma.siteSetting.findUniqueOrThrow({ where: { key: "default" }, select: { showNewsletter: true, newsletterEmailEnabled: true } });
      let batchId: string | undefined;
      let previewId: string | undefined;
      let testId: string | undefined;
      const cron = () => page.request.post("/api/cron/publish-scheduled", { headers: { Authorization: "Bearer newsletter-e2e-controlled-cron-secret" } });
      try {
        await prisma.siteSetting.update({ where: { key: "default" }, data: { showNewsletter: true, newsletterEmailEnabled: false } });
        expect((await page.request.post("/api/newsletter/subscribe", { data: { email, captchaToken: "e2e-pass" } })).status()).toBe(202);
        expect(await prisma.newsletterSubscription.findUnique({ where: { email } })).toMatchObject({ status: "PENDING", requestSource: "DEFERRED", confirmationTokenHash: null });
        expect((await page.request.patch("/api/admin/subscribers/settings", { headers: { Origin: "http://localhost:3000" }, data: { newsletterEmailEnabled: true } })).ok()).toBeTruthy();
        await gotoSettled(page, "/admin/subscribers");
        const testPanel = page.getByRole("region", { name: "管理者寄信測試" });
        await testPanel.getByRole("button", { name: "提出管理者測試信" }).click();
        await page.getByRole("button", { name: "確認寄出" }).click();
        await expect(testPanel.getByRole("status")).toContainText("測試工作已建立");
        testId = (await (await page.request.get("/api/admin/subscribers/test")).json()).data.latestTest.id;
        expect((await cron()).ok()).toBeTruthy();
        const preview = page.getByRole("region", { name: "延後確認補寄預覽" });
        const previewResponse = page.waitForResponse(r => r.url().endsWith("/backfill/preview") && r.request().method() === "POST");
        await preview.getByRole("button", { name: "產生補寄預覽" }).click();
        previewId = (await (await previewResponse).json()).data.id;
        const batchResponse = page.waitForResponse(r => r.url().endsWith("/backfill/batches") && r.request().method() === "POST");
        await preview.getByRole("button", { name: "開始補寄" }).click();
        await page.getByRole("button", { name: "確認開始" }).click();
        batchId = (await (await batchResponse).json()).data.id;
        const batches = page.getByRole("region", { name: "補寄批次進度" });
        await expect(batches.getByRole("status")).toContainText("已建立批次");
        expect((await cron()).ok()).toBeTruthy();
        await batches.getByRole("button", { name: "重新整理批次進度" }).click();
        await expect(batches.getByText(/處理完成/)).toBeVisible();
        expect(await prisma.newsletterSubscription.findUnique({ where: { email } })).toMatchObject({ status: "PENDING" });
        await gotoSettled(page, `/newsletter/confirm#${capturedNewsletterToken(email, "confirm")}`);
        await page.getByRole("button", { name: "確認訂閱" }).click();
        await expect(page.getByRole("main").getByRole("status")).toContainText("訂閱已確認");
        expect((await page.request.post("/api/newsletter/manage-request", { data: { email, captchaToken: "e2e-pass" } })).status()).toBe(202);
        expect((await cron()).ok()).toBeTruthy();
        await gotoSettled(page, `/newsletter/manage#${capturedNewsletterToken(email, "manage")}`);
        await page.getByRole("button", { name: "取消訂閱" }).click();
        await page.getByRole("button", { name: "確認取消訂閱" }).click();
        await expect(page.getByText(/已取消訂閱/)).toBeVisible();
        expect(await prisma.newsletterSubscription.findUnique({ where: { email } })).toMatchObject({ status: "UNSUBSCRIBED" });
      } finally {
        await prisma.newsletterSubscription.deleteMany({ where: { email } });
        if (batchId) await prisma.newsletterBackfillBatch.deleteMany({ where: { id: batchId } });
        if (previewId) await prisma.newsletterBackfillPreview.deleteMany({ where: { id: previewId } });
        if (testId) await prisma.newsletterDeliveryJob.deleteMany({ where: { id: testId } });
        await prisma.siteSetting.update({ where: { key: "default" }, data: original });
      }
    });

    test("延後確認預覽固定候選且不產生寄送工作", async ({ page }) => {
      const id = `e2e-preview-${runId}`;
      const now = new Date();
      await prisma.newsletterSubscription.create({ data: { id, email: `${id}@example.test`, status: "PENDING", requestedAt: now,
        requestId: `${id}-round`, requestSource: "DEFERRED", requestNoticeVersion: DEFERRED_NOTICE_VERSION,
        requestRetentionDays: 180, requestExpiresAt: new Date(now.getTime() + 180 * 86_400_000),
      } });
      let previewId: string | undefined;
      try {
        await gotoSettled(page, "/admin/subscribers");
        const panel = page.getByRole("region", { name: "延後確認補寄預覽" });
        const response = page.waitForResponse(r => r.url().endsWith("/api/admin/subscribers/backfill/preview") && r.request().method() === "POST");
        await panel.getByRole("button", { name: "產生補寄預覽" }).click();
        const result = await (await response).json();
        previewId = result.data.id;
        await expect(panel.getByText("合格申請")).toBeVisible();
        await expect(panel.getByText(/不保證完成日期/)).toBeVisible();
        expect(await prisma.newsletterBackfillPreviewMember.count({ where: { previewId, subscriptionId: id, requestId: `${id}-round` } })).toBe(1);
        expect(await prisma.newsletterDeliveryJob.count({ where: { subscriptionId: id } })).toBe(0);
        expect(await prisma.newsletterSubscription.findUnique({ where: { id } })).toMatchObject({ confirmationTokenHash: null, requestInitialDeliveryId: null });
      } finally {
        await prisma.newsletterSubscription.deleteMany({ where: { id } });
        if (previewId) await prisma.newsletterBackfillPreview.deleteMany({ where: { id: previewId } });
      }
    });

    test("結果不明工作須核對後結案，不宣稱送達", async ({ page }) => {
      const id = `e2e-review-${runId}`;
      await prisma.newsletterDeliveryJob.create({ data: { id, purpose: "test", idempotencyKey: `newsletter/${id}`, status: "UNKNOWN", uncertain: true, attempts: 1,
        requestedAt: new Date(Date.now() - 86_400_000), firstAttemptAt: new Date(Date.now() - 86_400_000), nextAttemptAt: null, errorCode: "RETRY_WINDOW_EXPIRED",
      } });
      try {
        await gotoSettled(page, "/admin/subscribers");
        const panel = page.getByRole("region", { name: "寄送重試與核對" });
        const item = panel.getByRole("listitem").filter({ hasText: id });
        await expect(item.getByRole("button", { name: "排程安全重試" })).toBeDisabled();
        await item.getByRole("button", { name: "核對後結案" }).click();
        const close = panel.getByRole("button", { name: "停止此工作重試" });
        await expect(close).toBeDisabled();
        await panel.getByRole("checkbox", { name: /我已核對服務商紀錄/ }).check();
        await close.click();
        await expect(panel.getByRole("status")).toContainText("不代表送達");
        await expect(item).toHaveCount(0);
        expect(await prisma.newsletterDeliveryJob.findUnique({ where: { id } })).toMatchObject({ status: "CANCELLED", acceptedAt: null });
      } finally { await prisma.newsletterDeliveryJob.deleteMany({ where: { id } }); }
    });

    test("固定管理者測試由背景工作接受，畫面不提前宣告收件", async ({ page }) => {
      const before = await page.request.get("/api/admin/subscribers/settings");
      const settings = (await before.json()).data;
      let jobId: string | undefined;
      try {
        expect((await page.request.patch("/api/admin/subscribers/settings", { headers: { Origin: "http://localhost:3000" }, data: { newsletterEmailEnabled: true } })).ok()).toBeTruthy();
        await gotoSettled(page, "/admin/subscribers");
        const panel = page.getByRole("region", { name: "管理者寄信測試" });
        await expect(panel.getByText(/設定齊備/)).toBeVisible();
        await panel.getByRole("button", { name: "提出管理者測試信" }).click();
        await page.getByRole("button", { name: "確認寄出" }).click();
        await expect(panel.getByRole("status")).toContainText("測試工作已建立");
        await expect(panel.getByText("最近測試：待寄送")).toBeVisible();
        const pending = (await (await page.request.get("/api/admin/subscribers/test")).json()).data;
        jobId = pending.latestTest.id;
        const cron = await page.request.get("/api/cron/publish-scheduled", { headers: { Authorization: "Bearer newsletter-e2e-controlled-cron-secret" } });
        expect(cron.ok()).toBeTruthy();
        await panel.getByRole("button", { name: "重新整理測試狀態" }).click();
        await expect(panel.getByText("最近測試：Provider 已接受")).toBeVisible();
        await expect(panel.getByText(/符合目前配置的 24 小時測試條件/)).toBeVisible();
        await expect(panel.getByText(/服務商接受不代表實際到信/)).toBeVisible();
      } finally {
        await page.request.patch("/api/admin/subscribers/settings", { headers: { Origin: "http://localhost:3000" }, data: { newsletterEmailEnabled: settings.newsletterEmailEnabled } });
        if (jobId) await prisma.newsletterDeliveryJob.deleteMany({ where: { id: jobId } });
      }
    });

    test("預設只顯示 confirmed，並呈現三狀態 counts、confirmed growth 與安全欄位", async ({ page }) => {
      await gotoSettled(page, "/admin/subscribers");
      await expect(page.getByRole("heading", { name: "訂閱生命週期" })).toBeVisible();
      await expect(page.getByText(searchableEmail)).toBeVisible({ timeout: 15000 });
      await expect(page.getByText(searchableName)).toBeVisible();
      await expect(page.getByText(pendingEmail)).toHaveCount(0);
      await expect(page.getByRole("link", { name: /待確認 \d+ 位/ })).toBeVisible();
      await expect(page.getByRole("link", { name: /已確認 \d+ 位/ })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("link", { name: /已取消 \d+ 位/ })).toBeVisible();
      await expect(page.getByText(/近 7 天確認 \d+ 位/)).toBeVisible();
      await expect(page.getByText(/近 30 天確認 \d+ 位/)).toBeVisible();
      await expect(page.getByRole("columnheader", { name: "生命週期時間" })).toBeVisible();
      await expect(page.getByRole("columnheader", { name: "同意版本" })).toBeVisible();

      // 只提供匯出與逐筆永久刪除；不得出現改狀態、批次刪除或群發入口（依可存取名稱檢查）。
      const main = page.getByRole("main");
      await expect(main.getByRole("button", { name: "匯出 CSV" })).toBeVisible();
      await expect(main.getByRole("button", { name: `永久刪除 ${searchableEmail}` })).toBeVisible();
      for (const name of [/人工確認/, /復訂/, /取消訂閱/, /批次刪除/, /delete/i, /群發/, /寄信/, /broadcast/i]) {
        await expect(main.getByRole("button", { name })).toHaveCount(0);
        await expect(main.getByRole("link", { name })).toHaveCount(0);
      }
    });

    test("狀態篩選寫入 URL，且訂閱申請不計入訂閱者成長", async ({ page }) => {
      await gotoSettled(page, "/admin/subscribers");
      await page.getByRole("link", { name: /待確認 \d+ 位/ }).click();

      await expect(page).toHaveURL(/status=PENDING/);
      await expect(page.getByText(pendingEmail)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(searchableEmail)).toHaveCount(0);
      await expect(page.getByText(/近 7 天確認 \d+ 位/)).toBeVisible();
    });

    test("依姓名/Email 搜尋，結果保留查詢條件", async ({ page }) => {
      await gotoSettled(page, "/admin/subscribers");
      const searchInput = page.getByLabel("搜尋姓名或 Email");
      await searchInput.fill(searchableEmail);
      await page.getByRole("button", { name: "搜尋" }).click();

      await expect(page.getByText(searchableEmail)).toBeVisible({ timeout: 15000 });
      await expect(searchInput).toHaveValue(searchableEmail);
    });

    test("分頁控制項保留 URL 查詢（第一頁上一頁不可操作）", async ({ page }) => {
      await gotoSettled(page, "/admin/subscribers?pageSize=1");
      await expect(page.getByText(otherBEmail)).toBeVisible({ timeout: 15000 });
      await expect(page.getByText("上一頁", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "上一頁" })).toHaveCount(0);
    });
  });

  test.describe("EDITOR（缺少 subscribers:view 權限）", () => {
    // 這支 spec 屬於 chromium-authed project，需明確清空 project 帶入的
    // admin storageState，再各自用 EDITOR 帳號登入，避免沿用 admin 身分。
    test.use({ storageState: { cookies: [], origins: [] } });

    test("開啟後台訂閱關係頁面顯示 403 安全狀態，畫面不閃現訂閱關係資料", async ({ page }) => {
      await login(page, editorEmail, editorPassword);

      await gotoSettled(page, "/admin/subscribers");
      await expect(page).toHaveURL(/\/admin\/subscribers/);
      await expect(page.getByRole("heading", { name: "無法存取此頁面" })).toBeVisible();
      await expect(page.getByText(searchableEmail)).toHaveCount(0);
    });

    test("直接呼叫 GET /api/admin/subscribers 回傳 403，body 不含姓名/Email/total", async ({ page }) => {
      await login(page, editorEmail, editorPassword);

      const res = await page.request.get("/api/admin/subscribers");
      expect(res.status()).toBe(403);
      const text = await res.text();
      expect(text).not.toContain(searchableEmail);
      expect(text).not.toContain(searchableName);
      expect(text).not.toMatch(/"total"/);
    });

    test("可讀彙總分析但看不到訪客瀏覽明細與系統管理入口", async ({ page }) => {
      await login(page, editorEmail, editorPassword);
      await page.setViewportSize({ width: 1024, height: 900 });
      await gotoSettled(page, "/admin/analytics");

      await expect(page.getByRole("heading", { name: "流量分析", level: 1 })).toBeVisible();
      await expect(page.getByRole("link", { name: "訪客瀏覽明細" })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "站點設定" })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "使用者", exact: true })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "角色權限" })).toHaveCount(0);
      await expect(page.getByText("編輯", { exact: true })).toBeVisible();
    });
  });

  test.describe("匿名（未登入）", () => {
    // 這支 spec 屬於 chromium-authed project，需明確清空 project 帶入的
    // admin storageState，才能驗證真正未登入的匿名行為。
    test.use({ storageState: { cookies: [], origins: [] } });

    test("開啟後台訂閱關係頁面被導向登入頁", async ({ page }) => {
      await gotoSettled(page, "/admin/subscribers");
      await page.waitForURL(/\/login/, { timeout: 15000 });
      await expect(page.getByText(searchableEmail)).toHaveCount(0);
    });

    test("直接呼叫 GET /api/admin/subscribers 回傳 401，body 不含姓名/Email/total", async ({ page }) => {
      const res = await page.request.get("/api/admin/subscribers");
      expect(res.status()).toBe(401);
      const text = await res.text();
      expect(text).not.toContain(searchableEmail);
      expect(text).not.toContain(searchableName);
      expect(text).not.toMatch(/"total"/);
    });
  });
});
