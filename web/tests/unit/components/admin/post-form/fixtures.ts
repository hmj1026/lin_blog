/** AdminPostForm 測試共用的資料與 fetch 替身。 */
import { vi } from "vitest";

export const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

export const mockInitial = {
  slug: "",
  title: "",
  excerpt: "",
  content: "",
  type: "ARTICLE" as const,
  status: "DRAFT" as const,
  featured: false,
  allowRawHtml: false,
  categoryIds: [],
  tagIds: [],
  coverImage: null,
  readingTime: null,
  publishedAt: null,
  seoTitle: null,
  seoDescription: null,
  seoKeywords: null,
  ogImage: null,
};

export const mockCategories = [{ id: "cat1", name: "Tech", slug: "tech" }];
export const mockTags = [{ id: "tag1", name: "React", slug: "react" }];
