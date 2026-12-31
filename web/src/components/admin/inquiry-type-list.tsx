"use client";

import { INQUIRY_FIELD_GROUP_LABELS, INQUIRY_FIELD_GROUPS, typeInputErrors, TYPE_LIMITS, type InquiryTypeInput } from "@/modules/inquiries/client";
import { ManagedListClient, type ManagedField, type ManagedItem } from "./managed-list-client";

const FIELDS: ManagedField[] = [
  { key: "name", label: "名稱", maxLength: TYPE_LIMITS.name },
  { key: "slug", label: "網址參數", maxLength: TYPE_LIMITS.slug },
  { key: "hint", label: "填寫提示", maxLength: TYPE_LIMITS.hint, multiline: true },
  { key: "fieldGroup", label: "表單欄位", options: INQUIRY_FIELD_GROUPS.map((value) => ({ value, label: INQUIRY_FIELD_GROUP_LABELS[value] })) },
];

/** 邀約類型清單；驗證規則與伺服器相同。 */
export function InquiryTypeList({ items }: { items: ManagedItem[] }) {
  return (
    <ManagedListClient
      resourceName="邀約類型"
      apiPath="/api/admin/inquiry-types"
      fields={FIELDS}
      items={items}
      validate={(values) => typeInputErrors(values as unknown as InquiryTypeInput)}
      deleteDescription="表單不再提供這個類型，既有聯絡資料仍顯示送出時的名稱；之後可在「已刪除」還原。"
    />
  );
}
