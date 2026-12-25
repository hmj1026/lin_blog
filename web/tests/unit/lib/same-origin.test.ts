import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/lib/logger";
import { requireSameOrigin } from "@/lib/server/same-origin";

const request = (origin: string | null, site = "same-origin") =>
  new Request("https://blog.example/api/admin", {
    method: "POST",
    headers: { ...(origin ? { origin } : {}), "sec-fetch-site": site },
  });

describe("requireSameOrigin", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([
    ["本站", "https://blog.example", "same-origin", true],
    ["其他網站", "https://evil.example", "same-origin", false],
    ["沒有 Origin", null, "same-origin", false],
    ["不透明來源", "null", "same-origin", false],
    ["瀏覽器標示為跨站", "https://blog.example", "cross-site", false],
  ])("%s：允許＝%4$s", (_name, origin, site, allowed) => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://blog.example");
    expect(requireSameOrigin(request(origin, site))?.status).toBe(allowed ? undefined : 403);
  });

  it("站台網址設定錯誤時拒絕並記錄原因", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "blog.example");
    const error = vi.spyOn(logger, "error").mockImplementation(() => {});
    expect(requireSameOrigin(request("https://blog.example"))?.status).toBe(403);
    expect(error).toHaveBeenCalledWith("security.site_url_invalid", { variable: "NEXT_PUBLIC_SITE_URL" });
  });

  const message = async (response: Response | null) => (await response!.json()).message as string;

  it("拒絕時指出正確的後台網址", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://blog.example/");
    vi.spyOn(logger, "warn").mockImplementation(() => {});

    expect(await message(requireSameOrigin(request("https://www.blog.example"))))
      .toBe("請改由 https://blog.example/admin 登入後再操作");
  });

  it.each([["未設定", ""], ["無效", "blog.example"]])("站台網址%s時不猜測網址", async (_case, siteUrl) => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", siteUrl);
    vi.spyOn(logger, "warn").mockImplementation(() => {});
    vi.spyOn(logger, "error").mockImplementation(() => {});

    expect(await message(requireSameOrigin(request("https://evil.example")))).toBe("請從本站管理頁面操作");
  });

  it("來源不符時只記錄來源與預期來源", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://blog.example");
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});

    requireSameOrigin(request("https://evil.example"));

    expect(warn).toHaveBeenCalledWith("security.origin_rejected", { origin: "https://evil.example", expected: "https://blog.example" });
  });

  it("記錄的來源移除換行並截短", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://blog.example");
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    // 原生 Headers 不收換行，直接模擬讀到的值
    const hostile = `https://evil.example\r\n[ERROR] forged\u2028${"a".repeat(500)}`;

    requireSameOrigin({ url: "https://blog.example/api", headers: { get: (name: string) => (name === "origin" ? hostile : null) } } as unknown as Request);

    const { origin } = warn.mock.calls[0]![1] as { origin: string };
    expect(origin).not.toMatch(/[\r\n\u2028]/);
    expect(origin.length).toBe(200);
  });

  it("來源相符時不記錄", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://blog.example");
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});

    requireSameOrigin(request("https://blog.example"));

    expect(warn).not.toHaveBeenCalled();
  });
});
