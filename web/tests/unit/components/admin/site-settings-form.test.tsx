import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SiteSettingsForm } from "@/components/admin/site-settings-form";

// Mock CoverUploader
vi.mock("@/components/admin/post-form/cover-uploader", () => ({
  CoverUploader: ({ onCoverChange }: any) => (
    <button onClick={() => onCoverChange("new-image.jpg")}>Upload Cover</button>
  ),
}));

// Mock fetch
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const mockSettings = {
  siteName: "Test Site",
  siteTagline: "Test Tagline",
  siteDescription: "Test Description",
  contactEmail: "test@example.com",
  copyrightText: "Copyright",
  showBlogLink: true,
  showAbout: false,
  showNewsletter: false,
  showContact: true,
  heroBadge: "Badge",
  heroTitle: "Hero Title",
  heroSubtitle: "Hero Subtitle",
  heroImage: "old-image.jpg",
  featuredTitle: "Featured",
  featuredDesc: "Desc",
  latestTitle: "Latest",
  latestDesc: "Desc",
  categoriesTitle: "Categories",
  categoriesDesc: "Desc",
  communityTitle: "Community",
  communityDesc: "Desc",
} as any;

describe("SiteSettingsForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
  });

  it("renders with initial settings", () => {
    render(<SiteSettingsForm initialSettings={mockSettings} />);
    expect(screen.getByDisplayValue("Test Site")).toBeInTheDocument();
  });

  it("switches tabs", async () => {
    render(<SiteSettingsForm initialSettings={mockSettings} />);

    await userEvent.click(screen.getByRole("button", { name: "社群平台" }));
    expect(screen.getByRole("heading", { name: "社群平台設定" })).toBeInTheDocument();
  });

  it("經典版文案、首頁區塊與導覽開關已移到外觀與首頁", () => {
    render(<SiteSettingsForm initialSettings={mockSettings} />);

    for (const name of ["Hero 區塊", "首頁區塊"]) expect(screen.queryByRole("button", { name })).toBeNull();
    for (const label of [/部落格|文章總覽/, /關於我/, /案例/]) expect(screen.queryByRole("checkbox", { name: label })).toBeNull();
    expect(screen.queryByRole("heading", { name: "功能開關" })).toBeNull();
    expect(screen.getByText(/全站的 SEO 預設值/)).toBeVisible();
  });

  it("updates site name", async () => {
    render(<SiteSettingsForm initialSettings={mockSettings} />);
    
    const input = screen.getByDisplayValue("Test Site");
    await userEvent.clear(input);
    await userEvent.type(input, "Updated Site");
    
    expect(input).toHaveValue("Updated Site");
  });

  it("saves settings successfully", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });

    render(<SiteSettingsForm initialSettings={mockSettings} />);
    
    // Change a value
    const input = screen.getByDisplayValue("Test Site");
    await userEvent.clear(input);
    await userEvent.type(input, "Saved Site");

    // Click save
    const saveButton = screen.getByRole("button", { name: "儲存變更" });
    await userEvent.click(saveButton);

    expect(fetchMock).toHaveBeenCalledWith("/api/site-settings", expect.objectContaining({
        method: "PUT",
        body: expect.stringContaining("Saved Site")
    }));
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    // 只送出實際變動的欄位；未變動的 showBlogLink 不應被夾帶送出。
    expect(body).toEqual({ siteName: "Saved Site" });
    expect(screen.getByText(/上次儲存/)).toBeInTheDocument();
  });

  it("handles save error", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ success: false, message: "Server Error" }),
    });

    render(<SiteSettingsForm initialSettings={mockSettings} />);
    
    await userEvent.type(screen.getByDisplayValue("Test Site"), " unsaved");
    const saveButton = screen.getByRole("button", { name: "儲存變更" });
    await userEvent.click(saveButton);

    await waitFor(() => {
      expect(screen.getByText("Server Error")).toBeInTheDocument();
    });
    expect(screen.getByDisplayValue("Test Site unsaved")).toBeInTheDocument();
  });

  it("訂閱區塊的開關與文案只在電子報頁編輯", () => {
    render(<SiteSettingsForm initialSettings={mockSettings} />);

    expect(screen.queryByLabelText(/Newsletter|訂閱/)).toBeNull();
  });

  it("儲存請求進行中再次修改同欄位時，新值仍維持 dirty（不被誤標為已儲存）", async () => {
    let resolveSave: (value: unknown) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((resolve) => {
      resolveSave = resolve;
    }));

    render(<SiteSettingsForm initialSettings={mockSettings} />);
    const input = screen.getByDisplayValue("Test Site");
    await userEvent.clear(input);
    await userEvent.type(input, "First");

    // 送出儲存（請求 pending）。
    await userEvent.click(screen.getByRole("button", { name: "儲存變更" }));

    // 請求尚未回應時再次把同一欄位改成不同值。
    await userEvent.clear(input);
    await userEvent.type(input, "Second");

    // 解析儲存請求（回傳的是送出當下的舊值 "First"）。
    await act(async () => {
      resolveSave({ ok: true, json: async () => ({ success: true }) });
    });

    // 新值 "Second" 必須仍為 dirty：儲存鈕啟用、顯示未儲存變更、輸入維持新值，不被誤標為已儲存。
    await waitFor(() => expect(screen.getByRole("button", { name: "儲存變更" })).toBeEnabled());
    expect(screen.getByText("有未儲存變更")).toBeInTheDocument();
    expect(input).toHaveValue("Second");
  });

  it("跨分頁編輯後單次儲存持久化所有分頁的 dirty 欄位 (C1)", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    render(<SiteSettingsForm initialSettings={mockSettings} />);

    const siteName = screen.getByDisplayValue("Test Site");
    await userEvent.clear(siteName);
    await userEvent.type(siteName, "Cross Tab Site");
    await userEvent.click(screen.getByRole("button", { name: "作者與品牌" }));
    await userEvent.type(screen.getByLabelText("作者名稱"), "小雨");

    await userEvent.click(screen.getByRole("button", { name: "儲存變更" }));

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(body).toEqual({ siteName: "Cross Tab Site", authorName: "小雨" });
  });

  it("跨分頁尚有 dirty 欄位時，即使目前分頁未變動仍可儲存 (C1)", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    render(<SiteSettingsForm initialSettings={mockSettings} />);

    const siteName = screen.getByDisplayValue("Test Site");
    await userEvent.clear(siteName);
    await userEvent.type(siteName, "Only General");
    await userEvent.click(screen.getByRole("button", { name: "社群平台" }));

    const saveButton = screen.getByRole("button", { name: "儲存變更" });
    expect(saveButton).toBeEnabled();
    await userEvent.click(saveButton);

    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string)).toEqual({ siteName: "Only General" });
  });

  it("shows dirty state, can cancel changes, and previews pending desktop/mobile values", async () => {
    render(<SiteSettingsForm initialSettings={mockSettings} />);
    const input = screen.getByDisplayValue("Test Site");
    expect(screen.getByRole("button", { name: "儲存變更" })).toBeDisabled();

    await userEvent.clear(input);
    await userEvent.type(input, "Pending Site");
    expect(screen.getByText("有未儲存變更")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "預覽變更" }));
    expect(screen.getByTestId("settings-preview-desktop")).toHaveTextContent("Pending Site");
    expect(screen.getByTestId("settings-preview-mobile")).toHaveTextContent("Pending Site");

    await userEvent.click(screen.getByRole("button", { name: "取消變更" }));
    expect(input).toHaveValue("Pending Site");
    await userEvent.click(screen.getByRole("button", { name: "放棄變更" }));
    expect(input).toHaveValue("Test Site");
  });
});

