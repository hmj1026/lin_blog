import { expect, test, type APIRequestContext } from "@playwright/test";
import { SAME_ORIGIN } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

/** 建立測試資料，回傳識別碼並登記清理。 */
function fixtures(request: APIRequestContext) {
  const cleanup: string[] = [];
  return {
    async create(path: string, data: object): Promise<string> {
      const response = await request.post(path, { headers: SAME_ORIGIN, data });
      expect(response.ok()).toBeTruthy();
      const { id } = (await response.json()).data;
      cleanup.unshift(`${path}/${id}`);
      return id;
    },
    async update(path: string, data: object) {
      expect((await request.put(path, { headers: SAME_ORIGIN, data })).ok()).toBeTruthy();
    },
    /** 公開中的文章：存成未發布的變更後發布。 */
    async publishEdit(id: string, content: ReturnType<typeof postData>) {
      const { updatedAt } = (await (await request.get(`/api/posts/${id}`)).json()).data;
      const url = `/api/posts/${id}/draft`;
      const saved = await request.put(url, { headers: SAME_ORIGIN, data: { content, revision: 0, publicRevision: Date.parse(updatedAt) } });
      expect(saved.ok()).toBeTruthy();
      const { revision } = (await saved.json()).data;
      expect((await request.post(`${url}/publish`, { headers: SAME_ORIGIN, data: { revision } })).ok()).toBeTruthy();
    },
    async dispose() {
      for (const path of cleanup) await request.delete(path, { headers: SAME_ORIGIN });
    },
  };
}

const postData = (slug: string, title: string, categoryIds: string[] = []) => ({
  title, slug, excerpt: "摘要", content: "<p>內文</p>", status: "PUBLISHED",
  publishedAt: new Date(Date.now() - 60_000).toISOString(), allowRawHtml: false, categoryIds, tagIds: [],
});

/** 不跟隨轉址，取得狀態、快取標頭與解碼後的目的路徑。 */
async function open(request: APIRequestContext, path: string) {
  const response = await request.get(path, { maxRedirects: 0 });
  const location = response.headers()["location"];
  return {
    status: response.status(),
    cacheControl: response.headers()["cache-control"],
    location: location ? decodeURIComponent(new URL(location, "http://localhost:3000").pathname) : null,
  };
}

test("文章改代稱後舊網址立即 301，改回後正常顯示", async ({ page }) => {
  const data = fixtures(page.request);
  const key = Date.now();
  const [first, second, third] = [`轉址甲-${key}`, `轉址乙-${key}`, `轉址丙-${key}`];
  const url = (slug: string) => `/blog/${encodeURIComponent(slug)}`;
  try {
    const id = await data.create("/api/posts", postData(first, `轉址文章${key}`));
    await data.publishEdit(id, postData(second, `轉址文章${key}`));
    expect(await open(page.request, url(first))).toEqual({ status: 301, cacheControl: "no-store", location: `/blog/${second}` });

    await data.publishEdit(id, postData(third, `轉址文章${key}`));
    expect((await open(page.request, url(first))).location).toBe(`/blog/${third}`);
    await gotoSettled(page, `${url(second)}?from=old`);
    await expect(page).toHaveURL(new RegExp(`${url(third)}\\?from=old$`));
    await expect(page.getByRole("heading", { name: `轉址文章${key}` }).first()).toBeVisible();

    await data.publishEdit(id, postData(first, `轉址文章${key}`));
    expect((await open(page.request, url(first))).status).toBe(200);
  } finally {
    await data.dispose();
  }
});

test("目的內容改為草稿或刪除後，舊網址回應 404", async ({ page }) => {
  const data = fixtures(page.request);
  const key = Date.now();
  const [before, after] = [`gone-${key}`, `gone-new-${key}`];
  try {
    const id = await data.create("/api/posts", postData(before, `下架文章${key}`));
    await data.publishEdit(id, postData(after, `下架文章${key}`));
    expect((await open(page.request, `/blog/${before}`)).status).toBe(301);

    expect((await page.request.post("/api/posts/batch", { headers: SAME_ORIGIN, data: { action: "draft", postIds: [id] } })).ok()).toBeTruthy();
    expect(await open(page.request, `/blog/${before}`)).toMatchObject({ status: 404, location: null });

    await data.update(`/api/posts/${id}`, postData(after, `下架文章${key}`));
    expect((await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN })).ok()).toBeTruthy();
    expect(await open(page.request, `/blog/${before}`)).toMatchObject({ status: 404, location: null });
  } finally {
    await data.dispose();
  }
});

