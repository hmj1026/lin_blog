import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostStatus, UploadVisibility, type PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { postRepositoryPrisma } from "@/modules/posts/infrastructure/prisma/post.repository.prisma";
import { uploadRepositoryPrisma } from "@/modules/media/infrastructure/prisma/upload.repository.prisma";
import { newsletterSubscriptionListRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-list.repository.prisma";

/**
 * P1 管理列表在實際 PostgreSQL 千筆資料量下的有界分頁與操作狀態契約。
 * 不以耗時判定（受執行環境影響）；查詢帶 skip／take 由各 repository 的 unit test 驗證。
 */
describe("admin management scale fixtures", () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    prisma = createTestPrismaClient();
    await truncateAll(prisma);
    await Promise.all([
      prisma.post.createMany({ data: Array.from({ length: 1_000 }, (_, index) => ({
        slug: `scale-post-${index.toString().padStart(4, "0")}`,
        title: `Scale Post ${index.toString().padStart(4, "0")}`,
        excerpt: "scale fixture",
        content: "<p>scale fixture</p>",
        status: PostStatus.DRAFT,
      })) }),
      prisma.upload.createMany({ data: Array.from({ length: 1_000 }, (_, index) => ({
        originalName: `scale-media-${index.toString().padStart(4, "0")}.jpg`,
        storageKey: `scale/media-${index.toString().padStart(4, "0")}.jpg`,
        mimeType: "image/jpeg",
        size: 1_024,
        visibility: UploadVisibility.PUBLIC,
      })) }),
      prisma.newsletterSubscription.createMany({ data: Array.from({ length: 65 }, (_, index) => ({
        name: `Scale Subscription ${index.toString().padStart(3, "0")}`,
        email: `scale-subscription-${index}@example.com`,
        status: "CONFIRMED" as const,
        confirmedAt: new Date("2026-09-05T00:00:00.000Z"),
      })) }),
    ]);
  }, 30_000);

  afterAll(async () => prisma.$disconnect());

  it("1000 篇文章仍只回傳有界頁面且跨頁狀態不重疊", async () => {
    const params = { deleted: false, sort: "created-desc" as const, pageSize: 50 };
    const first = await postRepositoryPrisma.listForAdmin({ ...params, page: 1 });
    const second = await postRepositoryPrisma.listForAdmin({ ...params, page: 2 });

    expect(first.pagination).toEqual({ page: 1, pageSize: 50, total: 1_000, totalPages: 20 });
    expect(first.data).toHaveLength(50);
    expect(second.data).toHaveLength(50);
    const firstIds = new Set(first.data.map((item) => item.id));
    expect(second.data.every((item) => !firstIds.has(item.id))).toBe(true);
  });

  it("1000 個媒體項目以資料庫分頁與總數查詢維持有界", async () => {
    const first = await uploadRepositoryPrisma.listPage({ type: "image/", page: 1, pageSize: 40 });
    const second = await uploadRepositoryPrisma.listPage({ type: "image/", page: 2, pageSize: 40 });

    expect(first).toEqual(expect.objectContaining({ total: 1_000, items: expect.any(Array) }));
    expect(first.items).toHaveLength(40);
    expect(second.items).toHaveLength(40);
    const firstIds = new Set(first.items.map((item) => item.id));
    expect(second.items.every((item) => !firstIds.has(item.id))).toBe(true);
  });

  it("多頁訂閱關係僅回傳安全欄位，總數與分頁保持穩定", async () => {
    const result = await newsletterSubscriptionListRepositoryPrisma.list({
      search: "scale-subscription", status: "CONFIRMED", page: 2, pageSize: 20,
    });

    expect(result.total).toBe(65);
    expect(result.items).toHaveLength(20);
    expect(Object.keys(result.items[0]).sort()).toEqual([
      "confirmedAt", "consentNoticeVersion", "createdAt", "email", "id", "lastUnsubscribedAt",
      "name", "placement", "requestedAt", "status",
    ]);
  });
});
