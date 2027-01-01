import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { login, SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { focusWhenHydrated, pressWhenHydrated } from "./helpers/hydration";
import { readBoxes } from "./helpers/layout";
import { gotoSettled } from "./helpers/streaming";

const prisma = createPrismaClient(loadDatabaseUrl());
test.afterAll(() => prisma.$disconnect());

const menu = (page: Page) => page.getByRole("navigation", { name: "後台功能" });
const tabs = (page: Page, section: string) => page.getByRole("navigation", { name: section, exact: true });
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** 設定 ADMIN_SCREENSHOT_DIR 時另存畫面，供人工檢視。 */
async function capture(page: Page, name: string) {
  const directory = process.env.ADMIN_SCREENSHOT_DIR;
  if (directory) await page.screenshot({ path: path.join(directory, `${name}.png`), caret: "initial" });
}

/** 改版前就有的網址，以及現在所屬的選單與頁籤。 */
const ORIGINAL_URLS: Array<[url: string, section: string, tab?: string]> = [
  ["/admin", "儀表板", "總覽"],
  ["/admin/analytics", "儀表板", "流量分析"],
  ["/admin/audit", "儀表板", "活動紀錄"],
  ["/admin/posts", "內容管理", "文章"],
  ["/admin/posts/new", "內容管理", "文章"],
  ["/admin/cases", "內容管理", "實戰案例"],
  ["/admin/cases/new", "內容管理", "實戰案例"],
  ["/admin/cases/industries", "內容管理", "產業"],
  ["/admin/categories", "內容管理", "分類"],
  ["/admin/tags", "內容管理", "標籤"],
  ["/admin/import-export", "內容管理", "匯入匯出"],
  ["/admin/about", "內容管理", "固定頁面"],
  ["/admin/services", "內容管理", "固定頁面"],
  ["/admin/collaboration", "內容管理", "固定頁面"],
  ["/admin/media", "媒體庫"],
  ["/admin/appearance", "外觀與首頁"],
  ["/admin/tools", "行銷工具箱"],
  ["/admin/inquiries", "聯絡與名單", "合作聯絡"],
  ["/admin/inquiries/settings", "聯絡與名單", "合作聯絡"],
  ["/admin/inquiries/types", "聯絡與名單", "合作聯絡"],
  ["/admin/subscribers", "聯絡與名單", "電子報"],
  ["/admin/settings", "站點設定", "品牌與 SEO"],
  ["/admin/users", "站點設定", "使用者"],
  ["/admin/roles", "站點設定", "角色權限"],
];

test("原有網址都能直接開啟，並標示所屬的選單與頁籤", async ({ page }) => {
  test.setTimeout(180_000);
  for (const [url, section, tab] of ORIGINAL_URLS) {
    await test.step(url, async () => {
      await gotoSettled(page, url);
      await expect(page).toHaveURL(new RegExp(`${url}$`));
      await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByRole("heading", { name: "無法存取此頁面" })).toHaveCount(0);
      // 連結指向目前網址時才是 page；其他頁籤或下層頁面只表示所屬項目
      const expectMarked = async (current: Locator, label: string) => {
        await expect(current).toContainText(label);
        await expect(current).toHaveAttribute("aria-current", (await current.getAttribute("href")) === url ? "page" : "true");
      };
      await expectMarked(menu(page).locator("[aria-current]"), section);
      if (tab) await expectMarked(tabs(page, section).locator("[aria-current]"), tab);
    });
  }
  // 已併入流量分析的舊網址
  await gotoSettled(page, "/admin/analytics/posts");
  await expect(page).toHaveURL(/\/admin\/analytics$/);
});

test("固定頁面可進入關於我、服務項目與合作邀約，隱私權說明只能檢視", async ({ page }) => {
  await gotoSettled(page, "/admin/posts");
  await tabs(page, "內容管理").getByRole("link", { name: "固定頁面" }).click();
  const items = page.getByRole("main").getByRole("listitem");
  await expect(items).toHaveCount(4);
  for (const name of ["關於我", "服務項目", "合作邀約"]) {
    await expect(items.filter({ hasText: name })).toContainText(/前台(已|未)啟用/);
  }
  const popup = page.waitForEvent("popup");
  await page.getByRole("main").getByRole("link", { name: "隱私權說明（開新分頁）" }).click();
  await expect((await popup).getByRole("heading", { level: 1, name: "隱私權說明" })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "合作邀約" }).click();
  await expect(page).toHaveURL(/\/admin\/collaboration$/);
});

