import { test, expect } from "@playwright/test";
import { loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

test("後台發布實戰案例後只列於案例頁，文章網址轉到案例內頁", async ({ page }) => {
  await loginAsAdmin(page);
  const slug = `case-${Date.now()}`;
  const title = `實戰案例測試 ${slug}`;
  await gotoSettled(page, "/admin/posts/new");
  await page.locator("#post-title").fill(title);
  await page.locator("#post-slug").fill(slug);
  await page.locator("#post-excerpt").fill("案例摘要");
  await page.locator(".tiptap.ProseMirror").first().fill("案例內容");
  await page.getByLabel("類型", { exact: true }).selectOption("CASE");
  await page.getByRole("radio", { name: "已發佈" }).check();
  const saved = page.waitForResponse(res => res.url().endsWith("/api/posts") && res.request().method() === "POST");
  await page.getByRole("button", { name: "儲存", exact: true }).click();
  const response = await saved;
  expect(response.ok()).toBeTruthy();
  const { data } = await response.json();
  try {
    await gotoSettled(page, "/cases");
    await expect(page.locator(`a[href="/cases/${slug}"]`)).toBeVisible();
    await gotoSettled(page, "/blog");
    await expect(page.getByText(title, { exact: true })).toHaveCount(0);
    const rss = await (await page.request.get("/feed.xml")).text();
    expect(rss).toContain("<item>");
    expect(rss).not.toContain(slug);
    await gotoSettled(page, `/blog/${slug}`);
    await expect(page).toHaveURL(new RegExp(`/cases/${slug}$`));
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
  } finally {
    await page.request.delete(`/api/posts/${data.id}`, { headers: SAME_ORIGIN });
  }
});
