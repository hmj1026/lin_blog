import { describe, expect, it } from "vitest";
import { parsePublishableServices, parseServicesDraft } from "@/modules/site-pages/application/services-draft";
import {
  findServicesProblems, keepPublishedServices, listOpenServices, servicesPageSchema, toServicesView, type ServicesPage,
} from "@/modules/site-pages/domain/services-page";

const service = (id: string, patch: object = {}) => ({ id, name: `服務 ${id}`, summary: "一句說明", items: ["項目"], enabled: true, ...patch });
const page = (patch: object = {}): ServicesPage => servicesPageSchema.parse({
  title: "服務", concerns: [{ text: "卡住了", serviceId: "b" }], services: [service("a"), service("b")],
  steps: [{ title: "了解需求", description: "說明目標" }], published: true, ...patch,
});
const fields = (content: ServicesPage) => findServicesProblems(content).map(({ field }) => field);

describe("服務項目頁的草稿", () => {
  it("沒有資料時是空白且未公開的頁面", () => {
    expect(servicesPageSchema.parse({})).toMatchObject({ concerns: [], services: [], steps: [], caseId: "", published: false });
  });

  it("允許尚未填完，並去除空白項目與前後空白", () => {
    const draft = parseServicesDraft({
      concerns: [{ text: "", serviceId: "" }], services: [service("a", { name: " 名稱 ", items: ["甲", " ", " 乙 "] })],
    });
    expect(draft.services[0]).toMatchObject({ name: "名稱", items: ["甲", "乙"] });
    expect(draft.concerns).toEqual([{ text: "", serviceId: "" }]);
  });

  it.each([
    ["識別碼重複", { services: [service("a"), service("a")] }],
    ["識別碼含不允許的字元", { services: [service("a b&c")] }],
    ["名稱過長", { services: [service("a", { name: "字".repeat(200) })] }],
    ["服務內容不是文字清單", { services: [service("a", { items: "<b>甲</b>" })] }],
  ])("%s時拒絕儲存", (_name, content) => {
    expect(() => parseServicesDraft(content)).toThrow();
  });
});

describe("發布前檢查", () => {
  it("填寫完整時可以發布", () => {
    expect(parsePublishableServices(page())).toEqual(page());
  });

  it.each([
    ["已下架", { services: [service("a"), service("b", { enabled: false })] }],
    ["不存在", { services: [service("a")] }],
    ["未選擇", { concerns: [{ text: "卡住了", serviceId: "" }] }],
  ])("困擾對應的服務%s時指出該欄位並拒絕", (_name, patch) => {
    expect(fields(page(patch))).toEqual(["concern-0-service"]);
    expect(() => parsePublishableServices(page(patch))).toThrow(/第 1 個困擾/);
  });

  it("所有服務都已下架時拒絕公開，關閉頁面則可以發布", () => {
    const content = { concerns: [], services: [service("a", { enabled: false })] };
    expect(fields(page(content))).toEqual(["services-published"]);
    expect(fields(page({ ...content, published: false }))).toEqual([]);
  });

  it.each([
    ["困擾文字", { concerns: [{ text: " ", serviceId: "b" }] }, "concern-0-text"],
    ["服務名稱", { services: [service("a"), service("b", { name: "" })] }, "service-b-name"],
    ["一句說明", { services: [service("a"), service("b", { summary: "" })] }, "service-b-summary"],
    ["服務內容", { services: [service("a"), service("b", { items: [] })] }, "service-b-items"],
    ["流程名稱", { steps: [{ title: "", description: "說明" }] }, "step-0-title"],
    ["分享圖片網址", { ogImage: "https://evil.example/a.png" }, "services-og-image"],
  ])("缺少或不正確的%s以欄位指出", (_name, patch, field) => {
    expect(fields(page(patch))).toEqual([field]);
  });

  it("下架中的服務可以尚未填完", () => {
    expect(fields(page({ services: [service("b"), service("c", { name: "", summary: "", items: [], enabled: false })] }))).toEqual([]);
  });
});

describe("固定的服務識別碼", () => {
  it("少了發布過的服務時補回並標為下架，其他內容與順序不變", () => {
    const published = page({ services: [service("a"), service("b"), service("c")] });
    const result = keepPublishedServices(page({ services: [service("b", { name: "改名" }), service("new")] }), published);
    expect(result.services.map(({ id, enabled }) => [id, enabled])).toEqual([["b", true], ["new", true], ["a", false], ["c", false]]);
    expect(result.services[0].name).toBe("改名");
  });

  it("沒有缺少時原樣回傳", () => {
    const content = page();
    expect(keepPublishedServices(content, page())).toBe(content);
  });

  it("調整順序與名稱後，困擾仍指向原本的服務", () => {
    const view = toServicesView(page({ services: [service("b", { name: "新名稱" }), service("a")] }));
    expect(view.concerns).toEqual([{ text: "卡住了", serviceId: "b", serviceName: "新名稱" }]);
  });
});

describe("給訪客的內容", () => {
  it("不含下架的服務、指向它的困擾與後台欄位", () => {
    const view = toServicesView(page({ services: [service("a"), service("b", { name: "下架機密", enabled: false })] }));
    expect(view.services).toEqual([{ id: "a", name: "服務 a", summary: "一句說明", items: ["項目"] }]);
    expect(view.concerns).toEqual([]);
    expect(JSON.stringify(view)).not.toContain("下架機密");
  });

  it("標題留空時使用頁面名稱", () => {
    expect(toServicesView(page({ title: "" })).title).toBe("服務項目");
  });

  it("只有頁面公開時才提供上架中的服務供詢問", () => {
    const content = { services: [service("a"), service("b", { enabled: false })] };
    expect(listOpenServices(page(content))).toEqual([{ id: "a", name: "服務 a" }]);
    expect(listOpenServices(page({ ...content, published: false }))).toEqual([]);
  });
});
