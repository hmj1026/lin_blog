import type { Prisma } from "@prisma/client";
import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { assertReferencedMediaUsable, DeletedMediaReferenceError } from "@/lib/media-reference-lock";
import { siteFilePath } from "@/lib/media/site-file";
import { ToolValidationError } from "../../domain/errors";
import { toolContentSchema } from "../../domain/content";
import type { Tool } from "../../domain/tool";

export function parseTool(value: unknown): Tool {
  if (!value || typeof value !== "object" || !("slug" in value) || typeof value.slug !== "string" || value.slug.length > 80) throw new ToolValidationError("slug", "代稱格式或長度不正確");
  const result = toolContentSchema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue.path[0] === "content" ? issue.path.slice(1) : issue.path;
    const message = /[\u3400-\u9fff]/.test(issue.message) ? issue.message : "欄位格式不正確";
    throw new ToolValidationError(path.map(String).join("."), message);
  }
  const data = result.data;
  return { ...data, slug: value.slug, content: data.kind === "ARTICLE" ? { ...data.content, html: sanitizeContentByMode(data.content.html, false) } : data.content } as Tool;
}

export async function assertToolMedia(tx: Prisma.TransactionClient, tool: Tool) {
  const fields = [
    ["ogImage", tool.content.ogImage],
    ["html", tool.kind === "ARTICLE" ? tool.content.html : null],
    ["url", tool.kind === "DOWNLOAD" ? siteFilePath(tool.content.url) : null],
  ] as const;
  for (const [field, value] of fields) {
    // 逐欄檢查，畫面才能指出是哪一欄引用了已刪除的媒體
    await assertReferencedMediaUsable(tx, [value]).catch((error: unknown) => {
      if (!(error instanceof DeletedMediaReferenceError)) throw error;
      throw new ToolValidationError(field, error.message, error.status, error.code);
    });
  }
}
