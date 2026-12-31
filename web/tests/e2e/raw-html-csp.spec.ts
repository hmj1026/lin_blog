import { createPrismaClient } from "../../src/lib/prisma-client";
import { expect, test } from "@playwright/test";
import { loadDatabaseUrl } from "./helpers/db";
import { readBoxes } from "./helpers/layout";
import { gotoSettled } from "./helpers/streaming";

/**
 * 直接寫入資料庫、未經消毒的原始 HTML（模擬較早版本已存下的內容），
 * 在公開頁上仍不可執行指令碼與事件屬性，因此無法要求父頁面導頁；系統的目錄、連結與高度調整照常運作。
 * CSP 不擋 `meta refresh`：內嵌框本身仍可能被內容導向別處，父頁面不受影響（sandbox 不允許）。
 */
const prisma = createPrismaClient(loadDatabaseUrl());
const slug = `raw-csp-${Date.now()}`;

/** 一旦執行就留下記號，並要求父頁面導到站外。 */
const attack = (name: string) =>
  `document.documentElement.setAttribute('data-ran-${name}','1');parent.postMessage({type:'raw-html-frame:navigate',href:'https://example.com/owned'},'*')`;

const CONTENT = `<p id="first">已存的內容</p>
<script>${attack("script")}</script>
<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="" onload="${attack("onload")}">
<img src="/no-such-image.png" alt="" onerror="${attack("onerror")}">
<details open ontoggle="${attack("ontoggle")}"><summary>摘要</summary>內容</details>
<iframe srcdoc="<script>parent.parent.postMessage('x','*')</script>"></iframe>
<p><a id="scripted" href="javascript:${attack("href")}">指令碼連結</a></p>
<p><a id="external" href="https://example.com/next">站外連結</a></p>
<h2>第一章</h2>
<div style="height: 1600px"></div>
<h2>第二章</h2>
<p>結尾</p>`;

test.beforeAll(async () => {
  await prisma.post.create({
    data: {
      slug, title: "已存的原始 HTML", excerpt: "摘要", content: CONTENT, allowRawHtml: true, showRawHtmlToc: true,
      status: "PUBLISHED", publishedAt: new Date(Date.now() - 60_000),
    },
  });
});

test.afterAll(async () => {
  await prisma.post.update({ where: { slug }, data: { deletedAt: new Date() } });
  await prisma.$disconnect();
});

test("已存的指令碼與事件屬性在公開頁不執行、父頁面不被導走，系統功能正常", async ({ page }) => {
  await page.route("https://example.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<p>站外</p>" }));
  await gotoSettled(page, `/blog/${slug}`);
  const iframe = page.locator("iframe[title='post-content']");
  const frame = page.frameLocator("iframe[title='post-content']");
  await expect(frame.locator("#first")).toBeVisible({ timeout: 15_000 });

  // 高度超過預設的 600px，代表系統指令碼有執行
  await expect.poll(async () => (await iframe.evaluate((el) => el.getBoundingClientRect().height)), { timeout: 15_000 })
    .toBeGreaterThan(1600);
  await frame.locator("#scripted").click();

  await page.getByRole("navigation", { name: "目錄" }).getByRole("button", { name: "第二章" }).click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  // 等平滑捲動到位（父頁面預留 80px 給 header），否則下面的點擊會落在移動中的位置。
  // readBoxes 等到連續兩次讀值相同。內嵌框內量到的是框內座標，加上框在主視窗的位置才看得出父頁面的捲動
  const chapter = frame.getByRole("heading", { name: "第二章" });
  await expect.poll(async () => {
    const { container } = await readBoxes({ container: iframe });
    const { heading } = await readBoxes({ heading: chapter });
    return container.y + heading.y;
  }).toBeCloseTo(80, -1);

  const ran = await frame.locator("html").evaluate((el) => el.getAttributeNames().filter((name) => name.startsWith("data-ran-")));
  expect(ran).toEqual([]);
  expect(new URL(page.url()).pathname).toBe(`/blog/${slug}`);

  await frame.locator("#external").click();
  await expect(page).toHaveURL("https://example.com/next");
});
