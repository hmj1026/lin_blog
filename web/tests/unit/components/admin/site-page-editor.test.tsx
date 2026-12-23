import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SitePageEditor } from "@/components/admin/about-editor-form";
import { sitePageSchema } from "@/modules/site-pages/schema";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/admin/post-form/content-editor-field", () => ({ ContentEditorField: () => null }));

it("可設定合作邀約搜尋資訊並發布", async () => {
  const save = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal("fetch", save);
  render(<SitePageEditor page="collaboration" initial={sitePageSchema.parse({ content: "提案" })} />);
  await userEvent.type(screen.getByLabelText("標題"), "來信");
  await userEvent.type(screen.getByLabelText("SEO 標題"), "提案方式");
  await userEvent.type(screen.getByLabelText("SEO 說明"), "合作");
  await userEvent.click(screen.getByLabelText("發布此頁"));
  await userEvent.click(screen.getByRole("button", { name: "儲存" }));
  expect(await screen.findByText("已儲存")).toBeVisible();
  expect(save.mock.calls[0][0]).toBe("/api/site-pages/collaboration");
  expect(JSON.parse(save.mock.calls[0][1].body)).toEqual({
    title: "來信", content: "提案", seoTitle: "提案方式", seoDescription: "合作", published: true,
    allowRawHtml: false, showRawHtmlToc: false,
  });
  vi.unstubAllGlobals();
});

it.each([
  { action: "取消", calls: 0 },
  { action: "仍要儲存", calls: 1 },
])("一般模式含會剝除的格式時先詢問，按「$action」送出 $calls 次", async ({ action, calls }) => {
  const save = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal("fetch", save);
  const content = '<div style="color:red">提案</div>';
  render(<SitePageEditor page="collaboration" initial={sitePageSchema.parse({ content })} />);

  await userEvent.click(screen.getByRole("button", { name: "儲存" }));
  expect(screen.getByRole("dialog", { name: "以一般模式儲存？" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "儲存中..." })).not.toBeInTheDocument();
  expect(save).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole("button", { name: action }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(save).toHaveBeenCalledTimes(calls);
  if (calls) expect(JSON.parse(save.mock.calls[0][1].body).content).toBe(content);
  expect(screen.getByRole("button", { name: "儲存" })).toBeEnabled();
  vi.unstubAllGlobals();
});
