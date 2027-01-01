import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { DEV_SERVER } from "./helpers/tags";
import { loadDatabaseUrl } from "./helpers/db";
import { pressWhenHydrated } from "./helpers/hydration";
import { gotoSettled } from "./helpers/streaming";

/** E2E：電子報頁的文案、訂閱位置、匯出與永久刪除。 */
test.describe.configure({ mode: "serial" });

// 匯出與刪除使用第一案以 CAPTCHA 替身送出的申請，整組一起執行
test.describe("newsletter admin", { tag: DEV_SERVER }, () => {
  const prisma = createPrismaClient(loadDatabaseUrl());
  const email = `newsletter-admin-${randomUUID()}@example.test`;
  const title = `E2E 週報 ${randomUUID().slice(0, 8)}`;
  let original: {
    showNewsletter: boolean; newsletterEmailEnabled: boolean;
    newsletterTitle: string | null; newsletterDesc: string | null; newsletterConfirmHint: string | null;
  };

  test.beforeAll(async () => {
    original = await prisma.siteSetting.findUniqueOrThrow({ where: { key: "default" }, select: {
      showNewsletter: true, newsletterEmailEnabled: true, newsletterTitle: true, newsletterDesc: true, newsletterConfirmHint: true,
    } });
    await prisma.siteSetting.update({ where: { key: "default" }, data: {
      showNewsletter: true, newsletterEmailEnabled: false, newsletterTitle: null, newsletterDesc: null, newsletterConfirmHint: null,
    } });
  });

  test.afterAll(async () => {
    await prisma.newsletterSubscription.deleteMany({ where: { email } });
    if (original) await prisma.siteSetting.update({ where: { key: "default" }, data: original });
    await prisma.$disconnect();
  });

  test("電子報頁儲存的文案顯示在首頁，首頁申請記下訂閱位置", async ({ page }) => {
    await gotoSettled(page, "/admin/subscribers");
    await expect(page.getByRole("heading", { level: 1, name: "電子報" })).toBeVisible();
    const panel = page.getByRole("region", { name: "訂閱服務設定" });
    await panel.getByRole("textbox", { name: "訂閱區塊標題" }).fill(title);
    await panel.getByRole("textbox", { name: "訂閱區塊說明" }).fill("每週一篇實作筆記。");
    await panel.getByRole("button", { name: "儲存訂閱設定" }).click();
    await expect(panel.getByRole("status")).toHaveText("訂閱設定已儲存");

    await gotoSettled(page, "/");
    const form = page.getByRole("region", { name: "Newsletter 訂閱" });
    await expect(form.getByRole("heading", { name: title })).toBeVisible();
    await expect(form).toContainText("每週一篇實作筆記。");
    await expect(form).toContainText("最多每週一次");
    await form.getByLabel("Email").fill(email);
    await form.getByTestId("recaptcha-stub-token-e2e-pass").click();
    await form.getByRole("button", { name: "訂閱電子報" }).click();
    await expect(form.getByRole("status")).toContainText("申請已送出");
    expect((await prisma.newsletterSubscription.findUniqueOrThrow({ where: { email } })).subscribePlacement).toBe("HOME");

    await gotoSettled(page, `/admin/subscribers?status=PENDING&q=${encodeURIComponent(email)}`);
    const row = page.getByRole("row").filter({ hasText: email });
    await expect(row.getByRole("cell", { name: "首頁區塊" })).toBeVisible();
  });

  test("依目前條件匯出 CSV", async ({ page }) => {
    await gotoSettled(page, `/admin/subscribers?status=PENDING&q=${encodeURIComponent(email)}`);
    await page.getByRole("button", { name: "匯出 CSV" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("下載後無法收回");

    const download = page.waitForEvent("download");
    const exportRequest = page.waitForRequest((request) => request.url().includes("/api/admin/subscribers/export"));
    await dialog.getByRole("button", { name: "確認匯出" }).click();
    const file = await download;
    // 搜尋字串是 Email，不可出現在匯出網址
    expect((await exportRequest).url()).toBe("http://localhost:3000/api/admin/subscribers/export");
    expect((await exportRequest).method()).toBe("POST");

    expect(file.suggestedFilename()).toMatch(/^subscribers-\d{4}-\d{2}-\d{2}\.csv$/);
    const rows = (await readFile(await file.path(), "utf8")).trim().split("\r\n");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toContain(`"${email}","","待確認"`);
    expect(rows[1]).toContain('"首頁區塊"');
  });

  test("手機版以鍵盤取消與永久刪除", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoSettled(page, `/admin/subscribers?status=PENDING&q=${encodeURIComponent(email)}`);
    const open = page.getByRole("button", { name: `永久刪除 ${email}` });

    await pressWhenHydrated(open, "Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("無法還原");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();

    await page.keyboard.press("Enter");
    await dialog.getByRole("textbox").fill(email);
    await pressWhenHydrated(dialog.getByRole("textbox"), "Enter");

    await expect(page.getByText("已永久刪除訂閱者個資。")).toBeVisible();
    await expect(page.getByText("找不到符合的訂閱紀錄")).toBeVisible();
    expect(await prisma.newsletterSubscription.count({ where: { email } })).toBe(0);
  });
});
