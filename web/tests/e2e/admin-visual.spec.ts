import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { SAME_ORIGIN } from "./helpers/auth";
import { pressWhenHydrated, waitForHydrated } from "./helpers/hydration";
import { readBoxes } from "./helpers/layout";
import { gotoSettled } from "./helpers/streaming";

/** 後台所有頁面；新增頁面時一併加入，讓共用外觀與手機版檢查涵蓋它。 */
const ADMIN_PAGES = [
  "/admin",
  "/admin/posts",
  "/admin/posts/new",
  "/admin/cases",
  "/admin/cases/new",
  "/admin/cases/industries",
  "/admin/analytics",
  "/admin/import-export",
  "/admin/categories",
  "/admin/tags",
  "/admin/media",
  "/admin/pages",
  "/admin/about",
  "/admin/services",
  "/admin/collaboration",
  "/admin/inquiries",
  "/admin/inquiries/settings",
  "/admin/inquiries/types",
  "/admin/subscribers",
  "/admin/appearance",
  "/admin/settings",
  "/admin/users",
  "/admin/roles",
  "/admin/audit",
];
/** 小手機、一般手機、iPad 直向、iPad 橫向與桌機。 */
const WIDTHS = [360, 390, 768, 1024, 1280];

/** 設定 ADMIN_SCREENSHOT_DIR 時另存整頁截圖，供改版前後比對。 */
async function capture(page: Page, name: string) {
  const directory = process.env.ADMIN_SCREENSHOT_DIR;
  // caret: 不改寫輸入框樣式，避免截圖時觸發 hydration 警示
  if (directory) await page.screenshot({ path: path.join(directory, `${name}.png`), fullPage: true, caret: "initial" });
}

