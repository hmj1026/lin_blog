import { describe, expect, it } from "vitest";
import { firstContentImage, resolveCaseCover } from "@/modules/posts/domain/case-cover";
import { findBrandNameMentions, keepPrivate, sharedPeriod, toPublicCaseInfo, type CaseMetric } from "@/modules/posts/domain/case-study";
import { publishProblems } from "@/modules/posts/domain/publish-check";

const metric = (patch: Partial<CaseMetric> = {}): CaseMetric => ({
  name: "觸及", value: "+804", period: "", basis: "", sourceNote: "內部備註", public: true, ...patch,
});
const info = (patch: object) => toPublicCaseInfo({ type: "CASE", metrics: [metric()], ...patch });

describe("公開指標的統計期間", () => {
  it("案例填一次期間即可公開，口徑選填", () => {
    expect(info({ casePeriod: "2026 上半年" })?.metrics).toEqual([{ name: "觸及", value: "+804", period: "2026 上半年", basis: "" }]);
  });

  it("升級前各筆自己的期間與口徑照常顯示；案例期間有值時優先", () => {
    const metrics = [metric({ period: "第一季", basis: "後台" }), metric({ period: "第二季", basis: "問卷" })];
    expect(info({ metrics })?.metrics.map(({ period, basis }) => [period, basis])).toEqual([["第一季", "後台"], ["第二季", "問卷"]]);
    expect(info({ metrics, casePeriod: "全年" })?.metrics.map(({ period }) => period)).toEqual(["全年", "全年"]);
  });

  it("沒有任何期間的指標不公開", () => {
    expect(info({ casePeriod: " " })?.metrics).toEqual([]);
    expect(info({})?.metrics).toEqual([]);
  });

  it("沒有公開指標時，期間也不輸出", () => {
    expect(JSON.stringify(info({ metrics: [metric({ public: false })], casePeriod: "機密期間" }))).not.toMatch(/機密期間|內部備註|觸及/);
  });

  it("有公開指標時才輸出案例的資料期間", () => {
    expect(info({ casePeriod: " 全年 " })?.period).toBe("全年");
    expect(info({ casePeriod: " " })?.period).toBeNull();
    expect(info({ metrics: [metric({ public: false })], casePeriod: "全年" })?.period).toBeNull();
  });

  it("標示封面是不是專用的案例封面", () => {
    expect(info({ caseCoverImage: "/api/files/a" })?.ownCover).toBe(true);
    expect(info({ coverImage: "/api/files/a", caseCoverImage: " " })?.ownCover).toBe(false);
  });

  it("各筆期間相同才能帶入案例期間，未填的不計", () => {
    expect(sharedPeriod([metric({ period: "上半年" }), metric({ period: "上半年" }), metric()])).toBe("上半年");
    expect(sharedPeriod([metric({ period: "上半年" }), metric({ period: "下半年" })])).toBe("");
    expect(sharedPeriod([])).toBe("");
  });

  it("未公開指標的期間不帶入，也不影響公開指標", () => {
    const hidden = metric({ period: "內部期間", public: false });
    expect(sharedPeriod([hidden])).toBe("");
    expect(sharedPeriod([metric(), hidden])).toBe("");
    expect(sharedPeriod([metric({ period: "上半年" }), hidden])).toBe("上半年");
  });
});

describe("發布檢查", () => {
  const ready = { slug: "demo", excerpt: "", content: "內文", type: "CASE" as const, title: "案例", industryId: "i", metrics: [metric()], casePeriod: "上半年" };

  it("口徑可留空；沒有期間時只指出案例的期間一次", () => {
    expect(publishProblems(ready)).toEqual([]);
    expect(publishProblems({ ...ready, casePeriod: null, metrics: [metric(), metric()] })).toEqual([
      { field: "casePeriod", message: expect.stringContaining("統計期間") },
    ]);
  });

  it("沒有公開指標，或公開指標仍有自己的期間時，不要求案例期間", () => {
    expect(publishProblems({ ...ready, casePeriod: null, metrics: [metric({ public: false })] })).toEqual([]);
    expect(publishProblems({ ...ready, casePeriod: null, metrics: [metric({ period: "上半年" })] })).toEqual([]);
  });
});

