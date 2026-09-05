import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { loginAsAdmin } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { gotoSettled } from "./helpers/streaming";

/** E2E：Email-only Double Opt-in、fragment POST、取消與重新申請生命週期。 */
test.describe.configure({ mode: "serial" });

/** Asserts no observed request URL contains a token while redacting failure output. */
function expectTokenAbsentFromRequests(requestedUrls: string[], token: string) {
  const redactedMatches = requestedUrls
    .filter((url) => url.includes(token))
    .map((url) => url.replaceAll(token, "<REDACTED>"));
  expect(redactedMatches).toEqual([]);
}

test.describe("newsletter consent lifecycle", () => {
  const runId = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const slug = `newsletter-lifecycle-host-${runId}`;
  const lifecycleEmail = `e2e-newsletter-lifecycle-${runId}@example.com`;
  const unavailableEmail = `e2e-newsletter-unavailable-${runId}@example.com`;
  const seededEmails = [lifecycleEmail, unavailableEmail];
  const prisma = new PrismaClient({ datasourceUrl: loadDatabaseUrl() });
  let originalShowNewsletter = false;
  let originalEmailEnabled = false;
  let hostPostId = "";

  test.beforeAll(async ({ browser }) => {
    const settings = await prisma.siteSetting.findUnique({ where: { key: "default" } });
    originalShowNewsletter = settings?.showNewsletter ?? false;
    originalEmailEnabled = settings?.newsletterEmailEnabled ?? false;
    await prisma.siteSetting.upsert({
      where: { key: "default" },
      create: { key: "default", showNewsletter: true, newsletterEmailEnabled: true },
      update: { showNewsletter: true, newsletterEmailEnabled: true },
    });

    const context = await browser.newContext();
    const page = await context.newPage();
    await loginAsAdmin(page);
    const response = await page.request.post("/api/posts", {
      data: {
        slug,
        title: "Newsletter Lifecycle E2E Host",
        excerpt: "Newsletter consent lifecycle 測試宿主文章",
        content: "<p>Newsletter consent lifecycle 測試。</p>",
        allowRawHtml: true,
        status: "PUBLISHED",
        categoryIds: [],
        tagIds: [],
      },
    });
    expect(response.ok(), `建立宿主文章失敗：${response.status()}`).toBeTruthy();
    hostPostId = (await response.json()).data.id;
    await gotoSettled(page, `/blog/${slug}`);
    await context.close();
  });

  test.afterAll(async () => {
    await prisma.subscriber.deleteMany({ where: { email: { in: seededEmails } } });
    if (hostPostId) {
      await prisma.postViewEvent.deleteMany({ where: { postId: hostPostId } });
      await prisma.post.deleteMany({ where: { id: hostPostId } });
    }
    await prisma.siteSetting.update({
      where: { key: "default" },
      data: { showNewsletter: originalShowNewsletter, newsletterEmailEnabled: originalEmailEnabled },
    });
    await prisma.$disconnect();
  });

  test.beforeEach(async ({ page }) => {
    await prisma.siteSetting.update({ where: { key: "default" }, data: { showNewsletter: true } });
    await gotoSettled(page, `/blog/${slug}`);
    await expect(page.getByTestId("recaptcha-stub")).toBeVisible();
    await expect(page.getByLabel("Email")).toBeEnabled();
  });

  test("Email-only validation moves focus and announces the recoverable error", async ({ page }) => {
    await expect(page.getByLabel("姓名")).toHaveCount(0);
    await page.getByLabel("Email").fill("not-an-email");
    await page.getByRole("button", { name: "訂閱電子報" }).click();

    await expect(page.getByText("Email 格式不正確")).toBeVisible();
    await expect(page.getByLabel("Email")).toBeFocused();
    await expect(page.getByRole("status")).toHaveAttribute("aria-live", "polite");
  });

  test("request → explicit confirmation → management request → explicit unsubscribe → re-request", async ({ page }) => {
    await page.getByLabel("Email").fill(lifecycleEmail);
    await page.getByTestId("recaptcha-stub-token-e2e-pass").click();
    await page.getByRole("button", { name: "訂閱電子報" }).click();
    await expect(page.getByRole("status")).toHaveText(/寄信服務可用時會安排確認連結/, {
      timeout: 15_000,
    });
    await expect
      .poll(async () => prisma.subscriber.findUnique({ where: { email: lifecycleEmail } }))
      .toMatchObject({ status: "PENDING", name: null });

    const subscriber = await prisma.subscriber.findUniqueOrThrow({ where: { email: lifecycleEmail } });
    const confirmationToken = `confirmation-${runId}`;
    const issuedAt = new Date();
    await prisma.subscriber.update({
      where: { id: subscriber.id },
      data: {
        confirmationTokenHash: createHash("sha256").update(confirmationToken).digest("hex"),
        confirmationNonce: `confirmation-nonce-${runId}`,
        confirmationIssuedAt: issuedAt,
        confirmationExpiresAt: new Date(issuedAt.getTime() + 60 * 60 * 1000),
        confirmationDeliveryRequestedAt: issuedAt,
      },
    });

    const requestedUrls: string[] = [];
    page.on("request", (request) => requestedUrls.push(request.url()));
    await gotoSettled(page, `/newsletter/confirm#${confirmationToken}`);
    await expect(page).toHaveURL(/\/newsletter\/confirm$/);
    expectTokenAbsentFromRequests(requestedUrls, confirmationToken);
    await page.getByLabel("姓名（選填）").fill("  E2E Reader  ");
    await page.getByRole("button", { name: "確認訂閱" }).click();
    await expect(page.getByRole("status")).toHaveText(/訂閱已確認/);
    await expect
      .poll(async () => prisma.subscriber.findUnique({ where: { email: lifecycleEmail } }))
      .toMatchObject({ status: "CONFIRMED", name: "E2E Reader" });

    await gotoSettled(page, "/newsletter/manage");
    await page.getByLabel("Email").fill(lifecycleEmail);
    await page.getByTestId("recaptcha-stub-token-e2e-pass").click();
    await page.getByRole("button", { name: "寄送管理連結" }).click();
    await expect(page.getByRole("status")).toHaveText(/查看信箱中的管理連結/);

    const managementToken = `management-${runId}`;
    const managementIssuedAt = new Date();
    await prisma.subscriber.update({
      where: { id: subscriber.id },
      data: {
        managementTokenHash: createHash("sha256").update(managementToken).digest("hex"),
        managementNonce: `management-nonce-${runId}`,
        managementIssuedAt,
        managementExpiresAt: new Date(managementIssuedAt.getTime() + 20 * 60 * 1000),
        managementDeliveryRequestedAt: managementIssuedAt,
      },
    });

    await gotoSettled(page, `/newsletter/manage#${managementToken}`);
    await expect(page).toHaveURL(/\/newsletter\/manage$/);
    expectTokenAbsentFromRequests(requestedUrls, managementToken);
    await page.getByRole("button", { name: "取消訂閱" }).click();
    await expect(page.getByText(/確認後將立即停止/)).toBeVisible();
    await page.getByRole("button", { name: "確認取消訂閱" }).click();
    await expect(page.getByText(/已取消訂閱/)).toBeVisible();
    await expect
      .poll(async () => prisma.subscriber.findUnique({ where: { email: lifecycleEmail } }))
      .toMatchObject({ status: "UNSUBSCRIBED", name: null });

    await gotoSettled(page, `/blog/${slug}`);
    await page.getByLabel("Email").fill(lifecycleEmail);
    await page.getByTestId("recaptcha-stub-token-e2e-pass").click();
    await page.getByRole("button", { name: "訂閱電子報" }).click();
    await expect(page.getByRole("status")).toHaveText(/寄信服務可用時會安排確認連結/);
    await expect
      .poll(async () => prisma.subscriber.findUnique({ where: { email: lifecycleEmail } }))
      .toMatchObject({ status: "PENDING", name: null });
  });

  test("enabled placement renders a recoverable unavailable state for a 503 response", async ({ page }) => {
    await page.route("**/api/newsletter/subscribe", async (route) => {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ success: false, message: "generic" }),
      });
    });
    await page.getByLabel("Email").fill(unavailableEmail);
    await page.getByTestId("recaptcha-stub-token-e2e-pass").click();
    await page.getByRole("button", { name: "訂閱電子報" }).click();

    await expect(page.getByRole("status")).toHaveText(/目前無法使用/);
    await expect(page.getByLabel("Email")).toHaveValue(unavailableEmail);
  });

  test("global switch hides the complete article acquisition placement", async ({ page }) => {
    await prisma.siteSetting.update({ where: { key: "default" }, data: { showNewsletter: false } });
    await gotoSettled(page, `/blog/${slug}`);

    await expect(page.getByRole("heading", { name: "訂閱電子報" })).toHaveCount(0);
    await expect(page.getByTestId("recaptcha-stub")).toHaveCount(0);
  });
});
