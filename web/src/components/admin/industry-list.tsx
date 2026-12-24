"use client";

import { INDUSTRY_LIMITS, industryInputErrors, type IndustryInput } from "@/modules/posts/domain/industry";
import { ManagedListClient, type ManagedField, type ManagedItem } from "./managed-list-client";
import { RevisionHistory } from "./revision-history";

const FIELDS: ManagedField[] = [
  { key: "name", label: "名稱", maxLength: INDUSTRY_LIMITS.name },
  { key: "slug", label: "網址參數", maxLength: INDUSTRY_LIMITS.slug },
];

/** 案例產業清單；驗證規則與伺服器相同。 */
export function IndustryList({ items }: { items: ManagedItem[] }) {
  return (
    <ManagedListClient
      resourceName="產業"
      apiPath="/api/admin/industries"
      fields={FIELDS}
      items={items}
      validate={(values) => industryInputErrors(values as unknown as IndustryInput)}
      deleteDescription={(item) => `目前有 ${item.caseCount ?? 0} 篇案例使用這個產業。刪除後前台不顯示這個產業，案例本身不受影響；之後可在本頁「已刪除」還原。`}
      itemActions={(item, { unsaved, reload }) => (
        <RevisionHistory resource="industry" resourceId={item.id} name={String(item.name)} size="sm" unsaved={unsaved} onReload={reload} />
      )}
    />
  );
}
