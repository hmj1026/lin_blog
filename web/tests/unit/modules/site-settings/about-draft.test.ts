import { afterEach, describe, expect, it, vi } from "vitest";
import * as pipeline from "@/lib/content-pipeline";
import { parseAboutDraft, parsePublishableAbout } from "@/modules/site-settings/application/about-draft";

const raw = (aboutContent: string) => ({ aboutTitle: "關於", aboutContent, aboutAllowRawHtml: true, aboutShowRawHtmlToc: false });

describe("關於我草稿清理", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    "<h2><body </h2><h3>x</h3>",
    "<h2><body </h2><h3>x</h3><h2><body </h2>",
    "<p>正常內容</p>",
  ])("儲存的結果再清理不會改變，之後可以發布：%s", (content) => {
    const saved = parseAboutDraft(raw(content));
    expect(pipeline.sanitizeContentByMode(saved.aboutContent, true)).toBe(saved.aboutContent);
    expect(parsePublishableAbout(saved)).toEqual(saved);
  });

  it("超過次數仍不穩定時以中文訊息拒絕儲存", () => {
    const sanitize = vi.spyOn(pipeline, "sanitizeContentByMode").mockImplementation((content) => `${content}.`);
    expect(() => parseAboutDraft(raw("x"))).toThrow(expect.objectContaining({ status: 400, message: expect.stringContaining("無法整理") }));
    expect(sanitize.mock.calls.length).toBeLessThanOrEqual(6);
  });
});
