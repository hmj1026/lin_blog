import type { PrismaClient } from "@prisma/client";

const TYPES = {
  project: { name: "接案合作", sortOrder: 10, fieldGroup: "PROJECT" },
  lecture: { name: "講課邀約", sortOrder: 20, fieldGroup: "LECTURE" },
  experience: { name: "日常體驗合作", sortOrder: 30, fieldGroup: "EXPERIENCE" },
} as const;

export async function prepareInquiryTypes(prisma: PrismaClient, slugs: (keyof typeof TYPES)[]) {
  // 包含已停用或軟刪除的類型，以便測試後還原原值。
  const originals = await prisma.inquiryType.findMany({ where: { slug: { in: slugs } } });
  await prisma.$transaction(slugs.map((slug) => {
    const data = { slug, ...TYPES[slug], enabled: true, deletedAt: null };
    return prisma.inquiryType.upsert({ where: { slug }, create: data, update: data });
  }));
  return async () => {
    for (const slug of slugs) {
      const original = originals.find((type) => type.slug === slug);
      if (original) await prisma.inquiryType.update({ where: { slug }, data: original });
      else await prisma.inquiryType.delete({ where: { slug } });
    }
  };
}
