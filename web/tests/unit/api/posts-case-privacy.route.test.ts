import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/posts/[id]/route";

const state = vi.hoisted(() => ({ admin: false, post: null as unknown }));

vi.mock("@/lib/api-utils", async (original) => ({
  ...(await original<typeof import("@/lib/api-utils")>()),
  requirePermission: vi.fn(async () => (state.admin ? null : new Response(null, { status: 401 }))),
}));
vi.mock("@/lib/server-queries", () => ({
  postsQueries: { getPostById: vi.fn(async () => state.post) },
  siteSettingsQueries: { getDefault: vi.fn(async () => null) },
}));
vi.mock("@/modules/posts", () => ({ isReadablePost: () => true, isVisibleCategory: () => true, postsUseCases: {} }));
vi.mock("@/lib/auth", () => ({ getSession: vi.fn(async () => null) }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));

const caseData = {
  industryId: "c1", industry: null, brandName: "機密品牌", brandPublic: false, publishBlockedReason: null,
  metrics: [{ name: "機密指標", value: "9", period: "", basis: "", sourceNote: "機密備註", public: false }],
};
const caseInfo = { industry: null, metrics: [], brandName: null };

async function read() {
  const response = await GET(new Request("http://localhost/api/posts/p1"), { params: Promise.resolve({ id: "p1" }) });
  return { status: response.status, text: await response.text() };
}

describe("GET /api/posts/[id] 的案例資料", () => {
  beforeEach(() => {
    state.post = { id: "p1", type: "CASE", status: "PUBLISHED", categories: [], tags: [], caseInfo, caseData };
  });

  it("訪客只取得過濾後的資料", async () => {
    state.admin = false;
    const { status, text } = await read();

    expect(status).toBe(200);
    expect(text).not.toMatch(/機密|caseData|brandPublic|sourceNote/);
    expect(JSON.parse(text).data.caseInfo).toEqual(caseInfo);
  });

  it("具文章權限者取得完整資料供編輯", async () => {
    state.admin = true;

    expect(JSON.parse((await read()).text).data.caseData).toEqual(caseData);
  });
});
