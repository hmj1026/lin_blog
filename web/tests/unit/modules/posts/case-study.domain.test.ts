import { publishProblems } from "@/modules/posts/client";
import { describe, expect, it } from "vitest";
import {
  CASE_METRIC_LIMITS,
  caseMetricsSchema,
  findBrandNameMentions,
  parseStoredMetrics,
  toPublicCaseInfo,
  type CaseMetric,
} from "@/modules/posts/domain/case-study";

const metric = (patch: Partial<CaseMetric> = {}): CaseMetric => ({
  name: "觸及", value: "+804", period: "2026 上半年", basis: "平台後台", sourceNote: "客戶甲內部報表", public: true, ...patch,
});
const industry = { name: "醫療服務", slug: "medical", deletedAt: null };
const stored = { type: "CASE" as const, industry, metrics: [metric()], brandName: "客戶甲", brandPublic: false };

describe("成果指標驗證", () => {
  it("新指標預設不公開", () => {
    const [parsed] = caseMetricsSchema.parse([{ name: "觸及", value: "18.7 萬" }]);
    expect(parsed).toEqual({ name: "觸及", value: "18.7 萬", period: "", basis: "", sourceNote: "", public: false });
  });

  it("最多六筆", () => {
    expect(caseMetricsSchema.safeParse(Array.from({ length: CASE_METRIC_LIMITS.count }, () => metric())).success).toBe(true);
    expect(caseMetricsSchema.safeParse(Array.from({ length: CASE_METRIC_LIMITS.count + 1 }, () => metric())).success).toBe(false);
  });

  it.each(["name", "value", "period", "basis", "sourceNote"] as const)("%s 有長度上限，錯誤訊息不含輸入內容", (field) => {
    const tooLong = "密".repeat(CASE_METRIC_LIMITS[field] + 1);
    const result = caseMetricsSchema.safeParse([metric({ [field]: tooLong })]);
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).not.toContain("密密");
  });

  it("儲存的資料格式不符時略過，不讓讀取失敗", () => {
    expect(parseStoredMetrics(null)).toEqual([]);
    expect(parseStoredMetrics({ name: "不是陣列" })).toEqual([]);
    expect(parseStoredMetrics([null, "字串", { name: "觸及", value: "1" }])).toEqual([
      { name: "觸及", value: "1", period: "", basis: "", sourceNote: "", public: false },
    ]);
  });
});

describe("公開資料過濾", () => {
  it("只輸出公開指標，永遠不含來源備註", () => {
    const info = toPublicCaseInfo({ ...stored, metrics: [metric(), metric({ name: "內部指標", public: false })] });
    expect(info?.metrics).toEqual([{ name: "觸及", value: "+804", period: "2026 上半年", basis: "平台後台" }]);
    expect(JSON.stringify(info)).not.toMatch(/sourceNote|客戶甲|內部指標/);
  });

  it.each(["name", "value", "period", "basis"] as const)("缺少 %s 的指標即使標為公開也不輸出", (field) => {
    expect(toPublicCaseInfo({ ...stored, metrics: [metric({ [field]: " " })] })?.metrics).toEqual([]);
  });

  it("品牌名稱預設不輸出，選擇公開後才輸出", () => {
    expect(toPublicCaseInfo(stored)?.brandName).toBeNull();
    expect(toPublicCaseInfo({ ...stored, brandPublic: true })?.brandName).toBe("客戶甲");
  });

  it("文章不帶案例欄位", () => {
    expect(toPublicCaseInfo({ ...stored, type: "ARTICLE" })).toBeNull();
  });

  it("已刪除的產業不顯示", () => {
    expect(toPublicCaseInfo(stored)?.industry).toEqual({ name: "醫療服務", slug: "medical" });
    expect(toPublicCaseInfo({ ...stored, industry: { ...industry, deletedAt: new Date() } })?.industry).toBeNull();
    expect(toPublicCaseInfo({ ...stored, industry: null })?.industry).toBeNull();
  });
});

describe("發布檢查", () => {
  const ready = { slug: "demo", excerpt: "", content: "內文", type: "CASE" as const, title: "正式案例", industryId: "c-industry", metrics: [metric()] };

  it.each(["<style>p{}</style><script>文字</script><!--註解--><p>&nbsp;&#32;&#x200B;​</p>", '<img data-src="x" src=" ">', '<hr /><p style="text-align:center"></p>'])("無可顯示內容不能發布：%s", (content) => {
    expect(publishProblems({ ...ready, content })).toMatchObject([{ field: "content" }]);
  });

  it("圖片可單獨發布，屬性與樣式不檢查待補", () => {
    expect(publishProblems({ ...ready, content: '<style>【待補】</style><img alt="【待補】" src="/a">' })).toEqual([]);
  });

  it("一次指出所有問題，包含跨行內標籤的待補", () => {
    const problems = publishProblems({ ...ready, type: "ARTICLE", title: " ", slug: "/", excerpt: "【待補】", content: "【待<b>補】</b>" });
    expect(problems.map(p => p.field)).toEqual(["title", "slug", "excerpt", "content"]);
  });

  it("大量未閉合的小於符號仍可檢查標題", () => {
    expect(publishProblems({ ...ready, title: "【待補】", content: "<".repeat(100_000) })).toMatchObject([{ field: "title" }]);
  });

  it("資料齊全時沒有問題", () => {
    expect(publishProblems(ready)).toEqual([]);
  });

  it("案例必須選擇產業，標題不可含範例標記", () => {
    const problems = publishProblems({ ...ready, title: "【範例】診所", industryId: null });
    expect(problems.map(p => p.message).join()).toContain("產業");
    expect(problems.map(p => p.message).join()).toContain("【範例】");
  });

  it("公開指標需填寫期間與口徑，訊息只指出第幾筆", () => {
    const problems = publishProblems({ ...ready, metrics: [metric({ public: false, period: "" }), metric({ basis: "" })] });
    expect(problems).toHaveLength(1);
    expect(problems[0].message).toContain("第 2 筆");
    expect(problems[0].message).not.toContain("觸及");
  });

  it("文章不檢查案例欄位", () => {
    expect(publishProblems({ ...ready, type: "ARTICLE", title: "【範例】", industryId: null, metrics: [metric({ basis: "" })] })).toEqual([]);
  });
});

describe("未公開品牌名稱的提醒", () => {
  const fields = { title: "與客戶甲合作", excerpt: "摘要", content: "<p>客戶<strong>甲</strong>的案例</p>", seoTitle: "客戶甲", seoDescription: "客戶甲" };

  it("指出出現名稱的欄位，包含被標籤分開的內文", () => {
    expect(findBrandNameMentions("客戶甲", fields)).toEqual(["標題", "內文", "搜尋標題", "搜尋描述"]);
  });

  it("不分大小寫", () => {
    expect(findBrandNameMentions("Acme", { ...fields, excerpt: "ACME 的成果" })).toEqual(["摘要"]);
  });

  it("沒有填名稱時不提醒", () => {
    expect(findBrandNameMentions("  ", fields)).toEqual([]);
  });
});
