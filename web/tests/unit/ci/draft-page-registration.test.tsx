import { existsSync } from "node:fs";
import path from "node:path";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminFixedPagesPage from "@/app/(admin)/admin/pages/page";
import DraftPreviewPage from "@/app/(preview)/admin/preview/[page]/page";
import { POST as publish } from "@/app/api/page-drafts/[page]/publish/route";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { isAuditAction } from "@/modules/audit/domain/audit-actions";
import { auditTargetOf } from "@/modules/audit/domain/audit-resources";
import { sanitizeAuditSummary } from "@/modules/audit/domain/audit-summary";
import { mediaReferenceRepositoryPrisma } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";
import { DRAFT_PAGES, PAGE_DRAFT_PERMISSIONS, pageDraftUseCases, type DraftPage } from "@/modules/page-drafts";
import { revisionsUseCases } from "@/modules/revisions";
import { REVISION_FIELDS, REVISION_FIELD_LABELS } from "@/modules/revisions/fields";

/**
 * 新增有草稿流程的頁面時，必須接上所有登錄點。
 * 型別已保證的對照表仍在這裡執行一次，避免以預設值或其他頁面的名稱帶過。
 */
const db = vi.hoisted(() => ({ drafts: [] as object[], pages: [] as object[] }));
vi.mock("@/lib/db", () => {
  const none = { findMany: async () => [], findUnique: async () => null, findFirst: async () => null };
  const client = {
    post: none, siteSetting: none, siteAppearance: none, contentRevision: none, postDraft: none, postVersion: none, tool: none, toolDraft: none,
    sitePage: { ...none, findMany: async () => db.pages }, pageDraft: { ...none, findMany: async () => db.drafts },
  };
  return { prisma: { ...client, $transaction: async (fn: (tx: typeof client) => unknown) => fn(client) } };
});
vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ user: { id: "u1", email: "a@example.test", roleId: "r1", permissions: ["admin:access", "settings:manage"] } }),
}));
vi.mock("@/lib/rbac", async (original) => ({ ...await original<object>(), roleHasPermission: async () => true, roleHasAnyPermission: async () => true }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  pageDraftQueries: { get: async () => null },
  postsQueries: { listPublishedPostsPaginated: async () => ({ pagination: { total: 0 } }), listPublishedPosts: async () => [] },
  siteAppearanceQueries: {
    getLayout: async () => "EDITORIAL", getHomepage: async () => (await import("@/modules/site-appearance/domain/homepage")).DEFAULT_HOMEPAGE,
    getLayoutContent: async () => ({ layout: "EDITORIAL" }),
  },
  siteSettingsQueries: { getDefault: async () => null },
  sitePagesQueries: {
    getCollaboration: async () => ({ title: null, content: null, allowRawHtml: false, showRawHtmlToc: false, published: false }),
    getServices: async () => (await import("@/modules/site-pages/client")).servicesPageSchema.parse({}),
  },
}));
vi.mock("@/lib/server/tools-page", () => ({ listPublicTools: async () => [], hasPublishedTools: async () => false }));
vi.mock("@/components/layouts", () => ({
  LAYOUT_COMPONENTS: { EDITORIAL: { Header: () => null, Footer: () => null, Home: () => <h1>首頁</h1> } },
}));

const ORIGIN = "http://localhost";
const fixedPages = DRAFT_PAGES.filter((page) => page !== "homepage");

async function publishAudit(page: DraftPage, changedFields: string[]) {
  vi.spyOn(pageDraftUseCases, "publish").mockResolvedValue({ changedFields, publicRevision: 1 });
  const request = new Request(`${ORIGIN}/api/page-drafts/${page}/publish`, { method: "POST", headers: { origin: ORIGIN }, body: JSON.stringify({ revision: 1 }) });
  const response = await publish(request, { params: Promise.resolve({ page }) });
  expect(response.status).toBe(200);
  return vi.mocked(recordAuditEventSafely).mock.calls.at(-1)![0];
}

describe("有草稿流程的頁面都已登錄", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", ORIGIN);
    Object.assign(db, { drafts: [], pages: [] });
  });

  it.each(DRAFT_PAGES)("%s 發布後更新公開頁，並留下連到該頁的活動紀錄", async (page) => {
    const fields = [...REVISION_FIELDS[page]];
    const event = await publishAudit(page, fields);
    expect(revalidatePublicContent).toHaveBeenCalled();
    expect(isAuditAction(event.action)).toBe(true);
    // 活動紀錄保留改變的欄位名稱（上限 20 項）
    expect(sanitizeAuditSummary(event.summary, event.action).changedFields).toEqual(fields.slice(0, 20));
    expect(auditTargetOf({ ...event, summary: {} } as never, undefined, ["settings:manage"]).href).toBeTruthy();
  });

  it("各頁的發布與還原在活動紀錄中有不同的名稱，還原也連到同一頁", async () => {
    const labels = new Set<string>();
    for (const page of DRAFT_PAGES) {
      const event = await publishAudit(page, []);
      const target = auditTargetOf({ ...event, summary: {} } as never, undefined, ["settings:manage"]);
      const restored = {
        action: "revision.restored", resourceType: revisionsUseCases.getResourcePolicy(page).audit, resourceId: "default", summary: { scope: page },
      };
      expect(auditTargetOf(restored, undefined, ["settings:manage"]), page).toEqual(target);
      labels.add(target.label);
    }
    expect(labels.size).toBe(DRAFT_PAGES.length);
  });

  it.each(DRAFT_PAGES)("%s 的變更紀錄有欄位名稱，草稿權限即可還原", (page) => {
    expect(REVISION_FIELDS[page].filter((field) => !REVISION_FIELD_LABELS[field])).toEqual([]);
    expect(revisionsUseCases.getResourcePolicy(page)).toMatchObject({ permission: PAGE_DRAFT_PERMISSIONS, affectsPublic: false });
  });

  it("草稿與公開內容引用圖片時，指出是哪一頁", async () => {
    const src = "/api/files/up-1";
    db.drafts = DRAFT_PAGES.map((page) => ({ page, content: { image: src } }));
    db.pages = ["collaboration", "services"].map((key) => ({ key, content: src, ogImage: null }));
    const labels = (await mediaReferenceRepositoryPrisma.listStructuredReferences("up-1")).map(({ label }) => label);
    expect(new Set(labels).size).toBe(DRAFT_PAGES.length + 2);
    expect(labels.join()).not.toContain("undefined");
  });

  it("固定頁面都列在後台清單，並標示是否公開", async () => {
    render(await AdminFixedPagesPage());
    for (const page of fixedPages) {
      const link = screen.getAllByRole("link").find((item) => item.getAttribute("href") === `/admin/${page}`);
      expect(link, page).toBeDefined();
      expect(existsSync(path.resolve(__dirname, `../../../src/app/(admin)/admin/${page}/page.tsx`)), page).toBe(true);
      expect(within(link!.closest("li")!).getByText("前台未啟用")).toBeInTheDocument();
    }
  });

  it.each(DRAFT_PAGES)("%s 可以預覽", async (page) => {
    render(await DraftPreviewPage({ params: Promise.resolve({ page }), searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });
});
