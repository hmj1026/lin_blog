import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toFrontendPost, type PostWithRelations } from "@/lib/frontend/post";

describe("文章顯示日期", () => {
  // 正式容器跑 UTC
  beforeEach(() => vi.stubEnv("TZ", "UTC"));
  afterEach(() => vi.unstubAllEnvs());

  it("台北凌晨發布的文章顯示台北當天，不是前一天", () => {
    const publishedAt = new Date("2026-12-25T00:30:00+08:00");
    const post = { publishedAt, createdAt: publishedAt, tags: [], categories: [] } as unknown as PostWithRelations;

    expect(toFrontendPost(post).date).toBe("2026-12-25");
  });
});
