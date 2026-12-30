import { Parser } from "htmlparser2";
import { slugError } from "@/lib/validations/slug.schema";
import { isComplete, SAMPLE_TITLE_MARKER, type CaseMetric } from "./case-study";
import type { PostType } from "./post-type";

export type PublishField = "title" | "slug" | "excerpt" | "content" | "industry" | "metrics";
type PublishProblem = { field: PublishField; message: string };
type PublishInput = {
  type: PostType;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  industryId: string | null;
  metrics: CaseMetric[];
};

/** 逐段解析並解碼實體，跨行內標籤保留連續文字，略過註解與非顯示區塊。 */
function visibleContent(html: string) {
  const chunks: string[] = [];
  let hidden = false;
  let hasImage = false;
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === "style" || name === "script") hidden = true;
      if (!hidden && name === "img" && attrs.src?.trim()) hasImage = true;
    },
    onclosetag(name) {
      if (name === "style" || name === "script") hidden = false;
    },
    ontext(text) {
      if (!hidden) chunks.push(text);
    },
  });
  parser.end(html);
  return { text: chunks.join("").replace(/[\u200B-\u200D\u2060\uFEFF]/g, ""), hasImage };
}

/** 呼叫端須先依編輯模式清理內文。 */
export function publishProblems(post: PublishInput, industryMessage = "案例需要選擇產業才能發布", slugProblem = slugError(post.slug)): PublishProblem[] {
  const problems: PublishProblem[] = [];
  function checkPlaceholder(field: PublishField, label: string, value: string) {
    if (value.includes("【待補】")) problems.push({ field, message: `${label}仍含「【待補】」，請先補完內容` });
  }

  if (!post.title.trim()) problems.push({ field: "title", message: "請輸入標題" });
  checkPlaceholder("title", "標題", post.title);
  if (slugProblem) problems.push({ field: "slug", message: slugProblem });
  checkPlaceholder("excerpt", "摘要", post.excerpt);
  const { text, hasImage } = visibleContent(post.content);
  if (!text.trim() && !hasImage) problems.push({ field: "content", message: "內容清理後沒有可顯示的文字或圖片" });
  checkPlaceholder("content", "內容", text);
  if (post.type === "CASE") {
    if (!post.industryId) problems.push({ field: "industry", message: industryMessage });
    if (post.title.includes(SAMPLE_TITLE_MARKER)) problems.push({ field: "title", message: `標題仍含「${SAMPLE_TITLE_MARKER}」，請先改寫內容` });
    post.metrics.forEach((metric, index) => {
      if (metric.public && !isComplete(metric)) {
        problems.push({ field: "metrics", message: `第 ${index + 1} 筆指標要公開，請填寫名稱、數值、統計期間與口徑` });
      }
    });
  }
  return problems;
}
