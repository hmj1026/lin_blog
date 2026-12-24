import { afterEach, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RevisionHistory } from "@/components/admin/revision-history";

afterEach(() => vi.unstubAllGlobals());

const revision = { id: 7, kind: "UPDATE", actor: "小編", createdAt: "2026-12-24T00:00:00.000Z" };
const ok = (data: unknown) => Response.json({ success: true, data });

/** 開啟紀錄、展開唯一一筆並按下還原。 */
async function openRestore(draftRevision: number, restoreResponse: Response) {
  const send = vi.fn()
    .mockResolvedValueOnce(ok([revision]))
    .mockResolvedValueOnce(ok({ ...revision, changes: [{ label: "標題", revision: "舊", current: "新" }] }))
    .mockResolvedValueOnce(restoreResponse);
  vi.stubGlobal("fetch", send);
  const user = userEvent.setup();
  render(<RevisionHistory resource="about" name="關於我" unsaved={false} draft={{ revision: draftRevision }} onReload={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "關於我 變更紀錄" }));
  await user.click(await screen.findByRole("button", { name: /^檢視/ }));
  await user.click(await screen.findByRole("button", { name: "還原成這個內容" }));
  return { send, user, dialog: screen.getByRole("dialog", { name: "確認還原" }) };
}

it("已有草稿時先說明會被取代，確認後帶著看到的草稿修訂號還原", async () => {
  const { send, user, dialog } = await openRestore(4, ok({ restored: true }));
  expect(dialog).toHaveTextContent("放進「關於我」的草稿，前台不變");
  expect(dialog).toHaveTextContent("現有的未發布草稿會被取代");
  expect(send).toHaveBeenCalledTimes(2);
  await user.click(within(dialog).getByRole("button", { name: "確認還原" }));
  expect(JSON.parse(send.mock.calls[2][1].body)).toEqual({ replaceDraft: true, draftRevision: 4 });
  expect(await screen.findByText("已放進草稿，前台沒有改變。確認內容後再發布。")).toBeVisible();
});

it("開啟後草稿被他人改動時不覆蓋，顯示原因", async () => {
  const conflict = Response.json({ success: false, message: "草稿已被其他人修改、發布或捨棄" }, { status: 412 });
  const { send, user, dialog } = await openRestore(0, conflict);
  expect(dialog).not.toHaveTextContent("會被取代");
  await user.click(within(dialog).getByRole("button", { name: "確認還原" }));
  expect(JSON.parse(send.mock.calls[2][1].body)).toEqual({ replaceDraft: false, draftRevision: 0 });
  expect(await screen.findByRole("alert")).toHaveTextContent("草稿已被其他人修改");
});
