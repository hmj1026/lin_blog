import { afterEach, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RevisionHistory } from "@/components/admin/revision-history";

afterEach(() => vi.unstubAllGlobals());

const revision = { id: 7, kind: "UPDATE", actor: "小編", createdAt: "2026-12-24T00:00:00.000Z" };
const ok = (data: unknown) => Response.json({ success: true, data });

/** 開啟紀錄、展開唯一一筆並按下還原。 */
async function openRestore(exists: boolean, ...restoreResponses: Response[]) {
  const send = vi.fn()
    .mockResolvedValueOnce(ok([revision]))
    .mockResolvedValueOnce(ok({ ...revision, changes: [{ label: "標題", revision: "舊", current: "新" }] }));
  for (const response of restoreResponses) send.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", send);
  const user = userEvent.setup();
  render(<RevisionHistory resource="about" name="關於我" unsaved={false} draft={{ exists }} onReload={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "關於我 變更紀錄" }));
  await user.click(await screen.findByRole("button", { name: /^檢視/ }));
  await user.click(await screen.findByRole("button", { name: "還原成這個內容" }));
  return { send, user, dialog: screen.getByRole("dialog", { name: "確認還原" }) };
}

it("已有草稿時先說明會被取代，確認後才還原到草稿", async () => {
  const { send, user, dialog } = await openRestore(true, ok({ restored: true }));
  expect(dialog).toHaveTextContent("放進「關於我」的草稿，前台不變");
  expect(dialog).toHaveTextContent("現有的未發布草稿會被取代");
  expect(send).toHaveBeenCalledTimes(2);
  await user.click(within(dialog).getByRole("button", { name: "確認還原" }));
  expect(JSON.parse(send.mock.calls[2][1].body)).toEqual({ replaceDraft: true });
  expect(await screen.findByText("已放進草稿，前台沒有改變。確認內容後再發布。")).toBeVisible();
});

it("開啟後才出現的草稿由伺服器告知，再次確認後取代", async () => {
  const conflict = Response.json({ success: false, message: "現有的未發布草稿會被取代" }, { status: 428 });
  const { send, user, dialog } = await openRestore(false, conflict, ok({ restored: true }));
  expect(dialog).not.toHaveTextContent("會被取代");
  await user.click(within(dialog).getByRole("button", { name: "確認還原" }));
  expect(JSON.parse(send.mock.calls[2][1].body)).toEqual({ replaceDraft: false });

  const again = screen.getByRole("dialog", { name: "確認還原" });
  expect(again).toHaveTextContent("現有的未發布草稿會被取代");
  await user.click(within(again).getByRole("button", { name: "確認還原" }));
  expect(JSON.parse(send.mock.calls[3][1].body)).toEqual({ replaceDraft: true });
});
