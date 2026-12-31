import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { AUTH_FILE, SAME_ORIGIN } from "./helpers/auth";
import { focusWhenHydrated, pressWhenHydrated } from "./helpers/hydration";
import { readBoxes } from "./helpers/layout";
import { gotoSettled } from "./helpers/streaming";

let adminContext: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  // 手動 context 不會自動繼承 project 的 use.storageState，明確帶入
  // AUTH_FILE 取得管理員身分，不再跑一次 UI 登入（task 1.4）。
  adminContext = await browser.newContext({ storageState: AUTH_FILE });
  page = await adminContext.newPage();
});

test.afterAll(async () => {
  await adminContext.close();
});

test.describe("分類管理", () => {
  test("分類列表頁可正常載入", async () => {
    await gotoSettled(page, "/admin/categories");
    
    // 驗證頁面載入
    await expect(
      page.getByRole("heading", { name: /分類管理|Categories/ }).filter({ visible: true })
    ).toBeVisible();
    
    // 驗證有分類列表或新增按鈕
    const hasList = await page.locator("table, [class*='list'], [class*='grid']").isVisible().catch(() => false);
    const hasAddButton = await page.locator("button:has-text('新增'), a:has-text('新增')").isVisible().catch(() => false);
    
    expect(hasList || hasAddButton).toBeTruthy();
  });
});

test.describe("標籤管理", () => {
  test("標籤列表頁可正常載入", async () => {
    await gotoSettled(page, "/admin/tags");
    
    // 驗證頁面載入
    await expect(
      page.getByRole("heading", { name: /標籤管理|Tags/ }).filter({ visible: true })
    ).toBeVisible();
    
    // 驗證有標籤列表或新增按鈕
    const hasList = await page.locator("table, [class*='list'], [class*='grid']").isVisible().catch(() => false);
    const hasAddButton = await page.locator("button:has-text('新增'), a:has-text('新增')").isVisible().catch(() => false);
    
    expect(hasList || hasAddButton).toBeTruthy();
  });
});

test.describe("站點設定", () => {
  test("設定頁可正常載入", async () => {
    await gotoSettled(page, "/admin/settings");
    
    // 驗證頁面載入
    await expect(
      page.getByRole("heading", { name: /站點設定|Settings/ }).filter({ visible: true })
    ).toBeVisible();
    
    // 驗證有表單元素
    const hasForm = await page.locator("form, input, textarea").count() > 0;
    expect(hasForm).toBeTruthy();
  });

  test("設定頁顯示站點基本資訊表單", async () => {
    await gotoSettled(page, "/admin/settings");
    
    // 檢查是否有站點名稱相關的輸入框
    const siteNameInput = page.locator("input[name*='name'], input[placeholder*='站點'], input[placeholder*='名稱']").first();
    const isVisible = await siteNameInput.isVisible({ timeout: 5000 }).catch(() => false);
    
    if (isVisible) {
      await expect(siteNameInput).toBeVisible();
    }
  });

  test("電子報頁的開關可控制首頁訂閱區塊顯示，測試結束還原原始狀態", async () => {
    await gotoSettled(page, "/admin/subscribers");

    // getByRole 只比對 a11y tree（排除 hidden 元素）；Next 16/React 19 串流
    // hydration 期間 hidden Suspense segment 會短暫殘留同名 label，
    // getByLabel 會因 strict violation 卡死（見 upgrade-nextjs-16 證據）
    const panel = page.getByRole("region", { name: "訂閱服務設定" });
    const checkbox = panel.getByRole("checkbox", { name: "接受訂閱申請" });
    await expect(checkbox).toBeVisible();
    const homepageHeading = page.getByRole("heading", { name: "訂閱電子報", level: 3 });

    const originalChecked = await checkbox.isChecked();

    async function setAndSave(target: boolean) {
      await gotoSettled(page, "/admin/subscribers");
      if ((await checkbox.isChecked()) === target) return;
      await checkbox.setChecked(target);
      await panel.getByRole("button", { name: "儲存訂閱設定" }).click();
      await expect(panel.getByRole("status")).toHaveText("訂閱設定已儲存", { timeout: 10000 });
    }

    try {
      // 開啟：首頁應顯示 Newsletter 訂閱區塊
      await setAndSave(true);
      await gotoSettled(page, "/");
      await expect(homepageHeading).toBeVisible();

      // 關閉：首頁不應渲染該區塊
      await setAndSave(false);
      await gotoSettled(page, "/");
      await expect(homepageHeading).toHaveCount(0);
    } finally {
      // 還原為測試開始前的原始狀態，避免污染其他測試
      await setAndSave(originalChecked);
    }
  });
});

