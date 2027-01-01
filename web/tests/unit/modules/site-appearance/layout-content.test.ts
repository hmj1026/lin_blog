import { describe, expect, it, vi } from "vitest";
import { SITE_LAYOUTS } from "@/modules/site-appearance/domain";
import { ARRANGEMENT_DECLARATIONS, PLACEMENTS } from "@/modules/site-appearance/domain/declarations";
import {
  DEFAULT_HOMEPAGE, findBlankV9Titles, homepageDraftSchema, homepageSchema,parsePublishableHomepage, toRenderableHomepage, type Homepage,
} from "@/modules/site-appearance/domain/homepage";
import {
  blankMissingLayoutKeys, defaultArrangement, layoutColumns, mergeLayoutContent, omitUnchangedLayoutKeys, pickLayoutContent,
  readLayoutContent, resolveSelectedLayout,
} from "@/modules/site-appearance/domain/layout-content";

const draft = (patch: object) => ({ ...structuredClone(DEFAULT_HOMEPAGE), ...patch }) as Homepage;
const image = { image: "/api/files/a", alt: "海邊", focus: { x: 20, y: 80 } };

describe("版型內容逐鍵併入", () => {
  const cleared = { image: "", alt: "", focus: { x: 50, y: 50 } };

  it("三個物件以鍵併入，缺少的鍵沿用底下的值，空值照樣蓋掉", () => {
    const base = { layout: "CLASSIC", placements: { life: image, cta: image }, sectionExtras: { hero: { focus: { x: 1, y: 2 } } } };
    expect(mergeLayoutContent(base, { placements: { life: cleared }, arrangements: { V9: defaultArrangement("V9") } })).toEqual({
      ...base, placements: { life: cleared, cta: image }, arrangements: { V9: defaultArrangement("V9") },
    });
    expect(mergeLayoutContent(base, undefined)).toEqual(base);
  });

  it("還原的版本缺少目前有的鍵時補上空值；沒有該欄位的舊版本不動", () => {
    const current = {
      placements: { life: image, cta: image },
      arrangements: { V9: { ...defaultArrangement("V9"), options: { showLatest: false } } },
      sectionExtras: { hero: { focus: { x: 1, y: 2 } }, services: { title: "服務" } },
    };
    expect(blankMissingLayoutKeys({ placements: { life: image }, arrangements: {}, sectionExtras: {} }, current)).toEqual({
      placements: { life: image, cta: cleared },
      arrangements: { V9: defaultArrangement("V9") },
      sectionExtras: {
        hero: { focus: { x: 50, y: 50 } },
        services: { eyebrow: "", title: "", description: "", links: [], serviceIds: [] },
      },
    });
    expect(blankMissingLayoutKeys({ sections: [] }, current)).toEqual({ sections: [] });
  });
});

describe("略過沒改的鍵", () => {
  const cleared = { image: "", alt: "", focus: { x: 50, y: 50 } };
  const published = {
    layout: "EDITORIAL", placements: { life: image }, sectionExtras: { cta: { eyebrow: "", title: "聊聊", description: "", links: [] } },
  };

  it("與公開值相同、或公開沒有而值是空的鍵不留在草稿", () => {
    expect(omitUnchangedLayoutKeys({
      layout: "EDITORIAL",
      placements: { life: { focus: image.focus, alt: image.alt, image: image.image }, cta: cleared },
      sectionExtras: { cta: published.sectionExtras.cta, hero: { focus: { x: 50, y: 50 } } },
      arrangements: { V9: defaultArrangement("V9") },
    }, published)).toEqual({});
  });

  it("與公開值不同的鍵保留，包含清掉公開圖片的空值", () => {
    const edits = { layout: "NOTEBOOK", placements: { life: cleared, cta: image } };
    expect(omitUnchangedLayoutKeys(edits, published)).toEqual(edits);
  });
});

