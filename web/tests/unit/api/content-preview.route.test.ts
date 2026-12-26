import { expect, it, vi } from "vitest";
import { POST } from "@/app/api/content/preview/route";
import { Request } from "./helpers/same-origin-request";

const session = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ getSession: session }));

function preview(html: unknown, permissions = ["posts:write"]) {
  session.mockResolvedValueOnce({ user: { roleId: "editor", permissions: ["admin:access", ...permissions] } });
  return POST(new Request("https://example.org/api/content/preview", {
    method: "POST", body: JSON.stringify({ html }),
  }));
}

it("未登入回傳 401，缺少編輯權限回傳 403", async () => {
  session.mockResolvedValueOnce(null);
  expect((await POST(new Request("https://example.org"))).status).toBe(401);
  expect((await preview("內容", [])).status).toBe(403);
});

it("拒絕錯誤型別、空白與超長內容", async () => {
  expect((await preview(1)).status).toBe(400);
  expect((await preview(" ")).status).toBe(400);
  expect((await preview("字".repeat(1_000_001))).status).toBe(413);
});

it.each(["settings:manage", "posts:write", "pages:draft"])("%s 可預覽，移除腳本並產生目錄且禁止快取", async key => {
  const response = await preview("<h2>標題</h2><script>alert(1)</script>", [key]);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  const { html, tocItems } = (await response.json()).data;
  expect(html).not.toContain("<script");
  expect(tocItems[0].text).toBe("標題");
});
