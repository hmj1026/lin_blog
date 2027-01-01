import { test, expect } from "@playwright/test";
import { SAME_ORIGIN } from "./helpers/auth";
import { readBoxes } from "./helpers/layout";
import { gotoSettled } from "./helpers/streaming";

test("768 與 1024px 文章列表不捲動即可看到完整標題與固定的動作欄", async ({ page }) => {
  const key = Date.now();
  // 長標題：確認換行後仍完整顯示
  const name = `固定欄寬度檢查：從內容策略到社群經營的完整實作筆記與常見問題整理 ${key}`;
  const created = await page.request.post("/api/posts", {
    headers: SAME_ORIGIN,
    data: {
      title: name, slug: `sticky-actions-${key}`, excerpt: "摘要", content: "<p>內文</p>",
      status: "DRAFT", allowRawHtml: false, categoryIds: [], tagIds: [],
    },
  });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()).data;
  try {
    for (const width of [768, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoSettled(page, "/admin/posts");
      const row = page.getByRole("region", { name: "文章列表資料表" }).getByRole("row").filter({ hasText: name });
      const actions = row.getByRole("cell").last();
      const title = row.getByRole("link", { name, exact: true });
      await expect(actions).toHaveCSS("position", "sticky");
      await expect(row.getByRole("checkbox")).toBeInViewport({ ratio: 1 });
      await expect(row.getByRole("button", { name: `設為精選「${name}」` })).toBeInViewport({ ratio: 1 });
      await expect(row.getByRole("link", { name: "編輯" })).toBeInViewport({ ratio: 1 });
      const boxes = await readBoxes({ title, actions });
      expect(boxes.title.x + boxes.title.width).toBeLessThanOrEqual(boxes.actions.x + 1);      // 1024px 以上維持原本的兩行截斷
      if (width < 1024) expect(await title.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
    }
  } finally {
    await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
  }
});

test.describe("編輯文章流程", () => {
  test("從列表進入編輯文章", async ({ page }) => {
    const runId = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const title = `E2E Edit Fixture ${runId}`;
    const createResponse = await page.request.post("/api/posts", {
      headers: SAME_ORIGIN,
      data: {
        slug: `e2e-edit-fixture-${runId}`,
        title,
        excerpt: "E2E 編輯流程 fixture",
        content: "<p>E2E 編輯流程 fixture 內容。</p>",
        allowRawHtml: false,
        status: "DRAFT",
        categoryIds: [],
        tagIds: [],
      },
    });
    expect(createResponse.ok(), `建立編輯 fixture 失敗：${createResponse.status()}`).toBeTruthy();

    await gotoSettled(page, "/admin/posts");
    const searchInput = page.locator("input[type='search']").first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill(title);

    const fixtureRow = page.locator("tbody tr", { hasText: title }).first();
    await expect(fixtureRow).toBeVisible();
    await fixtureRow.getByRole("link", { name: "編輯" }).click();

    // 驗證進入編輯頁面
    await page.waitForURL("**/posts/**");

    // 驗證標題顯示「編輯文章」；client-side 導航後同樣可能出現串流
    // hidden segment 殘留（見 helpers/streaming.ts），用 getByRole 只比對
    // a11y tree（排除 hidden 元素）避免 strict violation
    await expect(page.getByRole("heading", { name: "編輯文章" })).toBeVisible();

    // 驗證編輯器載入
    await expect(page.getByRole("main").locator("#post-title")).toBeVisible();
  });
});

test("拒絕路徑代稱，修正舊文章後可直接開啟 sitemap 與 RSS 連結", async ({ page }) => {
  const { createPrismaClient } = await import("../../src/lib/prisma-client");
  const db = createPrismaClient(process.env.DATABASE_URL);
  const slug = `中文-代稱-${Date.now()}`;
  const data = {
    title: `代稱修正測試 ${slug}`,
    slug: `/topics/${slug}/`,
    excerpt: "摘要",
    content: "<p>修正後的內容</p>",
  };
  try {
    for (const resource of ["posts", "categories", "tags"]) {
      const response = await page.request.post(`/api/${resource}`, { headers: SAME_ORIGIN, data: { ...data, name: data.title } });
      expect(response.status()).toBe(400);
      expect((await response.json()).message).toContain("網址代稱");
    }
    const imported = await page.request.post("/api/posts/import", {
      headers: SAME_ORIGIN, data: { posts: [data] },
    });
    expect((await imported.json()).data.errors[0]).toContain("網址代稱");
    // 模擬驗證上線前已存在的異常文章。
    const post = await db.post.create({ data: { ...data, status: "PUBLISHED", publishedAt: new Date() } });
    try {
      await gotoSettled(page, `/admin/posts/${post.id}`);
      await expect(page.getByText(/網址代稱.*斜線/)).toBeVisible();
      await page.locator("#post-slug").fill(slug);
      await expect(page.getByText("變更已儲存")).toBeVisible();
      await page.getByRole("button", { name: "發布", exact: true }).click();
      await expect(page.getByText("已發布", { exact: true })).toBeVisible();

      for (const path of ["/sitemap.xml", "/feed.xml"]) {
        const xml = await (await page.request.get(path)).text();
        const link = Array.from(xml.matchAll(/<(?:loc|link)>([^<]+)</g), (match) => match[1])
          .find((url) => url.endsWith(`/blog/${encodeURIComponent(slug)}`));
        expect(link, path).toBeDefined();
        const article = await page.request.get(link!);
        await expect(article).toBeOK();
        expect(await article.text()).toContain(data.title);
      }
    } finally {
      await page.request.delete(`/api/posts/${post.id}`, { headers: SAME_ORIGIN });
    }
  } finally {
    await db.$disconnect();
  }
});

test("公開中的文章：變更自動儲存後只有預覽看得到，發布後訪客才看到", async ({ page, browser }) => {
  const key = `live-draft-${Date.now()}`;
  const created = await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
    slug: key, title: `原標題 ${key}`, excerpt: "摘要", content: "<p>內文</p>", status: "PUBLISHED", allowRawHtml: false, categoryIds: [], tagIds: [],
  } });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()).data;
  const visitor = await browser.newContext({ storageState: undefined });
  const read = async () => (await visitor.request.get(`/blog/${key}`)).text();
  try {
    const writes: string[] = [];
    page.on("request", (request) => { if (request.method() !== "GET" && request.url().includes("/api/posts")) writes.push(request.url()); });
    await gotoSettled(page, `/admin/posts/${id}`);
    await expect(page.locator(".tiptap.ProseMirror").first()).toBeVisible();
    await expect(page.getByText("沒有未發布的變更")).toBeVisible();
    await page.locator("#post-title").fill(`新標題 ${key}`);
    await expect(page.getByText("變更已儲存")).toBeVisible();
    // 開啟頁面本身不產生變更，只有輸入後的這一次
    expect(writes.map((url) => new URL(url).pathname)).toEqual([`/api/posts/${id}/draft`]);
    expect(await read()).not.toContain(`新標題 ${key}`);

    const preview = await page.context().newPage();
    await gotoSettled(preview, `/api/preview?slug=${key}`);
    await expect(preview.getByRole("heading", { level: 1 })).toContainText(`新標題 ${key}`);
    await preview.close();
    expect(await read()).not.toContain(`新標題 ${key}`);

    await page.getByRole("button", { name: "發布", exact: true }).click();
    await expect(page.getByText("已發布", { exact: true })).toBeFocused();
    expect(await read()).toContain(`新標題 ${key}`);
  } finally {
    await visitor.close();
    await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
  }
});

