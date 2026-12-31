import { prisma } from "@/lib/db";
import { UploadVisibility as PrismaUploadVisibility } from "@prisma/client";
import type { UploadRepository } from "../../application/ports";
import type { UploadVisibility } from "../../domain";

function mapVisibilityToPrisma(value: UploadVisibility) {
  return value === "PRIVATE" ? PrismaUploadVisibility.PRIVATE : PrismaUploadVisibility.PUBLIC;
}

function mapVisibilityFromPrisma(value: PrismaUploadVisibility): UploadVisibility {
  return value === PrismaUploadVisibility.PRIVATE ? "PRIVATE" : "PUBLIC";
}

/** Prisma 的 contains 不會跳脫 LIKE 萬用字元。 */
const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");

function buildListWhere(params: { search?: string; type?: string; deleted?: boolean; missingAlt?: boolean }) {
  const contains = params.search && { contains: escapeLike(params.search), mode: "insensitive" as const };
  return {
    deletedAt: params.deleted ? { not: null } : null,
    AND: [
      contains ? { OR: [{ originalName: contains }, { altText: contains }] } : {},
      // 只有圖片需要替代文字
      params.missingAlt ? { mimeType: { startsWith: "image/" }, OR: [{ altText: null }, { altText: "" }] } : {},
      params.type ? { mimeType: { startsWith: params.type } } : {},
    ],
  };
}

function mapUpload(u: Awaited<ReturnType<typeof prisma.upload.findMany>>[number]) {
  return {
    id: u.id,
    originalName: u.originalName,
    storageKey: u.storageKey,
    mimeType: u.mimeType,
    size: u.size,
    visibility: mapVisibilityFromPrisma(u.visibility),
    deletedAt: u.deletedAt,
    createdAt: u.createdAt,
    altText: u.altText,
    caption: u.caption,
    width: u.width,
    height: u.height,
    source: u.sourceStorageKey && u.sourceMimeType
      ? { storageKey: u.sourceStorageKey, mimeType: u.sourceMimeType } : null,
  };
}

export const uploadRepositoryPrisma: UploadRepository = {
  async list(params) {
    const uploads = await prisma.upload.findMany({
      where: buildListWhere(params),
      orderBy: { createdAt: "desc" },
      take: params.take,
    });
    return uploads.map(mapUpload);
  },

  async listPage(params) {
    const where = buildListWhere(params);
    const [uploads, total] = await Promise.all([
      prisma.upload.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (params.page - 1) * params.pageSize, take: params.pageSize }),
      prisma.upload.count({ where }),
    ]);
    return { items: uploads.map(mapUpload), total };
  },

  async getById(id) {
    // 含已刪除：後台復原與媒體詳情需讀取已刪除上傳紀錄，公開存取由呼叫端檢查 deletedAt
    const upload = await prisma.upload.findUnique({ where: { id } });
    return upload && mapUpload(upload);
  },

  async updateMetadata(id, data) {
    const { count } = await prisma.upload.updateMany({ where: { id, deletedAt: null }, data });
    return count > 0;
  },

  async create(data) {
    return prisma.upload.create({
      data: {
        originalName: data.originalName,
        storageKey: data.storageKey,
        mimeType: data.mimeType,
        size: data.size,
        visibility: mapVisibilityToPrisma(data.visibility),
        sourceStorageKey: data.source?.storageKey,
        sourceMimeType: data.source?.mimeType,
        altText: data.altText,
        caption: data.caption,
        width: data.width,
        height: data.height,
      },
      select: { id: true },
    });
  },

  async saveDimensions(id, { width, height }) {
    await prisma.upload.updateMany({ where: { id, deletedAt: null }, data: { width, height } });
  },

  async softDelete(id) {
    return prisma.upload.update({ where: { id }, data: { deletedAt: new Date() }, select: { id: true } });
  },

  async restore(id) {
    return prisma.upload.update({ where: { id }, data: { deletedAt: null }, select: { id: true } });
  },
};
