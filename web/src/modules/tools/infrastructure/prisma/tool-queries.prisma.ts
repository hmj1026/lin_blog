import { prisma } from "@/lib/db";

export const toolQueriesPrisma = {
  list: () => prisma.tool.findMany({
    where: { published: true, deletedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  }),
  hasPublished: async () => (await prisma.tool.findFirst({
    where: { published: true, deletedAt: null }, select: { id: true },
  })) !== null,
  getBySlug: (slug: string) =>prisma.tool.findFirst({
    where: { slug, published: true, deletedAt: null },
  }),
  listFormerSlugs: () => prisma.toolSlugHistory.findMany({
    where: { tool: { published: true, deletedAt: null } },
    select: { slug: true, tool: { select: { slug: true } } },
  }),
};
