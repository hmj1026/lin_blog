import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { toolsUseCases } from "@/modules/tools";
import { toolErrors } from "./errors";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return guardedRoute(request, "posts:write", "admin.tools.list_failed", async () =>
    jsonOk(await toolsUseCases.listAdmin()));
}

export async function POST(request: Request) {
  return guardedRoute(request, "posts:write", "admin.tools.create_failed", async () => {
    const input = await readJsonObject(request);
    const content = input.content;
    if (typeof input.slug !== "string" || !input.slug.trim()) {
      return jsonError("請輸入代稱");
    }
    if (!content || typeof content !== "object" || !("name" in content)
      || typeof content.name !== "string" || !content.name.trim()) {
      return jsonError("請輸入名稱");
    }
    // 公開快取不受影響：新工具一律未上架。
    const tool = await toolsUseCases.create(input);
    await recordAuditEventSafely({
      action: "tool.created",
      resourceType: "tool",
      resourceId: tool.id,
      summary: { scope: tool.kind },
    });
    return jsonOk({ id: tool.id }, { status: 201 });
  }, toolErrors);
}
