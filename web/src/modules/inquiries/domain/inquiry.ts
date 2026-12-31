/** 合作聯絡的業務常數與純函式；不依賴框架，瀏覽器與伺服器共用。 */
import { UNSURE_SERVICE, type InquiryDetailErrors, type InquiryFieldGroup, type InquiryService } from "./inquiry-fields";

/** 收件後保存天數；到期即永久清除，隱私頁與後台提醒讀同一個值。 */
export const INQUIRY_RETENTION_DAYS = 180;
/** 到期前多少天內標示尚未處理的資料。 */
export const EXPIRY_WARNING_DAYS = 14;
/** 送出時同意的聲明版本；收集欄位、用途、處理者或保存期限有實質擴張時更新。 */
export const CONTACT_CONSENT_VERSION = "2026-12-31-v2";
export const LEGACY_CONTACT_CONSENT_VERSION = "2026-12-25-v1";
export const DEFAULT_SUCCESS_MESSAGE = "已收到你的訊息，我們會以 Email 回覆。";

export const INQUIRY_LIMITS = { name: 100, email: 254, message: 5000, note: 5000, successMessage: 500 } as const;
export const TYPE_LIMITS = { name: 50, slug: 50, hint: 200 } as const;

export const INQUIRY_STATUSES = ["UNREAD", "READ", "REPLIED", "DECLINED", "ARCHIVED"] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];
export const INQUIRY_STATUS_LABELS: Record<InquiryStatus, string> = {
  UNREAD: "未讀", READ: "處理中", REPLIED: "已回覆", DECLINED: "不合作", ARCHIVED: "封存",
};

export type NotifyStatus = "DISABLED" | "SENT" | "FAILED";

export function isInquiryStatus(value: unknown): value is InquiryStatus {
  return INQUIRY_STATUSES.includes(value as InquiryStatus);
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function inquiryExpiresAt(receivedAt: Date): Date {
  return new Date(receivedAt.getTime() + INQUIRY_RETENTION_DAYS * DAY_MS);
}

/** 14 天內到期且仍為未讀或處理中。 */
export function isExpiringSoon({ status, expiresAt }: { status: InquiryStatus; expiresAt: Date }, now: Date): boolean {
  if (status !== "UNREAD" && status !== "READ") return false;
  return expiresAt.getTime() - now.getTime() <= EXPIRY_WARNING_DAYS * DAY_MS;
}

/** 清單只顯示本地部分第一個字；只有一個字時全部遮蔽。 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 0) return "***";
  const head = at > 1 ? email[0] : "";
  return `${head}***${email.slice(at)}`;
}

/** 線性時間的格式檢查，不使用可能回溯的正則。 */
export function isValidEmail(email: string): boolean {
  if (email.length > INQUIRY_LIMITS.email || /\s/.test(email)) return false;
  const [local, domain, ...rest] = email.split("@");
  if (!local || !domain || rest.length > 0) return false;
  const labels = domain.split(".");
  return labels.length > 1 && labels.every((label) => label.length > 0);
}

export type ContactInput = { name: string; email: string; typeId: string; message: string; consent: boolean };
export type ContactFieldErrors = Partial<Record<keyof ContactInput, string>> & InquiryDetailErrors;

function textError(value: string, label: string, limit: number): string | undefined {
  if (!value) return `請填寫${label}`;
  if (value.length > limit) return `${label}不可超過 ${limit} 字`;
}

function emailError(email: string): string | undefined {
  if (!email) return "請填寫 Email";
  if (!isValidEmail(email)) return "Email 格式不正確";
}

/** 去除前後空白後逐欄檢查；沒有錯誤時 `errors` 為空物件。 */
export function validateContactInput(input: ContactInput): { value: ContactInput; errors: ContactFieldErrors } {
  const value = { ...input, name: input.name.trim(), email: input.email.trim(), message: input.message.trim() };
  const checks: Array<[keyof ContactInput, string | undefined]> = [
    ["name", textError(value.name, "稱呼", INQUIRY_LIMITS.name)],
    ["email", emailError(value.email)],
    ["typeId", value.typeId ? undefined : "請選擇邀約類型"],
    ["message", textError(value.message, "內容", INQUIRY_LIMITS.message)],
    ["consent", value.consent ? undefined : "請勾選同意後再送出"],
  ];
  return { value, errors: Object.fromEntries(checks.filter(([, error]) => error)) };
}

export type PublicInquiryType = { id: string; slug: string; name: string; hint: string | null; fieldGroup: InquiryFieldGroup };

/** 舊版網址參數，視為接案合作，不可再指定給任何類型。 */
const LEGACY_TYPE_PARAMS: Record<string, string> = { cooperation: "project" };

/** `/contact?type=` 預選的類型識別碼；無效或已停用時回傳空字串。 */
export function preselectTypeId(param: string | null, types: PublicInquiryType[]): string {
  if (!param) return "";
  const slug = Object.hasOwn(LEGACY_TYPE_PARAMS, param) ? LEGACY_TYPE_PARAMS[param] : param;
  return types.find((type) => type.slug === slug)?.id ?? "";
}

/** `/contact?type=&service=` 的預選結果；指定服務時選接案類型，服務已下架則改為「還不確定」。 */
export function preselectContact(
  params: { type: string | null; service: string | null }, types: PublicInquiryType[], services: readonly InquiryService[]
): { typeId: string; service: string; serviceClosed: boolean } {
  const typeId = preselectTypeId(params.type, types);
  const projects = types.filter((type) => type.fieldGroup === "PROJECT");
  const project = projects.find((type) => type.id === typeId) ?? projects[0];
  if (!params.service || !project) return { typeId, service: "", serviceClosed: false };
  const open = services.some(({ id }) => id === params.service);
  return { typeId: project.id, service: open ? params.service : UNSURE_SERVICE, serviceClosed: !open };
}

export type InquiryTypeInput = { name: string; slug: string; hint: string; enabled: boolean };
export type InquiryTypeErrors = Partial<Record<"name" | "slug" | "hint", string>>;

/** 網址參數只用小寫英數與單一連字號分隔。 */
function slugParamError(slug: string): string | undefined {
  if (!slug) return "請填寫網址參數";
  if (slug.length > TYPE_LIMITS.slug) return `網址參數不可超過 ${TYPE_LIMITS.slug} 字`;
  if (!slug.split("-").every((part) => /^[a-z0-9]+$/.test(part))) return "網址參數只能用小寫英文、數字與連字號";
  if (Object.hasOwn(LEGACY_TYPE_PARAMS, slug)) return `「${slug}」保留給舊網址，請改用其他參數`;
}

export function typeInputErrors(input: InquiryTypeInput): InquiryTypeErrors {
  const checks: Array<[keyof InquiryTypeErrors, string | undefined]> = [
    ["name", textError(input.name.trim(), "名稱", TYPE_LIMITS.name)],
    ["slug", slugParamError(input.slug.trim())],
    ["hint", input.hint.trim().length > TYPE_LIMITS.hint ? `填寫提示不可超過 ${TYPE_LIMITS.hint} 字` : undefined],
  ];
  return Object.fromEntries(checks.filter(([, error]) => error));
}
