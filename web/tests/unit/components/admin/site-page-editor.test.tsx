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
