import { prisma } from "@/lib/db";
import { firstContentImage, type CaseCover } from "../../domain/case-cover";

/** 讀取指定內容的第一張內文圖；沒有圖的不在結果中。清單為空時不查詢。 */
export async function readContentCovers(ids: string[]): Promise<Map<string, CaseCover>> {
  if (!ids.length) return new Map();
  const posts = await prisma.post.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, content: true } });
  return new Map(posts.flatMap(({ id, content }) => {
    const cover = firstContentImage(content);
    return cover ? [[id, cover] as const] : [];
  }));
}