describe("版型宣告", () => {
  it("V9 可以選用，支援工具箱區塊與頁首位置", () => {
    expect(SITE_LAYOUTS).toContain("V9");
    expect(ARRANGEMENT_DECLARATIONS.V9).toMatchObject({
      blocks: ["hero", "content", "services", "cases", "tools", "about", "life"],
      palettes: { forest: "森林" },
    });
    expect(Object.keys(PLACEMENTS)).toEqual([
      "blog-header", "services-header", "cases-header", "tools-header", "contact-header", "life", "cta",
    ]);
  });

  it("預設編排不開啟工具箱，升級後首頁維持原樣", () => {
    const { blocks, palette, options } = defaultArrangement("V9");
    expect(blocks.filter(({ enabled }) => !enabled).map(({ key }) => key)).toEqual(["tools"]);
    expect({ palette, options }).toEqual({ palette: "forest", options: { showLatest: true } });
  });
});

describe("工具箱區塊的補充內容", () => {
  const toolId = (n: number) => `ctool0000000${n}`;
  const copy = { eyebrow: "", title: "工具", description: "", links: [] };
  const publish = (toolIds: unknown) => parsePublishableHomepage(draft({ sectionExtras: { tools: { ...copy, toolIds } } }));

  it("最多挑選 3 個不重複的工具，沒有欄位時是空清單", () => {
    expect(publish([toolId(1), toolId(2), toolId(3)]).sectionExtras?.tools?.toolIds).toHaveLength(3);
    expect(publish(undefined).sectionExtras?.tools?.toolIds).toEqual([]);
    expect(() => publish([1, 2, 3, 4].map(toolId))).toThrow("最多指定 3 個工具");
    expect(() => publish([toolId(1), toolId(1)])).toThrow("指定的工具重複");
  });

  it("舊內容沒有 toolIds 仍可讀取；壞掉的項目略過並回報", () => {
    const report = vi.fn();
    expect(readLayoutContent({ sectionExtras: { tools: copy } }, report).sectionExtras.tools).toEqual({ ...copy, toolIds: [] });
    expect(report).not.toHaveBeenCalled();
    const stored = { sectionExtras: { tools: { ...copy, toolIds: ["壞的", toolId(1), 5] } } };
    expect(readLayoutContent(stored, report).sectionExtras.tools?.toolIds).toEqual([toolId(1)]);
    expect(report).toHaveBeenCalledWith({ part: "sectionExtras", key: "tools", reason: "invalid" });
  });
});

describe("選用版型的讀寫規則", () => {
  it("舊版型同時寫入 layoutKey 與選用紀錄", () => {
    expect(layoutColumns("EDITORIAL", "CLASSIC"))
      .toEqual({ layoutKey: "EDITORIAL", selection: { layout: "EDITORIAL", legacy: "EDITORIAL" } });
  });

  it.each([["NOTEBOOK", "NOTEBOOK"], [null, "CLASSIC"], ["MAGAZINE", "CLASSIC"]])(
    "選 V9 時 layoutKey 維持舊版認得的值（原本 %s）", (current, legacy) => {
      expect(layoutColumns("V9", current)).toEqual({ layoutKey: legacy, selection: { layout: "V9", legacy } });
    },
  );

  it("layoutKey 等於 legacy 才採用選用紀錄", () => {
    const report = vi.fn();
    const selection = { layout: "V9", legacy: "EDITORIAL" };
    expect(resolveSelectedLayout({ layoutKey: "EDITORIAL", selection }, report)).toBe("V9");
    // 舊版映像改了 layoutKey
    expect(resolveSelectedLayout({ layoutKey: "NOTEBOOK", selection }, report)).toBe("NOTEBOOK");
    expect(report).not.toHaveBeenCalled();
  });

  it.each([null, undefined])("沒有選用紀錄（%s）時用 layoutKey", (selection) => {
    const report = vi.fn();
    expect(resolveSelectedLayout({ layoutKey: "NOTEBOOK", selection }, report)).toBe("NOTEBOOK");
    expect(report).not.toHaveBeenCalled();
  });

  it.each(["V9", 1, {}, { layout: "EDITORIAL" }])("選用紀錄損壞 %j 時用 layoutKey 並回報", (selection) => {
    const report = vi.fn();
    expect(resolveSelectedLayout({ layoutKey: "NOTEBOOK", selection }, report)).toBe("NOTEBOOK");
    expect(report).toHaveBeenCalledWith({ part: "layout", reason: "invalid" });
  });

  it("選用不認得的版型時用 layoutKey 並回報", () => {
    const report = vi.fn();
    const stored = { layoutKey: "EDITORIAL", selection: { layout: "MAGAZINE", legacy: "EDITORIAL" } };
    expect(resolveSelectedLayout(stored, report)).toBe("EDITORIAL");
    expect(report).toHaveBeenCalledWith({ part: "layout", key: "MAGAZINE", reason: "unknown" });
  });
});

