import { prisma } from "@/lib/db";

export async function isCollaborationPublished(): Promise<boolean> {
  const page = await prisma.sitePage.findUnique({ where: { key: "collaboration" }, select: { published: true } });
  return page?.published ?? false;
}

export async function isContactPublished(): Promise<boolean> {
  const settings = await prisma.siteSetting.findUnique({ where: { key: "default" }, select: { showContact: true } });
  return settings?.showContact ?? false;
}
