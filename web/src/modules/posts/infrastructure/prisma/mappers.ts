import { isPostType, type PostType } from "../../domain/post-type";
import type { PostType as PrismaPostType } from "@prisma/client";
import type { PostStatus } from "../../domain";
import type { PostStatus as PrismaPostStatus } from "@prisma/client";

export function mapPostStatusFromPrisma(status: string): PostStatus {
  if (status === "DRAFT" || status === "PUBLISHED" || status === "SCHEDULED") return status;
  throw new Error(`Unknown PostStatus: ${status}`);
}

export function mapPostStatusToPrisma(status: PostStatus): PrismaPostStatus {
  return status;
}

export function mapPostTypeFromPrisma(type: PrismaPostType): PostType {
  if (isPostType(type)) return type;
  throw new Error(`未知的文章類型：${type}`);
}

export function mapPostTypeToPrisma(type: PostType): PrismaPostType {
  return type;
}
