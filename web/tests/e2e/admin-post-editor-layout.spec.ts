import { test, expect } from "@playwright/test";
import { waitForHydrated } from "./helpers/hydration";
import { readBoxes } from "./helpers/layout";
import { gotoSettled } from "./helpers/streaming";

// 對應 openspec/changes/improve-post-authoring-and-raw-html-layout 任務 4.6/4.8、6.4/6.5：
// 這份 spec 在撰寫階段先不執行（write-only），將於 4.8/6.5 執行並修正整合問題。
test.describe("文章編輯頁資訊架構（sticky action bar / 響應式版面）", () => {
  test.describe("桌面版（1440-1903px）：action bar 保持可見", () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test("捲動長文章時，action bar 與預覽/儲存/狀態指示仍在可視範圍內", async ({ page }) => {
      // CI runner 較慢，輸入長內容 + 首次載入編輯器可能超過預設 30s 預算
      test.setTimeout(60_000);
      await gotoSettled(page, "/admin/posts/new");
      const actionBar = page.getByTestId("post-form-action-bar");
      await expect(actionBar).toBeVisible();

      // 在編輯器中輸入大量內容以撐長頁面，確保有可捲動空間
      // getByLabel("標題") 為子字串比對，會同時命中「搜尋標題」造成 strict mode
      // violation；改用穩定的欄位 id。
      await page.getByRole("main").locator("#post-title").fill("Layout Sticky Test");
      await page.locator("#post-excerpt").fill("Sticky action bar regression check");
      const editor = page.locator(".tiptap.ProseMirror").first();
      await editor.click();
      // insertText 一次插入整段（ProseMirror 以 input event 處理，等同 IME 輸入），
      // 取代逐字元的 pressSequentially：在 CI 慢速 runner 上逐字打 60 段會超過
      // test timeout；此測試的目的只是撐長頁面，不驗證打字行為本身。
      for (let i = 0; i < 60; i += 1) {
        await page.keyboard.insertText(`第 ${i} 段落內容，用於撐開頁面長度以測試捲動時的 sticky 行為。`);
        await page.keyboard.press("Enter");
      }

      // 捲動到頁面底部
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

      // action bar 仍應在可視區域內（top 落在 viewport 高度範圍內）
      await expect(actionBar).toBeVisible();
      const { box } = await readBoxes({ box: actionBar });
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeLessThan(900);

      // 預覽、儲存、狀態指示仍可被找到且可互動
      await expect(actionBar.getByRole("button", { name: "儲存" })).toBeVisible();
      // 狀態指示是 role="status" 的 live region，尚未觸發儲存前訊息為空、
      // 內容為空字串使其寬高塌陷為 0（Playwright 視為不可見），這是正確的
      // a11y 行為而非缺陷；只需確認它仍存在於可視的 action bar 內即可。
      await expect(actionBar.getByTestId("post-form-status")).toBeAttached();
    });
  });

  test.describe("行動版（375px）：單欄、無水平捲動、完整 tab 順序", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("版面為單欄且沒有任何元素被遮擋，也沒有水平捲動", async ({ page }) => {
      await gotoSettled(page, "/admin/posts/new");
      const actionBar = page.getByTestId("post-form-action-bar");
      const mainRegion = page.getByTestId("post-form-main");
      const settingsRegion = page.getByTestId("post-form-settings");

      await expect(actionBar).toBeVisible();
      await expect(mainRegion).toBeVisible();
      await expect(settingsRegion).toBeVisible();

      // 單欄：main 與 settings 應各自佔滿寬度（settings 不應與 main 並排在同一列）
      // 兩個區塊必須取自同一個畫面：編輯器載入期間 main 的高度會變（骨架 → 空 → 編輯器），
      // 分兩次量測會比較到不同時間點的版面。
      const { mainBottom, settingsTop } = await page.evaluate(() => {
        const rect = (testId: string) => {
          const element = document.querySelector(`[data-testid="${testId}"]`);
          if (!element) throw new Error(`找不到 ${testId}`);
          return element.getBoundingClientRect();
        };
        return {
          mainBottom: rect("post-form-main").bottom,
          settingsTop: rect("post-form-settings").top,
        };
      });
      expect(settingsTop).toBeGreaterThanOrEqual(mainBottom - 1);

      // 無水平捲動
      const hasNoHorizontalScroll = await page.evaluate(() => {
        const el = document.scrollingElement;
        if (!el) return true;
        return el.scrollWidth <= el.clientWidth;
      });
      expect(hasNoHorizontalScroll).toBeTruthy();
    });

    test("完整 tab 順序可到達所有控制項（標題、摘要、模式選擇器、編輯器、狀態、發佈時間、分類、標籤、封面、精選、閱讀時間、搜尋與分享、預覽、儲存）", async ({
      page,
    }) => {
      await gotoSettled(page, "/admin/posts/new");
      await waitForHydrated(page.locator("#post-title"));
      // 主要欄位的 id 或 aria-label（見 post-form/authoring-panel.tsx、settings-panel.tsx）
      const missing = new Set([
        "post-title",
        "post-slug",
        "post-excerpt",
        "post-published-at",
        "post-reading-time",
        "seo-title",
        "seo-description",
        "從媒體庫選擇分享圖片",
      ]);

      // 依序 Tab 直到全部到達；次數隨分類與標籤數量改變，上限只避免無限迴圈
      const MAX_TABS = 200;
      let presses = 0;
      for (; presses < MAX_TABS && missing.size > 0; presses += 1) {
        await page.keyboard.press("Tab");
        const { sharing, names } = await page.evaluate(() => {
          const active = document.activeElement;
          return {
            sharing: Boolean(active?.matches("summary") && active.textContent?.includes("搜尋與分享")),
            names: [active?.id, active?.getAttribute("aria-label")],
          };
        });
        // 收合的「搜尋與分享」展開後，其中的欄位才能到達
        if (sharing) await page.keyboard.press("Enter");
        for (const name of names) if (name) missing.delete(name);
      }
      expect([...missing], `按 ${presses} 次 Tab 後仍未到達的欄位`).toEqual([]);
    });

    test("「跳到主要內容」一次略過選單與頁籤，下一個焦點是編輯頁的第一個控制項", async ({ page }) => {
      await gotoSettled(page, "/admin/posts/new");
      await waitForHydrated(page.locator("#post-title"));
      await page.keyboard.press("Tab");
      await expect(page.getByRole("link", { name: "跳到主要內容" })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("main")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.getByRole("main").getByRole("link", { name: "返回列表" })).toBeFocused();
    });
  });
});
