import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { createDiscoveryUseCases } from "@/modules/discovery/application/use-cases";
import { discoveryPostsRepositoryPrisma } from "@/modules/discovery/infrastructure/prisma/discovery-posts.repository.prisma";
import { discoveryAnalyticsRepositoryPrisma } from "@/modules/discovery/infrastructure/prisma/discovery-analytics.repository.prisma";

/**
 * Task 9.1 — public discovery 端到端整合測試。
 *
 * 與 `discovery.search.repository.test.ts` / `discovery.popular.repository.test.ts` /
 * `discovery.latest.repository.test.ts` 不同：本檔案不直接呼叫單一 Prisma adapter，
 * 而是以 `createDiscoveryUseCases` 組裝「與 app 相同的真實 Prisma 讀取棧」
 * （`discoveryPostsRepositoryPrisma` + `discoveryAnalyticsRepositoryPrisma`），
 * 驗證 use case → adapter → 資料庫 → 公開 DTO 的完整資料流，而非個別 adapter 契約。
 *
 * fixture slug 一律以 `e2e-discovery-` 開頭，作為本檔案專用的識別標記，
 * 避免與其他整合測試檔（同一測試庫，序列執行）的資料混淆。
 */
describe("discovery end-to-end (real Prisma stack)", () => {
  let prisma: PrismaClient;
  const useCases = createDiscoveryUseCases({
    posts: discoveryPostsRepositoryPrisma,
    analytics: discoveryAnalyticsRepositoryPrisma,
  });

  beforeAll(() => {
    prisma = createTestPrismaClient();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await truncateAll(prisma);
  });

  async function createPost(overrides: {
    slug: string;
    title?: string;
    excerpt?: string;
    status?: "PUBLISHED" | "DRAFT" | "SCHEDULED";
    deletedAt?: Date | null;
    publishedAt?: Date | null;
  }) {
    return prisma.post.create({
      data: {
        slug: overrides.slug,
        title: overrides.title ?? overrides.slug,
        excerpt: overrides.excerpt ?? "excerpt",
        content: "content",
        status: overrides.status ?? "PUBLISHED",
        publishedAt: overrides.publishedAt ?? new Date("2026-01-01T00:00:00.000Z"),
        deletedAt: overrides.deletedAt ?? null,
      },
    });
  }

  async function createViewEvent(postId: string, slug: string, viewedAt: Date) {
    return prisma.postViewEvent.create({
      data: {
        postId,
        slug,
        viewedAt,
        ip: "127.0.0.1",
        userAgent: "test-agent",
        deviceType: "DESKTOP",
        fingerprint: `fp-${slug}-${viewedAt.getTime()}-${Math.random()}`,
      },
    });
  }

  describe("public DTO shape", () => {
    it("exposes only the minimal public fields end-to-end across search, popular and latest", async () => {
      const now = new Date("2026-02-01T00:00:00.000Z");
      const post = await createPost({
        slug: "e2e-discovery-dto-shape",
        title: "E2eDiscoveryDtoShapeMarker",
      });
      await createViewEvent(post.id, post.slug, new Date("2026-01-25T00:00:00.000Z"));

      const allowedKeys = ["type", "slug", "title", "excerpt", "coverImage", "coverImageAlt", "publishedAt", "category"].sort();

      const searchResult = await useCases.searchPublicPosts({ query: "E2eDiscoveryDtoShapeMarker" });
      if (searchResult.kind !== "results") throw new Error("expected results");
      const popularResult = await useCases.listPopularPosts({ now });
      const latestResult = await useCases.listLatestPosts();

      for (const item of [...searchResult.items, ...popularResult, ...latestResult]) {
        expect(Object.keys(item).sort()).toEqual(allowedKeys);
        expect(item).not.toHaveProperty("id");
        expect(item).not.toHaveProperty("content");
        expect(item).not.toHaveProperty("status");
        expect(item).not.toHaveProperty("deletedAt");
      }
    });
  });
});