test.describe("編輯角色", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("看不到也打不開站點設定", async ({ page, browser }) => {
    test.setTimeout(60_000);
    const email = `e2e-nav-editor-${Date.now()}@example.com`;
    const password = "e2e-editor-pw-123";
    const { id: roleId } = await prisma.role.findUniqueOrThrow({ where: { key: "EDITOR" }, select: { id: true } });
    const admin = await browser.newContext({ storageState: path.resolve(__dirname, ".auth/user.json") });
    const created = await admin.request.post("/api/users", {
      headers: SAME_ORIGIN, data: { email, password, name: "E2E 編輯", roleId },
    });
    expect(created.ok(), await created.text()).toBe(true);
    try {
      await login(page, email, password);
      await gotoSettled(page, "/admin");
      await expect(menu(page).getByRole("link", { name: "內容管理" })).toBeVisible();
      await expect(menu(page).getByRole("link", { name: "站點設定" })).toHaveCount(0);
      for (const url of ["/admin/settings", "/admin/users", "/admin/roles"]) {
        await gotoSettled(page, url);
        await expect(page.getByRole("heading", { name: "無法存取此頁面" }), url).toBeVisible();
      }
      expect((await page.request.put("/api/site-settings", { headers: SAME_ORIGIN, data: { siteName: "不應寫入" } })).status()).toBe(403);
    } finally {
      await admin.request.delete(`/api/users/${(await created.json()).data.id}`, { headers: SAME_ORIGIN });
      await admin.close();
    }
  });
});

test("各種寬度的選單與頁籤不重疊、整頁不能水平捲動，目前頁籤在可視範圍內", async ({ page }) => {
  test.setTimeout(120_000);
  const fullyInside = async (inner: Locator, outer: Locator) => {
    const boxes = await readBoxes({ inner, outer });
    expect(boxes.inner.x).toBeGreaterThanOrEqual(boxes.outer.x - 1);
    expect(boxes.inner.x + boxes.inner.width).toBeLessThanOrEqual(boxes.outer.x + boxes.outer.width + 1);
  };
  for (const width of [375, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    for (const [url, section] of [["/admin/posts", "內容管理"], ["/admin/import-export", "內容管理"], ["/admin/audit", "儀表板"], ["/admin/roles", "站點設定"]]) {
      await test.step(`${width}px ${url}`, async () => {
        await gotoSettled(page, url);
        const nav = tabs(page, section);
        await fullyInside(nav.locator("[aria-current]"), nav);
        const { bar, heading } = await readBoxes({ bar: nav, heading: page.getByRole("main").getByRole("heading", { level: 1 }) });
        expect(heading.y).toBeGreaterThanOrEqual(bar.y + bar.height);
        if (width < 768) {
          const { trigger } = await readBoxes({ trigger: page.getByRole("button", { name: "開啟導覽選單" }) });
          expect(bar.y).toBeGreaterThanOrEqual(trigger.y + trigger.height);
        } else {
          const { rail } = await readBoxes({ rail: page.locator("aside.admin-rail") });
          expect(bar.x).toBeGreaterThanOrEqual(rail.x + rail.width);
        }
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        await capture(page, `${url.slice(1).replaceAll("/", "-")}-${width}`);
      });
    }
  }
});

test("375px 以鍵盤開啟抽屜選單、換頁並切換頁籤", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoSettled(page, "/admin");
  await pressWhenHydrated(page.getByRole("button", { name: "開啟導覽選單" }), "Enter");
  const drawer = page.getByRole("dialog", { name: "後台導覽選單" });
  await expect(drawer).toBeVisible();
  const labels = drawer.getByRole("navigation", { name: "後台功能" }).getByRole("listitem");
  await expect(labels).toHaveCount(7);
  for (const label of await labels.all()) {
    expect(await label.evaluate((el) => el.scrollWidth - el.clientWidth), "選單文字超出").toBeLessThanOrEqual(0);
  }
  await capture(page, "admin-drawer-375");
  await pressWhenHydrated(drawer.getByRole("link", { name: "內容管理" }), "Enter");
  await expect(page).toHaveURL(/\/admin\/posts$/);
  await expect(drawer).toBeHidden();

  const nav = tabs(page, "內容管理");
  await focusWhenHydrated(nav.getByRole("link", { name: "文章" }));
  const last = nav.getByRole("link", { name: "匯入匯出" });
  await expect(last).not.toBeInViewport();
  for (let i = 0; i < 6; i++) await page.keyboard.press("Tab");
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin\/import-export$/);
  await expect(last).toHaveAttribute("aria-current", "page");
  await expect(last).toBeInViewport({ ratio: 0.99 });
  await page.goBack();
  await expect(nav.getByRole("link", { name: "文章" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "文章" })).toBeInViewport({ ratio: 0.99 });
});

