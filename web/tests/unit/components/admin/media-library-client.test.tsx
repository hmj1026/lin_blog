import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MediaLibraryClient } from "@/components/admin/media-library-client";

const fetchMock = vi.fn();
const refreshMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
Object.assign(navigator, { clipboard: { writeText: vi.fn() } });

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshMock }) }));
vi.mock("next/image", () => ({ default: (props: any) => <img {...props} alt={props.alt} /> }));

vi.mock("@/components/admin/image-cropper-modal", () => ({
  ImageCropperModal: ({ file, error, onConfirm, onSkip }: {
    file: File | null; error?: string | null; onConfirm: (blob: Blob) => void; onSkip?: () => void;
  }) => file ? (
    <div role="dialog" aria-label="裁切圖片">
      {error && <p role="alert">{error}</p>}
      <button type="button" onClick={() => onConfirm(new Blob(["x"], { type: "image/webp" }))}>套用並上傳</button>
      {onSkip && <button type="button" onClick={onSkip}>不裁切，直接上傳</button>}
    </div>
  ) : null,
}));

const uploads = [
  { id: "1", originalName: "image1.jpg", mimeType: "image/jpeg", size: 512000, createdAt: "2023-01-01T10:00:00Z", src: "/api/files/1" },
  { id: "2", originalName: "doc.pdf", mimeType: "application/pdf", size: 2097152, createdAt: "2023-01-02T10:00:00Z", src: "/api/files/2" },
];

const renderLibrary = () => render(
  <MediaLibraryClient
    initialUploads={uploads}
    filters={{ search: "hero", type: "image/" }}
    pagination={{ page: 2, pageSize: 20, total: 21, totalPages: 2 }}
  />,
);

