import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as confirm } from "@/app/api/newsletter/confirm/route";
import { POST as unsubscribe } from "@/app/api/newsletter/unsubscribe/route";
import { handleApiError } from "@/lib/api-utils";
import { adminUserCreateSchema } from "@/lib/validations/admin-user.schema";
import { newsletterUseCases } from "@/modules/newsletter";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/modules/newsletter", () => ({
  newsletterUseCases: {
    confirm: vi.fn().mockResolvedValue({ status: "confirmed" }),
    unsubscribe: vi.fn().mockResolvedValue({ status: "unsubscribed" }),
  },
}));

it("管理員輸入錯誤依欄位順序合併並回傳 400", async () => {
  const result = adminUserCreateSchema.safeParse({ email: "bad", password: [], roleId: "bad" });
  const response = handleApiError(result.error);
  expect([response.status, await response.json()]).toEqual([400, {
    success: false,
    message: "Invalid email; Expected string, received array; Invalid cuid",
  }]);
});

describe.each([
  [confirm, newsletterUseCases.confirm, "確認連結無效或已逾期，請重新申請"],
  [unsubscribe, newsletterUseCases.unsubscribe, "管理連結無效或已逾期，請重新申請"],
] as const)("%s", (post, action, message) => {
  beforeEach(() => vi.clearAllMocks());

  /** 透過 JSON 模擬缺欄位與未知欄位。 */
  function submit(token: unknown) {
    return post(new Request("https://example.org", {
      method: "POST",
      body: JSON.stringify({ token, extra: true }),
    }));
  }

  it("去除空白後接受 512 字元，只傳遞權杖", async () => {
    const token = "a".repeat(512);
    const response = await submit(` ${token} `);
    expect(response.status).toBe(200);
    expect(action).toHaveBeenCalledWith({ token });
  });

  it.each([null, undefined, 42, "  ", "a".repeat(513)])("拒絕權杖 %# 並保留錯誤全文", async token => {
    const response = await submit(token);
    expect([response.status, await response.json()]).toEqual([400, { success: false, message }]);
    expect(action).not.toHaveBeenCalled();
  });
});