describe("儲存的版面內容", () => {
  it("缺欄位時是空值，不回報", () => {
    const report = vi.fn();
    expect(readLayoutContent({ arrangements: null, sectionExtras: null, placements: null }, report))
      .toEqual({ arrangements: {}, sectionExtras: {}, placements: {} });
    expect(readLayoutContent({ arrangements: { V9: {} }, sectionExtras: {}, placements: {} }, report).arrangements)
      .toEqual({ V9: defaultArrangement("V9") });
    expect(report).not.toHaveBeenCalled();
  });

  it("只把無效的項目改用預設並回報，其餘照常", () => {
    const report = vi.fn();
    const link = { label: "看", href: "/a" };
    const result = readLayoutContent({
      arrangements: { V9: { blocks: "x", palette: "neon", options: { showLatest: false } } },
      sectionExtras: {
        hero: { focus: { x: 500, y: 0 } },
        cta: { title: "聊聊", description: 3, links: [link, { label: "壞", href: "javascript:1" }] },
      },
      placements: { life: { ...image, focus: { x: -1, y: 0 } }, cta: "x", unknown: image, "blog-header": image },
    }, report);
    expect(result.arrangements.V9).toEqual({ ...defaultArrangement("V9"), options: { showLatest: false } });
    expect(result.sectionExtras).toEqual({
      hero: { focus: { x: 50, y: 50 } },
      cta: { eyebrow: "", title: "聊聊", description: "", links: [link] },
    });
    expect(result.placements).toEqual({ life: { ...image, focus: { x: 50, y: 50 } }, "blog-header": image });
    expect(report.mock.calls.map(([problem]) => `${problem.part}:${problem.key}`).sort()).toEqual([
      "arrangements:V9", "arrangements:undefined", "placements:cta", "placements:life", "placements:unknown",
      "sectionExtras:cta", "sectionExtras:cta", "sectionExtras:hero",
    ]);
  });

  it("整套編排不是物件時用預設並回報", () => {
    const report = vi.fn();
    const stored = { arrangements: { V9: "x" }, sectionExtras: null, placements: null };
    expect(readLayoutContent(stored, report).arrangements.V9).toEqual(defaultArrangement("V9"));
    expect(report).toHaveBeenCalledWith({ part: "arrangements", key: "V9", reason: "invalid" });
  });

  it.each(["arrangements", "sectionExtras", "placements"])("整欄 %s 不是物件時回報", (part) => {
    const report = vi.fn();
    readLayoutContent({ arrangements: null, sectionExtras: null, placements: null, [part]: "x" }, report);
    expect(report).toHaveBeenCalledWith({ part, reason: "invalid" });
  });

  it("舊版本紀錄沒有的鍵不補上", () => {
    expect(pickLayoutContent({}, vi.fn())).toEqual({});
    expect(pickLayoutContent({ layout: "EDITORIAL", placements: {} }, vi.fn()))
      .toEqual({ layout: "EDITORIAL", placements: {} });
  });
});