test("草稿選「已發佈」後儲存並預覽，之後的輸入存成未發布的變更；列表可篩選並改回草稿", async ({ page, browser }) => {
  const key = `go-live-${Date.now()}`;
  const created = await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
    slug: key, title: `草稿 ${key}`, excerpt: "摘要", content: "<p>內文</p>", status: "DRAFT", allowRawHtml: false, categoryIds: [], tagIds: [],
  } });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()).data;
  // 後台的瀏覽器在預覽後帶有預覽 cookie，公開內容須以訪客身分確認
  const visitor = await browser.newContext({ storageState: undefined });
  try {
    await gotoSettled(page, `/admin/posts/${id}`);
    await expect(page.locator(".tiptap.ProseMirror").first()).toBeVisible();
    await page.getByRole("radio", { name: "已發佈" }).check();
    await page.getByRole("button", { name: "預覽", exact: true }).click();
    // 儲存回應抵達前繼續輸入
    await page.route(`**/api/posts/${id}`, async (route) => {
      const response = await route.fetch();
      await page.locator("#post-title").fill(`儲存期間 ${key}`);
      await route.fulfill({ response });
    });
    await page.getByRole("button", { name: "儲存並預覽" }).click();

    await expect(page.getByText(/目前公開中。編輯會自動存成未發布的變更/)).toBeVisible();
    await expect(page.getByText("變更已儲存")).toBeVisible();
    await expect(page.locator("#post-title")).toHaveValue(`儲存期間 ${key}`);
    const published = await (await visitor.request.get(`/blog/${key}`)).text();
    expect(published).toContain(`草稿 ${key}`);
    expect(published).not.toContain(`儲存期間 ${key}`);

    await gotoSettled(page, `/admin/posts?pending=true&q=${key}`);
    await expect(page.getByRole("row", { name: new RegExp(key) }).getByText("有未發布的變更")).toBeVisible();

    await gotoSettled(page, `/admin/posts/${id}`);
    await page.getByRole("button", { name: "改回草稿" }).click();
    await page.getByRole("button", { name: "確認改回草稿" }).click();
    await expect(page.getByRole("radio", { name: "草稿" })).toBeChecked();
    await expect(page.locator("#post-title")).toHaveValue(`儲存期間 ${key}`);
    expect((await visitor.request.get(`/blog/${key}`)).status()).toBe(404);
  } finally {
    await visitor.close();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
  }
});
