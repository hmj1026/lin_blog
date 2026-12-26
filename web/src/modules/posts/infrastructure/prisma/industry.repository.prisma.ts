import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withRevision } from "@/modules/revisions/record";
import type { IndustryRepository, SaveIndustryResult } from "../../application/ports";

const select = {
  id: true, slug: true, name: true, enabled: true, deletedAt: true,
  _count: { select: { posts: { where: { deletedAt: null, type: "CASE" } } } },
} satisfies Prisma.IndustrySelect;

function toRecord({ _count, ...industry }: Prisma.IndustryGetPayload<{ select: typeof select }>) {
  return { ...industry, caseCount: _count.posts };
}

/** 網址參數的唯一約束衝突轉為固定結果。 */
async function save(write: () => Promise<SaveIndustryResult>): Promise<SaveIndustryResult> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { status: "duplicate" };
    throw error;
  }
}

export const industryRepositoryPrisma: IndustryRepository = {
  async list() {
    // 含已刪除：後台產業列表需顯示已刪除項目供復原
    const rows = await prisma.industry.findMany({ select, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
    return rows.map(toRecord);
  },

  create(data) {
    return save(async () => {
      // 含已刪除：取全部既有最大 sortOrder 避免排序衝突
      const last = await prisma.industry.aggregate({ _max: { sortOrder: true } });
      const row = await prisma.industry.create({ data: { ...data, sortOrder: (last._max.sortOrder ?? 0) + 10 }, select });
      return { status: "saved", record: toRecord(row) };
    });
  },

  update(id, data, revision) {
    return save(() => prisma.$transaction((tx) => withRevision<SaveIndustryResult>(tx, { resource: "industry", id, ...revision }, () => (
      tx.industry.findFirst({ where: { id, deletedAt: null }, select: { slug: true, name: true, enabled: true } })
    ), async () => {
      const { count } = await tx.industry.updateMany({ where: { id, deletedAt: null }, data });
      if (count === 0) return { status: "missing" };
      // 含已刪除：剛完成 deletedAt: null 更新後以 id 回讀最新紀錄
      return { status: "saved", record: toRecord(await tx.industry.findUniqueOrThrow({ where: { id }, select })) };
    })));
  },

  async setDeleted(id, deletedAt) {
    const { count } = await prisma.industry.updateMany({
      where: { id, deletedAt: deletedAt ? null : { not: null } },
      data: { deletedAt },
    });
    return count > 0;
  },

  async reorder(ids) {
    // 一律依 id 順序取得列鎖，兩個不同順序的排序同時進行也不會互相等待
    const changes = ids.map((id, index) => ({ id, sortOrder: (index + 1) * 10 })).sort((a, b) => a.id.localeCompare(b.id));
    await prisma.$transaction(changes.map(({ id, sortOrder }) => prisma.industry.updateMany({ where: { id }, data: { sortOrder } })));
  },
};
