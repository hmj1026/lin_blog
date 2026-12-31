/** 文章、案例、關於我與合作邀約共用編輯頁：修改、預覽、發布、捨棄，各種寬度，以及關於我的摘要與人物圖片。 */
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import type { Prisma } from "@prisma/client";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { SITE_LAYOUTS } from "../../src/modules/site-appearance/domain";
import { SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { waitForHydrated } from "./helpers/hydration";
import { readBoxes } from "./helpers/layout";
import { discardPageDraft, publishPage, readCollaboration } from "./helpers/page-drafts";
import { setPageSwitches } from "./helpers/page-switches";
import { gotoSettled } from "./helpers/streaming";

// 固定頁面與頁面開關都是整站共用的單一資料，依序執行
test.describe.configure({ mode: "serial" });

const SAVED = { timeout: 15_000 };
const KEY = `editor-${Date.now()}`;
const PUBLIC_TITLE = `公開標題 ${KEY}`;
const ABOUT_SELECT = {
  aboutTitle: true, aboutContent: true, aboutAllowRawHtml: true, aboutShowRawHtmlToc: true, aboutSeoTitle: true,
  aboutSeoDescription: true, aboutHideTitle: true, aboutExcerpt: true, aboutPortrait: true, aboutPortraitAlt: true,
} as const;
const SWITCHES = { showAbout: true, showCases: true } as const;
const ABOUT = {
  aboutTitle: PUBLIC_TITLE, aboutContent: "<p>內文</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false,
  aboutSeoTitle: null, aboutSeoDescription: null, aboutHideTitle: false, aboutExcerpt: null, aboutPortrait: null, aboutPortraitAlt: null,
};
const COLLABORATION = {
  title: PUBLIC_TITLE, content: "<p>內文</p>", allowRawHtml: false, showRawHtmlToc: false, seoTitle: null, seoDescription: null, published: true,
};

let original: {
  about: Prisma.SiteSettingGetPayload<{ select: typeof ABOUT_SELECT }>;
  switches: { showAbout: boolean; showCases: boolean };
  collaboration: object;
};
const postIds: string[] = [];

async function data(response: { ok(): boolean; status(): number; json(): Promise<{ data: unknown }> }) {
  expect(response.ok(), `HTTP ${response.status()}`).toBeTruthy();
  return (await response.json()).data;
}

async function createPost(page: Page, type: "ARTICLE" | "CASE") {
  let industryId: string | undefined;
  if (type === "CASE") {
    await data(await page.request.post("/api/admin/industries", { headers: SAME_ORIGIN, data: { name: KEY, slug: KEY, enabled: true } }));
    const industries = await data(await page.request.get("/api/admin/industries")) as Array<{ id: string; slug: string }>;
    industryId = industries.find(({ slug }) => slug === KEY)!.id;
  }
  const { id } = await data(await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
    slug: `${KEY}-${type.toLowerCase()}`, title: PUBLIC_TITLE, excerpt: "摘要", content: "<p>內文</p>", status: "PUBLISHED", type, industryId,
    allowRawHtml: false, categoryIds: [], tagIds: [],
  } })) as { id: string };
  postIds.push(id);
  return id;
}

/** 各內容先公開一份固定的內容，回傳編輯頁與公開頁網址。 */
const KINDS = [
  { name: "文章", noun: "變更", frame: "post-preview", prepare: async (page: Page) => [`/admin/posts/${await createPost(page, "ARTICLE")}`, `/blog/${KEY}-article`] },
  { name: "案例", noun: "變更", frame: "post-preview", prepare: async (page: Page) => [`/admin/cases/${await createPost(page, "CASE")}`, `/cases/${KEY}-case`] },
  { name: "關於我", noun: "草稿", frame: "草稿預覽", prepare: async (page: Page) => {
    await publishPage(page, "about", ABOUT);
    return ["/admin/about", "/about"];
  } },
  { name: "合作邀約", noun: "草稿", frame: "草稿預覽", prepare: async (page: Page) => {
    await publishPage(page, "collaboration", COLLABORATION);
    return ["/admin/collaboration", "/collaboration"];
  } },
];

