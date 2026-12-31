import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { AUTH_FILE, SAME_ORIGIN } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

/** 建立公開中的文章，回傳識別碼。 */
async function createLivePost(request: APIRequestContext, slug: string, title: string) {
  const response = await request.post("/api/posts", { headers: SAME_ORIGIN, data: {
    slug, title, excerpt: "公開摘要", content: "<p>內文</p>", status: "PUBLISHED", allowRawHtml: false, categoryIds: [], tagIds: [],
  } });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).data.id as string;
}

const removePost = (request: APIRequestContext, id: string) => request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });

/** 後台瀏覽器可能帶有預覽 cookie，公開內容一律以未登入的訪客確認。 */
async function openVisitor(browser: Browser) {
  const context = await browser.newContext({ storageState: undefined });
  return {
    async read(path: string) {
      const response = await context.request.get(path, { maxRedirects: 0 });
      return { status: response.status(), location: response.headers()["location"] ?? "", body: await response.text() };
    },
    close: () => context.close(),
  };
}

async function openEditor(page: Page, id: string) {
  await gotoSettled(page, `/admin/posts/${id}`);
  await expect(page.locator(".tiptap.ProseMirror").first()).toBeVisible();
}

const publish = async (page: Page) => {
  await page.getByRole("button", { name: "發布", exact: true }).click();
  await expect(page.getByText("已發布", { exact: true })).toBeVisible();
};

test("變更發布前不出現在任何公開位置，發布後全部更新，舊網址轉到新網址", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const key = Date.now();
  const before = { slug: `live-before-${key}`, title: `公開標題甲${key}` };
  const after = { slug: `live-after-${key}`, title: `公開標題乙${key}` };
  const id = await createLivePost(page.request, before.slug, before.title);
  const visitor = await openVisitor(browser);
  /** 各公開位置能辨識這篇內容的文字；sitemap 只有網址。 */
  const places = ({ slug, title }: typeof before) => [
    [`/blog/${slug}`, title], ["/blog", title], [`/api/search?q=${encodeURIComponent(title)}`, slug],
    ["/feed.xml", title], ["/sitemap.xml", slug], ["/api/posts", title], [`/api/posts/${id}`, title],
  ];
  const expectPublic = async (shown: typeof before, hidden: typeof before) => {
    for (const [path, text] of places(shown)) {
      const { status, body } = await visitor.read(path);
      expect(status, path).toBe(200);
      expect(body, path).toContain(text);
      expect(body, path).not.toContain(hidden.title);
      expect(body, path).not.toContain(hidden.slug);
    }
    const search = await visitor.read(`/api/search?q=${encodeURIComponent(hidden.title)}`);
    expect(JSON.parse(search.body).data.total).toBe(0);
  };
  try {
    await openEditor(page, id);
    await page.locator("#post-title").fill(after.title);
    await page.locator("#post-slug").fill(after.slug);
    await expect(page.getByTestId("slug-change-notice")).toContainText(after.slug);
    await expect(page.getByText("變更已儲存")).toBeVisible();

    await expectPublic(before, after);
    expect((await visitor.read(`/blog/${after.slug}`)).status).toBe(404);

    await publish(page);
    await expectPublic(after, before);
    const old = await visitor.read(`/blog/${before.slug}`);
    expect(old.status).toBe(301);
    expect(old.location).toMatch(new RegExp(`/blog/${after.slug}$`));
  } finally {
    await visitor.close();
    await removePost(page.request, id);
  }
});

test("留空發佈時間直接公開，畫面顯示填入的時間並與各公開位置一致，之後的變更不改時間，清空才更新", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const key = Date.now();
  const slug = `publish-time-${key}`;
  const created = await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
    slug, title: `發佈時間${key}`, excerpt: "摘要", content: "<p>內文</p>", status: "DRAFT", publishedAt: null,
  } });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()).data;
  const visitor = await openVisitor(browser);
  const time = page.getByLabel("發佈時間（可空）");
  /** 欄位顯示的台北時間須與文章頁、RSS 與 sitemap 相同。 */
  const expectSameTime = async () => {
    const date = new Date(`${await time.inputValue()}+08:00`);
    expect((await visitor.read(`/blog/${slug}`)).body).toContain(`"datePublished":"${date.toISOString()}"`);
    const item = (await visitor.read("/feed.xml")).body.split("<item>").find((text) => text.includes(slug));
    expect(item).toContain(`<pubDate>${date.toUTCString()}</pubDate>`);
    const entry = (await visitor.read("/sitemap.xml")).body.split("<url>").find((text) => text.includes(slug));
    expect(entry).toContain(`<lastmod>${date.toISOString()}</lastmod>`);
  };
  try {
    await openEditor(page, id);
    await expect(page.getByText("留空時，發布當下自動填入")).toBeVisible();
    await page.getByRole("radio", { name: "已發佈" }).check();
    await page.getByRole("button", { name: "預覽", exact: true }).click();
    await page.getByRole("button", { name: "儲存並預覽" }).click();
    await expect(page.getByText("沒有未發布的變更")).toBeVisible();
    await expect(time).not.toHaveValue("");
    const first = await time.inputValue();
    await expectSameTime();

    await openEditor(page, id);
    await expect(time).toHaveValue(first);
    await page.locator("#post-excerpt").fill("新摘要");
    await expect(page.getByText("變更已儲存")).toBeVisible();
    await publish(page);
    await expect(time).toHaveValue(first);
    await expectSameTime();

    await time.fill("");
    await expect(page.getByText("變更已儲存")).toBeVisible();
    await publish(page);
    await expect(time).not.toHaveValue("");
    await expect(time).not.toHaveValue(first);
    await expectSameTime();
  } finally {
    await visitor.close();
    await removePost(page.request, id);
  }
});

