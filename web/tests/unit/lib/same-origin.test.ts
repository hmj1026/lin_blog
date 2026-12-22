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
});
