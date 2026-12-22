import type { PostType } from "@/modules/posts/domain/post-type";

// 另有搜尋或關聯條件的 OR 時，兩組條件須放入 AND 陣列。
export function publicPostWhere(now: Date, type: PostType | "ALL" = "ARTICLE") {
  return {
    status: "PUBLISHED" as const,
    deletedAt: null,
    ...(type === "ALL" ? {} : { type }),
    OR: [{ publishedAt: null }, { publishedAt: { lte: now } }],
  };
}