const titleField = (page: Page) => page.getByRole("textbox", { name: "標題", exact: true });
const bar = (page: Page) => page.getByTestId("post-form-action-bar");

test.beforeAll(async () => {
  const prisma = createPrismaClient(loadDatabaseUrl());
  const { showAbout, showCases, ...about } = await prisma.siteSetting.upsert({
    where: { key: "default" }, create: { key: "default" }, update: {}, select: { ...ABOUT_SELECT, showAbout: true, showCases: true },
  });
  await prisma.$disconnect();
  original = { about, switches: { showAbout, showCases }, collaboration: await readCollaboration() };
});

test.beforeEach(async ({ page }) => {
  await setPageSwitches(page, SWITCHES);
});

test.afterAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL: baseURL ?? "http://localhost:3000" });
  const page = await context.newPage();
  await publishPage(page, "about", original.about);
  await publishPage(page, "collaboration", original.collaboration);
  await setPageSwitches(page, original.switches);
  for (const id of postIds) await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
  await context.close();
});

for (const kind of KINDS) {
  test(`${kind.name}：旋轉畫面保留輸入，預覽、發布後才公開，捨棄回到公開內容且焦點不遺失`, async ({ page, browser }) => {
    test.setTimeout(180_000);
    const [edit, open] = await kind.prepare(page);
    const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL: "http://localhost:3000" });
    const publicHtml = async () => (await visitor.request.get(open)).text();
    // 標題含種類：先前測試發布的文章會列在其他公開頁的「最新文章」
    const [published, discarded] = [`發布的${kind.name}標題 ${KEY}`, `捨棄的${kind.name}標題 ${KEY}`];
    try {
      await gotoSettled(page, edit);
      await expect(titleField(page)).toHaveValue(PUBLIC_TITLE);
      await titleField(page).fill(published);
      for (const [width, height] of [[375, 812], [812, 375], [768, 1024], [1024, 768], [1280, 800]]) {
        await page.setViewportSize({ width, height });
        await expect(titleField(page)).toHaveValue(published);
        for (const action of ["預覽", "變更紀錄", "儲存"]) await expect(bar(page).getByRole("button", { name: new RegExp(`${action}$`) })).toBeInViewport();
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      }
      await expect(page.getByText(`${kind.noun}已儲存`)).toBeVisible(SAVED);

      await bar(page).getByRole("button", { name: "預覽" }).click();
      await expect(page.frameLocator(`iframe[title='${kind.frame}']`).getByRole("heading", { level: 1, name: published })).toBeVisible(SAVED);
      await page.getByRole("dialog").getByRole("button", { name: "關閉" }).click();
      expect(await publicHtml()).toContain(PUBLIC_TITLE);
      expect(await publicHtml()).not.toContain(published);

      await page.getByRole("button", { name: "發布", exact: true }).click();
      // 客戶名稱不公開的案例，發布前提醒檢查
      if (kind.name === "案例") await page.getByRole("dialog", { name: "客戶名稱不公開" }).getByRole("button", { name: "確認發布" }).click();
      await expect(page.getByText("已發布", { exact: true })).toBeFocused(SAVED);
      expect(await publicHtml()).toContain(published);

      await titleField(page).fill(discarded);
      await expect(page.getByText(`${kind.noun}已儲存`)).toBeVisible(SAVED);
      await page.getByRole("button", { name: `捨棄${kind.noun}` }).click();
      await page.getByRole("button", { name: "確認捨棄" }).click();
      await expect(page.getByText("沒有未發布的變更")).toBeFocused(SAVED);
      await expect(titleField(page)).toHaveValue(published);
      expect(await publicHtml()).not.toContain(discarded);
    } finally {
      await visitor.close();
    }
  });
}

