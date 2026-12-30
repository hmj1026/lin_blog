import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { AdviceRulesForm } from "@/components/admin/traffic/advice-rules-form";
import { DEFAULT_ADVICE_RULES } from "@/modules/traffic-reports/client";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockResolvedValue(Response.json({ success: true, data: {} }));
  refresh.mockReset();
});

async function changeAndSave() {
  const user = userEvent.setup();
  render(<AdviceRulesForm initial={DEFAULT_ADVICE_RULES} />);
  const input = screen.getByRole("spinbutton", { name: /進站滿多少次才判斷/ });
  await user.clear(input);
  await user.type(input, "50");
  await user.click(screen.getByRole("button", { name: "儲存門檻" }));
  return input;
}

it("送出全部門檻並重新讀取建議", async () => {
  await changeAndSave();
  expect(fetchMock.mock.calls[0][0]).toBe("/api/admin/analytics/advice-rules");
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ ...DEFAULT_ADVICE_RULES, minSessions: 50 });
  expect(await screen.findByText(/已儲存/)).toBeInTheDocument();
  expect(refresh).toHaveBeenCalled();
});

it("儲存失敗時顯示原因並保留輸入", async () => {
  fetchMock.mockResolvedValue(Response.json({ success: false, message: "百分比請輸入 1 到 100 的整數" }, { status: 400 }));
  const input = await changeAndSave();
  expect(await screen.findByText(/百分比請輸入/)).toBeInTheDocument();
  expect(input).toHaveValue(50);
  expect(refresh).not.toHaveBeenCalled();
});
