import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "@/app/api/uploads/[id]/route";
import { GET } from "@/app/api/uploads/route";
import { mediaUseCases } from "@/modules/media";
import { getSession } from "@/lib/auth";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { sanitizeAuditSummary } from "@/modules/audit/domain/audit-summary";

vi.mock("@/lib/server/audit-safe", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/server/audit-safe")>(),
  recordAuditEventSafely: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/modules/media", () => ({
  mediaUseCases: { listUploadsPage: vi.fn(), updateUploadMetadata: vi.fn() },
}));
vi.mock("@/env", () => ({ env: { UPLOAD_MAX_FILE_SIZE_MB: 5 } }));

const ORIGIN = "http://localhost:3000";
const context = { params: Promise.resolve({ id: "u1" }) };
const session = (permissions: string[]) => ({ user: { id: "editor", roleId: "r", permissions } });
const put = (body: unknown, origin = ORIGIN) => PUT(new Request(`${ORIGIN}/api/uploads/u1`, {
  method: "PUT", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body),
}), context);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", ORIGIN);
  vi.mocked(getSession).mockResolvedValue(session(["admin:access", "uploads:write"]) as never);
  vi.mocked(mediaUseCases.updateUploadMetadata).mockResolvedValue({ ok: true });
});

describe("PUT /api/uploads/[id]", () => {
  it("儲存替代文字與說明，稽核只記欄位名", async () => {
    const response = await put({ altText: " 山景 ", caption: "清晨的山" });

    expect(response.status).toBe(200);
    expect(mediaUseCases.updateUploadMetadata).toHaveBeenCalledWith("u1", { altText: "山景", caption: "清晨的山" });
    expect(recordAuditEventSafely).toHaveBeenCalledWith({
      action: "media.updated", resourceType: "upload", resourceId: "u1", summary: { changedFields: ["altText", "caption"] },
    });
    expect(sanitizeAuditSummary({ changedFields: ["altText", "caption"] }, "media.updated"))
      .toEqual({ changedFields: ["altText", "caption"] });
  });

  it.each([
    ["沒有 uploads:write", ["admin:access", "pages:draft"], ORIGIN],
    ["跨站來源", ["admin:access", "uploads:write"], "https://evil.example"],
  ])("%s時拒絕且不寫入", async (_name, permissions, origin) => {
    vi.mocked(getSession).mockResolvedValue(session(permissions) as never);

    expect((await put({ altText: "x" }, origin)).status).toBe(403);
    expect(mediaUseCases.updateUploadMetadata).not.toHaveBeenCalled();
  });

  it.each([
    ["替代文字超過 120 字", { altText: "字".repeat(121) }],
    ["說明超過 500 字", { caption: "字".repeat(501) }],
    ["型別錯誤", { altText: 1 }],
    ["沒有任何欄位", {}],
  ])("%s時回 400", async (_name, body) => {
    expect((await put(body)).status).toBe(400);
    expect(mediaUseCases.updateUploadMetadata).not.toHaveBeenCalled();
  });

  it("已刪除或不存在的媒體回 404，不留稽核", async () => {
    vi.mocked(mediaUseCases.updateUploadMetadata).mockResolvedValue({ ok: false });

    expect((await put({ altText: "x" })).status).toBe(404);
    expect(recordAuditEventSafely).not.toHaveBeenCalled();
  });
});

describe("GET /api/uploads", () => {
  it("沒有 uploads:write 時拒絕讀取媒體清單", async () => {
    vi.mocked(getSession).mockResolvedValue(session(["admin:access", "pages:draft"]) as never);

    expect((await GET(new Request(`${ORIGIN}/api/uploads`) as never)).status).toBe(403);
    expect(mediaUseCases.listUploadsPage).not.toHaveBeenCalled();
  });

  it("可只列出沒有替代文字的圖片", async () => {
    vi.mocked(mediaUseCases.listUploadsPage).mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 1 } as never);

    await GET(new Request(`${ORIGIN}/api/uploads?missingAlt=true`) as never);

    expect(mediaUseCases.listUploadsPage).toHaveBeenCalledWith(expect.objectContaining({ missingAlt: true }));
  });
});
