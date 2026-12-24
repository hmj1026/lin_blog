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
    await prisma.$transaction(ids.map((id, index) =>
      prisma.inquiryType.updateMany({ where: { id }, data: { sortOrder: (index + 1) * 10 } })
    ));
  },
};
