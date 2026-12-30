import { jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { guardedRoute } from "@/lib/server/guarded-route";
import { readJsonObject } from "@/lib/server/read-json";
import { adviceRules } from "@/modules/traffic-reports";

export const dynamic = "force-dynamic";

// 公開快取不受影響：門檻只用於後台的文章建議
export async function PUT(request: Request) {
  return guardedRoute(request, "settings:manage", "admin.analytics.advice_rules_failed", async () => {
    const rules = await adviceRules.update(await readJsonObject(request));
    await recordAuditEventSafely({
      action: "analytics.advice_rules_updated", resourceType: "site-settings", resourceId: "default",
      summary: { changedFields: ["trafficAdviceRules"] },
    });
    return jsonOk(rules);
  });
}
