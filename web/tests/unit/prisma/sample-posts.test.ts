import { describe, it, expect } from "vitest";
import { slugError } from "@/lib/validations/slug.schema";
import { posts } from "../../../prisma/sample-posts";

describe("範例文章", () => {
  // prisma/seed.ts 以分類與標籤的名稱作為網址代稱
  it.each([...new Set(posts.flatMap((post) => [post.slug, post.category, ...post.tags]))])(
    "「%s」可作為網址代稱",
    (slug) => {
      expect(slugError(slug)).toBeNull();
    }
  );
});
