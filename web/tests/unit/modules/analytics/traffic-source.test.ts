import { describe, expect, it } from "vitest";
import { describeGa4Source, describeTrafficSource, resolveTrafficSource, stripReferrer } from "@/modules/analytics/domain/traffic-source";

const resolve = (referrer: string, search = "") => resolveTrafficSource({ referrer, search }, ["blog.example.com"]);

describe("resolveTrafficSource", () => {
  it.each([
    ["", "direct"],
    ["不是網址", "direct"],
    ["https://blog.example.com/post", "internal"],
    ["https://www.blog.example.com/", "internal"],
    ["https://www.google.com/", "google"],
    ["https://www.google.co.jp/search", "google"],
    ["android-app://com.google.android.googlequicksearchbox/", "google"],
    ["https://gemini.google.com/", "gemini"],
    ["https://chatgpt.com/", "chatgpt"],
    ["https://l.facebook.com/", "facebook"],
    ["https://www.threads.com/", "threads"],
    ["https://www.threads.net/", "threads"],
    ["https://liff.line.me/", "line"],
    ["https://t.co/abc", "x"],
    ["https://news.example.net/story", "news.example.net"],
    // 網域邊界：部分字串命中不得誤判
    ["https://notgoogle.com/x", "notgoogle.com"],
    ["https://google.evil.example/x", "google.evil.example"],
  ])("上一頁 %s 判為 %s", (referrer, expected) => {
    expect(resolve(referrer)).toBe(expected);
  });

  it("依 UTM、點擊識別碼、上一頁的順序判斷", () => {
    expect(resolve("https://www.google.com/", "?utm_source=LINE&fbclid=1")).toBe("line");
    expect(resolve("https://www.google.com/", "?fbclid=1")).toBe("facebook");
    expect(resolve("https://l.instagram.com/", "?fbclid=1")).toBe("instagram");
    expect(resolve("", "?gclid=1")).toBe("google-ads");
    expect(resolve("https://www.google.com/", "?utm_source=&page=2")).toBe("google");
  });

  it("UTM 的常見別名合併為同一來源，其他值保留並限制長度", () => {
    expect(resolve("", "?utm_source=fb")).toBe("facebook");
    expect(resolve("", "?utm_source=chatgpt.com")).toBe("chatgpt");
    expect(resolve("", "?utm_source=Partner%20News")).toBe("partner news");
    expect(resolve("", `?utm_source=${"a".repeat(500)}`)).toHaveLength(100);
  });

  it.each(["%00partner", "name%40example.com", "%E7%AB%99%E5%85%A7", "others"])("不接受的 UTM 值 %s 改看上一頁", (value) => {
    expect(resolve("https://www.google.com/", `?utm_source=${value}`)).toBe("google");
  });

  it.each(["http://internal/", "javascript:alert(1)", "file:///etc/hosts"])("不是公開網站的上一頁 %s 視為直接造訪", (referrer) => {
    expect(resolve(referrer)).toBe("direct");
  });

  it("自訂的 UTM 不能冒充站內、直接造訪或未記錄", () => {
    expect(resolve("https://www.google.com/", "?utm_source=unrecorded")).toBe("google");
    expect(resolve("https://www.google.com/", "?utm_source=internal")).toBe("google");
    expect(resolve("https://www.google.com/", "?utm_source=direct")).toBe("google");
  });
});

describe("describeTrafficSource", () => {
  it.each([
    ["facebook", "Facebook"], ["direct", "直接造訪"], ["internal", "站內"], ["google-ads", "Google 廣告"],
    ["news.example.net", "news.example.net"], [null, "未記錄來源"],
  ])("%s 顯示為 %s", (source, label) => {
    expect(describeTrafficSource(source)).toBe(label);
  });
});

describe("stripReferrer", () => {
  it.each([
    ["https://user:secret@example.com/a?q=1#b", "https://example.com/a"],
    ["android-app://com.google.android.gm/", "android-app://com.google.android.gm/"],
    ["javascript:alert(1)", null],
    ["", null],
  ])("%s 保存為 %s", (referrer, expected) => {
    expect(stripReferrer(referrer)).toBe(expected);
  });
});

describe("describeGa4Source", () => {
  it.each([
    ["google / organic", "Google"],
    ["m.facebook.com / referral", "Facebook"],
    ["chatgpt.com / ai-assistant", "ChatGPT"],
    ["(direct) / (none)", "直接造訪"],
    ["(not set)", "未知來源"],
    ["", "未知來源"],
    ["partner.example.com / referral", "partner.example.com"],
  ])("%s 顯示為 %s", (sourceMedium, label) => {
    expect(describeGa4Source(sourceMedium)).toBe(label);
  });
});
