import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupUser, useAutosaveClock } from "../../helpers/autosave-clock";
import { HomepageEditor } from "@/components/admin/homepage/homepage-editor";
import { PlacementFields } from "@/components/admin/homepage/placement-fields";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import { DEFAULT_HOMEPAGE, type Homepage } from "@/modules/site-appearance/domain/homepage";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));

// jsdom 沒有捲動
Element.prototype.scrollIntoView = () => {};

useAutosaveClock();
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const AUTOSAVE = { timeout: 3000 };
const ok = (data: unknown) => Response.json({ success: true, data });
const saved = (revision: number) => ok({ revision, editorName: "小編", updatedAt: "2026-12-24T00:00:00.000Z" });
function server() {
  let revision = 0;
  const send = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/publish")) return ok({ publicRevision: 4 });
    if (init?.method === "PUT") return saved(++revision);
    return ok({ items: [{ id: "丁", title: "丁" }], totalPages: 1 });
  });
  vi.stubGlobal("fetch", send);
  return send;
}
const lastContent = (send: ReturnType<typeof server>) => {
  const call = send.mock.calls.filter(([, init]) => init?.method === "PUT").at(-1)!;
  return JSON.parse(call[1]!.body as string).content;
};

const posts = ["甲", "乙", "丙"].map((title) => ({ id: title, title, readable: title !== "乙" }));
const services = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `s${n}`, name: `服務${n}` }));

type Props = Partial<React.ComponentProps<typeof HomepageEditor>> & { content?: Partial<Homepage> };

function setup({ content, ...props }: Props = {}) {
  const draft = content && { content: { ...structuredClone(DEFAULT_HOMEPAGE), ...content }, revision: 5, editorName: "阿明", updatedAt: new Date() };
  render(<UploadPermissionProvider canUpload>
    <HomepageEditor initial={structuredClone(DEFAULT_HOMEPAGE)} canPublish publicRevision={3} draft={draft ?? null}
      categories={[]} posts={posts} services={services} {...props} />
  </UploadPermissionProvider>);
  return setupUser();
}

const tab = (name: string) => screen.getByRole("tab", { name });
const panel = (name: string) => screen.getByRole("tabpanel", { name });
const openSection = (name: string) => fireEvent.click(screen.getByRole("button", { name: `編輯${name}` }));

