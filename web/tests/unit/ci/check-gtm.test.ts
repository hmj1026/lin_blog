import { describe, expect, it, vi } from "vitest";
import { checkGtm } from "../../../scripts/check-gtm.mjs";

describe("檢查 GTM 是否重複設定 GA4", () => {
  const run = (request: typeof fetch) => checkGtm("GTM-ABCDEFG", "G-1234567890", request);

  it.each([["G-1234567890", 1], ["G-12345678901", 0]] as const)("容器內的完整 ID 為 %s 時回傳 %i", async (id, code) => {
    const request = vi.fn(async () => new Response(`(function(){var data={"resource":{"version":"1","tags":[{"id":"${id}"}]}};})();`));
    expect(await run(request)).toBe(code);
    expect(request).toHaveBeenCalledWith("https://www.googletagmanager.com/gtm.js?id=GTM-ABCDEFG", expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("缺少設定或格式錯誤時不連線", async () => {
    const request = vi.fn();
    expect(await checkGtm("", "G-1234567890", request)).toBe(2);
    expect(await checkGtm("GTM-ABCDEFG", "G-.*", request)).toBe(2);
    expect(request).not.toHaveBeenCalled();
  });

  it("連線失敗、非 200 或非容器內容都無法檢查", async () => {
    expect(await run(async () => { throw new Error("連線失敗"); })).toBe(2);
    expect(await run(async () => new Response("", { status: 404 }))).toBe(2);
    expect(await run(async () => new Response("<html>G-1234567890</html>"))).toBe(2);
  });
});
