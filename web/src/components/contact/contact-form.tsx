"use client";

import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { RecaptchaField } from "@/components/captcha/recaptcha-field";
import { useRecaptcha } from "@/components/captcha/use-recaptcha";
import { useHydrated } from "@/hooks/use-hydrated";
import { CONTACT_THANKS_PATH, saveContactReceipt } from "@/lib/contact-receipt";
import { sendReaderAction } from "@/lib/reader-actions";
import { useTrackedDocument } from "@/lib/tracking-marker";
import {
  INQUIRY_DETAIL_FIELDS,
  INQUIRY_DETAIL_TEXT_LIMIT,
  INQUIRY_LIMITS,
  INQUIRY_RETENTION_DAYS,
  inquiryFields,
  pickInquiryDetails,
  preselectContact,
  UNSURE_SERVICE,
  UNSURE_SERVICE_LABEL,
  validateContactInput,
  type ContactFieldErrors,
  type ContactInput,
  type InquiryDetailField,
  type InquiryDetails,
  type InquiryFieldKey,
  type InquiryService,
  type PublicInquiryType,
} from "@/modules/inquiries/client";

const inputClass = "min-h-11 w-full rounded-lg border border-control bg-white px-3 py-2.5 text-base text-primary shadow-inner outline-hidden ring-accent/30 transition focus:ring-3 dark:bg-base-150 dark:text-primary";
const errorClass = "text-sm font-semibold text-rose-600 dark:text-rose-400";
type FieldName = keyof ContactInput | InquiryFieldKey;
const FIELD_ORDER: FieldName[] = ["name", "email", "typeId", ...INQUIRY_DETAIL_FIELDS.map(({ key }) => key), "message", "consent"];
const SERVICE_CLOSED = "你選的服務目前未提供，已改為「還不確定」；也可以改選其他服務。";
const GENERIC_FAILURE = "暫時無法送出，請稍後再試；你填寫的內容仍保留。";

/** 只在瀏覽器送出時產生，不會進入可快取的頁面；非安全環境沒有 randomUUID。 */
function createSubmissionId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** 整頁換到感謝頁：填寫的內容隨舊文件消失，返回鍵也不會回到已送出的表單。 */
const openThanksPage = () => window.location.replace(CONTACT_THANKS_PATH);

type Status = { kind: "idle" } | { kind: "submitting" } | { kind: "success" | "error"; message: string };

function Field({ id, label, error, hint, optional, wide, children }: {
  id: string; label: string; error?: string; hint?: string | null; optional?: boolean; wide?: boolean; children: ReactNode;
}) {
  return (
    <div className={`min-w-0 space-y-1.5 ${wide ? "min-[641px]:col-span-2" : ""}`}>
      <label htmlFor={id} className="block text-sm font-semibold text-primary">
        {label}{optional && <span className="font-normal">（選填）</span>}
      </label>
      {children}
      {hint && <p id={`${id}-hint`} className="whitespace-pre-line text-sm text-base-300 dark:text-base-600">{hint}</p>}
      {error && <p id={`${id}-error`} className={errorClass}>{error}</p>}
    </div>
  );
}

