import { test, expect, type Page } from "@playwright/test";
import { focusWhenHydrated, pressWhenHydrated } from "./helpers/hydration";
import { readBoxes } from "./helpers/layout";
import { gotoSettled } from "./helpers/streaming";

// 輔助函數：登入（沿用 tests/e2e/admin-posts.spec.ts 的慣例）
// radio input 為 sr-only（視覺上隱藏，由外層 <label> 承接點擊），直接點擊
// input 會被自身的 <label> 攔截指標事件；改為點擊可視的 <label> 文字。
async function selectMode(page: Page, label: "視覺編輯器" | "原始 HTML") {
  await page.getByRole("radiogroup", { name: "編輯模式" }).getByText(label, { exact: true }).click();
}

// 對應 openspec/changes/improve-post-authoring-and-raw-html-layout 任務 4.1/4.2、6.4、6.5：
// 這份 spec 在撰寫階段先不執行（write-only），將於 6.4/6.5 執行並修正整合問題。
test.describe("文章編輯器 authoring mode 選擇（鍵盤與無障礙）", () => {
  test("使用鍵盤在視覺編輯器／原始 HTML 之間切換模式", async ({ page }) => {
    await gotoSettled(page, "/admin/posts/new");
    const radiogroup = page.getByRole("radiogroup", { name: "編輯模式" });
    await expect(radiogroup).toBeVisible();

    const visualOption = page.getByRole("radio", { name: "視覺編輯器" });
    const rawOption = page.getByRole("radio", { name: "原始 HTML" });

    // 預設為視覺編輯器，且互斥
    await expect(visualOption).toBeChecked();
    await expect(rawOption).not.toBeChecked();

    // 每個選項的 hit target 至少 44px 高（4.1）。
    const { label } = await readBoxes({ label: visualOption.locator("xpath=ancestor::label[1]") });
    expect(label.height).toBeGreaterThanOrEqual(44);

    // 鍵盤 Tab 到選項，方向鍵在選項間移動並切換
    await focusWhenHydrated(visualOption);
    await expect(visualOption).toBeFocused();

    await page.keyboard.press("ArrowRight");
    await expect(rawOption).toBeFocused();
    await expect(rawOption).toBeChecked();
    await expect(visualOption).not.toBeChecked();

    // 切回視覺編輯器（原始 HTML 空內容 -> 視覺編輯器為非破壞性切換，不應跳出警告）
    await page.keyboard.press("ArrowLeft");
    await expect(visualOption).toBeFocused();
    await expect(visualOption).toBeChecked();
    await expect(page.getByTestId("mode-switch-warning")).toHaveCount(0);
  });

  test("原始 HTML 內容含區塊結構切回視覺編輯器時，鍵盤可完成警告的取消與確認", async ({
    page,
  }) => {
    await gotoSettled(page, "/admin/posts/new");
    const rawOption = page.getByRole("radio", { name: "原始 HTML" });
    await selectMode(page, "原始 HTML");

    const rawEditor = page.getByTestId("raw-html-editor");
    await expect(rawEditor).toBeVisible();
    await rawEditor.fill('<div style="color:red">保留樣式的內容</div>');

    const visualOption = page.getByRole("radio", { name: "視覺編輯器" });
    await selectMode(page, "視覺編輯器");

    // 出現不可逆切換警告，且尚未真正切換（模式與內容不變）
    const warning = page.getByTestId("mode-switch-warning");
    await expect(warning).toBeVisible();
    await expect(rawOption).toBeChecked();
    await expect(rawEditor).toHaveValue('<div style="color:red">保留樣式的內容</div>');

    // 鍵盤操作：Tab 到取消按鈕並用 Enter 觸發，警告應消失、模式維持原始 HTML
    const cancelButton = warning.getByRole("button", { name: "取消" });
    await focusWhenHydrated(cancelButton);
    await expect(cancelButton).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(warning).toHaveCount(0);
    await expect(rawOption).toBeChecked();
    await expect(rawEditor).toHaveValue('<div style="color:red">保留樣式的內容</div>');

    // 再次觸發警告，這次用鍵盤確認切換
    await selectMode(page, "視覺編輯器");
    await expect(warning).toBeVisible();
    const confirmButton = warning.getByRole("button", { name: "確認切換" });
    await focusWhenHydrated(confirmButton);
    await page.keyboard.press("Enter");

    await expect(warning).toHaveCount(0);
    await expect(visualOption).toBeChecked();
    await expect(page.locator(".tiptap.ProseMirror").first()).toBeVisible();
  });

  test("模式狀態透過可存取名稱／狀態被宣告（accessible name/state）", async ({ page }) => {
    await gotoSettled(page, "/admin/posts/new");
    const visualOption = page.getByRole("radio", { name: "視覺編輯器" });
    const rawOption = page.getByRole("radio", { name: "原始 HTML" });

    // native radio 的 checked 狀態直接透過可存取樹反映（無 aria-checked 屬性）
    await expect(visualOption).toBeChecked();

    await selectMode(page, "原始 HTML");
    await expect(rawOption).toBeChecked();
    await expect(visualOption).not.toBeChecked();

    // TipTap 內部的「視覺內容原始碼」與文章層級「原始 HTML」命名不衝突
    await selectMode(page, "視覺編輯器");
    const sourceViewButton = page.getByRole("button", { name: "視覺內容原始碼" });
    await expect(sourceViewButton).toBeVisible();
    await expect(page.getByRole("button", { name: "HTML", exact: true })).toHaveCount(0);
  });
});

