import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { siteFilePath } from "@/lib/media/site-file";

describe("指向本站上傳檔案的連結", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.site.test/"));
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    "/api/files/up-1", "/api/files/up-1/", "https://www.site.test/api/files/up-1", "http://www.site.test/api/files/up-1",
    "https://site.test/api/files/up-1", "HTTPS://SITE.TEST/api/files/up-1?download=1", "//site.test/api/files/up-1",
  ])("%s 算本站檔案", (url) => {
    expect(siteFilePath(url)).toBe("/api/files/up-1");
  });
  it.each([
    "https://elsewhere.test/api/files/up-1", "https://cdn.site.test/api/files/up-1", "https://site.test.evil.test/api/files/up-1",
    "https://wwwsite.test/api/files/up-1", "https://site.test:8443/api/files/up-1", "ftp://site.test/api/files/up-1",
    "https://evil.test/?u=https://site.test/api/files/up-1", "https://site.test@evil.test/api/files/up-1",
    "https://site.test/api/files/up-1/source", "", undefined,
  ])("%s 不算", (url) => {
    expect(siteFilePath(url)).toBeNull();
  });
  it("站點網址不含 www 時也接受 www", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://site.test");
    expect(siteFilePath("https://www.site.test/api/files/up-1")).toBe("/api/files/up-1");
  });
});