test("375px 捲動後選單按鈕隨頁面捲走，不蓋住編輯頁頂列；回到頂端可開啟，關閉後焦點回到按鈕", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoSettled(page, "/admin/posts/new");
  const trigger = page.getByRole("button", { name: "開啟導覽選單" });
  const bar = page.getByTestId("post-form-action-bar");
  await expect(trigger).toBeInViewport({ ratio: 1 });

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(bar).toBeInViewport({ ratio: 1 });
  await expect(trigger).not.toBeInViewport();

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(trigger).toBeInViewport({ ratio: 1 });
  await trigger.click();
  const drawer = page.getByRole("dialog", { name: "後台導覽選單" });
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(trigger).toBeInViewport({ ratio: 1 });
});

async function createUnread() {
  const { id: typeId } = await prisma.inquiryType.findFirstOrThrow({ where: { deletedAt: null }, select: { id: true } });
  const { id } = await prisma.contactInquiry.create({
    data: {
      submissionId: `e2e-nav-${Date.now()}`, typeId, typeName: "接案合作", name: "E2E 未讀", email: "nav@example.test", message: "內容",
      consentVersion: "e2e", expiresAt: new Date(Date.now() + 86_400_000),
    },
  });
  return id;
}

test("後台開著時有新聯絡，由選單進入清單後兩邊筆數一致，篩選輸入保留", async ({ page }) => {
  const ids = [await createUnread()];
  try {
    await gotoSettled(page, "/admin/media");
    const entry = menu(page).getByRole("link", { name: /^聯絡與名單/ });
    const before = Number((await entry.textContent())?.match(/\d+/)?.[0]);
    expect(before).toBeGreaterThan(0);
    ids.push(await createUnread());

    await pressWhenHydrated(entry, "Enter");
    await expect(page).toHaveURL(/\/admin\/inquiries$/);
    await expect(entry).toHaveAccessibleName(new RegExp(`^聯絡與名單\\s*${before + 1}\\s*筆未讀$`));

    // 篩選換頁時又有新聯絡：清單與選單同步，選好的條件與焦點不受影響
    ids.push(await createUnread());
    const status = page.getByLabel("狀態");
    await status.selectOption("UNREAD");
    await pressWhenHydrated(tabs(page, "合作聯絡").getByRole("link", { name: "收件" }), "Enter");
    await expect(entry).toHaveAccessibleName(new RegExp(`^聯絡與名單\\s*${before + 2}\\s*筆未讀$`));
    await expect(status).toHaveValue("UNREAD");
    await expect(tabs(page, "合作聯絡").getByRole("link", { name: "收件" })).toBeFocused();

    await page.getByRole("button", { name: "套用篩選" }).click();
    await expect(page.getByText(`符合條件：${before + 2} 筆`)).toBeVisible();
  } finally {
    await prisma.contactInquiry.deleteMany({ where: { id: { in: ids } } });
  }
});

test("選單的未讀筆數與合作聯絡清單相同，處理後跟著更新", async ({ page }) => {
  const id = await createUnread();
  try {
    await gotoSettled(page, "/admin/inquiries?status=UNREAD");
    const listed = Number((await page.getByText(/^符合條件：\d+ 筆$/).textContent())?.match(/\d+/)?.[0]);
    expect(listed).toBeGreaterThan(0);
    // sr-only 為絕對定位，瀏覽器算出的名稱會多出空格
    const entry = menu(page).getByRole("link", { name: /^聯絡與名單/ });
    await expect(entry).toHaveAccessibleName(new RegExp(`^聯絡與名單\\s*${listed}\\s*筆未讀$`));
    await capture(page, "admin-inquiries-unread-1280");

    await gotoSettled(page, `/admin/inquiries/${id}`);
    await pressWhenHydrated(page.getByRole("button", { name: "標記處理中" }), "Enter");
    await expect(page.getByText("已標記為處理中")).toBeVisible();
    await expect(entry).toHaveAccessibleName(listed > 1 ? new RegExp(`^聯絡與名單\\s*${listed - 1}\\s*筆未讀$`) : "聯絡與名單");
  } finally {
    await prisma.contactInquiry.delete({ where: { id } });
  }
});
