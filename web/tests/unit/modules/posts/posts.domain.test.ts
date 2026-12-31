import { describe, it, expect } from "vitest";
import { displayedPostStatus, isReadablePost, keptPublishedAt, normalizeSlug, parseSlug, publishedAtOnSave } from "@/modules/posts/domain";

describe("posts domain", () => {
  it("displayedPostStatus() 只把時間未到的已發佈文章視為已排程", () => {
    const now = new Date("2026-07-11T00:00:00Z");
    const future = new Date("2026-07-12T00:00:00Z");
    expect(displayedPostStatus({ status: "PUBLISHED", publishedAt: future }, now)).toBe("SCHEDULED");
    expect(displayedPostStatus({ status: "PUBLISHED", publishedAt: now }, now)).toBe("PUBLISHED");
    expect(displayedPostStatus({ status: "PUBLISHED", publishedAt: null }, now)).toBe("PUBLISHED");
    expect(displayedPostStatus({ status: "DRAFT", publishedAt: future }, now)).toBe("DRAFT");
    expect(displayedPostStatus({ status: "SCHEDULED", publishedAt: null }, now)).toBe("SCHEDULED");
  });

  it("publishedAtOnSave() 只在已發布且沒有時間時填入當下的整秒", () => {
    const now = new Date("2026-07-11T00:00:00.987Z");
    const filled = new Date("2026-07-11T00:00:00Z");
    const future = new Date("2026-07-12T00:00:00Z");
    expect(publishedAtOnSave("PUBLISHED", null, now)).toEqual(filled);
    expect(publishedAtOnSave("PUBLISHED", undefined, now)).toEqual(filled);
    expect(publishedAtOnSave("PUBLISHED", future, now)).toBe(future);
    expect(publishedAtOnSave("DRAFT", null, now)).toBeNull();
    expect(publishedAtOnSave("SCHEDULED", null, now)).toBeNull();
  });

  it("keptPublishedAt() 改為排程時只沿用未來的時間，其他狀態照舊", () => {
    const now = new Date("2026-07-11T00:00:00Z");
    const [past, future] = [new Date("2026-07-10T00:00:00Z"), new Date("2026-07-12T00:00:00Z")];
    expect([past, now, future, null].map((time) => keptPublishedAt("SCHEDULED", time, now))).toEqual([null, null, future, null]);
    expect(keptPublishedAt("PUBLISHED", past, now)).toBe(past);
    expect(keptPublishedAt("DRAFT", past, now)).toBe(past);
  });

  it("normalizeSlug() trims and lowercases", () => {
    expect(normalizeSlug("  Hello-World  ")).toBe("hello-world");
  });

  it("parseSlug() rejects invalid slugs", () => {
    expect(() => parseSlug("")).toThrow();
    expect(() => parseSlug("Hello World")).toThrow();
  });

  it("isReadablePost() hides non-published unless allowDraft", () => {
    expect(isReadablePost({ status: "DRAFT", deletedAt: null, publishedAt: null }, { allowDraft: false })).toBe(false);
    expect(isReadablePost({ status: "DRAFT", deletedAt: null, publishedAt: null }, { allowDraft: true })).toBe(true);
    expect(isReadablePost({ status: "PUBLISHED", deletedAt: null, publishedAt: null }, { allowDraft: false })).toBe(true);
    expect(isReadablePost({ status: "PUBLISHED", deletedAt: new Date(), publishedAt: null }, { allowDraft: true })).toBe(false);
  });

  it("isReadablePost() hides PUBLISHED posts whose publishedAt is still in the future (public read)", () => {
    const now = new Date("2026-07-11T00:00:00Z");
    const future = new Date("2026-07-12T00:00:00Z");
    const past = new Date("2026-07-10T00:00:00Z");

    // 未到發佈時間：公開讀取不可見
    expect(isReadablePost({ status: "PUBLISHED", deletedAt: null, publishedAt: future }, { allowDraft: false, now })).toBe(false);
    // 已到發佈時間：可見
    expect(isReadablePost({ status: "PUBLISHED", deletedAt: null, publishedAt: past }, { allowDraft: false, now })).toBe(true);
    // publishedAt 為 null：視為即時公開，維持可見
    expect(isReadablePost({ status: "PUBLISHED", deletedAt: null, publishedAt: null }, { allowDraft: false, now })).toBe(true);
    // 預覽模式（allowDraft）忽略時間限制，讓後台可預覽未到時間的文章
    expect(isReadablePost({ status: "PUBLISHED", deletedAt: null, publishedAt: future }, { allowDraft: true, now })).toBe(true);
  });
});