test("還原版本只放進變更，列表與儀表板筆數一致，批次改回草稿後併入變更並下架", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const key = Date.now();
  const slug = `restore-live-${key}`;
  const [first, second] = [`第一版${key}`, `第二版${key}`];
  const id = await createLivePost(page.request, slug, first);
  const visitor = await openVisitor(browser);
  /** 儀表板顯示的篇數須與連結開啟的列表相同。 */
  const countPending = async () => {
    await gotoSettled(page, "/admin");
    const link = page.getByRole("link", { name: /^\d+ 篇有未發布的變更$/ });
    await expect(page.getByRole("heading", { name: "待發布內容" })).toBeVisible();
    // 沒有任何變更時儀表板不列出這一項
    const shown = await link.count() ? parseInt(await link.innerText(), 10) : 0;
    if (shown) await link.click();
    else await gotoSettled(page, "/admin/posts?pending=true");
    await expect(page).toHaveURL(/\/admin\/posts\?pending=true$/);
    await expect(page.getByText(`共 ${shown} 篇`, { exact: true })).toBeVisible();
    return shown;
  };
  try {
    const initial = await countPending();
    await openEditor(page, id);
    await page.locator("#post-title").fill(second);
    await expect(page.getByText("變更已儲存")).toBeVisible();
    await publish(page);

    await page.getByRole("button", { name: "變更紀錄" }).click();
    await page.getByRole("listitem").filter({ hasText: first }).getByRole("button", { name: "還原", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "確認還原版本" });
    await expect(dialog).toContainText("公開內容不變");
    await dialog.getByRole("button", { name: "確認還原" }).click();
    await expect(page.locator("#post-title")).toHaveValue(first);
    await expect(page.getByText("有未發布的變更", { exact: true })).toBeVisible();
    const live = await visitor.read(`/blog/${slug}`);
    expect(live.body).toContain(second);
    expect(live.body).not.toContain(first);

    expect(await countPending()).toBe(initial + 1);
    // 列表顯示公開中的標題，不顯示變更中的標題
    const row = page.getByRole("row").filter({ hasText: second });
    await expect(row.getByText("有未發布的變更")).toBeVisible();
    await row.getByRole("checkbox").check();
    await page.getByRole("button", { name: "設為草稿" }).click();
    await expect(page.getByText("成功 1 篇。")).toBeVisible();

    expect(await countPending()).toBe(initial);
    expect((await visitor.read(`/blog/${slug}`)).status).toBe(404);
    await openEditor(page, id);
    await expect(page.locator("#post-title")).toHaveValue(first);
    await expect(page.getByRole("radio", { name: "草稿" })).toBeChecked();
    // 下架前公開的內容可由變更紀錄找回
    await page.getByRole("button", { name: "變更紀錄" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: second })).toHaveCount(1);
  } finally {
    await visitor.close();
    await removePost(page.request, id);
  }
});

test("兩人同時編輯公開中的文章，後儲存的一方收到提示並保留輸入", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const key = Date.now();
  const id = await createLivePost(page.request, `two-editors-${key}`, `共同編輯${key}`);
  const other = await browser.newContext({ storageState: AUTH_FILE });
  try {
    const otherPage = await other.newPage();
    await openEditor(page, id);
    await openEditor(otherPage, id);

    await page.locator("#post-title").fill(`甲的標題${key}`);
    await expect(page.getByText("變更已儲存")).toBeVisible();

    await otherPage.locator("#post-excerpt").fill(`乙的摘要${key}`);
    const alert = otherPage.getByRole("alert").filter({ hasText: "未發布的變更已被其他人修改、發布或捨棄" });
    await expect(alert).toContainText("你的輸入還在畫面上");
    await expect(otherPage.locator("#post-excerpt")).toHaveValue(`乙的摘要${key}`);

    // 對方已儲存的內容沒有被覆蓋
    await otherPage.getByRole("button", { name: "載入最新變更" }).click();
    const dialog = otherPage.getByRole("dialog", { name: "載入最新變更" });
    await dialog.getByRole("button", { name: "取消" }).click();
    await expect(otherPage.locator("#post-excerpt")).toHaveValue(`乙的摘要${key}`);
    await otherPage.getByRole("button", { name: "載入最新變更" }).click();
    await dialog.getByRole("button", { name: "載入最新變更" }).click();
    await expect(otherPage.locator("#post-title")).toHaveValue(`甲的標題${key}`);
    await expect(otherPage.locator("#post-excerpt")).toHaveValue("公開摘要");
  } finally {
    await other.close();
    await removePost(page.request, id);
  }
});
