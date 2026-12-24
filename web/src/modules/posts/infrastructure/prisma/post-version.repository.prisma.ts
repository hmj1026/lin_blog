import type { PostVersionRepository } from "../../application/ports";
import type { PostVersionSnapshot } from "../../domain/post-version";
import { prisma } from "@/lib/db";

/** JSON 欄位只由 toPostVersion 寫入。 */
function withSnapshot<T extends { snapshot: unknown }>(version: T) {
  return { ...version, snapshot: version.snapshot as PostVersionSnapshot | null };
}

export const postVersionRepositoryPrisma: PostVersionRepository = {
  async listByPostId(postId) {
    const versions = await prisma.postVersion.findMany({
      where: { postId },
      orderBy: { createdAt: "desc" },
      include: { editor: { select: { name: true, email: true } } },
    });
    return versions.map(withSnapshot);
  },

  async getById(params) {
    const version = await prisma.postVersion.findFirst({
      where: { id: params.versionId, postId: params.postId },
      include: { editor: { select: { name: true, email: true } } },
    });
    return version && withSnapshot(version);
  },

  async create(data) {
    return prisma.postVersion.create({
      data: {
        postId: data.postId,
        title: data.title,
        excerpt: data.excerpt,
        content: data.content,
        allowRawHtml: data.allowRawHtml ?? false,
        showRawHtmlToc: data.showRawHtmlToc ?? false,
        editorId: data.editorId ?? null,
      },
      select: { id: true },
    });
  },
};