test("合作邀約：一般模式會剝除格式時不自動儲存，取消保留輸入，確認後才存進草稿", async ({ page }) => {
  await publishPage(page, "collaboration", COLLABORATION);
  await gotoSettled(page, "/admin/collaboration");
  const writes: string[] = [];
  page.on("request", (request) => { if (request.method() === "PUT") writes.push(request.url()); });
  await page.getByRole("button", { name: "視覺內容原始碼" }).click();
  const source = page.getByRole("textbox", { name: "文章內容 HTML 原始碼" });
  const rich = '<div style="color:red">版型內容</div>';
  await source.fill(rich);
  await expect(page.getByRole("alert").filter({ hasText: "已暫停自動儲存" })).toBeVisible();
  await expect(page.getByText("尚未儲存", { exact: true })).toBeVisible();

  const save = bar(page).getByRole("button", { name: "儲存" });
  const confirm = page.getByRole("dialog", { name: "移除格式並儲存？" });
  await save.click();
  await confirm.getByRole("button", { name: "取消" }).click();
  await expect(save).toBeFocused();
  await expect(source).toHaveValue(rich);
  expect(writes).toEqual([]);

  await save.click();
  await confirm.getByRole("button", { name: "移除格式並儲存" }).click();
  await expect(page.getByText("草稿已儲存")).toBeVisible(SAVED);
  expect(writes).toHaveLength(1);
});

test("文章：分隔線與置中在自動儲存、重新整理與發布後都保留", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const slug = `${KEY}-format`;
  const { id } = await data(await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
    slug, title: PUBLIC_TITLE, excerpt: "摘要", content: "<p>置中的段落</p>", status: "PUBLISHED", allowRawHtml: false, categoryIds: [], tagIds: [],
  } })) as { id: string };
  postIds.push(id);
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL: "http://localhost:3000" });
  try {
    await gotoSettled(page, `/admin/posts/${id}`);
    const editor = page.locator(".tiptap.ProseMirror");
    await editor.getByText("置中的段落").click();
    await page.getByRole("button", { name: "置中", exact: true }).click();
    await page.getByRole("button", { name: "分隔線", exact: true }).click();
    await expect(editor.locator("hr")).toHaveCount(1);
    await expect(page.getByText("變更已儲存")).toBeVisible(SAVED);
    await expect(page.getByText(/已暫停自動儲存/)).toHaveCount(0);

    await gotoSettled(page, `/admin/posts/${id}`);
    await expect(editor.getByText("置中的段落")).toHaveCSS("text-align", "center");
    await expect(editor.locator("hr")).toHaveCount(1);

    await page.getByRole("button", { name: "發布", exact: true }).click();
    await expect(page.getByText("已發布", { exact: true })).toBeFocused(SAVED);
    const publicPage = await visitor.newPage();
    await gotoSettled(publicPage, `/blog/${slug}`);
    const content = publicPage.locator(".wysiwyg");
    await expect(content.getByText("置中的段落")).toHaveCSS("text-align", "center");
    await expect(content.locator("hr")).toBeVisible();
    expect(await content.locator("hr").evaluate((hr) => getComputedStyle(hr).borderTopWidth)).toBe("1px");
  } finally {
    await visitor.close();
  }
});