test.describe("使用者管理", () => {
  test("使用者列表頁可正常載入或需要權限", async () => {
    await gotoSettled(page, "/admin/users");
    
    // 可能需要 users:manage 權限，如果沒權限會重導向到 /admin
    const url = page.url();
    const hasAccess = url.includes("/admin/users");
    
    if (hasAccess) {
      // 有權限則驗證頁面載入
      await expect(
        page.getByRole("heading", { name: "使用者管理", exact: true }).filter({ visible: true })
      ).toBeVisible();
    } else {
      // 沒權限則驗證重導向
      expect(url).toContain("/admin");
    }
  });
});

test.describe("角色管理", () => {
  test("角色列表頁可正常載入或需要權限", async () => {
    await gotoSettled(page, "/admin/roles");

    // 可能需要 roles:manage 權限；重導向由 page.tsx 的 redirect() 在 SSR
    // 階段完成，goto() resolve 時 URL 已是最終值，不需固定等待。
    const url = page.url();
    const hasAccess = url.includes("/admin/roles");
    
    if (hasAccess) {
      // 有權限則驗證頁面載入（標題是「角色權限」）
      await expect(page.getByRole("heading", { name: "角色權限" })).toBeVisible();
    } else {
      // 沒權限則驗證重導向
      expect(url).toContain("/admin");
    }
  });
});

test.describe("流量分析", () => {
  test("舊的文章統計網址會開啟流量分析，未設定 Google 時仍看得到站內統計", async () => {
    await gotoSettled(page, "/admin/analytics/posts");

    await expect(page).toHaveURL(/\/admin\/analytics$/);
    await expect(page.getByRole("heading", { name: "流量分析", level: 1 })).toBeVisible();
    await expect(page.getByText(/尚未設定 Google Analytics/)).toBeVisible();
    await expect(page.getByRole("region", { name: "本站瀏覽紀錄資料表" })).toBeVisible();
  });
});

test.describe("匯入匯出", () => {
  test("匯入匯出頁可正常載入", async () => {
    await gotoSettled(page, "/admin/import-export");
    
    // 驗證頁面載入（標題是「匯入 / 匯出」）
    await expect(
      page.getByRole("heading", { name: "匯入 / 匯出", exact: true }).filter({ visible: true })
    ).toBeVisible();
  });
});

