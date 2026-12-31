import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { getSession } from "@/lib/auth";
import { roleHasPermission } from "@/lib/rbac";
import { auditQueries } from "@/lib/server-queries";
import AdminAuditPage from "@/app/(admin)/admin/audit/page";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ roleHasPermission: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({ auditQueries: { listAuditEvents: vi.fn(), listActorSummary: vi.fn() } }));
vi.mock("@/components/pagination", () => ({ Pagination: () => <div>活動紀錄分頁</div> }));
vi.mock("@/components/admin/csv-export-button", () => ({
  CsvExportButton: ({ href, body }: { href: string; body: object }) => <button type="button">匯出 {href} {JSON.stringify(body)}</button>,
}));

function signedIn() {
  vi.mocked(getSession).mockResolvedValue({ user: { email: "admin@example.com", roleId: "admin", permissions: [] } } as never);
  vi.mocked(roleHasPermission).mockResolvedValue(true);
}

describe("AdminAuditPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auditQueries.listActorSummary).mockResolvedValue([]);
    vi.mocked(auditQueries.listAuditEvents).mockResolvedValue({ total: 0, page: 1, pageSize: 20, totalPages: 1, items: [] });
  });

  it("缺少 audit:view 時拒絕且不查詢資料", async () => {
    vi.mocked(getSession).mockResolvedValue({ user: { email: "editor@example.com", roleId: "editor" } } as never);
    vi.mocked(roleHasPermission).mockResolvedValue(false);
    render(await AdminAuditPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText("無法存取此頁面")).toBeInTheDocument();
    expect(auditQueries.listAuditEvents).not.toHaveBeenCalled();
  });

  it("以網址條件篩選，顯示姓名、描述、等級與對象連結，原始代號收在技術細節", async () => {
    vi.mocked(getSession).mockResolvedValue({ user: { email: "admin@example.com", roleId: "admin", permissions: ["users:manage"] } } as never);
    vi.mocked(roleHasPermission).mockResolvedValue(true);
    vi.mocked(auditQueries.listAuditEvents).mockResolvedValue({ total: 21, page: 2, pageSize: 20, totalPages: 2, items: [{
      id: "event-1", actorId: "actor-1", action: "user.updated", resourceType: "user", resourceId: "user-1",
      summary: { fromRoleId: "editor", toRoleId: "admin" }, createdAt: new Date("2026-07-18T03:00:00.000Z"),
      level: "high", actorName: "小星", description: "修改使用者：角色", target: { label: "使用者「阿明」", href: "/admin/users" },
    }] });
    const query = { from: "2026-07-01", to: "2026-07-19", actor: "actor-1", type: "user", level: "high" };
    render(await AdminAuditPage({ searchParams: Promise.resolve({ ...query, page: "2" }) }));

    const period = { since: new Date("2026-06-30T16:00:00.000Z"), until: new Date("2026-07-19T15:59:59.999Z") };
    expect(auditQueries.listAuditEvents).toHaveBeenCalledWith({
      ...period, page: 2, pageSize: 20, actor: "actor-1", resource: undefined, type: "user", level: "high", permissions: ["users:manage"],
    });
    expect(auditQueries.listActorSummary).toHaveBeenCalledWith(period);
    expect(screen.getByRole("note")).toHaveTextContent("活動紀錄保存 365 天，到期後永久刪除，無法復原");
    const item = within(screen.getByRole("list", { name: "活動紀錄清單" })).getByRole("listitem");
    for (const text of ["高風險", "2026-07-18 11:00:00", "小星", "修改使用者：角色"]) expect(within(item).getByText(text)).toBeVisible();
    expect(within(item).getByRole("link", { name: "使用者「阿明」" })).toHaveAttribute("href", "/admin/users");
    const details = within(item).getByRole("group");
    expect(details).not.toHaveAttribute("open");
    expect(details).toHaveTextContent("user.updated");
    expect(item.textContent).not.toMatch(/[{}]/);
    expect(screen.getByRole("combobox", { name: "操作者" })).toHaveValue("actor-1");
    expect(screen.getByRole("combobox", { name: "內容類型" })).toHaveValue("user");
    expect(screen.getByRole("combobox", { name: "風險等級" })).toHaveValue("high");
    expect(screen.getByText("活動紀錄分頁")).toBeInTheDocument();
  });

  it("操作者摘要顯示次數，點選後保留其他條件並套用該操作者", async () => {
    signedIn();
    vi.mocked(auditQueries.listActorSummary).mockResolvedValue([
      { actorId: "actor-1", actorName: "小星", total: 12, high: 3, lastAt: new Date("2026-07-18T03:00:00.000Z") },
    ]);
    render(await AdminAuditPage({ searchParams: Promise.resolve({ from: "2026-07-01", level: "high" }) }));
    const link = within(screen.getByRole("region", { name: "操作者摘要" })).getByRole("link");
    expect(link).toHaveTextContent("小星12 次操作，高風險 3 次最近：2026-07-18 11:00:00");
    expect(link).toHaveAttribute("href", "/admin/audit?from=2026-07-01&level=high&actor=actor-1");
  });

  it("舊網址的文字條件仍有效；不認得的選項忽略", async () => {
    signedIn();
    render(await AdminAuditPage({ searchParams: Promise.resolve({ actor: "act", resource: "site", type: "x", level: "最高" }) }));
    expect(auditQueries.listAuditEvents).toHaveBeenCalledWith(expect.objectContaining({ actor: "act", resource: "site", type: undefined, level: undefined }));
    expect(screen.getByRole("combobox", { name: "操作者" })).toHaveValue("act");
    expect(screen.getByText(/對象代號包含「site」/)).toBeInTheDocument();
    expect(screen.getByText(/找不到符合條件的活動紀錄/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "清除" })).toHaveAttribute("href", "/admin/audit");
  });

  it("沒有篩選也沒有紀錄時說明目前沒有紀錄", async () => {
    signedIn();
    render(await AdminAuditPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText("目前沒有活動紀錄")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "清除" })).not.toBeInTheDocument();
  });

  it.each([[true, 1], [false, 0]])("具有匯出權限 %s 時匯出按鈕數為 %i，沿用目前篩選", async (canExport, buttons) => {
    vi.mocked(getSession).mockResolvedValue({ user: { email: "admin@example.com", roleId: "admin" } } as never);
    vi.mocked(roleHasPermission).mockImplementation(async (_role, key) => key === "audit:view" || canExport);
    vi.mocked(auditQueries.listAuditEvents).mockResolvedValue({ total: 0, page: 1, pageSize: 20, totalPages: 1, items: [] });

    render(await AdminAuditPage({ searchParams: Promise.resolve({ actor: "actor-1", page: "3" }) }));

    const found = screen.queryAllByRole("button", { name: /^匯出/ });
    expect(found).toHaveLength(buttons);
    if (buttons) expect(found[0]).toHaveTextContent('/api/admin/audit/export {"actor":"actor-1"}');
  });
});