test("文章：輸入的 Email 與清單起始編號、縮放後的圖片寬度，在儲存與發布後都保留，圖片不提供對齊", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const slug = `${KEY}-typed`;
  const image = (await sharp({ create: { width: 400, height: 200, channels: 3, background: "#657b69" } }).png().toBuffer()).toString("base64");
  const { id } = await data(await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
    slug, title: PUBLIC_TITLE, excerpt: "摘要", content: `<p>開頭</p><img src="data:image/png;base64,${image}" alt="圖" width="300" />`,
    status: "PUBLISHED", allowRawHtml: false, categoryIds: [], tagIds: [],
  } })) as { id: string };
  postIds.push(id);
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL: "http://localhost:3000" });
  try {
    await gotoSettled(page, `/admin/posts/${id}`);
    const editor = page.locator(".tiptap.ProseMirror");
    await editor.getByRole("img", { name: "圖" }).click();
    // 套件仍會產生對齊控制，只是隱藏；數量為 0 代表套件改版，須重新確認
    const alignment = editor.locator("[data-resize-image-ui='position-controller']");
    await expect(alignment).toHaveCount(1);
    await expect(alignment).toBeHidden();
    const { handle } = await readBoxes({ handle: editor.locator("[data-resize-image-ui='resize-handle']").nth(3) });
    const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 100, y, { steps: 5 });
    await page.mouse.up();
    // 套件以不含外框的寬度起算，與拖曳距離差幾 px
    await expect(editor.getByRole("img", { name: "圖" })).toHaveAttribute("width", /^(?:19\d|200)$/);
    const resized = (await editor.getByRole("img", { name: "圖" }).getAttribute("width"))!;

    // 段落很短，點在後半即為行尾
    await editor.getByText("開頭").click({ position: { x: 200, y: 10 } });
    await editor.pressSequentially("\n寫信到 me@example.com \n3. 第三項");
    await expect(page.getByText("變更已儲存")).toBeVisible(SAVED);
    await expect(page.getByText(/已暫停自動儲存/)).toHaveCount(0);

    await gotoSettled(page, `/admin/posts/${id}`);
    await expect(editor.getByRole("img", { name: "圖" })).toHaveAttribute("width", resized);
    await page.getByRole("button", { name: "發布", exact: true }).click();
    await expect(page.getByText("已發布", { exact: true })).toBeFocused(SAVED);
    const publicPage = await visitor.newPage();
    await gotoSettled(publicPage, `/blog/${slug}`);
    const content = publicPage.locator(".wysiwyg");
    await expect(content.getByRole("link", { name: "me@example.com" })).toHaveAttribute("href", "mailto:me@example.com");
    await expect(content.locator("ol", { hasText: "第三項" })).toHaveAttribute("start", "3");
    await expect(content.locator("img[alt='圖']")).toHaveAttribute("width", resized);
  } finally {
    await visitor.close();
  }
});

test("預覽首次載入的內容早於儲存產生時，載入後更新為剛儲存的內容", async ({ page }) => {
  const title = `預覽的標題 ${KEY}`;
  await publishPage(page, "collaboration", COLLABORATION);
  let rendered = () => {};
  const firstRendered = new Promise<void>((resolve) => { rendered = resolve; });
  await page.route("**/admin/preview/collaboration", async (route) => {
    const response = await route.fetch();
    rendered();
    // 畫面已知道儲存完成，首次載入才送達
    await expect(page.getByText("草稿已儲存")).toBeVisible(SAVED);
    await route.fulfill({ response });
  });
  await page.route("**/api/page-drafts/collaboration", async (route) => {
    if (route.request().method() === "PUT") await firstRendered;
    await route.continue();
  });
  await gotoSettled(page, "/admin/collaboration");
  await titleField(page).fill(title);
  await bar(page).getByRole("button", { name: "預覽" }).click();
  await expect(page.frameLocator("iframe[title='草稿預覽']").getByRole("heading", { level: 1, name: title })).toBeVisible(SAVED);
});

test("改回草稿後告知結果並移動焦點，活動紀錄記在這篇文章", async ({ page }) => {
  test.setTimeout(90_000);
  const slug = `${KEY}-withdraw`;
  const title = `改回草稿 ${KEY}`;
  const { id } = await data(await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
    slug, title, excerpt: "摘要", content: "<p>內文</p>", status: "PUBLISHED", allowRawHtml: false, categoryIds: [], tagIds: [],
  } })) as { id: string };
  postIds.push(id);
  await gotoSettled(page, `/admin/posts/${id}`);
  await page.getByRole("button", { name: "改回草稿", exact: true }).click();
  await page.getByRole("button", { name: "確認改回草稿" }).click();

  const message = page.getByRole("status").filter({ hasText: "已改回草稿，訪客看不到這篇文章" });
  await expect(message).toBeFocused(SAVED);
  await expect(page.getByRole("radio", { name: "草稿" })).toBeChecked();

  await gotoSettled(page, "/admin/audit");
  const event = page.getByRole("listitem").filter({ hasText: title }).filter({ hasText: "下架" });
  await expect(event).toHaveCount(1);
  await expect(event.getByRole("link", { name: new RegExp(title) })).toHaveAttribute("href", `/admin/posts/${id}`);
});