test("生活分類列在 /life，改為隱藏後分類網址 404 而文章仍可閱讀", async ({ page }) => {
  const data = fixtures(page.request);
  const key = Date.now();
  const slug = `life-${key}`;
  const name = `生活分類${key}`;
  const title = `生活文章${key}`;
  const category = { slug, name, showInNav: false, navOrder: 0, purpose: "LIFE" };
  try {
    const categoryId = await data.create("/api/categories", category);
    await data.create("/api/posts", postData(`life-post-${key}`, title, [categoryId]));

    await gotoSettled(page, "/life");
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await page.getByRole("navigation", { name: "生活分類" }).getByRole("link", { name }).click();
    await expect(page).toHaveURL(`/life/${slug}`);
    await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");

    for (const path of [`/category/${slug}`, `/blog?category=${slug}`]) {
      expect(await open(page.request, path)).toMatchObject({ status: 301, location: `/life/${slug}` });
    }
    await gotoSettled(page, "/blog");
    await expect(page.getByRole("heading", { name: title })).toHaveCount(0);
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);

    await data.update(`/api/categories/${categoryId}`, { ...category, purpose: "HIDDEN" });
    expect((await open(page.request, `/life/${slug}`)).status).toBe(404);
    expect((await open(page.request, `/category/${slug}`)).status).toBe(404);
    await gotoSettled(page, `/blog/life-post-${key}`);
    await expect(page.getByRole("heading", { name: title }).first()).toBeVisible();
    await expect(page.getByText(name)).toHaveCount(0);
  } finally {
    await data.dispose();
  }
});

test("後台改分類代稱前顯示新舊網址，確認後舊網址轉址", async ({ page }) => {
  const data = fixtures(page.request);
  const key = Date.now();
  const name = `改名分類${key}`;
  const [before, after] = [`rename-${key}`, `renamed-${key}`];
  try {
    await data.create("/api/categories", { slug: before, name, showInNav: false, navOrder: 0 });
    await gotoSettled(page, "/admin/categories");
    await page.getByLabel(`${name} Slug`).fill(after);
    await page.getByRole("row").filter({ has: page.getByLabel(`${name} Slug`) }).getByRole("button", { name: "儲存" }).click();

    const dialog = page.getByRole("dialog", { name: "確認儲存分類" });
    await expect(dialog).toContainText(`/category/${before}`);
    await expect(dialog).toContainText(`/category/${after}`);
    await expect(dialog).toContainText("0 篇文章");
    await dialog.getByRole("button", { name: "確認儲存" }).click();
    await expect(page.getByText(`已更新「${name}」`)).toBeVisible();

    expect(await open(page.request, `/category/${before}`)).toMatchObject({ status: 301, location: `/category/${after}` });
  } finally {
    await data.dispose();
  }
});

test("合作聯絡與首頁帶查詢參數時，標準網址不含參數", async ({ page }) => {
  const SETTINGS = "/api/admin/inquiries/settings";
  const original = (await (await page.request.get("/api/site-settings")).json()).data;
  const setContact = async (showContact: boolean) =>
    expect((await page.request.put(SETTINGS, { headers: SAME_ORIGIN, data: { showContact } })).ok()).toBeTruthy();
  const canonical = page.locator('link[rel="canonical"]');
  try {
    await setContact(true);
    await gotoSettled(page, "/contact?type=project");
    await expect(canonical).toHaveAttribute("href", "http://localhost:3000/contact");

    await gotoSettled(page, "/?utm_source=newsletter&utm_medium=email");
    await expect(canonical).toHaveAttribute("href", /^http:\/\/localhost:3000\/?$/);
  } finally {
    await setContact(original.showContact);
  }
});
