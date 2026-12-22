import { beforeEach, describe, expect, it, vi } from "vitest";
import { cookies, draftMode } from "next/headers";
import { getSession } from "@/lib/auth";
import { canPreviewDraft, endPreview, getPreviewLayout, startPreview } from "@/lib/server/draft-preview";

vi.mock("next/headers", () => ({ draftMode: vi.fn(), cookies: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));

const jar = new Map<string, string>();
const store = {
  get: vi.fn((name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined)),
  set: vi.fn((name: string, value: string) => void jar.set(name, value)),
  delete: vi.fn((name: string) => void jar.delete(name)),
};
const mode = { isEnabled: false, enable: vi.fn(() => { mode.isEnabled = true; }), disable: vi.fn(() => { mode.isEnabled = false; }) };

/** 以指定權限登入。 */
function signIn(...permissions: string[]) {
  vi.mocked(getSession).mockResolvedValue({ user: { id: "admin", permissions } } as never);
}

describe("預覽授權", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    jar.clear();
    mode.isEnabled = false;
    vi.mocked(draftMode).mockResolvedValue(mode as never);
    vi.mocked(cookies).mockResolvedValue(store as never);
    signIn("posts:write", "settings:manage");
  });

  it("一般請求不讀取 cookie 與登入狀態，保留共用快取", async () => {
    expect(await canPreviewDraft()).toBe(false);
    expect(await getPreviewLayout()).toBeNull();
    expect(cookies).not.toHaveBeenCalled();
    expect(getSession).not.toHaveBeenCalled();
  });

  it("只開始版型預覽時看不到草稿文章", async () => {
    await startPreview("layout", "EDITORIAL");
    expect(await getPreviewLayout()).toBe("EDITORIAL");
    expect(await canPreviewDraft()).toBe(false);
  });

  it("改為預覽版型後，先前的草稿預覽隨之結束", async () => {
    await startPreview("post", "1");
    await startPreview("layout", "EDITORIAL");
    expect(await canPreviewDraft()).toBe(false);
    expect(await getPreviewLayout()).toBe("EDITORIAL");
  });

  it("只開始草稿預覽時不改變版型", async () => {
    await startPreview("post", "1");
    expect(await canPreviewDraft()).toBe(true);
    expect(await getPreviewLayout()).toBeNull();
  });

  it.each([
    ["失去權限", () => signIn("posts:write")],
    ["已登出", () => vi.mocked(getSession).mockResolvedValue(null)],
  ])("%s後不再套用版型預覽", async (_name, change) => {
    await startPreview("layout", "EDITORIAL");
    change();
    expect(await getPreviewLayout()).toBeNull();
  });

  it("忽略無法辨識的版型", async () => {
    await startPreview("layout", "UNKNOWN");
    expect(await getPreviewLayout()).toBeNull();
  });

  it("結束預覽會清除兩種預覽", async () => {
    jar.set("preview_post", "1");
    jar.set("preview_layout", "EDITORIAL");
    await endPreview();
    mode.isEnabled = true;
    expect(await getPreviewLayout()).toBeNull();
    expect(await canPreviewDraft()).toBe(false);
    expect(mode.disable).toHaveBeenCalled();
  });

  it("預覽 cookie 不可被網頁程式讀取", async () => {
    await startPreview("layout", "EDITORIAL");
    expect(store.set).toHaveBeenCalledWith(expect.any(String), "EDITORIAL", expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/" }));
  });
});
