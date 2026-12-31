import { expect, test } from "@playwright/test";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { AUTH_FILE } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { pressWhenHydrated } from "./helpers/hydration";
import { gotoSettled } from "./helpers/streaming";

const SLUG = "e2e-view-records";
const USER_AGENT = "E2E-Agent Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const prisma = createPrismaClient(loadDatabaseUrl());
let postId: string;

async function removeFixtures() {
  await prisma.postViewEvent.deleteMany({ where: { post: { slug: SLUG } } });
  await prisma.post.deleteMany({ where: { slug: SLUG } });
}

test.use({ storageState: AUTH_FILE, viewport: { width: 375, height: 812 } });

test.beforeAll(async () => {
  await removeFixtures();
  ({ id: postId } = await prisma.post.create({ data: { slug: SLUG, title: "瀏覽明細測試", excerpt: "", content: "<p>內文</p>", status: "DRAFT" } }));
  const event = { postId, slug: SLUG, ip: "203.0.113.7", userAgent: USER_AGENT, deviceType: "MOBILE" as const };
  await prisma.postViewEvent.createMany({
    data: [
      { ...event, source: "facebook", fingerprint: "a" },
      { ...event, source: "facebook", fingerprint: "b", deviceType: "DESKTOP" },
      { ...event, source: null, fingerprint: "c" },
    ],
  });
});

test.afterAll(async () => {
  await removeFixtures();
  await prisma.$disconnect();
});

test("375px 下可用鍵盤由摘要篩選、逐項取消並展開技術資訊", async ({ page }) => {
  await gotoSettled(page, `/admin/analytics/posts/${postId}?days=7`);
  const records = page.getByRole("region", { name: "訪客瀏覽明細資料表" });
  const rows = records.locator("tbody > tr");
  await expect(rows).toHaveCount(3);

  await test.step("點選來源後，摘要與逐筆資料只剩該來源", async () => {
    await pressWhenHydrated(page.getByRole("link", { name: /^未記錄來源/ }), "Enter");
    await expect(page).toHaveURL(/source=unrecorded/);
    await expect(rows).toHaveCount(1);
    await expect(page.getByRole("link", { name: /^Facebook/ })).toHaveCount(0);
  });

  // sr-only 為絕對定位，瀏覽器算出的名稱在「取消篩選：」後有一個空格
  await test.step("取消條件後恢復", async () => {
    await pressWhenHydrated(page.getByRole("link", { name: "取消篩選： 來源 未記錄來源" }), "Enter");
    await expect(rows).toHaveCount(3);
    await expect(page.getByRole("group", { name: "已套用的條件" })).toBeFocused();
  });

  await test.step("以台北時間指定起始時間", async () => {
    await page.getByText("更多篩選條件").click();
    await page.getByLabel("起始時間（台北時間）").fill("2026-07-10T09:00");
    await page.getByRole("button", { name: "套用篩選" }).click();
    await expect(page.getByRole("link", { name: "取消篩選： 起始時間 2026-07-10 09:00:00" })).toBeVisible();
    await expect(page.getByLabel("起始時間（台北時間）")).toHaveValue("2026-07-10T09:00");
    await expect(rows).toHaveCount(3);
  });

  await test.step("以表格選擇日期", async () => {
    await page.getByText("用表格看每段數字").click();
    await page.getByRole("region", { name: "每日趨勢資料表" }).getByRole("link").last().click();
    await expect(page).toHaveURL(/date=\d{4}-\d{2}-\d{2}/);
    await expect(rows).toHaveCount(3);
  });

  await test.step("技術資訊展開後才看得到，IP 已遮蔽", async () => {
    await expect(records.getByText("E2E-Agent").first()).toBeHidden();
    await pressWhenHydrated(records.locator("summary").first(), "Enter");
    await expect(records.getByText("E2E-Agent").first()).toBeVisible();
    await expect(records.getByText("203.0.113.xxx").first()).toBeVisible();
    // 不必在表格內橫向捲動就能讀完
    expect(await records.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    const userAgent = records.getByText(USER_AGENT).first();
    await userAgent.scrollIntoViewIfNeeded();
    await expect(userAgent).toBeInViewport({ ratio: 0.99 });
    if (process.env.ADMIN_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.ADMIN_SCREENSHOT_DIR}/view-records-375.png` });
  });

  const layout = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  expect(layout.document).toBeLessThanOrEqual(layout.viewport);
});
