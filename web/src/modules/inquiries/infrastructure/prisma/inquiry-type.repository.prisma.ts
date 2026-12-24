import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { InquiryTypeRepository, SaveTypeResult } from "../../application/ports";

const select = {
  id: true, slug: true, name: true, hint: true, sortOrder: true, enabled: true, deletedAt: true,
} satisfies Prisma.InquiryTypeSelect;

/** 網址參數的唯一約束衝突轉為固定結果。 */
async function save(write: () => Promise<SaveTypeResult>): Promise<SaveTypeResult> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { status: "duplicate" };
    throw error;
  }
}

export const inquiryTypeRepositoryPrisma: InquiryTypeRepository = {
  list() {
    return prisma.inquiryType.findMany({ select, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  },

  create(data) {
    return save(async () => ({ status: "saved", record: await prisma.inquiryType.create({ data, select }) }));
  },

  update(id, data) {
    return save(async () => {
      const { count } = await prisma.inquiryType.updateMany({ where: { id, deletedAt: null }, data });
      if (count === 0) return { status: "missing" };
      return { status: "saved", record: await prisma.inquiryType.findUniqueOrThrow({ where: { id }, select }) };
    });
  },

  async setDeleted(id, deletedAt) {
    const { count } = await prisma.inquiryType.updateMany({
      where: { id, deletedAt: deletedAt ? null : { not: null } },
      data: { deletedAt },
    });
    return count > 0;
  },

  async reorder(ids) {
    // 一律依 id 順序取得列鎖，兩個不同順序的排序同時進行也不會互相等待
    const changes = ids.map((id, index) => ({ id, sortOrder: (index + 1) * 10 })).sort((a, b) => a.id.localeCompare(b.id));
    await prisma.$transaction(changes.map(({ id, sortOrder }) =>
      prisma.inquiryType.updateMany({ where: { id }, data: { sortOrder } })
    ));
  },
};