describe("還原與匯入不重新公開", () => {
  const current = { metrics: [metric()], casePeriod: "上半年", brandName: null, brandPublic: false };

  it("期間移到案例後，顯示內容相同的指標維持公開", () => {
    const metrics = [metric({ period: "上半年" })];
    expect(keepPrivate({ metrics }, current)).toEqual({ changes: { metrics, casePeriod: null }, hidden: [] });
  });

  it("期間不同就改為不公開，舊資料不套用目前的期間", () => {
    const { changes, hidden } = keepPrivate({ metrics: [metric({ period: "去年" })] }, current);
    expect(changes).toEqual({ metrics: [metric({ period: "去年", public: false })], casePeriod: null });
    expect(hidden).toEqual(["指標「觸及」"]);
  });

  it("指標沒有自己的期間時沿用目前的案例期間", () => {
    expect(keepPrivate({ metrics: [metric()] }, current)).toEqual({ changes: { metrics: [metric()] }, hidden: [] });
  });
});

it("品牌名稱提醒涵蓋顯示的期間與案例封面替代文字", () => {
  const fields = { title: "", excerpt: "", content: "", seoTitle: "", seoDescription: "" };
  expect(findBrandNameMentions("客戶甲", { ...fields, metrics: [metric()], casePeriod: "客戶甲檔期", caseCoverImageAlt: "客戶甲門市" }))
    .toEqual(["公開指標", "案例封面替代文字"]);
  expect(findBrandNameMentions("客戶甲", { ...fields, metrics: [metric({ public: false })], casePeriod: "客戶甲檔期" })).toEqual([]);
});

describe("封面順序", () => {
  const content = '<p>文字</p><img src="/api/files/c" alt="內文圖">';

  it("案例封面、文章封面、內文第一張圖，都沒有時為 null", () => {
    const post = { caseCoverImage: "/a.png", caseCoverImageAlt: " 案例圖 ", coverImage: "/b.png", coverImageAlt: "文章圖", content };
    expect(resolveCaseCover(post)).toEqual({ image: "/a.png", alt: "案例圖" });
    expect(resolveCaseCover({ ...post, caseCoverImage: null })).toEqual({ image: "/b.png", alt: "文章圖" });
    expect(resolveCaseCover({ content })).toEqual({ image: "/api/files/c", alt: "內文圖" });
    expect(resolveCaseCover({ content: "<p>文字</p>" })).toBeNull();
    expect(resolveCaseCover({})).toBeNull();
  });

  it.each([
    ["資料網址", "data:image/png;base64,AA"],
    ["程式網址", "javascript:alert(1)"],
    ["省略通訊協定", "//evil.example/a.png"],
    ["反斜線", "/\\evil.example/a.png"],
    ["編碼過的程式網址", "java&#115;cript:alert(1)"],
    ["相對路徑", "a.png"],
    ["空白", " "],
  ])("略過%s，改用下一張可讀取的圖", (_name, src) => {
    expect(firstContentImage(`<img src="${src}">`)).toBeNull();
    expect(firstContentImage(`<img src="${src}"><img src="https://img.example/a.png?a=1&amp;b=2">`))
      .toEqual({ image: "https://img.example/a.png?a=1&b=2", alt: "" });
  });

  it.each([
    ["hidden 屬性", '<img hidden src="/a">'],
    ["hidden 的外層", '<div hidden><p>文字<br></p><span><img src="/a"></span></div>'],
    ["display:none", '<img style="color:red; Display : none !important" src="/a">'],
    ["display:none 的外層", '<div style="display:none"><p>文字<img src="/a"></p></div>'],
    ["追蹤像素", '<img src="/a" width="1" height="1">'],
    ["寬為 0", '<img src="/a" width="0">'],
    ["樣式高為 1px", '<img src="/a" style="width:100px;height:1px">'],
  ])("略過看不見的圖：%s", (_name, html) => {
    expect(firstContentImage(html)).toBeNull();
    expect(firstContentImage(`${html}<img src="/b" width="800" style="width:100%;height:auto">`)).toEqual({ image: "/b", alt: "" });
  });

  it("不讀取註解、樣式與程式中的圖片", () => {
    expect(firstContentImage('<!--<img src="/a">--><style><img src="/b"></style><script>"<img src=/c>"</script><template><img src="/d"></template>')).toBeNull();
  });
});
