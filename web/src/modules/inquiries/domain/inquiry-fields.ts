/** 依合作類型顯示的選填欄位。欄位與選項寫在這裡，資料庫只存代碼；瀏覽器與伺服器共用。 */

export const INQUIRY_FIELD_GROUPS = ["NONE", "PROJECT", "LECTURE", "EXPERIENCE"] as const;
export type InquiryFieldGroup = (typeof INQUIRY_FIELD_GROUPS)[number];
export const INQUIRY_FIELD_GROUP_LABELS: Record<InquiryFieldGroup, string> = {
  NONE: "無", PROJECT: "接案", LECTURE: "講課", EXPERIENCE: "體驗",
};

/** 服務的識別碼只含小寫英數與連字號，不會和這個值相同。 */
export const UNSURE_SERVICE = "_unsure";
export const UNSURE_SERVICE_LABEL = "還不確定";
export const INQUIRY_DETAIL_TEXT_LIMIT = 200;

type Option = { value: string; label: string };
type FieldBase = { key: string; label: string };
type InquiryField = FieldBase & (
  | { kind: "service" }
  | { kind: "choice"; options: readonly Option[] }
  | { kind: "text"; hint: string }
);

const FIELDS = {
  NONE: [],
  PROJECT: [
    { key: "service", label: "想詢問的服務", kind: "service" },
    {
      key: "budget", label: "每月行銷預算", kind: "choice", options: [
        { value: "undecided", label: "還沒決定" },
        { value: "under-30k", label: "3 萬元以下" },
        { value: "30k-100k", label: "3–10 萬元" },
        { value: "over-100k", label: "10 萬元以上" },
      ],
    },
  ],
  LECTURE: [
    {
      key: "topic", label: "講題方向", kind: "choice", options: [
        { value: "ai-marketing", label: "AI 行銷應用" },
        { value: "seo-ai-search", label: "SEO／AI 搜尋" },
        { value: "social", label: "社群經營" },
        { value: "digital-ads", label: "數位廣告" },
      ],
    },
    { key: "schedule", label: "預計日期與人數", kind: "text", hint: "例：3 月中，30 人" },
  ],
  EXPERIENCE: [
    {
      key: "experienceType", label: "體驗類型", kind: "choice", options: [
        { value: "food", label: "美食" },
        { value: "daily-goods", label: "生活用品" },
        { value: "space-event", label: "空間或活動" },
        { value: "other", label: "其他" },
      ],
    },
    { key: "cooperation", label: "希望的合作形式", kind: "text", hint: "例：體驗後寫一篇文章" },
  ],
} as const satisfies Record<InquiryFieldGroup, readonly InquiryField[]>;

export type InquiryFieldKey = (typeof FIELDS)[InquiryFieldGroup][number]["key"];
export type InquiryDetailField = InquiryField & { key: InquiryFieldKey };

export const inquiryFields = (group: InquiryFieldGroup): readonly InquiryDetailField[] => FIELDS[group];
/** 所有欄位組的欄位，依匯出順序；`key` 在各組之間不重複。 */
export const INQUIRY_DETAIL_FIELDS: readonly InquiryDetailField[] = INQUIRY_FIELD_GROUPS.flatMap(inquiryFields);

export type InquiryService = { id: string; name: string };
/** 訪客填寫的值；可能含不屬於該類型的欄位。 */
export type InquiryDetailInput = Readonly<Record<string, string | undefined>>;
/** 保存的內容：選項存代碼，服務另存送出當時的名稱。 */
export type InquiryDetails = Partial<Record<InquiryFieldKey | "serviceName", string>>;
export type InquiryDetailErrors = Partial<Record<InquiryFieldKey, string>>;

/** 只取該欄位組的欄位；去除前後空白，空白的不列入。 */
export function pickInquiryDetails(group: InquiryFieldGroup, input: InquiryDetailInput): InquiryDetails {
  return Object.fromEntries(inquiryFields(group)
    .map(({ key }) => [key, input[key]?.trim()])
    .filter(([, value]) => value));
}

function fieldError(field: InquiryDetailField, value: string | undefined): string | undefined {
  if (!value) return;
  if (field.kind === "text" && value.length > INQUIRY_DETAIL_TEXT_LIMIT) return `${field.label}不可超過 ${INQUIRY_DETAIL_TEXT_LIMIT} 字`;
  if (field.kind === "choice" && !field.options.some((option) => option.value === value)) return `${field.label}的選項不正確，請重新選擇`;
}

/** 檢查並轉成要保存的內容；全部留空時 `details` 為 null，`serviceClosed` 表示所選服務目前未提供。 */
export function checkInquiryDetails(group: InquiryFieldGroup, input: InquiryDetailInput, services: readonly InquiryService[]) {
  const values = pickInquiryDetails(group, input);
  const errors: InquiryDetailErrors = {};
  for (const field of inquiryFields(group)) {
    const error = fieldError(field, values[field.key]);
    if (error) errors[field.key] = error;
  }
  const service = services.find(({ id }) => id === values.service);
  const details: InquiryDetails = { ...values, ...(service ? { serviceName: service.name } : {}) };
  return {
    details: Object.keys(details).length > 0 ? details : null,
    errors,
    serviceClosed: Boolean(values.service) && values.service !== UNSURE_SERVICE && !service,
  };
}

/** 欄位內容的中文名稱；選項已從程式移除時顯示代碼，不隱藏訪客填過的內容。 */
export function inquiryDetailText(details: InquiryDetails | null, field: InquiryDetailField): string | null {
  const value = details?.[field.key];
  if (!value) return null;
  if (field.kind === "service") return value === UNSURE_SERVICE ? UNSURE_SERVICE_LABEL : details.serviceName ?? value;
  if (field.kind === "choice") return field.options.find((option) => option.value === value)?.label ?? value;
  return value;
}

/** 已填寫的欄位，供後台顯示。 */
export function describeInquiryDetails(details: InquiryDetails | null) {
  return INQUIRY_DETAIL_FIELDS.flatMap((field) => {
    const value = inquiryDetailText(details, field);
    return value ? [{ key: field.key, label: field.label, value }] : [];
  });
}
