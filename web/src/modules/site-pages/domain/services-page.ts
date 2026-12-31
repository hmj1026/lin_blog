import { z } from "zod";
import { isSiteImage } from "@/lib/frontend/site-identity";
import { flag, hasUniqueValues, text } from "@/lib/validations/fields";

/** 字數與數量上限。服務發布後不能刪除，上限須留給長期累積的下架服務。 */
export const SERVICES_LIMITS = {
  title: 80, intro: 300,
  concerns: 6, concernText: 80,
  services: 50, serviceName: 60, serviceSummary: 160, serviceItems: 12, serviceItem: 80,
  steps: 10, stepTitle: 40, stepDescription: 160,
  seoTitle: 100, seoDescription: 300,
} as const;

const copy = (max: number, name = "") => text.trim().max(max, `${name}最多 ${max} 個字`);
const listOf = <T extends z.ZodType>(item: T, max: number, name: string) => z.array(item).max(max, `${name}最多 ${max} 項`).default([]);

/** 出現在錨點與詢問連結，只允許不需編碼的字元。 */
export const serviceId = text.regex(/^[a-z0-9-]{1,40}$/, "服務的識別碼不正確");

const serviceSchema = z.object({
  /** 由伺服器產生，發布後固定；照片、困擾與詢問都以它對應，不可用名稱或順序代替。 */
  id: serviceId,
  name: copy(SERVICES_LIMITS.serviceName, "服務名稱"),
  summary: copy(SERVICES_LIMITS.serviceSummary, "一句說明"),
  items: z.array(copy(SERVICES_LIMITS.serviceItem, "服務內容每一項"))
    .transform((items) => items.filter(Boolean))
    .refine((items) => items.length <= SERVICES_LIMITS.serviceItems, `服務內容最多 ${SERVICES_LIMITS.serviceItems} 項`),
  /** false 為下架。 */
  enabled: flag,
});

/** 整頁一起編輯與發布的內容；全部是純文字。草稿允許尚未填完，完整檢查見 findServicesProblems。 */
export const servicesPageSchema = z.object({
  title: copy(SERVICES_LIMITS.title, "標題").default(""),
  intro: copy(SERVICES_LIMITS.intro, "說明").default(""),
  concerns: listOf(z.object({
    text: copy(SERVICES_LIMITS.concernText, "困擾"),
    serviceId: z.union([z.literal(""), serviceId], "困擾對應的服務不正確"),
  }), SERVICES_LIMITS.concerns, "困擾"),
  services: listOf(serviceSchema, SERVICES_LIMITS.services, "服務")
    .refine((services) => hasUniqueValues(services.map(({ id }) => id)), "服務的識別碼重複"),
  /** 頁面上的一則案例；空字串代表未指定。 */
  caseId: copy(60).default(""),
  steps: listOf(z.object({
    title: copy(SERVICES_LIMITS.stepTitle, "流程名稱"),
    description: copy(SERVICES_LIMITS.stepDescription, "流程說明"),
  }), SERVICES_LIMITS.steps, "合作流程"),
  seoTitle: copy(SERVICES_LIMITS.seoTitle, "SEO 標題").default(""),
  seoDescription: copy(SERVICES_LIMITS.seoDescription, "SEO 說明").default(""),
  ogImage: copy(2000).default(""),
  published: flag.default(false),
});

export type ServicesPage = z.infer<typeof servicesPageSchema>;
export type Service = ServicesPage["services"][number];

/** field 是編輯畫面上對應輸入框的 id。 */
export type ServicesProblem = { field: string; message: string };

const blank = (value: string) => !value.trim();

function concernProblems({ concerns, services }: ServicesPage): ServicesProblem[] {
  const open = new Set(services.filter(({ enabled }) => enabled).map(({ id }) => id));
  return concerns.flatMap(({ text, serviceId }, index) => [
    ...(blank(text) ? [{ field: `concern-${index}-text`, message: `第 ${index + 1} 個困擾：請填寫文字` }] : []),
    ...(open.has(serviceId) ? [] : [{
      field: `concern-${index}-service`,
      message: `第 ${index + 1} 個困擾：${serviceId ? "對應的服務已下架或不存在，請改選其他服務" : "請選擇對應的服務"}`,
    }]),
  ]);
}

/** 下架中的服務訪客看不到，可以尚未填完。 */
function serviceProblems({ services }: ServicesPage): ServicesProblem[] {
  return services.flatMap(({ id, name, summary, items, enabled }, index) => {
    if (!enabled) return [];
    const missing = [
      ...(blank(name) ? [["name", "名稱"]] : []),
      ...(blank(summary) ? [["summary", "一句說明"]] : []),
      ...(items.some((item) => !blank(item)) ? [] : [["items", "服務內容"]]),
    ];
    return missing.map(([key, label]) => ({ field: `service-${id}-${key}`, message: `第 ${index + 1} 項服務：請填寫${label}` }));
  });
}

/** 發布前必須處理的問題，依畫面順序排列；編輯畫面與伺服器共用。 */
export function findServicesProblems(page: ServicesPage): ServicesProblem[] {
  return [
    ...concernProblems(page),
    ...serviceProblems(page),
    ...page.steps.flatMap(({ title }, index) => (blank(title) ? [{ field: `step-${index}-title`, message: `合作流程第 ${index + 1} 步：請填寫名稱` }] : [])),
    ...(page.published && !page.services.some(({ enabled }) => enabled)
      ? [{ field: "services-published", message: "沒有上架中的服務，無法公開頁面。請至少上架一項服務，或取消「前台啟用此頁」" }] : []),
    ...(page.ogImage && !isSiteImage(page.ogImage)
      ? [{ field: "services-og-image", message: "分享圖片：請使用站內或指定 CDN 的圖片" }] : []),
  ];
}

/** 發布過的服務只能下架：還原舊版等情況少了它們時，補在最後並標為下架，識別碼因此不會遺失。 */
export function keepPublishedServices(page: ServicesPage, published: ServicesPage): ServicesPage {
  const kept = new Set(page.services.map(({ id }) => id));
  const missing = published.services.filter(({ id }) => !kept.has(id));
  return missing.length ? { ...page, services: [...page.services, ...missing.map((service) => ({ ...service, enabled: false }))] } : page;
}

/** 訪客看得到的內容；不含下架的服務與指向它們的困擾。 */
export function toServicesView({ title, intro, concerns, services, steps }: ServicesPage) {
  const open = services.filter(({ enabled }) => enabled);
  const names = new Map(open.map(({ id, name }) => [id, name]));
  return {
    title: title || "服務項目",
    intro,
    concerns: concerns.flatMap((concern) => {
      const serviceName = names.get(concern.serviceId);
      return concern.text && serviceName !== undefined ? [{ ...concern, serviceName }] : [];
    }),
    services: open.map(({ id, name, summary, items }) => ({ id, name, summary, items })),
    steps,
  };
}
export type ServicesView = ReturnType<typeof toServicesView>;

/** 已公開頁面中上架的服務，供合作聯絡表單選擇。 */
export function listOpenServices(page: ServicesPage): Array<{ id: string; name: string }> {
  return page.published ? page.services.filter(({ enabled }) => enabled).map(({ id, name }) => ({ id, name })) : [];
}