it("只有設定權限時可預覽文字與移除標誌，並說明上傳限制", async () => {
  const user = userEvent.setup();
  render(<SiteSettingsForm initialSettings={{ ...mockSettings, brandLogo: "/b.jpg" }} canUpload={false} />);
  await user.click(screen.getByRole("button", { name: "作者與品牌" }));
  await user.type(screen.getByLabelText("作者名稱"), "小星星");
  expect(screen.getByText(/沒有圖片上傳權限/)).toBeVisible();
  expect(screen.getByText("小星星", { selector: "div" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "移除品牌標誌" }));
  expect(screen.queryByAltText("Test Site的品牌標誌")).toBeNull();
});

it("聯絡頁設定已移到合作聯絡，不再重複提供，儲存其他欄位不帶聯絡欄位", async () => {
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  render(<SiteSettingsForm initialSettings={{ ...mockSettings, contactTitle: "聯絡", contactDesc: "來信" }} />);
  for (const label of ["發布聯絡我頁面", "聯絡頁標題", "聯絡頁說明"]) expect(screen.queryByLabelText(label)).toBeNull();
  await userEvent.type(screen.getByLabelText("站點名稱"), "2");
  await userEvent.click(screen.getByRole("button", { name: "儲存變更" }));
  expect(Object.keys(JSON.parse(fetchMock.mock.calls[0][1].body))).toEqual(["siteName"]);
});