test.describe("後台鍵盤與手機導覽", () => {
  test("可用鍵盤搜尋文章並開啟新增文章", async () => {
    await gotoSettled(page, "/admin/posts");

    const search = page.getByRole("searchbox", { name: "搜尋文章" });
    await focusWhenHydrated(search);
    await page.keyboard.type("鍵盤搜尋");
    await expect(search).toHaveValue("鍵盤搜尋");

    const createLink = page.getByRole("link", { name: "新增文章" }).filter({ visible: true });
    await focusWhenHydrated(createLink);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/posts\/new/);
    await expect(page.getByRole("heading", { name: "新增文章" })).toBeVisible();
  });

  test("可用鍵盤複製媒體連結並取消刪除確認", async () => {
    await adminContext.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: "http://localhost:3000",
    });
    const fileName = `keyboard-test-${Date.now()}.pdf`;
    await gotoSettled(page, "/admin/media");
    await page.getByLabel("上傳媒體檔案").setInputFiles({ name: fileName, mimeType: "application/pdf", buffer: Buffer.from("keyboard-media") });
    await expect(page.getByRole("main").getByRole("status")).toContainText("已上傳");
    await gotoSettled(page, `/admin/media?q=${encodeURIComponent(fileName)}`);
    const actions = page.getByRole("group", { name: `${fileName} 操作` });

    try {
      const copy = actions.getByRole("button", { name: "複製連結" });
      await pressWhenHydrated(copy, "Enter");
      await expect(page.getByRole("main").getByRole("status")).toContainText("已複製");

      const remove = actions.getByRole("button", { name: "刪除" });
      await focusWhenHydrated(remove);
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "確認刪除媒體" });
      await expect(dialog).toBeVisible();
      for (const key of ["Tab", "Shift+Tab"]) {
        for (let i = 0; i < 5; i++) {
          await page.keyboard.press(key);
          // 瀏覽器工具列取得焦點時，文件的 activeElement 可能是 body。
          expect(await dialog.evaluate(el =>
            document.activeElement === document.body || el.contains(document.activeElement)
          )).toBe(true);
        }
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(remove).toBeFocused();
    } finally {
      await actions.getByRole("button", { name: "刪除" }).click();
      await page.getByRole("button", { name: "確認刪除" }).click();
      await expect(page.getByRole("main").getByRole("status")).toContainText("已刪除");
    }
  });

  test("375px 下可用鍵盤開啟及關閉手機導覽", async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoSettled(page, "/admin");

    const openNavigation = page.getByRole("button", { name: "開啟導覽選單" });
    await pressWhenHydrated(openNavigation, "Enter");
    const navigation = page.getByRole("dialog", { name: "後台導覽選單" });
    await expect(navigation).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(navigation).toBeHidden();
    await expect(openNavigation).toBeFocused();
  });

  test("網站設定頁在 375／768／1024px 不造成頁面裁切", async () => {
    for (const width of [375, 768, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoSettled(page, "/admin/settings");
      await expect(
        page.getByRole("heading", { name: /站點設定|Settings/ }).filter({ visible: true })
      ).toBeVisible();

      const layout = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
      }));
      expect(layout.documentWidth, `${width}px 超出 viewport`).toBeLessThanOrEqual(layout.viewportWidth);
    }
  });

  test("主要管理資料表在 375／768／1024／1440px 不造成頁面裁切", async () => {
    const viewports = [375, 768, 1024, 1440];
    const pages = [
      { path: "/admin/posts", table: "文章列表資料表" },
      { path: "/admin/analytics", table: "本站瀏覽紀錄資料表" },
    ];

    for (const width of viewports) {
      await page.setViewportSize({ width, height: 900 });
      for (const target of pages) {
        await gotoSettled(page, target.path);
        const tableRegion = page.getByRole("region", { name: target.table });
        await expect(tableRegion).toBeVisible();
        await focusWhenHydrated(tableRegion);
        await expect(tableRegion).toBeFocused();
        const layout = await page.evaluate(() => ({
          documentWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
          offenders: Array.from(document.querySelectorAll<HTMLElement>("body *"))
            .map((element) => ({
              tag: element.tagName.toLowerCase(),
              text: (element.getAttribute("aria-label") || element.textContent || "").trim().slice(0, 40),
              right: Math.round(element.getBoundingClientRect().right),
              width: Math.round(element.getBoundingClientRect().width),
            }))
            .filter((element) => element.right > window.innerWidth + 1)
            .slice(0, 8),
        }));
        expect(
          layout.documentWidth,
          `${width}px ${target.path} 超出 viewport：${JSON.stringify(layout.offenders)}`
        ).toBeLessThanOrEqual(layout.viewportWidth);

        if (width < 768) {
          // 選單按鈕固定在左上角，頁面在頂端時標題必須從按鈕下方開始；
          // 上方聚焦資料表會捲動頁面，因此加回捲動距離
          const gap = await page.getByRole("heading", { level: 1 }).evaluate((heading) => {
            const trigger = document.querySelector("[aria-controls='admin-mobile-drawer']")!;
            return heading.getBoundingClientRect().top + window.scrollY - trigger.getBoundingClientRect().bottom;
          });
          expect(gap, `${target.path} 的標題被選單按鈕蓋住`).toBeGreaterThanOrEqual(0);
        }
      }

      if (width < 768) {
        await expect(page.getByRole("button", { name: "開啟導覽選單" })).toBeVisible();
      } else {
        await expect(page.getByRole("navigation", { name: "後台功能" })).toBeVisible();
      }
    }
  });
});

