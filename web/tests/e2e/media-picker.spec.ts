import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { pressWhenHydrated } from "./helpers/hydration";
import { readBoxes } from "./helpers/layout";
import { gotoSettled } from "./helpers/streaming";

/** 媒體庫填寫替代文字 → 各欄位用選擇器重複選用。 */

// page.request 不會自動帶 Origin，寫入端點要求同源
const ORIGIN = "http://localhost:3000";

const TEST_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

async function uploadImage(page: Page, name: string) {
  const response = await page.request.post("/api/uploads", {
    headers: { origin: ORIGIN }, multipart: { file: { name, mimeType: "image/png", buffer: TEST_PNG } },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()).data as { id: string; src: string };
}

async function setAltInLibrary(page: Page, name: string, alt: string) {
  await gotoSettled(page, `/admin/media?q=${encodeURIComponent(name)}`);
  await page.getByRole("button", { name: "查看詳情" }).click();
  const details = page.getByRole("region", { name: `${name} 詳情` });
  await details.getByLabel("替代文字").fill(alt);
  await details.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("status").filter({ hasText: "已儲存" })).toBeVisible();
}

async function fillNewPost(page: Page, slug: string) {
  await gotoSettled(page, "/admin/posts/new");
  await page.locator("#post-title").fill(`選圖 ${slug}`);
  await page.locator("#post-slug").fill(slug);
  await page.locator("#post-excerpt").fill("選圖 e2e 摘要");
  await expect(page.locator(".tiptap.ProseMirror")).toBeVisible();
  await page.locator(".tiptap.ProseMirror").fill("內文");
}

/** 開啟封面的選擇器並以檔名搜尋。 */
async function openCoverPicker(page: Page, name: string) {
  await page.getByRole("button", { name: "從媒體庫選擇封面" }).click();
  const dialog = page.getByRole("dialog", { name: "選擇封面" });
  await dialog.getByRole("searchbox", { name: "搜尋圖片" }).fill(name);
  await pressWhenHydrated(dialog.getByRole("searchbox", { name: "搜尋圖片" }), "Enter");
  return dialog;
}

test("選用既有圖片帶入替代文字並可改寫，之後修改媒體庫不影響已發布的頁面", async ({ page }) => {
  const stamp = Date.now();
  const name = `picker-${stamp}.png`;
  const { src } = await uploadImage(page, name);
  await setAltInLibrary(page, name, `媒體庫文字 ${stamp}`);
  await fillNewPost(page, `picker-${stamp}`);

  // Esc 取消：欄位維持原值，焦點回到開啟按鈕
  let dialog = await openCoverPicker(page, name);
  await expect(dialog.getByRole("button", { name })).toBeVisible();
  await expect(dialog.getByRole("button", { name })).toHaveAccessibleDescription(/目前尺寸 1×1.*建議尺寸 1080×1080/);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "從媒體庫選擇封面" })).toBeFocused();
  await expect(page.getByLabel("封面替代文字")).toHaveValue("");

  dialog = await openCoverPicker(page, name);
  await dialog.getByRole("button", { name }).click();
  await expect(page.getByLabel("封面替代文字")).toHaveValue(`媒體庫文字 ${stamp}`);
  await page.getByLabel("封面替代文字").fill(`本文專用 ${stamp}`);
  await page.getByText("已發佈", { exact: true }).click();
  await page.getByRole("button", { name: "儲存", exact: true }).click();
  await page.waitForURL(/\/admin\/posts(\?.*)?$/);

  await setAltInLibrary(page, name, `改過的文字 ${stamp}`);
  await gotoSettled(page, `/blog/picker-${stamp}`);
  const cover = page.getByRole("img", { name: `本文專用 ${stamp}` });
  await expect(cover).toHaveAttribute("src", src);
});

test("選用後圖片被刪除時拒絕儲存、保留輸入並提示重新選圖", async ({ page }) => {
  const stamp = Date.now();
  const name = `deleted-${stamp}.png`;
  const { id } = await uploadImage(page, name);
  await fillNewPost(page, `deleted-${stamp}`);
  const dialog = await openCoverPicker(page, name);
  await dialog.getByRole("button", { name }).click();
  await expect(dialog).toBeHidden();

  expect((await page.request.delete(`/api/uploads/${id}`, { headers: { origin: ORIGIN } })).ok()).toBe(true);
  await page.getByRole("button", { name: "儲存", exact: true }).click();

  await expect(page.getByText("請重新選圖")).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/posts\/new$/);
  await expect(page.locator("#post-title")).toHaveValue(`選圖 deleted-${stamp}`);
  await expect(page.getByText("偵測到版本衝突")).toHaveCount(0);

  // 移除失效的圖片後可直接儲存
  await page.getByRole("button", { name: "移除封面" }).click();
  await page.getByRole("button", { name: "儲存", exact: true }).click();
  await page.waitForURL(/\/admin\/posts(\?.*)?$/);
});

test("鍵盤上傳新圖片並套用裁切後，焦點回到開啟按鈕", async ({ page }) => {
  const buffer = await sharp({ create: { width: 1200, height: 1200, channels: 3, background: "blue" } }).png().toBuffer();
  await gotoSettled(page, "/admin/posts/new");
  const trigger = page.getByRole("button", { name: "從媒體庫選擇封面" });
  let uploadedId: string | undefined;

  try {
    await pressWhenHydrated(trigger, "Enter");
    const picker = page.getByRole("dialog", { name: "選擇封面" });
    await picker.getByLabel("上傳新圖片").setInputFiles({ name: `focus-${Date.now()}.png`, mimeType: "image/png", buffer });
    const uploaded = page.waitForResponse((response) => response.url().endsWith("/api/uploads") && response.request().method() === "POST");
    await pressWhenHydrated(page.getByRole("dialog", { name: "裁切圖片" }).getByRole("button", { name: "套用並上傳" }), "Enter");
    const response = await uploaded;
    expect(response.ok()).toBe(true);
    uploadedId = (await response.json() as { data: { id: string } }).data.id;

    await expect(picker).toBeHidden();
    await expect(page.getByAltText("封面預覽")).toBeVisible();
    await expect(trigger).toBeFocused();
  } finally {
    // 文章未儲存，上傳的圖片沒有引用，可直接刪除
    if (uploadedId) {
      expect((await page.request.delete(`/api/uploads/${uploadedId}`, { headers: { origin: ORIGIN } })).ok()).toBe(true);
    }
  }
});

test("手機版的選擇器不超出畫面，取消後回到原按鈕", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const name = `mobile-${Date.now()}.png`;
  await uploadImage(page, name);
  await gotoSettled(page, "/admin/posts/new");

  const dialog = await openCoverPicker(page, name);
  await expect(dialog.getByRole("button", { name })).toBeVisible();
  const { box, cancel } = await readBoxes({ box: dialog, cancel: dialog.getByRole("button", { name: "取消" }) });
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(cancel.height).toBeGreaterThanOrEqual(44);
  await dialog.getByRole("button", { name: "取消" }).click();

  await expect(page.getByRole("button", { name: "從媒體庫選擇封面" })).toBeFocused();
});