describe("外觀與首頁的三個頁籤", () => {
  it("可用鍵盤切換，網址帶 tab，換頁籤不遺失輸入", async () => {
    server();
    const user = setup();
    expect(tab("首頁")).toHaveAttribute("aria-selected", "true");
    openSection("主視覺");
    fireEvent.change(screen.getByLabelText("主視覺標題"), { target: { value: "保留的輸入" } });

    tab("首頁").focus();
    await user.keyboard("{ArrowRight}");
    expect(tab("版面圖片")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(tab("版面圖片")).toHaveAttribute("aria-selected", "true");
    expect(window.location.search).toBe("?tab=images");
    expect(panel("版面圖片")).toBeVisible();
    await user.keyboard("{End}{Enter}");
    expect(panel("版型")).toBeVisible();
    await user.click(tab("首頁"));
    expect(screen.getByLabelText("主視覺標題")).toHaveValue("保留的輸入");
  });

  it.each([
    ["CLASSIC" as const, ["經典版文案", "首頁區塊"]],
    ["EDITORIAL" as const, ["首頁區塊", "經典版文案"]],
  ])("啟用 %s 時，目前版型用的內容排在前面", (layout, order) => {
    setup({ publicLayout: { layout }, classic: <h2>經典版文案</h2> });
    const headings = screen.getAllByRole("heading", { level: 2 }).map((item) => item.textContent!);
    expect(headings.filter((text) => order.includes(text))).toEqual(order);
  });

  it("每個頁籤指向自己的面板，經典版文案也在首頁面板裡", () => {
    setup({ classic: <h2>經典版文案</h2> });
    for (const name of ["首頁", "版面圖片", "版型"]) {
      const target = document.getElementById(tab(name).getAttribute("aria-controls")!);
      expect(target).toHaveAttribute("role", "tabpanel");
      expect(target).toHaveAttribute("aria-labelledby", tab(name).id);
    }
    expect(within(panel("首頁")).getByRole("heading", { name: "經典版文案" })).toBeInTheDocument();
  });

  it("依網址指定的頁籤開啟", () => {
    setup({ initialTab: "layout" });
    expect(tab("版型")).toHaveAttribute("aria-selected", "true");
  });
});

describe("版型頁籤", () => {
  it("改選只改草稿，發布前說明前後版型", async () => {
    const send = server();
    const user = setup({ initialTab: "layout", publicLayout: { layout: "CLASSIC" } });
    expect(screen.getByText("發布後才對訪客生效。", { exact: false })).toBeVisible();
    await user.click(screen.getByRole("radio", { name: /^編輯風/ }));
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    expect(lastContent(send).layout).toBe("EDITORIAL");
    expect(screen.getByRole("button", { name: "預覽「筆記風」（開新分頁）" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("版型將由「經典」改為「編輯風」");
    expect(screen.getByRole("dialog")).toHaveTextContent("本次發布的全部變更：版型");
    await user.click(screen.getByRole("button", { name: "確認發布" }));
    await screen.findByText("已發布");
    expect(screen.getByRole("radio", { name: /^編輯風/ })).toBeChecked();
  });

  it("只有草稿權限時沒有整站預覽", () => {
    setup({ initialTab: "layout", canPublish: false });
    expect(screen.queryByRole("button", { name: /開新分頁/ })).toBeNull();
    expect(screen.getByRole("radio", { name: /^編輯風/ })).toBeEnabled();
  });

  it("有配色組的版型可選配色", async () => {
    const send = server();
    const user = setup({ initialTab: "layout", content: { layout: "V9" as never } });
    expect(screen.getByRole("radio", { name: "森林" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: /^編輯風/ }));
    expect(screen.queryByRole("radio", { name: "森林" })).toBeNull();
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    expect(lastContent(send).layout).toBe("EDITORIAL");
  });
});

describe("有自己編排的版型的首頁頁籤", () => {
  const v9 = () => ({ content: { layout: "V9" as never } });
  const sectionExtras = {
    ...DEFAULT_HOMEPAGE.sectionExtras,
    services: { eyebrow: "", title: "專業服務", description: "", links: [], serviceIds: [] },
  };

  it("列出全部區塊，開關與排序寫入編排，既有區塊設定不變", async () => {
    const send = server();
    const user = setup(v9());
    const headings = within(panel("首頁")).getAllByRole("heading", { level: 3 }).map((item) => item.textContent);
    expect(headings).toEqual(["主視覺", "文章內容", "專業服務", "實戰案例", "行銷工具箱", "關於", "生活靈感"]);
    await user.click(screen.getByLabelText("顯示專業服務"));
    await user.click(screen.getByLabelText("上移文章內容"));
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    const content = lastContent(send);
    expect(content.arrangements.V9.blocks.map(({ key }: { key: string }) => key))
      .toEqual(["content", "hero", "services", "cases", "tools", "about", "life"]);
    expect(content.arrangements.V9.blocks.find(({ key }: { key: string }) => key === "services").enabled).toBe(false);
    expect(content.arrangements.V9.blocks.find(({ key }: { key: string }) => key === "tools").enabled).toBe(false);
    expect(content.sections).toEqual(DEFAULT_HOMEPAGE.sections);
  });

  it("區塊上移再下移回原位後，沒有未發布的變更", () => {
    server();
    setup({ publicLayout: { layout: "V9" } });
    for (const name of ["上移實戰案例", "上移實戰案例", "下移實戰案例", "下移實戰案例"]) fireEvent.click(within(screen.getByRole("region", { name: "實戰案例" })).getByRole("button", { name }));
    expect(screen.queryByText("有未發布的變更")).toBeNull();
    expect(screen.queryByText("尚未儲存")).toBeNull();
  });

  it("文章內容：三個位置、下架提示與顯示最新文章", async () => {
    const send = server();
    const sections = structuredClone(DEFAULT_HOMEPAGE.sections);
    sections[1].postIds = ["甲", "乙", "丙"];
    const user = setup({ content: { layout: "V9" as never, sections } });
    openSection("文章內容");
    expect(screen.getByText("原文章已下架")).toBeVisible();
    expect(screen.getByText("前台暫以最新文章補位。", { exact: false })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "更換文章：乙" }));
    await user.click(await screen.findByRole("button", { name: "選擇丁" }));
    await user.click(screen.getByLabelText("顯示最新文章"));
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    expect(lastContent(send).sections[1].postIds).toEqual(["甲", "丁", "丙"]);
    expect(lastContent(send).arrangements.V9.options.showLatest).toBe(false);
  });

  it("專業服務：最多指定五項，沒指定時說明預設順序", async () => {
    const send = server();
    const user = setup(v9());
    openSection("專業服務");
    expect(screen.getByText("依服務項目頁的順序顯示前 5 項", { exact: false })).toBeVisible();
    for (const n of [1, 2, 3, 4, 5]) await user.click(screen.getByRole("checkbox", { name: `服務${n}` }));
    expect(screen.getByRole("checkbox", { name: "服務6" })).toBeDisabled();
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    expect(lastContent(send).sectionExtras.services.serviceIds).toEqual(["s1", "s2", "s3", "s4", "s5"]);
  });

  it("合作區塊的標題與說明放在頁尾設定", async () => {
    const send = server();
    setup(v9());
    fireEvent.change(screen.getByLabelText("合作區塊標題"), { target: { value: "一起合作" } });
    fireEvent.change(screen.getByLabelText("合作區塊說明"), { target: { value: "歡迎來信" } });
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    expect(lastContent(send).sectionExtras.cta).toMatchObject({ title: "一起合作", description: "歡迎來信" });
  });

  const hidden = (key: string, patch: object) => ({
    content: {
      layout: "V9" as never,
      sectionExtras,
      sections: DEFAULT_HOMEPAGE.sections.map((section) => (section.key === key ? { ...section, ...patch } : section)),
    },
    initialTab: "layout" as const,
  });

  it.each([
    ["最新文章的連結缺文字", "latest", { links: [{ label: "", href: "/blog" }] }, "最新文章", "文字"],
    ["最新文章的連結網址不安全", "latest", { links: [{ label: "看", href: "javascript:alert(1)" }] }, "最新文章", "網址"],
    ["最新文章的篇數超出範圍", "latest", { count: 99 }, "最新文章", "篇數"],
    ["文章內容沒列出的連結缺文字", "featured", { links: [{ label: "", href: "/blog" }] }, "文章內容", "文字"],
  ])("版型沒顯示的欄位有錯（%s）時，發布會展開並移到該欄位", async (_name, key, patch, region, label) => {
    const send = server();
    const user = setup(hidden(key, patch));
    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(tab("首頁")).toHaveAttribute("aria-selected", "true");
    const area = screen.getByRole("region", { name: region });
    expect(area).toContainElement(document.activeElement as HTMLElement);
    expect(document.activeElement?.closest("label")?.textContent).toContain(label);
    expect(document.activeElement).toBeVisible();
    expect(send.mock.calls.some(([url]) => url.endsWith("/publish"))).toBe(false);
  });

  it("行銷工具箱標題空白時，發布會展開並移到該欄位", async () => {
    const send = server();
    const user = setup({ content: { layout: "V9" as never, sectionExtras: { ...sectionExtras, tools: { eyebrow: "", title: "", description: "", links: [], toolIds: [] } } } });
    await user.click(screen.getByLabelText("顯示行銷工具箱"));
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    await user.click(tab("版型"));
    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(screen.getByLabelText("行銷工具箱標題")).toHaveFocus();
    expect(screen.getByLabelText("行銷工具箱標題")).toBeVisible();
    expect(send.mock.calls.some(([url]) => url.endsWith("/publish"))).toBe(false);
  });

  it("三套既有版型沒有專屬欄位", () => {
    setup({ content: { layout: "EDITORIAL" } });
    expect(screen.queryByLabelText("合作區塊標題")).toBeNull();
    expect(within(panel("首頁")).getAllByRole("heading", { level: 3 })).toHaveLength(7);
  });
});

describe("版面圖片頁籤", () => {
  const images = { initialTab: "images" as const };
  const card = (name: string) => screen.getByRole("group", { name });
  const placed = (image: string, alt = "海邊") => ({ image, alt, focus: { x: 50, y: 50 } });

  it("列出每個開放的位置與公開服務，版型不支援時說明內容仍保留", () => {
    setup(images);
    expect(panel("版面圖片")).toHaveTextContent("已放的圖片仍會保留");
    for (const name of ["文章總覽頁首", "服務項目頁首", "實戰案例頁首", "行銷工具箱頁首", "合作聯絡頁首", "生活靈感區塊", "合作區塊", "服務圖片：服務1"]) {
      expect(card(name)).toBeInTheDocument();
    }
    expect(card("文章總覽頁首")).toHaveTextContent("建議尺寸 1600×920");
    expect(card("服務圖片：服務1")).toHaveTextContent("建議尺寸 1200×900");
  });

  it("替代文字、焦點可用數字、點選與方向鍵設定，不放圖片後清空", async () => {
    const send = server();
    const user = setup({ ...images, content: { placements: { life: placed("/api/files/a") } } });
    const life = within(card("生活靈感區塊"));
    fireEvent.change(life.getByLabelText("替代文字"), { target: { value: "新說明" } });
    fireEvent.change(life.getByLabelText("水平位置（0–100）"), { target: { value: "20" } });
    const picker = life.getByRole("button", { name: /焦點/ });
    picker.focus();
    await user.keyboard("{ArrowRight}{ArrowDown}");
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    expect(lastContent(send).placements.life).toEqual({ image: "/api/files/a", alt: "新說明", focus: { x: 25, y: 55 } });

    vi.spyOn(picker, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 200, height: 100 } as DOMRect);
    fireEvent.click(picker, { clientX: 150, clientY: 25, detail: 1 });
    expect(life.getByLabelText("水平位置（0–100）")).toHaveValue(75);
    expect(life.getByLabelText("垂直位置（0–100）")).toHaveValue(25);

    expect(life.getByText("焦點：水平 75，垂直 25")).toHaveAttribute("aria-live", "polite");
    expect(picker).toHaveAccessibleDescription("焦點：水平 75，垂直 25");

    await user.click(life.getByRole("button", { name: "移除：生活靈感區塊" }));
    // 這個位置公開沒有圖片，清空後等於沒改
    await waitFor(() => expect(lastContent(send)).not.toHaveProperty("placements"), AUTOSAVE);
  });

  it("媒體庫已刪除的圖片要標示；發布時移到該欄位，移除後可發布", async () => {
    const send = server();
    const user = setup({
      content: { placements: { life: placed("/api/files/gone"), "service:old": placed("/api/files/gone") } },
      missingImages: ["/api/files/gone"],
    });
    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(tab("版面圖片")).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.closest("[role=group]")).toHaveAccessibleName("生活靈感區塊");
    expect(card("生活靈感區塊")).toHaveTextContent("圖片已不存在");
    expect(send.mock.calls.some(([url]) => url.endsWith("/publish"))).toBe(false);

    await user.click(screen.getByRole("button", { name: "移除：生活靈感區塊" }));
    await user.click(screen.getByRole("button", { name: "移除：服務圖片（已下架的服務）" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "發布" })).toBeEnabled(), AUTOSAVE);
    // 兩張都是公開內容沒有的圖片，移除後草稿即與公開內容相同
    await screen.findByText("草稿與公開內容相同", {}, AUTOSAVE);
    await user.click(screen.getByRole("button", { name: "發布" }));
    await screen.findByText("已發布", {}, AUTOSAVE);
  });

  const previewSelect = (name: string) => screen.getByRole<HTMLSelectElement>("combobox", { name });
  const previewSrc = () => screen.getByTitle("草稿預覽").getAttribute("src");

  it.each([
    ["公開經典版、草稿沒改", "CLASSIC", undefined, "CLASSIC"],
    ["草稿改選筆記風", "CLASSIC", "NOTEBOOK", "NOTEBOOK"],
    ["公開編輯風、草稿改回經典", "EDITORIAL", "CLASSIC", "CLASSIC"],
  ])("%s：內頁預覽預設用草稿選用的版型，首頁維持原本預設", async (_name, published, chosen, inner) => {
    server();
    const user = setup({
      publicLayout: { layout: published },
      ...(chosen && { content: { layout: chosen as never } }),
    });
    const homeSrc = previewSrc();
    const homeLayout = previewSelect("版型").value;
    expect(homeSrc).toBe(`/admin/preview/homepage?layout=${homeLayout}`);
    expect(homeLayout).toBe(chosen ?? "EDITORIAL");

    await user.selectOptions(previewSelect("頁面"), "blog");
    expect(previewSelect("版型")).toHaveValue(inner);
    expect(previewSrc()).toBe(`/admin/preview/homepage?layout=${inner}&view=blog`);

    await user.selectOptions(previewSelect("頁面"), "home");
    expect(previewSrc()).toBe(homeSrc);
  });

  it("在下拉選單選過版型後，切換頁面仍以選擇為準", async () => {
    server();
    const user = setup({ publicLayout: { layout: "CLASSIC" } });
    await user.selectOptions(previewSelect("版型"), "NOTEBOOK");
    await user.selectOptions(previewSelect("頁面"), "services");
    expect(previewSelect("版型")).toHaveValue("NOTEBOOK");
    expect(previewSrc()).toBe("/admin/preview/homepage?layout=NOTEBOOK&view=services");

    // 首頁沒有經典版可預覽；回到首頁用預設，回到內頁仍是選過的版型
    await user.selectOptions(previewSelect("版型"), "CLASSIC");
    await user.selectOptions(previewSelect("頁面"), "home");
    expect(previewSelect("版型")).toHaveValue("EDITORIAL");
    expect(previewSrc()).toBe("/admin/preview/homepage?layout=EDITORIAL");
    await user.selectOptions(previewSelect("頁面"), "contact");
    expect(previewSrc()).toBe("/admin/preview/homepage?layout=CLASSIC&view=contact");
  });

  it("看位置要求預覽切到該頁並捲到圖片，找不到時說明", async () => {
    const user = setup(images);
    const frame = screen.getByTitle<HTMLIFrameElement>("草稿預覽");
    await user.click(within(card("文章總覽頁首")).getByRole("button", { name: "看位置：文章總覽頁首" }));
    expect(frame.getAttribute("src")).toContain("view=blog");
    const post = vi.spyOn(frame.contentWindow!, "postMessage");
    Object.defineProperty(frame, "src", { configurable: true, value: frame.contentWindow!.location.href });
    fireEvent.load(frame);
    expect(post).toHaveBeenCalledWith({ type: "homepage-preview:locate", placement: "blog-header" }, window.location.origin);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "homepage-preview:located", placement: "blog-header", found: false },
        origin: window.location.origin, source: frame.contentWindow,
      }));
    });
    expect(screen.getByText("預覽中找不到這個位置", { exact: false })).toBeVisible();
  });

  it("看位置找到圖片時，告知螢幕閱讀器已在預覽中標示", async () => {
    const user = setup(images);
    const frame = screen.getByTitle<HTMLIFrameElement>("草稿預覽");
    Object.defineProperty(frame, "src", { configurable: true, value: frame.contentWindow!.location.href });
    await user.click(screen.getByRole("button", { name: "看位置：生活靈感區塊" }));
    fireEvent.load(frame);
    act(() => {
      window.dispatchEvent(new MessageEvent("message", {
        data: { type: "homepage-preview:located", placement: "life", found: true },
        origin: window.location.origin, source: frame.contentWindow,
      }));
    });
    expect(screen.getByText("已在預覽中標示這張圖片。")).toHaveClass("sr-only");
    await user.click(screen.getByRole("button", { name: "看位置：生活靈感區塊" }));
    expect(screen.queryByText("已在預覽中標示這張圖片。")).toBeNull();
  });

  it("草稿還沒存完時按看位置，等儲存且預覽重新載入後才送出", async () => {
    server();
    const user = setup({ ...images, content: { placements: { life: placed("/api/files/a") } } });
    const frame = screen.getByTitle<HTMLIFrameElement>("草稿預覽");
    const post = vi.fn();
    const reload = vi.fn();
    Object.defineProperty(frame, "contentWindow", {
      value: { location: { href: frame.src, reload }, postMessage: post, scrollY: 0, scrollTo: vi.fn() },
    });
    fireEvent.load(frame);
    fireEvent.change(within(card("生活靈感區塊")).getByLabelText("替代文字"), { target: { value: "剛改的" } });
    await user.click(screen.getByRole("button", { name: "看位置：生活靈感區塊" }));
    expect(post).not.toHaveBeenCalled();

    await waitFor(() => expect(reload).toHaveBeenCalled(), AUTOSAVE);
    expect(post).not.toHaveBeenCalled();
    fireEvent.load(frame);
    expect(post).toHaveBeenCalledWith({ type: "homepage-preview:locate", placement: "life" }, window.location.origin);
  });

  it.each([
    ["寬畫面不捲動整頁", true],
    ["窄畫面切到預覽，焦點移到預覽切換鈕", false],
  ])("看位置：%s", async (_name, wide) => {
    server();
    vi.stubGlobal("matchMedia", () => ({ matches: wide }));
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const user = setup(images);
    await user.click(screen.getByRole("button", { name: "看位置：生活靈感區塊" }));
    const toggle = within(screen.getByRole("group", { name: "編輯或預覽" })).getByRole("button", { name: "預覽" });
    if (wide) {
      expect(scroll).not.toHaveBeenCalled();
    } else {
      expect(toggle).toHaveAttribute("aria-pressed", "true");
      expect(toggle).toHaveFocus();
    }
    scroll.mockRestore();
  });

  it("補列出來的圖片在填替代文字時不消失，移除後才收起", async () => {
    server();
    const user = setup({ ...images, content: { placements: { "service:old": placed("/api/files/a", "") } } });
    const name = "服務圖片（已下架的服務）";
    await user.type(within(card(name)).getByLabelText("替代文字"), "補上說明");
    expect(within(card(name)).getByLabelText("替代文字")).toHaveValue("補上說明");
    await user.click(screen.getByRole("button", { name: `移除：${name}` }));
    expect(screen.queryByRole("group", { name })).toBeNull();
  });

  it("按鈕文字精簡、以名稱區分；沒有圖片時不顯示重新裁切與移除", () => {
    setup({ ...images, content: { placements: { life: placed("/api/files/a") } } });
    const buttons = (name: string) => within(card(name)).getAllByRole("button")
      .filter((button) => !button.getAttribute("aria-label")?.startsWith("設定"))
      .map((button) => [button.textContent, button.getAttribute("aria-label")]);
    const named = (name: string, texts: string[]) => texts.map((text) => [text, `${text}：${name}`]);
    expect(buttons("生活靈感區塊")).toEqual(named("生活靈感區塊", ["上傳圖片", "從媒體庫選擇", "重新裁切", "移除", "看位置"]));
    expect(buttons("文章總覽頁首")).toEqual(named("文章總覽頁首", ["上傳圖片", "從媒體庫選擇", "看位置"]));
    const blog = card("文章總覽頁首").textContent!;
    expect(blog.split("文章總覽頁首")).toHaveLength(2);
    expect(blog.split("建議尺寸")).toHaveLength(2);
    expect(panel("版面圖片")).not.toHaveTextContent("改用純文字版面");
    expect(card("文章總覽頁首")).toHaveTextContent("還沒放圖，前台改用不含圖片的版面。");
  });
});