describe("MediaLibraryClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
  });

  it("直接呈現伺服器資料與可分享的 GET 篩選表單", () => {
    renderLibrary();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText("image1.jpg")).toBeInTheDocument();
    expect(screen.getByText("doc.pdf")).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "搜尋媒體檔案" })).toHaveValue("hero");
    expect(screen.getByRole("combobox", { name: "媒體類型" })).toHaveValue("image/");
    expect(screen.getByRole("link", { name: "上一頁" })).toHaveAttribute("href", expect.stringContaining("q=hero"));
    expect(screen.getByText("共 21 個檔案")).toBeInTheDocument();
  });

  it("在 props 變更時同步媒體清單（上傳後重新整理或分頁導航）", () => {
    const { rerender } = render(
      <MediaLibraryClient
        initialUploads={uploads}
        filters={{ search: "", type: "" }}
        pagination={{ page: 1, pageSize: 20, total: 2, totalPages: 1 }}
      />,
    );
    expect(screen.getByText("image1.jpg")).toBeInTheDocument();

    const nextUploads = [
      { id: "3", originalName: "fresh.png", mimeType: "image/png", size: 1024, createdAt: "2023-02-01T10:00:00Z", src: "/api/files/3" },
    ];
    rerender(
      <MediaLibraryClient
        initialUploads={nextUploads}
        filters={{ search: "", type: "" }}
        pagination={{ page: 1, pageSize: 20, total: 1, totalPages: 1 }}
      />,
    );

    expect(screen.getByText("fresh.png")).toBeInTheDocument();
    expect(screen.queryByText("image1.jpg")).not.toBeInTheDocument();
  });

  it("顯示檔案詳情", async () => {
    renderLibrary();

    await userEvent.click(screen.getAllByRole("button", { name: "查看詳情" })[0]);

    expect(screen.getByRole("region", { name: "image1.jpg 詳情" })).toHaveTextContent("image/jpeg");
    expect(screen.getByRole("region", { name: "image1.jpg 詳情" })).toHaveTextContent("/api/files/1");
  });

  const cropDialog = () => screen.findByRole("dialog", { name: "裁切圖片" });
  const posted = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => init.body as FormData);

  it("上傳單張圖片可先裁切，並附上原圖", async () => {
    fetchMock.mockImplementation(async () => Response.json({ success: true, data: { src: "/api/files/3" } }));
    renderLibrary();
    await userEvent.upload(screen.getByLabelText("上傳媒體檔案"), new File(["image"], "new.png", { type: "image/png" }));

    await userEvent.click(within(await cropDialog()).getByRole("button", { name: "套用並上傳" }));

    expect(await screen.findByRole("status")).toHaveTextContent("已上傳「new.png」。");
    expect(posted()[0].get("file")).toMatchObject({ name: "new.png", type: "image/webp" });
    expect(posted()[0].get("source")).toMatchObject({ name: "new.png", type: "image/png" });
    expect(refreshMock).toHaveBeenCalled();
  });

  it("重新裁切讀取原圖，結果存為新圖片；失敗時留在視窗內可重試", async () => {
    fetchMock.mockResolvedValueOnce(new Response("original", { headers: { "Content-Type": "image/png" } }))
      .mockResolvedValueOnce(Response.json({ success: false, message: "儲存失敗" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ success: true, data: { src: "/api/files/3" } }));
    renderLibrary();
    expect(screen.queryByRole("button", { name: "重新裁切 doc.pdf" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "重新裁切 image1.jpg" }));
    const dialog = within(await cropDialog());
    expect(dialog.queryByRole("button", { name: "不裁切，直接上傳" })).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "套用並上傳" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("儲存失敗");
    await userEvent.click(dialog.getByRole("button", { name: "套用並上傳" }));

    expect(await screen.findByRole("status")).toHaveTextContent("已使用原圖片的位置不變");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/uploads/1/source");
    expect(posted()[1].get("sourceId")).toBe("1");
  });

  it("上傳檔案後顯示成功回饋並重新整理伺服器資料", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { id: "3", src: "/api/files/3" } }) });
    renderLibrary();
    const file = new File(["image"], "new.png", { type: "image/png" });

    await userEvent.upload(screen.getByLabelText("上傳媒體檔案"), file);
    await userEvent.click(within(await cropDialog()).getByRole("button", { name: "不裁切，直接上傳" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/uploads", expect.objectContaining({ method: "POST" })));
    expect(await screen.findByRole("status")).toHaveTextContent("已上傳");
    expect(refreshMock).toHaveBeenCalled();
  });

  it("可一次選取多個檔案，顯示進度並回報總數", async () => {
    let finishFirst!: (value: unknown) => void;
    const ok = { ok: true, json: async () => ({ success: true, data: {} }) };
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { finishFirst = resolve; })).mockResolvedValue(ok);
    renderLibrary();
    const input = screen.getByLabelText("上傳媒體檔案");

    await userEvent.upload(input, [new File(["a"], "a.png", { type: "image/png" }), new File(["b"], "b.png", { type: "image/png" })]);

    expect(await screen.findByText("上傳中 1/2…")).toBeInTheDocument();
    expect(input).toBeDisabled();
    finishFirst(ok);
    expect(await screen.findByRole("status")).toHaveTextContent("已上傳 2 個檔案。");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(input).toBeEnabled();
  });

  it("部分失敗時列出原因，重試只送出失敗的檔案", async () => {
    const ok = { ok: true, json: async () => ({ success: true, data: {} }) };
    fetchMock
      .mockResolvedValueOnce(ok)
      .mockResolvedValueOnce({ ok: false, json: async () => ({ success: false, message: "儲存失敗" }) })
      .mockResolvedValueOnce(ok);
    renderLibrary();

    await userEvent.upload(screen.getByLabelText("上傳媒體檔案"), [
      new File(["a"], "a.png", { type: "image/png" }), new File(["b"], "b.png", { type: "image/png" }),
    ]);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("已上傳 1 個檔案，1 個失敗。");
    expect(alert).toHaveTextContent("儲存失敗：「b.png」");
    expect(refreshMock).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "重試失敗的檔案" }));

    expect(await screen.findByRole("status")).toHaveTextContent("已上傳「b.png」。");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][1].body.get("file").name).toBe("b.png");
  });

  it("複製連結並顯示回饋", async () => {
    renderLibrary();

    await userEvent.click(screen.getAllByRole("button", { name: "複製連結" })[0]);

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("/api/files/1");
    expect(screen.getByRole("status")).toHaveTextContent("已複製");
  });

  it("無法複製連結時說明替代做法", async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error("denied"));
    renderLibrary();
    await userEvent.click(screen.getAllByRole("button", { name: "複製連結" })[0]);
    expect(await screen.findByRole("alert")).toHaveTextContent("手動複製網址");
  });

  it("確認無引用後刪除媒體", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { upload: uploads[0], references: [] } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { message: "檔案已刪除" } }) });
    renderLibrary();

    await userEvent.click(screen.getByRole("button", { name: "刪除 image1.jpg" }));
    await userEvent.click(await screen.findByRole("button", { name: "確認刪除" }));

    await waitFor(() => expect(screen.queryByText("image1.jpg")).not.toBeInTheDocument());
  });

  it("刪除失敗時關閉確認對話框並顯示錯誤，不遮住回饋訊息", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { upload: uploads[0], references: [] } }) })
      .mockResolvedValueOnce({ ok: false, json: async () => ({ success: false, message: "檔案仍被其他流程引用" }) });
    renderLibrary();

    await userEvent.click(screen.getByRole("button", { name: "刪除 image1.jpg" }));
    await userEvent.click(await screen.findByRole("button", { name: "確認刪除" }));

    expect(await screen.findByText("檔案仍被其他流程引用")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "確認刪除" })).not.toBeInTheDocument();
  });

  it("僅 manual-review 候選時放行進確認對話框並列出候選 (C3)", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { upload: uploads[0], references: [{ label: "Raw HTML 可能引用：嵌入碼（需人工檢查）", certainty: "manual-review" }] } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { message: "檔案已刪除" } }) });
    renderLibrary();

    await userEvent.click(screen.getByRole("button", { name: "刪除 image1.jpg" }));

    // 全為低確定性候選 → 不硬阻擋，放行進確認對話框；
    expect(await screen.findByRole("button", { name: "確認刪除" })).toBeInTheDocument();
    // 對話框列出需人工確認的候選。
    expect(screen.getByText(/需人工確認/)).toBeInTheDocument();
    expect(screen.getByText(/嵌入碼/)).toBeInTheDocument();
  });

  it("存在 exact 引用時仍硬阻擋刪除（無覆寫路徑）(C3)", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { upload: uploads[0], references: [{ label: "作用中封面", certainty: "exact" }] } }) });
    renderLibrary();

    await userEvent.click(screen.getByRole("button", { name: "刪除 image1.jpg" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("無法刪除");
    expect(screen.queryByRole("button", { name: "確認刪除" })).not.toBeInTheDocument();
  });
});

