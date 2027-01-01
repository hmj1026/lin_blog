import { z } from "zod";
import { calculatorDefinitions, isCalculatorKey } from "./calculators";

const string = () => z.string({ error: "請輸入文字" });
const copy = (max: number, name: string) => string().max(max, `${name}最多 ${max} 個字`);
const common = {
  name: copy(80, "名稱"), summary: copy(300, "說明"), whenToUse: copy(300, "使用時機"),
  next: z.discriminatedUnion("type", [z.object({ type: z.literal("none") }), z.object({ type: z.literal("services") }), z.object({ type: z.literal("post"), postId: copy(100, "文章識別碼").min(1, "請選擇文章") })]),
  seoTitle: copy(100, "搜尋標題"), seoDescription: copy(300, "搜尋描述"), ogImage: copy(2000, "圖片"),
};
const item = z.object({ id: copy(100, "識別碼").min(1, "請提供識別碼"), text: copy(160, "清單項目"), important: z.boolean({ error: "請指定是否重要" }) });
const prompt = z.object({ id: copy(100, "識別碼").min(1, "請提供識別碼"), title: copy(80, "指令標題"), when: copy(160, "使用時機"), text: copy(4000, "指令內容") });
const unique = (items: { id: string }[]) => new Set(items.map((entry) => entry.id)).size === items.length;
export const toolContentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("CHECKLIST"), calculatorKey: z.null(), content: z.object({ ...common, items: z.array(item).max(50, "清單最多 50 項").refine(unique, "清單識別碼重複") }) }),
  z.object({ kind: z.literal("PROMPTS"), calculatorKey: z.null(), content: z.object({ ...common, prompts: z.array(prompt).max(30, "指令最多 30 則").refine(unique, "指令識別碼重複") }) }),
  z.object({ kind: z.literal("ARTICLE"), calculatorKey: z.null(), content: z.object({ ...common, html: string() }) }),
  z.object({ kind: z.literal("DOWNLOAD"), calculatorKey: z.null(), content: z.object({ ...common, text: copy(1000, "下載說明"), url: copy(2000, "下載連結") }) }),
  z.object({ kind: z.literal("CALCULATOR"), calculatorKey: string().refine(isCalculatorKey, "試算器代號不正確"), content: z.object({ ...common, defaults: z.record(z.string(), z.union([z.number(), copy(100, "預設值"), z.null()])) }) }),
]).superRefine((value, ctx) => {
  if (value.kind !== "CALCULATOR" || !isCalculatorKey(value.calculatorKey)) return;
  const keys = new Set<string>(calculatorDefinitions[value.calculatorKey].fields.map((field) => field.key));
  for (const key of Object.keys(value.content.defaults)) {
    if (!keys.has(key)) ctx.addIssue({ code: "custom", path: ["content", "defaults", key], message: "試算器欄位不正確" });
  }
});
export type ToolContent = z.infer<typeof toolContentSchema>;
export function parseToolContent(value: unknown): ToolContent | null {
  const result = toolContentSchema.safeParse(value);
  return result.success ? result.data : null;
}