for (const path of ADMIN_PAGES) {
  test(`${path} 在手機、平板與桌機都不超出畫面`, async ({ page }) => {
    test.setTimeout(90_000);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await gotoSettled(page, path);
      await expect(page.getByRole("main")).toBeVisible();
      await expect(page.getByRole("main").getByText("載入中")).toHaveCount(0);
      await capture(page, `${path.slice(1).replaceAll("/", "-")}-${width}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect.soft(overflow, `${width}px 超出畫面`).toBeLessThanOrEqual(0);
    }
  });
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const [type, list] of [["ARTICLE", "posts"], ["CASE", "cases"]] as const) {
  test(`編輯既有${type === "CASE" ? "案例" : "文章"}時，各種寬度都不超出畫面`, async ({ page }) => {
    test.setTimeout(90_000);
    const slug = `editor-width-${type.toLowerCase()}-${Date.now()}`;
    const created = await page.request.post("/api/posts", {
      headers: SAME_ORIGIN,
      data: { type, slug, title: "編輯頁寬度檢查".repeat(4), excerpt: "摘要".repeat(30), content: "<p>內文</p>", status: "DRAFT", allowRawHtml: false },
    });
    expect(created.ok(), await created.text()).toBe(true);
    const { id } = (await created.json()).data;
    try {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await gotoSettled(page, `/admin/${list}/${id}`);
        await expect(page.locator(".tiptap.ProseMirror").first()).toBeVisible();
        await capture(page, `admin-${list}-edit-${width}`);
        expect.soft(await overflow(page), `${width}px 超出畫面`).toBeLessThanOrEqual(0);
      }
    } finally {
      await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
    }
  });
}

test("首頁在 iPad 橫向並排預覽，較窄時以按鈕切換", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1024, height: 768 });
  await gotoSettled(page, "/admin/appearance");
  const input = page.getByLabel("主視覺標題", { exact: true });
  const preview = page.getByRole("region", { name: "預覽", exact: true });
  const switcher = page.getByRole("group", { name: "編輯或預覽" });
  const edit = page.getByRole("button", { name: "編輯主視覺", exact: true });
  await waitForHydrated(edit);
  await edit.click();
  await expect(input).toBeEnabled();
  await expect(switcher).toBeHidden();
  const { left, right } = await readBoxes({ left: input, right: preview });
  expect(right.x).toBeGreaterThanOrEqual(left.x + left.width);
  // 與編輯區同一列，不排在整份表單下方
  expect(right.y).toBeLessThanOrEqual(left.y);

  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(preview).toBeHidden();
    await switcher.getByRole("button", { name: "預覽" }).click();
    await expect(preview).toBeInViewport();
    await expect(input).toBeHidden();
    expect(await overflow(page), `${width}px 超出畫面`).toBeLessThanOrEqual(0);
    await capture(page, `admin-appearance-preview-${width}`);
    await switcher.getByRole("button", { name: "編輯" }).click();
    await expect(input).toBeVisible();
  }
});

test("關於我在各種寬度按「預覽」開啟，可切換桌機與手機，畫面不超出", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoSettled(page, "/admin/about");
  const open = page.getByTestId("post-form-action-bar").getByRole("button", { name: "預覽" });
  await waitForHydrated(open);
  for (const width of [390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await open.click();
    const dialog = page.getByRole("dialog", { name: "預覽：關於我" });
    for (const [device, frameWidth] of [["手機", "390px"], ["桌機", "1280px"]] as const) {
      await dialog.getByRole("button", { name: device }).click();
      await expect(dialog.getByTitle("草稿預覽")).toHaveCSS("width", frameWidth);
    }
    // 1280px 的頁面縮小到對話框內，不需水平捲動
    const { frame, box } = await readBoxes({ frame: dialog.getByTitle("草稿預覽"), box: dialog });
    expect(frame.x + frame.width).toBeLessThanOrEqual(box.x + box.width);
    expect(await overflow(page), `${width}px 超出畫面`).toBeLessThanOrEqual(0);
    await capture(page, `admin-about-preview-${width}`);
    await dialog.getByRole("button", { name: "關閉" }).click();
    await expect(open).toBeFocused();
  }
});

test.describe("使用者偏好深色", () => {
  test.use({ colorScheme: "dark" });

  test("後台與對話框固定淺色，回到前台仍是深色", async ({ page }) => {
    await gotoSettled(page, "/admin/categories");
    await expect(page.locator("html")).toHaveClass(/dark/);
    const background = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await background("body")).toBe("rgb(242, 244, 241)");
    expect(await background(".admin-layout")).toBe("rgb(242, 244, 241)");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("light");

    await page.getByRole("button", { name: "刪除" }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await background("dialog")).toMatch(/^(rgb\(255, 255, 255\)|color\(srgb 1 1 1\))$/);
    await page.keyboard.press("Escape");

    await gotoSettled(page, "/");
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await background("body")).not.toBe("rgb(242, 244, 241)");
  });
});

test("手機上的按鈕至少 44px 高，文字至少 12px", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ADMIN_PAGES) {
    await gotoSettled(page, path);
    await expect(page.getByRole("main").getByText("載入中")).toHaveCount(0);
    const problems = await page.getByRole("main").evaluate((main) => {
      const visible = (el: Element) => {
        const box = el.getBoundingClientRect();
        return box.width > 1 && box.height > 1 && getComputedStyle(el).visibility !== "hidden";
      };
      const short = [...main.querySelectorAll(".ui-button")]
        .filter((el) => visible(el) && el.getBoundingClientRect().height < 43.5).map((el) => `按鈕過矮：${el.textContent}`);
      const small = [...main.querySelectorAll("*")]
        .filter((el) => visible(el) && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()) && parseFloat(getComputedStyle(el).fontSize) < 12)
        .map((el) => `文字過小：${el.textContent?.slice(0, 20)}`);
      return [...short, ...small];
    });
    expect.soft(problems, path).toEqual([]);
  }
});

test("未儲存的分類在離開前提醒，留下時保留輸入", async ({ page }) => {
  await gotoSettled(page, "/admin/categories");
  const name = page.getByLabel(/ 名稱$/).first();
  const original = await name.inputValue();
  await name.fill(`${original}暫改`);
  await page.getByRole("navigation", { name: "內容管理" }).getByRole("link", { name: "標籤" }).click();
  const dialog = page.getByRole("dialog", { name: "尚有未儲存變更" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(page.locator(`input[value="${original}暫改"]`)).toBeVisible();

  await page.getByRole("navigation", { name: "內容管理" }).getByRole("link", { name: "標籤" }).click();
  await dialog.getByRole("button", { name: "仍要離開" }).click();
  await expect(page).toHaveURL(/\/admin\/tags$/);
});

test("匯入匯出由頁籤、流量分析由文章頁進入", async ({ page }) => {
  await gotoSettled(page, "/admin/posts");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: /匯入|實戰案例/ })).toHaveCount(0);
  await page.getByRole("navigation", { name: "內容管理" }).getByRole("link", { name: "匯入匯出" }).click();
  await expect(page).toHaveURL(/\/admin\/import-export$/);
  await expect(page.getByRole("navigation", { name: "後台功能" }).getByRole("link", { name: "內容管理" })).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("navigation", { name: "內容管理" }).getByRole("link", { name: "匯入匯出" })).toHaveAttribute("aria-current", "page");
  await main.getByRole("link", { name: "返回文章" }).click();
  await main.getByRole("link", { name: "流量分析" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "流量分析" })).toBeVisible();
});

test("只開啟編輯頁而未修改時，離開不會詢問", async ({ page }) => {
  test.setTimeout(90_000);
  for (const path of ["/admin/about", "/admin/services", "/admin/collaboration", "/admin/appearance", "/admin/settings", "/admin/roles", "/admin/users", "/admin/subscribers"]) {
    await gotoSettled(page, path);
    await expect(page.getByRole("main").getByText("載入中")).toHaveCount(0);
    await page.getByRole("navigation", { name: "後台功能" }).getByRole("link", { name: "儀表板" }).click();
    await expect(page, path).toHaveURL(/\/admin$/);
  }
});

test("對話框可用 Esc 關閉並還原焦點", async ({ page }) => {
  await gotoSettled(page, "/admin/roles");
  const trigger = page.getByRole("button", { name: "刪除" }).first();
  await pressWhenHydrated(trigger, "Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(trigger).toBeFocused();
});
