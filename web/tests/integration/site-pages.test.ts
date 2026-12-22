import { expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { sitePagesUseCases } from "@/modules/site-pages";
import { mediaReferenceRepositoryPrisma as media } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";

it("合作邀約預設未發布，草稿會保護引用的媒體，發布後可讀回", async () => {
  const where = { key: "collaboration" };
  const previous = await prisma.sitePage.findUnique({ where });
  const upload = await prisma.upload.create({ data: {
    originalName: "圖.jpg", storageKey: crypto.randomUUID(), mimeType: "image/jpeg", size: 1,
  } });
  try {
    await prisma.sitePage.deleteMany({ where });
    expect((await sitePagesUseCases.getCollaboration()).published).toBe(false);
    const content = `<img src="/api/files/${upload.id}"><script>alert(1)</script>`;
    const draft = await sitePagesUseCases.updateCollaboration({ content });
    expect(draft.published).toBe(false);
    expect(draft.content).not.toContain("<script");
    expect(await media.softDeleteUploadIfUnreferenced(upload.id)).toMatchObject({
      ok: false, reason: "referenced", references: [{ resourceType: "site-page", field: "content" }],
    });
    await sitePagesUseCases.updateCollaboration({ content, published: true, title: "提案" });
    expect(await sitePagesUseCases.getCollaboration()).toMatchObject({ published: true, title: "提案" });
    await sitePagesUseCases.updateCollaboration({ content: "" });
    expect(await media.softDeleteUploadIfUnreferenced(upload.id)).toEqual({ ok: true });
    await expect(sitePagesUseCases.updateCollaboration({ content })).rejects.toThrow("媒體已被刪除");
  } finally {
    await prisma.sitePage.deleteMany({ where });
    if (previous) await prisma.sitePage.create({ data: previous });
    await prisma.upload.delete({ where: { id: upload.id } });
  }
});
