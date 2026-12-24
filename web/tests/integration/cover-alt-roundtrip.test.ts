import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as exportPosts } from "@/app/api/posts/export/route";
import { parseMarkdown, unpackZip } from "@/lib/posts/markdown-archive";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

vi.mock("@/lib/api-utils", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api-utils")>(),
  requirePermission: vi.fn().mockResolvedValue(null),
}));

const prisma = createTestPrismaClient();
const base = { slug: "p", title: "文章", excerpt: "摘要", content: "<p>內文</p>", coverImage: "/images/a.png" };

const stored = () => prisma.post.findUniqueOrThrow({ where: { slug: "p" } });
const exported = async (format: "json" | "markdown") => {
  const response = await exportPosts(new Request(`http://localhost/api/posts/export?format=${format}`) as never);
  return format === "json" ? await response.json() : unpackZip(await response.arrayBuffer());
};

describe("封面替代文字的版本與搬移（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("建立與更新寫入，還原版本一併還原", async () => {
    const { id } = await postsUseCases.createPost({ ...base, coverImageAlt: "第一版" });
    await postsUseCases.updatePostWithVersion(id, { ...base, coverImageAlt: "第二版" });
    expect((await stored()).coverImageAlt).toBe("第二版");

    const [version] = await prisma.postVersion.findMany({ where: { postId: id } });
    expect(await postsUseCases.restorePostVersion(id, version.id)).toMatchObject({ ok: true });
    expect((await stored()).coverImageAlt).toBe("第一版");
  });

  it.each([
    ["封面沒換時保留目前的文字", "/images/a.png", "目前"],
    ["封面換過時清空，避免描述另一張圖", "/images/old.png", null],
  ])("還原沒有此欄位的舊版本：%s", async (_name, coverImage, expected) => {
    const { id } = await postsUseCases.createPost({ ...base, coverImageAlt: "目前" });
    const version = await prisma.postVersion.create({
      data: {
        postId: id, title: "舊", excerpt: "舊", content: "<p>舊</p>",
        snapshot: {
          slug: "p", coverImage, readingTime: null, featured: false, seoTitle: null, seoDescription: null, ogImage: null,
          categories: [], tags: [],
        },
      },
    });

    expect(await postsUseCases.restorePostVersion(id, version.id)).toMatchObject({ ok: true });
    expect(await stored()).toMatchObject({ coverImage, coverImageAlt: expected });
  });

  it.each(["json", "markdown"] as const)("匯出 %s 後再匯入保留封面替代文字", async (format) => {
    await postsUseCases.createPost({ ...base, coverImageAlt: "山景：\"清晨\"" });
    const posts = await exported(format);
    await truncateAll(prisma);

    expect(await postsUseCases.importPosts({ posts })).toMatchObject({ created: 1, errors: [] });
    expect((await stored()).coverImageAlt).toBe("山景：\"清晨\"");
  });

  it("沒有此欄位的舊匯出檔仍可匯入", async () => {
    const legacy = parseMarkdown('---\ntitle: "舊"\nslug: "p"\nexcerpt: "摘要"\ncoverImage: "/images/a.png"\n---\n\n<p>舊</p>');

    expect(await postsUseCases.importPosts({ posts: [legacy] })).toMatchObject({ created: 1, errors: [] });
    expect((await stored()).coverImageAlt).toBeNull();
  });

  it("超過上限的封面替代文字不匯入", async () => {
    const result = await postsUseCases.importPosts({ posts: [{ ...base, coverImageAlt: "字".repeat(121) }] });

    expect(result).toMatchObject({ created: 0 });
    expect(result.errors[0]).toContain("封面替代文字最多 120 字");
  });
});