test("關於我：留空時前台不變；選圖缺替代文字不能發布，補上後三種版型都顯示摘要與圖片", async ({ page }) => {
  test.setTimeout(180_000);
  const image = `${KEY}.png`;
  const buffer = await sharp({ create: { width: 600, height: 800, channels: 3, background: "#c8a27a" } }).png().toBuffer();
  await data(await page.request.post("/api/uploads", { headers: SAME_ORIGIN, multipart: { file: { name: image, mimeType: "image/png", buffer } } }));
  await publishPage(page, "about", ABOUT);
  const about = page.getByTestId("about-page");
  const forEachLayout = async (check: (layout: string) => Promise<void>) => {
    for (const layout of SITE_LAYOUTS) {
      const response = await page.request.post("/api/preview/layout", { form: { layout }, headers: SAME_ORIGIN, maxRedirects: 0 });
      expect(response.status()).toBe(303);
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await gotoSettled(page, "/about");
        await expect(page.locator(`[data-site-layout="${layout.toLowerCase()}"]`)).toBeVisible();
        await check(layout);
      }
    }
  };
  await forEachLayout(async () => {
    // 標題區與內文之間不多出任何節點
    await expect(about.locator(":scope > *")).toHaveCount(2);
    await expect(about.getByRole("img")).toHaveCount(0);
  });

  await gotoSettled(page, "/admin/about");
  const excerpt = page.getByLabel("摘要", { exact: true });
  await waitForHydrated(excerpt);
  await excerpt.fill("第一行摘要\n第二行摘要");
  await page.getByRole("button", { name: "從媒體庫選擇人物圖片" }).click();
  const picker = page.getByRole("dialog", { name: "選擇人物圖片" });
  await picker.getByRole("searchbox", { name: "搜尋圖片" }).fill(image);
  await picker.getByRole("button", { name: "搜尋", exact: true }).click();
  await picker.getByRole("button", { name: image }).click();
  await expect(page.getByRole("img", { name: "人物圖片預覽" })).toBeVisible();
  await expect(page.getByText("草稿已儲存")).toBeVisible(SAVED);

  await page.getByRole("button", { name: "發布", exact: true }).click();
  const alt = page.getByLabel("人物圖片替代文字");
  await expect(alt).toBeFocused();
  await expect(alt).toHaveAccessibleDescription(/填寫替代文字/);
  await alt.fill("站長的照片");
  await expect(page.getByText("草稿已儲存")).toBeVisible(SAVED);
  await page.getByRole("button", { name: "發布", exact: true }).click();
  await expect(page.getByText("已發布", { exact: true })).toBeVisible(SAVED);

  await forEachLayout(async (layout) => {
    await expect(about.getByText("第一行摘要")).toBeVisible();
    const portrait = about.getByRole("img", { name: "站長的照片" });
    await expect(portrait).toBeVisible();
    if (layout === "V9") {
      // V9 的人物圖片隨欄寬放大，要求的檔案寬度不可小於顯示寬度；原圖較小時不放大，故不比對原寬
      await expect.poll(() => portrait.evaluate((element: HTMLImageElement) => (
        Number(new URL(element.currentSrc).searchParams.get("w")) - element.clientWidth
      ))).toBeGreaterThanOrEqual(0);
    } else {
      // 圖片依顯示寬度選擇檔案，瀏覽器回報的原寬即為版面指定的 320
      await expect.poll(() => portrait.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(320);
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
  await discardPageDraft(page, "about");
});