describe("測試站驗收的修正", () => {
  const cleared = { image: "", alt: "", focus: { x: 50, y: 50 } };
  const picture = { image: "/api/files/a", alt: "海邊", focus: { x: 50, y: 50 } };

  it("版型不顯示版面圖片時，列出支援的版型", () => {
    server();
    setup({ initialTab: "images", publicLayout: { layout: "CLASSIC" } });
    expect(within(panel("版面圖片")).getByText("目前版型「經典」不顯示這些圖片；支援的版型：V9。已放的圖片仍會保留。")).toBeInTheDocument();
  });

  it("沒有任何版型支援版面圖片時講明", () => {
    render(<PlacementFields placements={{}} services={[]} unpublishedServices={[]} missingImages={[]} layoutName="經典"
      supported={false} supportedNames={[]} onChange={vi.fn()} onLocate={vi.fn()} />);
    expect(screen.getByText(/目前沒有任何版型會顯示版面圖片/)).toBeInTheDocument();
  });

  it("草稿選用支援的版型時說明會顯示；尚未公開的服務提示先發布", () => {
    server();
    setup({ initialTab: "images", content: { layout: "V9" as never }, unpublishedServices: ["新服務"] });
    expect(panel("版面圖片")).toHaveTextContent("「新服務」尚未公開，發布服務項目後才能放圖");
    expect(within(panel("版面圖片")).getByText("目前版型「V9」會顯示這些圖片。")).toBeInTheDocument();
  });

  it("改了又改回原值後，不再顯示有未發布的變更", async () => {
    server();
    setup();
    openSection("主視覺");
    const title = screen.getByLabelText("主視覺標題");
    fireEvent.change(title, { target: { value: "暫時" } });
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    expect(screen.getByText("有未發布的變更")).toBeInTheDocument();
    fireEvent.change(title, { target: { value: "" } });
    await screen.findByText("草稿與公開內容相同", {}, AUTOSAVE);
    expect(screen.queryByText("有未發布的變更")).toBeNull();
  });

  it("還原帶回的空值和公開圖片不同，仍是未發布的變更", () => {
    server();
    setup({ publicLayout: { layout: "CLASSIC", placements: { life: picture } }, content: { placements: { life: cleared } } });
    expect(screen.getByText("有未發布的變更")).toBeInTheDocument();
  });

  it.each([["CLASSIC", true], ["EDITORIAL", false]])("公開版型 %s 時，首頁預覽旁%s說明經典版不使用首頁設定", async (layout, noted) => {
    server();
    const user = setup({ publicLayout: { layout } });
    const note = () => screen.queryByText(/經典版不使用這些首頁設定/);
    expect(note() !== null).toBe(noted);
    await user.selectOptions(screen.getByRole("combobox", { name: "頁面" }), "blog");
    expect(note()).toBeNull();
  });

  it("替代文字只填空白時用中文說明", () => {
    server();
    setup({ initialTab: "images", content: { placements: { life: picture } } });
    const input = within(screen.getByRole("group", { name: "生活靈感區塊" })).getByLabelText<HTMLInputElement>("替代文字");
    fireEvent.change(input, { target: { value: "  " } });
    expect(input.validationMessage).toBe("請填寫替代文字（不能只有空白）");
    fireEvent.change(input, { target: { value: "海" } });
    expect(input.validationMessage).toBe("");
  });

  it("儲存衝突的提示固定在可見範圍並宣告；取代前先確認", async () => {
    const send = vi.fn(async (_url: string, init?: RequestInit) => (
      init?.method === "PUT" ? Response.json({ success: false, message: "草稿已被其他人修改" }, { status: 412 }) : ok(null)
    ));
    vi.stubGlobal("fetch", send);
    const user = setup();
    openSection("主視覺");
    const title = screen.getByLabelText("主視覺標題");
    fireEvent.change(title, { target: { value: "我的" } });
    title.focus();
    const alert = await screen.findByRole("alert", {}, AUTOSAVE);
    expect(alert.closest("[data-conflict]")).toHaveClass("fixed");
    expect(title).toHaveFocus();

    send.mockClear();
    await user.click(screen.getByRole("button", { name: "以我的內容取代" }));
    const dialog = screen.getByRole("dialog", { name: "以我的內容取代" });
    expect(dialog).toHaveTextContent(/對方尚未發布的修改會被.*取代/);
    expect(dialog).toHaveTextContent(/如果對方已經發布.*之後你發布時可能取代他已公開的內容/);
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(send).not.toHaveBeenCalled();
  });

  /** 第一次儲存回 412，之後由 `next` 回應。 */
  async function replacing(next: (init?: RequestInit) => Promise<Response>, props: Props = {}) {
    let first = true;
    const send = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT" && first) {
        first = false;
        return Response.json({ success: false, message: "草稿已被其他人修改" }, { status: 412 });
      }
      return next(init);
    });
    vi.stubGlobal("fetch", send);
    const user = setup(props);
    openSection("主視覺");
    const title = screen.getByLabelText("主視覺標題");
    fireEvent.change(title, { target: { value: "我的" } });
    await screen.findByRole("button", { name: "以我的內容取代" }, AUTOSAVE);
    const replace = async () => {
      await user.click(screen.getByRole("button", { name: "以我的內容取代" }));
      await user.click(screen.getByRole("button", { name: "確認取代" }));
    };
    const notice = () => within(document.querySelector<HTMLElement>("[data-conflict]")!);
    return { title, replace, notice };
  }

  it("取代進行中與失敗都顯示在衝突提示裡，改回原值（沒有未存內容）時也一樣", async () => {
    let respond!: (response: Response) => void;
    const { title, replace, notice } = await replacing(() => new Promise((resolve) => { respond = resolve; }));
    fireEvent.change(title, { target: { value: "" } });
    await replace();
    expect(notice().getByRole("status")).toHaveTextContent("正在以你的內容取代");
    await act(async () => respond(Response.json({ success: false, message: "草稿讀取失敗" }, { status: 500 })));
    expect(notice().getByText("草稿讀取失敗")).toBeInTheDocument();
    expect(notice().queryByRole("status")).toBeNull();
  });

  it("取代時文章已不公開，原因也顯示在衝突提示裡", async () => {
    const reason = "文章已不公開";
    const { replace, notice } = await replacing(async (init) => (init?.method === "PUT"
      ? Response.json({ success: false, message: reason, code: "POST_NOT_PUBLIC" }, { status: 409 })
      : ok({ revision: 7 })));
    await replace();
    expect(await notice().findByText(reason)).toBeInTheDocument();
  });

  it("取代後重新讀取公開內容；讀回來前不依舊值顯示相同", async () => {
    const { title, replace } = await replacing(async (init) => (init?.method === "PUT" ? saved(8) : ok({ revision: 7 })));
    fireEvent.change(title, { target: { value: "" } });
    refresh.mockClear();
    await replace();
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByText("草稿與公開內容相同")).toBeNull();
    expect(screen.getByText("有未發布的變更")).toBeInTheDocument();
  });
});