it.each([["collaboration", "合作邀約"], ["services", "服務項目"]])("固定頁面 %s 的引用提供自己的編輯頁連結", async (resourceId, name) => {
  const references = [{ resourceType: "site-page", resourceId, label: `${name}內容`, certainty: "exact" }];
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { references } }) });
  renderLibrary();
  await userEvent.click(screen.getByRole("button", { name: "刪除 image1.jpg" }));
  expect(await screen.findByRole("link", { name: `編輯${name}` })).toHaveAttribute("href", `/admin/${resourceId}`);
});

it.each(["site-appearance", "page-draft"])("版面圖片擋下刪除時（%s），連結開到版面圖片頁籤", async (resourceType) => {
  const resourceId = resourceType === "page-draft" ? "homepage" : "default";
  const references = [{ resourceType, resourceId, field: "placements", label: "版面圖片：生活靈感區塊", certainty: "exact" }];
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { references } }) });
  renderLibrary();
  await userEvent.click(screen.getByRole("button", { name: "刪除 image1.jpg" }));
  expect(await screen.findByRole("link", { name: "編輯版面圖片" })).toHaveAttribute("href", "/admin/appearance?tab=images");
  expect(screen.queryByRole("link", { name: "編輯首頁區塊" })).toBeNull();
});

it("人工檢查合作邀約引用時也能開啟編輯頁", async () => {
  const references = [{ resourceType: "site-page", resourceId: "collaboration", label: "可能引用", certainty: "manual-review" }];
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { references } }) });
  renderLibrary();
  await userEvent.click(screen.getByRole("button", { name: "刪除 image1.jpg" }));
  expect(await screen.findByRole("link", { name: "編輯合作邀約" })).toHaveAttribute("href", "/admin/collaboration");
});
