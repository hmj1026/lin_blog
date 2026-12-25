import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as exportPosts } from "@/app/api/posts/export/route";
import { parseMarkdown, unpackZip } from "@/lib/posts/markdown-archive";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

vi.mock("@/lib/api-utils", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api-utils")>(),
  requirePermission: vi.fn().mockResolvedValue(null),
}));

const db = createTestPrismaClient();
afterAll(() => db.$disconnect());

const metrics = [
  { name: "觸及：\"自然\"", value: "18.7 萬", period: "2026 上半年", basis: "平台後台", sourceNote: "內部報表", public: true },
  { name: "互動", value: "+804", period: "", basis: "", sourceNote: "", public: false },
];

const seedIndustry = () => db.industry.create({ data: { id: "cindustry0001", slug: "medical", name: "醫療服務" } });
const stored = () => db.post.findUniqueOrThrow({ where: { slug: "p" }, include: { industry: true } });
const exported = async (format: "json" | "markdown") => {
  const response = await exportPosts(new Request(`http://localhost/api/posts/export?format=${format}`) as never);
  return format === "json" ? await response.json() : unpackZip(await response.arrayBuffer());
};

describe("案例欄位的匯出與匯入（資料庫）", () => {
  beforeEach(async () => {
    await truncateAll(db);
    await seedIndustry();
  });

  it.each(["json", "markdown"] as const)("匯出 %s 後再匯入，產業、指標、品牌名稱與公開狀態不變", async (format) => {
    await postsUseCases.createPost({
      slug: "p", title: "案例", excerpt: "摘要", content: "<p>內文</p>", type: "CASE", status: "DRAFT",
      industryId: "cindustry0001", metrics, brandName: "客戶甲", brandPublic: true,
    });
    const posts = await exported(format);
    await truncateAll(db);
    await seedIndustry();

    expect(await postsUseCases.importPosts({ posts })).toMatchObject({ created: 1, errors: [] });
    expect(await stored()).toMatchObject({ type: "CASE", industry: { slug: "medical" }, metrics, brandName: "客戶甲", brandPublic: true });
  });

  it("沒有案例欄位的舊 Markdown 匯出檔仍可匯入", async () => {
    const legacy = parseMarkdown('---\ntitle: "舊案例"\nslug: "p"\nexcerpt: "摘要"\ntype: "CASE"\nstatus: "DRAFT"\n---\n\n<p>舊</p>');

    expect(await postsUseCases.importPosts({ posts: [legacy] })).toMatchObject({ created: 1, errors: [] });
    expect(await stored()).toMatchObject({ industryId: null, metrics: [], brandName: null, brandPublic: false });
  });
});
