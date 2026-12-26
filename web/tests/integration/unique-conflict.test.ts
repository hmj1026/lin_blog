import { afterAll, beforeAll, expect, it } from "vitest";
import { uniqueConflictFields } from "@/lib/prisma-errors";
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
