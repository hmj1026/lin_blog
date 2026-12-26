import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { loadDatabaseUrl } from "./helpers/db";
import { loginAsAdmin } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

test.describe.configure({ mode: "serial" });

test.describe("Newsletter without email transport", () => {
  const prisma = createPrismaClient(loadDatabaseUrl());
  const email = `no-email-${randomUUID()}@example.test`;
  let original: { showNewsletter: boolean; newsletterEmailEnabled: boolean; newsletterRetentionDays: number };

  test.beforeAll(async () => {
    original = await prisma.siteSetting.findUniqueOrThrow({ where: { key: "default" }, select: { showNewsletter: true, newsletterEmailEnabled: true, newsletterRetentionDays: true } });
    await prisma.siteSetting.update({ where: { key: "default" }, data: { showNewsletter: true, newsletterEmailEnabled: false, newsletterRetentionDays: 180 } });
  });
  test.afterAll(async () => {
    await prisma.newsletterSubscription.deleteMany({ where: { email } });
    if (original) await prisma.siteSetting.update({ where: { key: "default" }, data: original });
    await prisma.$disconnect();
  });

  test("reader can submit an Email and read privacy guidance without a transport mailbox", async ({ page }) => {
    await gotoSettled(page, "/");
    const form = page.getByRole("region", { name: "Newsletter 訂閱" });
    await expect(form).toContainText("180 天");
    await form.getByLabel("Email").fill(email);
    await form.getByTestId("recaptcha-stub-token-e2e-pass").click();
    await form.getByRole("button", { name: "訂閱電子報" }).click();
    await expect(form.getByRole("status")).toHaveText(/日後.*確認/);
    const saved = await prisma.newsletterSubscription.findUniqueOrThrow({ where: { email } });
    expect(saved).toMatchObject({ status: "PENDING", requestSource: "DEFERRED", requestRetentionDays: 180, confirmationTokenHash: null });
    await gotoSettled(page, "/privacy");
    await expect(page.getByRole("link", { name: "聯絡本站", exact: true })).toHaveAttribute("href", "/#footer-contact");
  });

  test("administrator can log in, see pending requests and toggle email without configured transport", async ({ page }) => {
    await loginAsAdmin(page);
    await gotoSettled(page, "/admin/subscribers?status=PENDING");
    await expect(page.getByText(email, { exact: true }).first()).toBeVisible();
    const panel = page.getByRole("region", { name: "訂閱服務設定" });
    await panel.getByRole("checkbox", { name: "允許寄送訂閱服務信件" }).check();
    await panel.getByRole("spinbutton", { name: "延後申請保存天數" }).fill("365");
    await panel.getByRole("button", { name: "儲存訂閱設定" }).click();
    await expect(panel.getByRole("status")).toHaveText("訂閱設定已儲存");
    await gotoSettled(page, "/");
    await expect(page.getByRole("region", { name: "Newsletter 訂閱" })).toContainText("365 天");
    await gotoSettled(page, "/privacy");
    await expect(page.locator("article")).toContainText("目前最多保存 365 天");
    expect((await prisma.newsletterSubscription.findUniqueOrThrow({ where: { email } })).requestRetentionDays).toBe(180);
    await gotoSettled(page, "/admin/posts");
    await expect(page.getByRole("heading", { name: /文章/ }).first()).toBeVisible();
  });

  test("new management-link requests remain unavailable while collecting", async ({ page }) => {
    await gotoSettled(page, "/newsletter/manage");
    await expect(page.getByRole("button", { name: "寄送管理連結" })).toBeDisabled();
    await expect(page.getByRole("link", { name: "聯絡本站", exact: true })).toHaveAttribute("href", "/#footer-contact");
  });
});
