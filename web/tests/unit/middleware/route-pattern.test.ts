import { describe, it, expect } from "vitest";
import { normalizeRoutePattern } from "@/lib/rate-limit-key";

describe("normalizeRoutePattern", () => {
  it.each([
    "%31%32%33",
    "%63lv0abcd1234abcd5678efgh9",
    "550e8400%2de29b%2D41d4-a716-446655440000",
  ])("全部或部分編碼的識別碼 %s 仍歸入 :id", (id) => {
    expect(normalizeRoutePattern(`/api/posts/${id}`)).toBe("/api/posts/:id");
  });

  it("靜態片段與中文代稱的不同編碼共用原本的鍵", () => {
    expect(normalizeRoutePattern("/api/%70osts")).toBe("/api/posts");
    expect(normalizeRoutePattern("/api/posts/%E4%B8%AD%e6%96%87")).toBe(
      normalizeRoutePattern("/api/posts/中文")
    );
    expect(normalizeRoutePattern("/api/posts/中文")).not.toBe(normalizeRoutePattern("/api/posts/其他"));
  });

  it("無法解碼的片段共用固定的鍵", () => {
    const keys = ["%", "%zz", "%E4%B8"].map((slug) => normalizeRoutePattern(`/api/posts/${slug}`));
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).not.toBe(normalizeRoutePattern("/api/posts/%25invalid"));
  });

  it("編碼的斜線只解碼一次，保留片段邊界", () => {
    const key = normalizeRoutePattern("/api/posts/a%2Fb");
    expect(normalizeRoutePattern("/api/posts/%61%2fb")).toBe(key);
    expect(normalizeRoutePattern("/api/posts/a/b")).not.toBe(key);
    expect(normalizeRoutePattern("/api/posts/a%252Fb")).not.toBe(key);
  });

  it("將純數字 id 片段正規化為 :id", () => {
    expect(normalizeRoutePattern("/api/posts/123")).toBe("/api/posts/:id");
    expect(normalizeRoutePattern("/api/comments/456")).toBe("/api/comments/:id");
  });

  it("將 cuid 片段正規化為 :id", () => {
    expect(normalizeRoutePattern("/api/posts/clv0abcd1234abcd5678efgh9")).toBe(
      "/api/posts/:id"
    );
  });

  it("將 uuid 片段正規化為 :id", () => {
    expect(
      normalizeRoutePattern("/api/posts/550e8400-e29b-41d4-a716-446655440000")
    ).toBe("/api/posts/:id");
  });

  it("靜態路徑維持原樣不變", () => {
    expect(normalizeRoutePattern("/api/posts")).toBe("/api/posts");
  });
});
