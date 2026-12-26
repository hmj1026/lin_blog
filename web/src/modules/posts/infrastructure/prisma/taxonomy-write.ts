import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { changingSlugs } from "./slug-history";
import type { SaveTaxonomyResult } from "../../application/ports";

export async function nullIfMissing<T>(write: () => Promise<T>): Promise<T | null> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return null;
    throw error;
  }
}

/** 等寫入交易回滾後再查占用者，只讀取衝突代稱的資料。 */
export async function saveTaxonomy<T>(
  kind: "category" | "tag", slug: string, write: (tx: Prisma.TransactionClient) => Promise<T | null>,
): Promise<SaveTaxonomyResult<T>> {
  try {
    const record = await nullIfMissing(() => changingSlugs(write));
    return record ? { status: "saved", record } : { status: "missing" };
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    const query = { where: { slug }, select: { name: true, deletedAt: true } } as const;
    const occupant = kind === "category" ? await prisma.category.findUnique(query) : await prisma.tag.findUnique(query);
    return occupant?.deletedAt ? { status: "duplicate", deletedOccupantName: occupant.name } : { status: "duplicate" };
  }
}