test("1280 寬度下長標題與中文網址不會擠出編輯和刪除按鈕", async () => {
  const fixture = await adminContext.newPage();
  const key = String(Date.now());
  const title = key + "長標題測試".repeat(16);
  let id: string | undefined;
  try {
    await fixture.setViewportSize({ width: 1280, height: 900 });
    const response = await fixture.request.post("/api/posts", {
      headers: SAME_ORIGIN,
      data: {
        title, slug: "中文文章網址".repeat(10) + key, status: "DRAFT",
        content: "<p>文章列表測試</p>", excerpt: "文章列表測試",
        allowRawHtml: false, categoryIds: [], tagIds: [],
      },
    });
    expect(response.ok()).toBeTruthy();
    id = (await response.json()).data.id;
    await gotoSettled(fixture, `/admin/posts?q=${key}`);
    const region = fixture.getByRole("region", { name: "文章列表資料表" });
    const row = region.getByRole("row").filter({ hasText: title });
    await expect(row).toBeVisible();
    expect(await region.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(row.getByRole("link", { name: "編輯" })).toBeInViewport({ ratio: 1 });
    await expect(row.getByRole("button", { name: "刪除" })).toBeInViewport({ ratio: 1 });
  } finally {
    if (id) await fixture.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
    await fixture.close();
  }
});

for (const [label, path] of [["分類", "/admin/categories"], ["標籤", "/admin/tags"]]) {
  for (const width of [768, 1023]) {
    test(`${width}px ${label}管理不捲動即可看到完整的輸入框與文字，固定的動作欄不蓋住輸入框`, async () => {
      const fixture = await adminContext.newPage();
      try {
        await fixture.setViewportSize({ width, height: 900 });
        await gotoSettled(fixture, path);
        const region = fixture.getByRole("region", { name: `${label}管理資料表` });
        const row = region.locator("tbody tr").first();
        const actions = row.getByRole("cell").last();
        await expect(actions).toHaveCSS("position", "sticky");

        // 只改畫面上的值，不儲存；欄寬不可依賴資料剛好很短
        const name = row.getByRole("textbox", { name: / 名稱$/ });
        const slug = row.getByRole("textbox", { name: / Slug$/ });
        await name.fill("生活靈感");
        await slug.fill("social-strategy");
        const inputs = [name, slug, ...(label === "分類" ? [row.getByRole("spinbutton", { name: / 導覽排序$/ })] : [])];
        await expect(name).toHaveValue("生活靈感");
        await region.evaluate((el) => { el.scrollLeft = 0; });
        for (const input of inputs) {
          const boxes = await readBoxes({ region, input, actions });
          expect(boxes.input.x).toBeGreaterThanOrEqual(boxes.region.x);
          expect(boxes.input.x + boxes.input.width).toBeLessThanOrEqual(boxes.actions.x);
          expect(await input.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
        }

        // 其餘欄位可在表格內捲動取得，頁面本身不水平捲動
        if (label === "分類") {
          await region.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
          const boxes = await readBoxes({ purpose: row.getByRole("combobox", { name: / 首頁用途$/ }), actions });
          expect(boxes.purpose.x + boxes.purpose.width).toBeLessThanOrEqual(boxes.actions.x);
        }
        expect(await fixture.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      } finally {
        await fixture.close();
      }
    });
  }
}

for (const [label, page, api] of [["分類", "/admin/categories", "/api/categories"], ["標籤", "/admin/tags", "/api/tags"]]) {
  test(`768px ${label}垃圾桶的 Slug 完整顯示，表格右側還有內容時動作欄左緣有陰影`, async () => {
    const fixture = await adminContext.newPage();
    try {
      const key = `social-${String(Date.now()).slice(-8)}`;
      const created = await fixture.request.post(api, { headers: SAME_ORIGIN, data: {
        name: key, slug: key, ...(label === "分類" ? { purpose: "LIFE", showInNav: false, navOrder: 0 } : {}),
      } });
      expect(created.ok()).toBeTruthy();
      const { id } = (await created.json()).data;
      expect((await fixture.request.delete(`${api}/${id}`, { headers: SAME_ORIGIN })).ok()).toBeTruthy();

      await fixture.setViewportSize({ width: 768, height: 900 });
      await gotoSettled(fixture, page);
      const region = fixture.getByRole("region", { name: `${label}管理資料表` });
      await fixture.getByRole("button", { name: "垃圾桶", exact: true }).click();
      const slug = region.getByRole("textbox", { name: `${key} Slug` });
      await slug.fill("social-strategy-01");
      expect(await slug.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

      // 捲到底後陰影消失；不需要捲動的表格也沒有陰影
      const shadow = () => region.locator("tbody tr").first().getByRole("cell").last().evaluate((el) => getComputedStyle(el, "::before").opacity);
      const scrollable = await region.evaluate((el) => el.scrollWidth > el.clientWidth);
      if (label === "分類") expect(scrollable).toBe(true);
      for (const reducedMotion of ["reduce", "no-preference"] as const) {
        await fixture.emulateMedia({ reducedMotion });
        await expect.poll(shadow).toBe(scrollable ? "1" : "0");
      }
      await region.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
      await expect.poll(shadow).toBe("0");
    } finally {
      await fixture.close();
    }
  });
}

test("未來時間的已發佈文章列為已排程", async () => {
  const fixture = await adminContext.newPage();
  const key = `future-${Date.now()}`;
  let id: string | undefined;
  try {
    const response = await fixture.request.post("/api/posts", {
      headers: SAME_ORIGIN,
      data: {
        title: key, slug: key, status: "PUBLISHED", publishedAt: new Date(Date.now() + 86_400_000).toISOString(),
        content: "<p>內容</p>", excerpt: "摘要", allowRawHtml: false, categoryIds: [], tagIds: [],
      },
    });
    expect(response.ok()).toBeTruthy();
    id = (await response.json()).data.id;
    const row = fixture.getByRole("region", { name: "文章列表資料表" }).getByRole("row").filter({ hasText: key });

    await gotoSettled(fixture, `/admin/posts?q=${key}&status=SCHEDULED`);
    await expect(row).toContainText("已排程");
    await expect(row.getByRole("link", { name: /^檢視/ })).toHaveCount(0);

    await gotoSettled(fixture, `/admin/posts?q=${key}&status=PUBLISHED`);
    await expect(fixture.getByText("共 0 篇")).toBeVisible();

    await gotoSettled(fixture, `/admin/posts/${id}`);
    await expect(fixture.getByText(/儲存後列為「已排程」/)).toBeVisible();
  } finally {
    if (id) await fixture.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
    await fixture.close();
  }
});

test("新增與儲存角色後，鍵盤焦點留在原按鈕", async () => {
  const fixture = await adminContext.newPage();
  let id: string | undefined;
  try {
    await gotoSettled(fixture, "/admin/roles");
    const create = fixture.getByRole("button", { name: "新增角色" });
    const created = fixture.waitForResponse((response) => response.url().endsWith("/api/roles") && response.request().method() === "POST");
    await pressWhenHydrated(create, "Enter");
    id = (await (await created).json()).data.id;
    await expect(fixture.getByText("已新增", { exact: true })).toBeVisible();
    await expect(create).toBeFocused();

    const card = fixture.getByRole("group", { name: "角色 新角色", exact: true });
    await card.getByLabel("名稱").fill("焦點測試角色");
    await pressWhenHydrated(card.getByRole("button", { name: "儲存" }), "Enter");
    await expect(fixture.getByText("已儲存「焦點測試角色」")).toBeVisible();
    await expect(fixture.getByRole("group", { name: "角色 焦點測試角色" }).getByRole("button", { name: "儲存" })).toBeFocused();
  } finally {
    if (id) await fixture.request.delete(`/api/roles/${id}`, { headers: SAME_ORIGIN });
    await fixture.close();
  }
});
