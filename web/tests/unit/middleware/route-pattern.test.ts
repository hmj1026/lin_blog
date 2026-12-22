import { describe, it, expect } from "vitest";
import { normalizeRoutePattern } from "@/lib/rate-limit-key";

describe("normalizeRoutePattern", () => {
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