/** 公開的合作聯絡表單；失敗時保留已填內容。 */
export function ContactForm({ types, services: openServices, typeParam = null, serviceParam = null, openThanks = openThanksPage }: {
  types: PublicInquiryType[];
  /** 目前可詢問的服務；沒有時不顯示服務欄位。 */
  services: InquiryService[];
  typeParam?: string | null;
  serviceParam?: string | null;
  openThanks?: () => void;
}) {
  const mounted = useHydrated();
  // 帶著第三方腳本的文件即將重新載入，期間與 hydration 前一樣停用
  const tracked = useTrackedDocument();
  const hydrated = mounted && !tracked;
  const id = useId();
  const [preselected] = useState(() => preselectContact({ type: typeParam, service: serviceParam }, types, openServices));
  const [values, setValues] = useState<ContactInput>({ name: "", email: "", typeId: preselected.typeId, message: "", consent: false });
  // 切換類型時保留各類型填過的內容，送出時只取目前類型的欄位
  const [details, setDetails] = useState<InquiryDetails>({ service: preselected.service });
  const [services, setServices] = useState(openServices);
  const [serviceClosed, setServiceClosed] = useState(preselected.serviceClosed);
  const [errors, setErrors] = useState<ContactFieldErrors>({});
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const focusFieldRef = useRef<FieldName | null>(null);
  // 識別碼與它送出的內容成對：原樣重試沿用，改過任何欄位就換新
  const submissionRef = useRef<{ id: string; content: string } | null>(null);
  const submittingRef = useRef(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const captcha = useRecaptcha();

  const type = types.find(({ id: typeId }) => typeId === values.typeId);
  const hint = type?.hint;
  const group = type?.fieldGroup ?? "NONE";
  const detailFields = inquiryFields(group)
    .filter((field) => field.kind !== "service" || openServices.length > 0 || preselected.serviceClosed);
  const fieldId = (field: FieldName) => `${id}-${field}`;
  const describedBy = (field: FieldName, withHint = false) => [
    withHint ? `${fieldId(field)}-hint` : "",
    errors[field] ? `${fieldId(field)}-error` : "",
  ].filter(Boolean).join(" ") || undefined;
  const update = <K extends keyof ContactInput>(field: K, value: ContactInput[K]) => setValues((previous) => ({ ...previous, [field]: value }));
  const updateDetail = (field: InquiryFieldKey, value: string) => {
    setDetails((previous) => ({ ...previous, [field]: value }));
    if (field === "service") setServiceClosed(false);
  };
  const control = (field: FieldName, withHint = false) => ({
    id: fieldId(field), name: field, disabled: !hydrated, "aria-invalid": Boolean(errors[field]), "aria-describedby": describedBy(field, withHint),
  });
  const detailHint = (field: InquiryDetailField) => {
    if (field.kind === "text") return field.hint;
    return field.kind === "service" && serviceClosed ? SERVICE_CLOSED : null;
  };

  // 錯誤欄位要等畫面更新（aria-describedby 就緒）後才移動焦點
  useLayoutEffect(() => {
    if (!focusFieldRef.current) return;
    formRef.current?.querySelector<HTMLElement>(`[name="${focusFieldRef.current}"]`)?.focus();
    focusFieldRef.current = null;
  }, [errors]);

  useLayoutEffect(() => {
    if (status.kind === "success") statusRef.current?.focus();
  }, [status.kind]);

  function showFieldErrors(next: ContactFieldErrors, message: string) {
    setErrors(next);
    setStatus({ kind: "error", message });
    focusFieldRef.current = FIELD_ORDER.find((field) => next[field]) ?? null;
  }

  async function submit() {
    const payload = { ...values, details: pickInquiryDetails(group, details) };
    const content = JSON.stringify(payload);
    if (submissionRef.current?.content !== content) submissionRef.current = { id: createSubmissionId(), content };
    const response = await fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, submissionId: submissionRef.current.id, captchaToken: captcha.captchaToken }),
    });
    const body = await response.json() as { success?: boolean; message?: string; code?: string; data?: { message?: string } };
    if (response.ok && body.success && body.data?.message) {
      // 換頁前先移除表單；無法保存訊息時停在這裡顯示結果
      setStatus({ kind: "success", message: body.data.message });
      sendReaderAction("contact_submitted");
      if (saveContactReceipt(body.data.message)) openThanks();
      return;
    }
    captcha.resetCaptcha();
    const message = body.message || GENERIC_FAILURE;
    const field = FIELD_ORDER.find((name) => name === body.code) ?? (response.status === 409 ? "typeId" : undefined);
    if (response.status === 409 && field === "service") {
      setServices((previous) => previous.filter((service) => service.id !== payload.details.service));
      updateDetail("service", "");
    }
    if (field) showFieldErrors({ [field]: message }, message);
    else setStatus({ kind: "error", message });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    const validation = validateContactInput(values);
    if (Object.keys(validation.errors).length > 0) return showFieldErrors(validation.errors, "請確認標示的欄位後再送出。");
    setErrors({});
    if (!captcha.captchaToken) return setStatus({ kind: "error", message: "請完成驗證後再送出。" });

    submittingRef.current = true;
    setStatus({ kind: "submitting" });
    try {
      await submit();
    } catch {
      captcha.resetCaptcha();
      setStatus({ kind: "error", message: GENERIC_FAILURE });
    } finally {
      submittingRef.current = false;
    }
  }

  const optionsOf = (field: InquiryDetailField) => {
    if (field.kind === "choice") return field.options;
    return [...services.map(({ id: value, name: label }) => ({ value, label })), { value: UNSURE_SERVICE, label: UNSURE_SERVICE_LABEL }];
  };

  const statusText = status.kind === "submitting" ? "送出中，請稍候。" : status.kind === "idle" ? "" : status.message;

  return (
    <div className="space-y-4">
      {status.kind !== "success" && (
        <form ref={formRef} className="space-y-4" onSubmit={handleSubmit} noValidate>
          <div className="grid gap-4 min-[641px]:grid-cols-2">
            <Field id={fieldId("name")} label="稱呼" error={errors.name}>
              <input {...control("name")} type="text" autoComplete="name" maxLength={INQUIRY_LIMITS.name} required
                value={values.name} onChange={(event) => update("name", event.target.value)} className={inputClass} />
            </Field>
            <Field id={fieldId("email")} label="Email" error={errors.email}>
              <input {...control("email")} type="email" autoComplete="email" maxLength={INQUIRY_LIMITS.email} required
                value={values.email} onChange={(event) => update("email", event.target.value)} className={inputClass} />
            </Field>
            <Field id={fieldId("typeId")} label="邀約類型" error={errors.typeId} hint={hint} wide>
              <select {...control("typeId", Boolean(hint))} required
                value={values.typeId} onChange={(event) => update("typeId", event.target.value)} className={inputClass}>
                <option value="">請選擇</option>
                {types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
              </select>
            </Field>
            {detailFields.map((field) => (
              <Field key={field.key} id={fieldId(field.key)} label={field.label} error={errors[field.key]} hint={detailHint(field)} optional>
                {field.kind === "text" ? (
                  <input {...control(field.key, true)} type="text" maxLength={INQUIRY_DETAIL_TEXT_LIMIT}
                    value={details[field.key] ?? ""} onChange={(event) => updateDetail(field.key, event.target.value)} className={inputClass} />
                ) : (
                  <select {...control(field.key, Boolean(detailHint(field)))}
                    value={details[field.key] ?? ""} onChange={(event) => updateDetail(field.key, event.target.value)} className={inputClass}>
                    <option value="">請選擇</option>
                    {optionsOf(field).map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                  </select>
                )}
              </Field>
            ))}
            <Field id={fieldId("message")} label="內容" error={errors.message} wide>
              <textarea {...control("message")} rows={7} maxLength={INQUIRY_LIMITS.message} required
                value={values.message} onChange={(event) => update("message", event.target.value)} className={inputClass} />
            </Field>
          </div>

          <p className="text-sm leading-6 text-base-300 dark:text-base-600">
            本站收集稱呼、Email、邀約類型、該類型的選填欄位與內容，只用於回覆這次合作聯絡，由本站管理者處理；送出時以 Google reCAPTCHA
            防止自動送出。資料保存 {INQUIRY_RETENTION_DAYS} 天後永久清除，詳見
            <Link href="/privacy" className="underline underline-offset-4">隱私權說明</Link>。
          </p>
          <div className="space-y-1.5">
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
              <input {...control("consent")} type="checkbox" className="h-4 w-4" checked={values.consent}
                onChange={(event) => update("consent", event.target.checked)} />
              我同意本站依上述說明處理我的聯絡資料
            </label>
            {errors.consent && <p id={`${fieldId("consent")}-error`} className={errorClass}>{errors.consent}</p>}
          </div>

          <RecaptchaField captcha={captcha} disabled={!hydrated} failureHint="也可以改用下方的其他聯絡方式。" />

          <button type="submit" disabled={!hydrated} aria-disabled={status.kind === "submitting" || undefined}
            className="min-h-11 w-full rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-card transition hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:opacity-60 dark:bg-amber-500 dark:text-stone-900 sm:w-auto sm:px-8">
            {status.kind === "submitting" ? "送出中..." : "送出"}
          </button>
        </form>
      )}
      <p ref={statusRef} role="status" aria-live="polite" tabIndex={-1}
        className={`whitespace-pre-line text-sm font-semibold ${status.kind === "success" ? "text-teal-700 dark:text-teal-400" : status.kind === "error" ? "text-rose-600 dark:text-rose-400" : "text-base-300 dark:text-base-600"}`}>
        {statusText}
      </p>
    </div>
  );
}
