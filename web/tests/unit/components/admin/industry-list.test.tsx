import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { IndustryList } from "@/components/admin/industry-list";

const items = [
  { id: "i1", name: "醫療服務", slug: "medical", enabled: true, deletedAt: null, caseCount: 2 },
  { id: "i2", name: "旅遊服務", slug: "travel", enabled: false, deletedAt: null, caseCount: 0 },
];
const fetchMock = vi.fn();
const ok = (data: unknown = {}) => new Response(JSON.stringify({ success: true, data }));
const row = (name: string) => screen.getByRole("group", { name });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => ok());
});

describe("產業清單", () => {
  it("刪除前說明受影響的案例數與還原位置", async () => {
    const user = userEvent.setup();
    render(<IndustryList items={items} />);

    await user.click(within(row("醫療服務")).getByRole("button", { name: "刪除" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("2 篇案例");
    expect(dialog).toHaveTextContent("已刪除");

    await user.click(within(dialog).getByRole("button", { name: "確認刪除" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/admin/industries/i1", { method: "DELETE" }));
  });

  it("停用後儲存，每個產業都有變更紀錄入口", async () => {
    const user = userEvent.setup();
    render(<IndustryList items={items} />);

    await user.click(within(row("醫療服務")).getByRole("checkbox", { name: "啟用" }));
    await user.click(within(row("醫療服務")).getByRole("button", { name: "儲存" }));

    const [url, init] = fetchMock.mock.calls[0];
    expect([url, init.method, JSON.parse(init.body)]).toEqual(["/api/admin/industries/i1", "PUT", { name: "醫療服務", slug: "medical", enabled: false }]);
    expect(within(row("旅遊服務")).getByRole("button", { name: "旅遊服務 變更紀錄" })).toBeVisible();
  });
});
