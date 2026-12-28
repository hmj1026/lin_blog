import { afterAll, beforeAll, expect, it } from "vitest";
import { uniqueConflictFields } from "@/lib/prisma-errors";
import { postRepositoryPrisma } from "@/modules/posts/infrastructure/prisma/post.repository.prisma";
import { securityAdminRepositoryPrisma } from "@/modules/security-admin/infrastructure/prisma/security-admin.repository.prisma";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
beforeAll(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

it("資料庫回報的唯一鍵衝突能辨識欄位", async () => {
  const role = { key: "DUPLICATE", name: "角色", permissionKeys: [] };
  const created = await securityAdminRepositoryPrisma.createRole(role);
  await expect(securityAdminRepositoryPrisma.createRole(role)).rejects.toMatchObject({ status: 409, message: "角色代稱已被使用" });

  const user = { email: "same@example.test", password: "x", roleId: created.id };
  await prisma.user.create({ data: user });
  const error = await prisma.user.create({ data: user }).catch((reason: { meta?: unknown }) => reason);
  expect(uniqueConflictFields((error as { meta?: unknown }).meta)).toEqual(["email"]);
});

it("文章代稱重複時，新增與改名都指出占用的文章", async () => {
  const post = { title: "原文章", excerpt: "摘要", content: "內容", status: "DRAFT" as const };
  await postRepositoryPrisma.create({ ...post, slug: "taken" });
  const conflict = { status: 409, message: "代稱已被使用：文章「原文章」占用此代稱，請改用其他代稱" };
  await expect(postRepositoryPrisma.create({ ...post, slug: "taken", title: "新文章" })).rejects.toMatchObject(conflict);

  const { id } = await postRepositoryPrisma.create({ ...post, slug: "other", title: "另一篇" });
  const { updatedAt } = await prisma.post.findUniqueOrThrow({ where: { id } });
  await expect(postRepositoryPrisma.updateWithVersion({
    id, expectedUpdatedAt: updatedAt, version: post, update: { ...post, slug: "taken" },
  })).rejects.toMatchObject(conflict);
  // 改名失敗時不留下版本
  expect(await prisma.postVersion.count({ where: { postId: id } })).toBe(0);
});