describe("他人同時發布", () => {
  const placed = (alt: string) => ({ image: "/api/files/a", alt, focus: { x: 50, y: 50 } });

  /** 第一次發布回 428 的伺服器；`fail` 之後的儲存一律失敗。 */
  function conflicted() {
    const state = { revision: 5, publishes: 0, fail: null as null | { message: string; code?: string } };
    const send = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/publish")) {
        return ++state.publishes === 1
          ? Response.json({ success: false, error: "公開內容已更新" }, { status: 428, headers: { "x-public-revision": "9" } })
          : ok({ publicRevision: 10 });
      }
      if (init?.method === "PUT") {
        return state.fail ? Response.json({ success: false, ...state.fail }, { status: 409 }) : saved(++state.revision);
      }
      return ok({});
    });
    vi.stubGlobal("fetch", send);
    return { send, state };
  }

  const element = (publicLayout: object, publicRevision = 3) => (
    <UploadPermissionProvider canUpload>
      <HomepageEditor initial={structuredClone(DEFAULT_HOMEPAGE)} canPublish publicRevision={publicRevision} draft={null}
        categories={[]} posts={posts} services={services} initialTab="images" publicLayout={publicLayout} />
    </UploadPermissionProvider>
  );
  const alt = (name: string) => within(screen.getByRole("group", { name })).getByLabelText("替代文字");
  const publicBefore = { layout: "CLASSIC", placements: { life: placed("舊"), cta: placed("原本") } };

  it("草稿只帶自己改過的鍵；他人發布的內容顯示在畫面上，不隨草稿送出", async () => {
    const { send } = conflicted();
    const { rerender } = render(element(publicBefore));
    const user = setupUser();

    fireEvent.change(alt("生活靈感區塊"), { target: { value: "我改的" } });
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    expect(Object.keys(lastContent(send).placements)).toEqual(["life"]);
    expect(lastContent(send)).not.toHaveProperty("sectionExtras");
    await user.click(screen.getByRole("button", { name: "發布" }));
    await screen.findByRole("button", { name: "仍要發布" });

    // router.refresh 帶回對方發布的新圖與新版型
    rerender(element({ layout: "NOTEBOOK", placements: { life: placed("舊"), cta: placed("對方的") } }, 9));
    expect(alt("合作區塊")).toHaveValue("對方的");
    expect(alt("生活靈感區塊")).toHaveValue("我改的");
    await user.click(screen.getByRole("button", { name: "仍要發布" }));
    await screen.findByText("已發布");
    expect(alt("生活靈感區塊")).toHaveValue("我改的");

    fireEvent.change(alt("合作區塊"), { target: { value: "再改" } });
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    // 已發布的鍵不再帶在之後的草稿
    expect(Object.keys(lastContent(send).placements)).toEqual(["cta"]);
    await user.click(screen.getByRole("tab", { name: "版型" }));
    expect(screen.getByRole("radio", { name: /^筆記風/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /^筆記風/ }).closest("label")).toHaveTextContent("使用中");
  });

  it("輸入再改回原值，草稿不帶該鍵；清掉公開圖片的空值照樣保留", async () => {
    const { send } = conflicted();
    render(element(publicBefore));
    const user = setupUser();

    fireEvent.change(alt("合作區塊"), { target: { value: "改一下" } });
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    fireEvent.change(alt("合作區塊"), { target: { value: "原本" } });
    await waitFor(() => expect(lastContent(send)).not.toHaveProperty("placements"), AUTOSAVE);

    await user.click(within(screen.getByRole("group", { name: "生活靈感區塊" })).getByRole("button", { name: /移除/ }));
    await waitFor(() => expect(lastContent(send).placements).toEqual({ life: { image: "", alt: "", focus: { x: 50, y: 50 } } }), AUTOSAVE);
  });

  it("新的公開內容讀回來前不列清單、不能確認，可重新讀取", async () => {
    conflicted();
    const { rerender } = render(element(publicBefore));
    const user = setupUser();
    fireEvent.change(alt("生活靈感區塊"), { target: { value: "我改的" } });
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    refresh.mockClear();
    await user.click(screen.getByRole("button", { name: "發布" }));
    const dialog = await screen.findByRole("dialog", { name: "公開內容已更新" });
    const confirm = within(dialog).getByRole("button", { name: "仍要發布" });
    expect(dialog).toHaveTextContent("正在讀取最新的公開內容");
    expect(dialog).not.toHaveTextContent("改成你的版本");
    expect(dialog).not.toHaveTextContent("不會改變公開內容");
    expect(confirm).toBeDisabled();

    refresh.mockClear();
    await user.click(within(dialog).getByRole("button", { name: "重新讀取" }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole("button", { name: "取消" })).toBeEnabled();

    rerender(element(publicBefore, 9));
    expect(dialog).toHaveTextContent("版面圖片「生活靈感區塊」");
    expect(confirm).toBeEnabled();
  });

  it("「公開內容已更新」的服務圖片帶服務名稱", async () => {
    conflicted();
    const { rerender } = render(element({ layout: "CLASSIC", placements: { "service:s1": placed("舊"), "service:s2": placed("舊") } }));
    const user = setupUser();
    fireEvent.change(alt("服務圖片：服務1"), { target: { value: "甲" } });
    fireEvent.change(alt("服務圖片：服務2"), { target: { value: "乙" } });
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    await user.click(screen.getByRole("button", { name: "發布" }));
    await screen.findByRole("button", { name: "仍要發布" });
    rerender(element({ layout: "CLASSIC", placements: { "service:s1": placed("舊"), "service:s2": placed("舊") } }, 9));
    expect(screen.getByRole("dialog", { name: "公開內容已更新" }))
      .toHaveTextContent("版面圖片「服務圖片：服務1」、版面圖片「服務圖片：服務2」");
  });

  it("「公開內容已更新」只列出會改成自己版本的項目，沒改的版面圖片保留", async () => {
    conflicted();
    const { rerender } = render(element(publicBefore));
    const user = setupUser();
    fireEvent.change(alt("生活靈感區塊"), { target: { value: "我改的" } });
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    await user.click(screen.getByRole("button", { name: "發布" }));
    await screen.findByRole("button", { name: "仍要發布" });
    rerender(element({ layout: "CLASSIC", placements: { life: placed("舊"), cta: placed("對方的") } }, 9));

    const dialog = screen.getByRole("dialog", { name: "公開內容已更新" });
    expect(dialog).toHaveTextContent("下列項目會改成你的版本：版面圖片「生活靈感區塊」。其他項目保留目前公開的內容。");
    expect(dialog).not.toHaveTextContent("合作區塊");
    expect(dialog).not.toHaveTextContent("取代較新");
  });

  it.each([
    { message: "寫入失敗" },
    { message: "文章已不公開", code: "POST_NOT_PUBLIC" },
  ])("儲存回「$message」時不能按「仍要發布」，仍可取消", async (failure) => {
    const { state } = conflicted();
    const { rerender } = render(element(publicBefore));
    const user = setupUser();
    fireEvent.change(alt("生活靈感區塊"), { target: { value: "我改的" } });
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    await user.click(screen.getByRole("button", { name: "發布" }));
    const confirm = await screen.findByRole("button", { name: "仍要發布" });
    rerender(element(publicBefore, 9));
    expect(confirm).toBeEnabled();

    state.fail = failure;
    fireEvent.change(alt("生活靈感區塊"), { target: { value: "又改了" } });
    expect(confirm).toBeDisabled();
    await screen.findAllByText(failure.message, {}, AUTOSAVE);
    expect(confirm).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("button", { name: "仍要發布" })).toBeNull();
  });
});