describe("首頁草稿的版型欄位", () => {
  it("四個鍵都是選填", () => {
    expect(homepageDraftSchema.parse(DEFAULT_HOMEPAGE)).not.toHaveProperty("layout");
    expect(parsePublishableHomepage(draft({}))).not.toHaveProperty("placements");
  });

  it("草稿允許未填完，焦點預設置中", () => {
    const parsed = homepageDraftSchema.parse(draft({
      layout: "EDITORIAL", placements: { "service:abc-1": { image: "/api/files/a" } }, sectionExtras: { hero: {} },
    }));
    expect(parsed.placements).toEqual({ "service:abc-1": { image: "/api/files/a", alt: "", focus: { x: 50, y: 50 } } });
    expect(parsed.sectionExtras).toEqual({ hero: { focus: { x: 50, y: 50 } } });
  });

  it.each([
    ["不認得的位置", { placements: { sidebar: image } }],
    ["服務 ID 不合法", { placements: { "service:甲": image } }],
    ["焦點超出範圍", { placements: { life: { ...image, focus: { x: 101, y: 0 } } } }],
    ["超過數量", { placements: Object.fromEntries(Array.from({ length: 58 }, (_, i) => [`service:s${i}`, image])) }],
    ["不認得的編排", { arrangements: { MAGAZINE: defaultArrangement("V9") } }],
    ["區塊重複", { arrangements: { V9: { ...defaultArrangement("V9"), blocks: [{ key: "hero", enabled: true }] } } }],
    ["自訂配色", { arrangements: { V9: { ...defaultArrangement("V9"), palette: "#fff" } } }],
  ])("草稿拒絕%s", (_, patch) => {
    expect(() => homepageDraftSchema.parse(draft(patch))).toThrow();
  });

  it("發布時有圖必填替代文字，圖片須為站內或指定 CDN", () => {
    expect(() => parsePublishableHomepage(draft({ placements: { life: { ...image, alt: " " } } })))
      .toThrow("版面圖片「生活靈感區塊」替代文字");
    expect(() => parsePublishableHomepage(draft({ placements: { cta: { ...image, image: "https://evil.example/a.jpg" } } })))
      .toThrow("版面圖片「合作區塊」圖片");
    expect(parsePublishableHomepage(draft({ placements: { life: { image: "", alt: "", focus: image.focus } } })).placements)
      .toHaveProperty("life");
  });

  describe("以 V9 發布時，開啟的區塊必須有標題", () => {
    const services = { eyebrow: "", title: " ", description: "", links: [], serviceIds: [] };
    const arrangement = defaultArrangement("V9");
    const without = (off: string) => ({ V9: { ...arrangement, blocks: arrangement.blocks.map((block) => (block.key === off ? { ...block, enabled: false } : block)) } });
    const sections = DEFAULT_HOMEPAGE.sections.map((section) => (section.key === "featured" ? { ...section, title: "", enabled: false } : section));

    it("指出空白的共用區塊與補充區塊；共用區塊在其他版型的開關不影響", () => {
      const parse = () => parsePublishableHomepage(draft({ layout: "V9", sections, sectionExtras: { services } }));
      expect(parse).toThrow("首頁區塊「編輯精選」標題：請填寫標題");
      expect(parse).toThrow("區塊「專業服務」標題：請填寫標題");
    });

    it("草稿沒有帶服務內容時先不擋，併入公開值後的完整內容仍沒有標題才算問題", () => {
      const cta = { eyebrow: "", title: "合作", description: "", links: [] };
      expect(() => parsePublishableHomepage(draft({ layout: "V9", sectionExtras: { cta } }))).not.toThrow();
      const merged = (extras: object) => draft({ layout: "V9", sectionExtras: extras });
      const problem = ["區塊「專業服務」標題：請填寫標題"];
      expect(findBlankV9Titles(merged({ cta }))).toEqual(problem);
      expect(findBlankV9Titles(draft({ layout: "V9" }))).toEqual(problem);
      expect(findBlankV9Titles(merged({ services: { ...services, title: "服務" } }))).toEqual([]);
      expect(findBlankV9Titles(draft({ layout: "V9", arrangements: without("services") }))).toEqual([]);
      expect(findBlankV9Titles(draft({ layout: "EDITORIAL" }))).toEqual([]);
    });

    it("關閉該區塊或改用其他版型時可以發布", () => {
      expect(() => parsePublishableHomepage(draft({ layout: "V9", sections, arrangements: without("content") }))).not.toThrow();
      expect(() => parsePublishableHomepage(draft({ layout: "V9", sectionExtras: { services }, arrangements: without("services") }))).not.toThrow();
      expect(() => parsePublishableHomepage(draft({ layout: "EDITORIAL", sections, sectionExtras: { services } }))).not.toThrow();
    });
  });

  it("草稿預覽略過區塊補充內容裡不安全或沒有文字的連結", () => {
    const links = [{ label: "看", href: "javascript:1" }, { label: " ", href: "/a" }, { label: "好", href: "/contact" }];
    const cta = { eyebrow: "", title: "合作", description: "", links };
    const hero = { focus: { x: 1, y: 2 } };
    expect(toRenderableHomepage(draft({ sectionExtras: { cta, hero } })).sectionExtras).toEqual({ cta: { ...cta, links: [links[2]] }, hero });
  });

  it("發布時拒絕不認得的版型與不安全的連結", () => {
    expect(() => parsePublishableHomepage(draft({ layout: "MAGAZINE" }))).toThrow("請選擇內建的版型");
    const sectionExtras = { services: { title: "服務", links: [{ label: "看", href: "javascript:1" }] } };
    expect(() => parsePublishableHomepage(draft({ sectionExtras }))).toThrow("區塊「專業服務」連結 1網址");
  });

  it("舊的首頁寫入端點不接受版型欄位", () => {
    expect(() => homepageSchema.parse(draft({ layout: "EDITORIAL" }))).toThrow();
  });

  it("專業服務可指定最多 5 個服務，空陣列為預設", () => {
    const services = (serviceIds?: unknown) => draft({ sectionExtras: { services: { serviceIds } } });
    expect(homepageDraftSchema.parse(services()).sectionExtras?.services?.serviceIds).toEqual([]);
    expect(parsePublishableHomepage(services(["a-1", "b-2"])).sectionExtras?.services?.serviceIds).toEqual(["a-1", "b-2"]);
    for (const invalid of [["a", "a"], ["a", "b", "c", "d", "e", "f"], ["甲"], "a"]) {
      expect(() => homepageDraftSchema.parse(services(invalid))).toThrow();
    }
  });

  it("讀取時只略過無效或重複的服務 ID 並回報", () => {
    const report = vi.fn();
    const sectionExtras = { services: { title: "服務", serviceIds: ["a", "甲", "a", "b", "c", "d", "e", "f"] } };
    expect(readLayoutContent({ sectionExtras }, report).sectionExtras.services)
      .toMatchObject({ title: "服務", serviceIds: ["a", "b", "c", "d", "e"] });
    expect(report).toHaveBeenCalledWith({ part: "sectionExtras", key: "services", reason: "invalid" });
  });

  it("讀取版面圖片時清空不合格的來源，缺替代文字也記錄", () => {
    const report = vi.fn();
    const { placements } = readLayoutContent({
      placements: { life: { ...image, image: "https://evil.example/a.jpg" }, cta: { ...image, alt: "" } },
    }, report);
    expect(placements).toEqual({ life: { ...image, image: "" }, cta: { ...image, alt: "" } });
    expect(report.mock.calls).toEqual([
      [{ part: "placements", key: "life", reason: "invalid" }], [{ part: "placements", key: "cta", reason: "invalid" }],
    ]);
  });

  it("工具箱區塊與頁首位置可以發布；開啟區塊時標題必填", () => {
    const arrangement = defaultArrangement("V9");
    const enabled = {
      layout: "V9",
      arrangements: { V9: { ...arrangement, blocks: arrangement.blocks.map((block) => ({ ...block, enabled: block.key === "tools" })) } },
    };
    const extras = (title: string) => ({ sectionExtras: { tools: { eyebrow: "", title, description: "", links: [], toolIds: [] } } });
    const placed = { placements: { "tools-header": image } };
    expect(() => homepageDraftSchema.parse(draft({ ...enabled, ...placed }))).not.toThrow();
    expect(parsePublishableHomepage(draft({ ...enabled, ...extras("工具"), ...placed })).placements).toEqual(placed.placements);
    expect(() => parsePublishableHomepage(draft({ ...enabled, ...extras(" ") }))).toThrow("區塊「行銷工具箱」標題：請填寫標題");
    // 併入公開值後仍沒有標題也要擋
    expect(findBlankV9Titles(draft(enabled) as Homepage)).toEqual(["區塊「行銷工具箱」標題：請填寫標題"]);
  });

  it("預覽略過不安全的版面圖片", () => {
    const content = draft({ placements: { life: image, cta: { ...image, image: "https://evil.example/a.jpg" } } });
    expect(toRenderableHomepage(content).placements).toEqual({ life: image });
  });
});
