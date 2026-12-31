import { PAGE_SWITCH_KEYS } from "@/modules/site-appearance/client";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET, PUT } from "@/app/api/site-settings/route";
import { siteSettingsQueries } from "@/lib/server-queries";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { requirePermission } from "@/lib/api-utils";
import { NextResponse } from "next/server";
import { Request } from "./helpers/same-origin-request";

vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async () => ({ actorId: "u1" }) }));
vi.mock("@/lib/server/audit-safe", () => ({
  recordAuditEventSafely: vi.fn().mockResolvedValue(true),
  changedFieldNames: (payload: unknown) =>
    payload && typeof payload === "object" && !Array.isArray(payload) ? Object.keys(payload) : [],
}));

// Mock dependencies
vi.mock("@/lib/server-queries", () => ({
  siteSettingsQueries: {
    getOrCreateDefault: vi.fn(),
  },
}));

vi.mock("@/modules/site-settings", () => ({
  siteSettingsUseCases: {
    updateDefault: vi.fn(),
  },
}));

vi.mock("@/lib/api-utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-utils")>();
  return {
    ...actual,
    requirePermission: vi.fn(),
  };
});

describe("API: /api/site-settings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("GET", () => {
    it("returns settings", async () => {
      const mockSettings = { siteName: "My Blog" };
      (siteSettingsQueries.getOrCreateDefault as any).mockResolvedValue(mockSettings);

      const response = await GET();
      const json = await response.json();

      expect(response.status).toBe(200);
      expect(json.data).toEqual(mockSettings);
    });

    it.each([false, true])("顯示「關於我」為 %s 時都不回傳關於我的文字", async (showAbout) => {
      vi.mocked(siteSettingsQueries.getOrCreateDefault).mockResolvedValue({
        siteName: "My Blog", showAbout,
        aboutTitle: "標題", aboutContent: "<p>內容</p>", aboutSeoTitle: "搜尋標題", aboutSeoDescription: "搜尋說明",
        aboutExcerpt: "摘要", aboutPortrait: "/api/files/a", aboutPortraitAlt: "站長",
      } as never);

      const { data } = await (await GET()).json();

      expect(data).toEqual({ siteName: "My Blog", showAbout });
    });
  });

  describe("PUT", () => {
    it.each(PAGE_SWITCH_KEYS)("拒絕直接修改 %s，須隨首頁草稿發布", async (field) => {
      vi.mocked(requirePermission).mockResolvedValue(null);
      const response = await PUT(new Request("http://localhost/api/site-settings", {
        method: "PUT", body: JSON.stringify({ siteName: "站名", [field]: false }),
      }));
      expect(response.status).toBe(400);
      expect((await response.json()).message).toContain("首頁草稿");
      expect(siteSettingsUseCases.updateDefault).not.toHaveBeenCalled();
    });

    it.each(["newsletterTitle", "newsletterDesc", "newsletterConfirmHint"])("修改訂閱文案 %s 同樣需要訂閱設定權限", async (field) => {
      vi.mocked(requirePermission).mockImplementation(async (key) => key === "subscribers:configure"
        ? NextResponse.json({ success: false as const, message: "Forbidden" }, { status: 403 }) : null);
      const response = await PUT(new Request("http://localhost/api/site-settings", {
        method: "PUT", body: JSON.stringify({ [field]: "文案" }),
      }));
      expect(response.status).toBe(403);
      // 同源通過，拒絕來自訂閱設定權限
      expect((await response.json()).message).toBe("Forbidden");
      expect(siteSettingsUseCases.updateDefault).not.toHaveBeenCalled();
    });

    it("requires configure permission to change acquisition through the existing settings API", async () => {
      vi.mocked(requirePermission).mockImplementation(async (key) => key === "subscribers:configure"
        ? NextResponse.json({ success: false as const, message: "Forbidden" }, { status: 403 }) : null);
      const response = await PUT(new Request("http://localhost/api/site-settings", {
        method: "PUT", body: JSON.stringify({ showNewsletter: true }),
      }));
      expect(response.status).toBe(403);
      expect((await response.json()).message).toBe("Forbidden");
      expect(siteSettingsUseCases.updateDefault).not.toHaveBeenCalled();
    });

    it("updates settings when authorized", async () => {
      (requirePermission as any).mockResolvedValue(null);
      const mockSettings = { siteName: "Updated Blog" };
      (siteSettingsUseCases.updateDefault as any).mockResolvedValue(mockSettings);

      const request = new Request("http://localhost/api/site-settings", {
        method: "PUT",
        body: JSON.stringify({ siteName: "Updated Blog" }),
      });

      const response = await PUT(request);
      const json = await response.json();

      expect(response.status).toBe(200);
      expect(json.data).toEqual(mockSettings);
      expect(siteSettingsUseCases.updateDefault).toHaveBeenCalledWith(expect.objectContaining({ siteName: "Updated Blog" }), { actorId: "u1" });
    });

    it("returns error when unauthorized", async () => {
      const errorResponse = NextResponse.json({ message: "Forbidden" }, { status: 403 });
      (requirePermission as any).mockResolvedValue(errorResponse);

      const request = new Request("http://localhost/api/site-settings", {
        method: "PUT",
        body: JSON.stringify({}),
      });

      const response = await PUT(request);
      expect(response.status).toBe(403);
    });
  });
});