test("貼上圖文後保留連結與對齊，並可拖曳調整圖片寬度", async ({ page }) => {
  await gotoSettled(page, "/admin/posts/new");
  const editor = page.locator(".tiptap.ProseMirror");
  await editor.click();
  await editor.evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData(
      "text/html",
      '<p>前言</p><p style="text-align: center"><a href="https://example.org/">參考資料</a></p>' +
        '<img src="/images/newsletter.svg" width="200" alt="回歸圖片">',
    );
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  const link = editor.getByRole("link", { name: "參考資料" });
  await expect(link).toHaveAttribute("href", "https://example.org/");
  await expect(editor.locator("p").filter({ has: page.getByRole("link", { name: "參考資料" }) })).toHaveCSS("text-align", "center");

  const image = editor.getByAltText("回歸圖片");
  await image.click();
  const width = await image.evaluate((element) => element.getBoundingClientRect().width);
  const handle = editor.locator('[style*="nwse-resize"]').last();
  await handle.hover();
  const { box } = await readBoxes({ box: handle });
  await page.mouse.down();
  await page.mouse.move(box.x - 40, box.y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => image.evaluate((element) => element.getBoundingClientRect().width))
    .toBeLessThan(width - 30);
});

test("原始 HTML 預覽保留樣式、移除腳本，關閉後保留輸入與焦點", async ({ page }) => {
  await gotoSettled(page, "/admin/posts/new");
  await selectMode(page, "原始 HTML");
  const editor = page.getByTestId("raw-html-editor");
  const html = '<style>.sample { color: #123456 }</style><a class="sample" href="https://example.org/">範例</a><script>window.previewProbe=true</script>';
  await editor.fill(html);
  const trigger = editor.locator("..").getByRole("button", { name: "預覽", exact: true });
  await pressWhenHydrated(trigger, "Enter");
  const dialog = page.getByRole("dialog", { name: "預覽（尚未儲存）" });
  const frame = dialog.frameLocator('iframe[title="post-content"]');
  await expect(frame.getByRole("link", { name: "範例" })).toHaveCSS("color", "rgb(18, 52, 86)");
  await expect(frame.locator("script").filter({ hasText: "previewProbe" })).toHaveCount(0);
  // iframe 本身不可捲動，否則會吃掉使用者第一次滾動；對話框需垂直置中。
  await expect.poll(() => frame.locator("html").evaluate((el) => el.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  expect(await dialog.evaluate((el) => {
    const { top, bottom } = el.getBoundingClientRect();
    return Math.abs(top - (window.innerHeight - bottom));
  })).toBeLessThanOrEqual(2);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(editor).toHaveValue(html);
});

test("缺少標題時按儲存會移到標題欄，補上後錯誤消失", async ({ page }) => {
  await gotoSettled(page, "/admin/posts/new");
  await page.getByRole("button", { name: "儲存", exact: true }).click();
  const title = page.getByLabel("標題", { exact: true });
  await expect(title).toBeFocused();
  await expect(title).toHaveAttribute("aria-invalid", "true");
  await expect(title).toHaveAccessibleDescription("請輸入標題");
  // 錯誤訊息不可讓同列的欄位變形或錯位。
  const boxes = await readBoxes({ title, slug: page.getByLabel("Slug（網址）") });
  expect(boxes.slug.height).toBe(boxes.title.height);
  expect(boxes.slug.y).toBe(boxes.title.y);
  await title.fill("補上標題");
  await expect(title).not.toHaveAttribute("aria-invalid");
  await expect(page).toHaveURL(/\/admin\/posts\/new$/);
});
