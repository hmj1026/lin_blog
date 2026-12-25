import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MediaLibraryClient } from "@/components/admin/media-library-client";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
vi.mock("next/image", () => ({ default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => <img {...props} alt={props.alt} /> }));

const image = {
  id: "1", originalName: "a.png", mimeType: "image/png", size: 1, createdAt: "2026-01-01T00:00:00Z", src: "/api/files/1",
  altText: "山景" as string | null, caption: null as string | null,
};
const reply = (ok: boolean, message?: string) => ({ ok, status: ok ? 200 : 400, json: async () => ({ success: ok, data: {}, message }) });
const renderLibrary = (filters: Record<string, unknown> = {}, uploads = [image]) => render(
  <MediaLibraryClient initialUploads={uploads} filters={{ search: "", type: "", ...filters }}
    pagination={{ page: 1, pageSize: 20, total: 21, totalPages: 2 }} />,
);
const openDetails = async () => {
  await userEvent.click(screen.getByRole("button", { name: "查看詳情" }));
  return within(screen.getByRole("region", { name: "a.png 詳情" }));
};

beforeEach(() => fetchMock.mockReset());

describe("媒體庫的替代文字與說明", () => {
  it("在詳情中編輯並儲存兩個欄位", async () => {
    fetchMock.mockResolvedValue(reply(true));
    renderLibrary();
    const details = await openDetails();
    const alt = details.getByLabelText("替代文字");
    expect(alt).toHaveValue("山景");
    expect(alt).toHaveAttribute("maxLength", "120");

    await userEvent.clear(alt);
    await userEvent.type(alt, "玉山");
    await userEvent.type(details.getByLabelText("圖片說明"), "清晨");
    await userEvent.click(details.getByRole("button", { name: "儲存" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/uploads/1", expect.objectContaining({
      method: "PUT", body: JSON.stringify({ altText: "玉山", caption: "清晨" }),
    })));
    expect(await screen.findByRole("status")).toHaveTextContent("已儲存");
    expect(details.getByLabelText("替代文字")).toHaveValue("玉山");
  });

  it("儲存失敗時保留輸入並說明原因", async () => {
    fetchMock.mockResolvedValue(reply(false, "替代文字最多 120 字"));
    renderLibrary();
    const details = await openDetails();

    await userEvent.type(details.getByLabelText("圖片說明"), "清晨");
    await userEvent.click(details.getByRole("button", { name: "儲存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("替代文字最多 120 字");
    expect(details.getByLabelText("圖片說明")).toHaveValue("清晨");
  });

  it("收合詳情保留未儲存的輸入，離開頁面前提醒", async () => {
    renderLibrary();
    const details = await openDetails();
    await userEvent.type(details.getByLabelText("圖片說明"), "草稿");
    await userEvent.click(screen.getByRole("button", { name: "查看詳情" }));

    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect((await openDetails()).getByLabelText("圖片說明")).toHaveValue("草稿");
  });

  it("非圖片與已刪除的媒體不提供編輯", async () => {
    renderLibrary({ deleted: true });

    expect((await openDetails()).queryByLabelText("替代文字")).not.toBeInTheDocument();
  });

  it("可篩選沒有替代文字的圖片，換頁保留條件", () => {
    renderLibrary({ missingAlt: true });

    const box = screen.getByRole("checkbox", { name: "只看沒有替代文字的圖片" });
    expect(box).toBeChecked();
    expect(box).toHaveAttribute("name", "missingAlt");
    expect(box).toHaveAttribute("value", "true");
    expect(screen.getByRole("link", { name: "下一頁" })).toHaveAttribute("href", expect.stringContaining("missingAlt=true"));
  });

  it("篩選後沒有結果時說明找不到", () => {
    renderLibrary({ missingAlt: true }, []);

    expect(screen.getByText("找不到符合的檔案")).toBeInTheDocument();
  });
});
