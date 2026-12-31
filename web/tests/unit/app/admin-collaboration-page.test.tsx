import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AdminCollaborationPage from "@/app/(admin)/admin/collaboration/page";
import { getSession } from "@/lib/auth";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { pageDraftQueries, sitePagesQueries } from "@/lib/server-queries";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ roleHasPermission: vi.fn(), roleHasAnyPermission: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  sitePagesQueries: { getCollaboration: vi.fn(async () => ({ title: "公開" })) },
  pageDraftQueries: { get: vi.fn(), publicRevision: vi.fn(async () => 7) },
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => { throw new Error(path); }),
}));
vi.mock("@/components/admin/content-editor/fixed-page-editor", () => ({
  CollaborationEditor: (props: object) => <output>{JSON.stringify(props)}</output>,
}));

const draft = { content: { title: "草稿" }, revision: 3, editorName: "小編", updatedAt: "2026-12-31T00:00:00.000Z" };

describe("合作邀約編輯頁的權限", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({ user: { roleId: "role-1", email: "a@example.test" } } as never);
    vi.mocked(pageDraftQueries.get).mockResolvedValue({ ...draft, baseRevision: 7 } as never);
  });

  it.each([true, false])("具有草稿權限時帶入公開內容與他人存的草稿（可發布：%s）", async (canPublish) => {
    vi.mocked(roleHasAnyPermission).mockResolvedValue(true);
    vi.mocked(roleHasPermission).mockResolvedValue(canPublish);
    render(await AdminCollaborationPage());
    expect(JSON.parse(screen.getByRole("status").textContent!)).toEqual({ canPublish, publicRevision: 7, initial: { title: "公開" }, draft });
    expect(roleHasAnyPermission).toHaveBeenCalledWith("role-1", ["settings:manage", "pages:draft"]);
    expect(roleHasPermission).toHaveBeenCalledWith("role-1", "settings:manage");
    expect(pageDraftQueries.get).toHaveBeenCalledWith("collaboration");
  });

  it("權限已撤回時拒絕，且不讀取內容", async () => {
    vi.mocked(roleHasAnyPermission).mockResolvedValue(false);
    render(await AdminCollaborationPage());
    expect(screen.getByRole("heading", { name: "無法存取此頁面" })).toBeInTheDocument();
    expect(sitePagesQueries.getCollaboration).not.toHaveBeenCalled();
    expect(pageDraftQueries.get).not.toHaveBeenCalled();
  });

  it("未登入時轉到登入頁", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    await expect(AdminCollaborationPage()).rejects.toThrow("/login");
  });
});
