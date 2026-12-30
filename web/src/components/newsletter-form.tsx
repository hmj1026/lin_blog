"use client";

import Link from "next/link";
import { FormEvent, useId, useRef, useState } from "react";
import { useHydrated } from "@/hooks/use-hydrated";
import { validateNewsletterSubscriptionInput, DEFAULT_DEFERRED_RETENTION_DAYS, type NewsletterPlacement, type NewsletterSubscriptionFieldErrors } from "@/modules/newsletter/client";
import { sendReaderAction } from "@/lib/reader-actions";
import { RecaptchaField } from "@/components/captcha/recaptcha-field";
import { useRecaptcha } from "@/components/captcha/use-recaptcha";

type NewsletterFormProps = {
  /** 使用緊湊版型（適合側邊欄等狹窄空間） */
  compact?: boolean;
  /** Server 已確認站台開關及必要 server-only 設定皆可用。 */
  available?: boolean;
  /** 目前先收集，日後才寄出確認信。 */
  deferred?: boolean;
  /** 伺服器提供的目前延後申請政策。 */
  retentionDays?: number;
  /** 後台設定的標題；未填時用預設標題。 */
  title?: string | null;
  /** 後台設定的說明，顯示在寄送頻率承諾之前。 */
  description?: string | null;
  /** 寄信可用時，訂閱申請送出後附加的確認信提示。 */
  confirmHint?: string | null;
  /** 共用訂閱申請或管理連結申請流程；只有訂閱說明會顯示站點名稱。 */
} & (
  /** `placement` 是表單所在的版型位置，隨訂閱申請送出；新版型漏傳時無法通過型別檢查。 */
  | { mode?: "subscribe"; siteName: string; placement: NewsletterPlacement }
  | { mode: "manage"; siteName?: never; placement?: never }
);

type Status = "idle" | "submitting" | "success" | "error";
type ErrorKind = "validation" | "captcha" | "rate-limit" | "unavailable" | "generic" | null;

/**
 * Newsletter 訂閱表單。
 *
 * 狀態機：idle / submitting / success / error（validation / captcha / rate-limit / generic）。
 * 使用 Google reCAPTCHA v2 checkbox（`useRecaptcha`），送出前先做欄位驗證，再檢查
 * CAPTCHA token，最後才呼叫伺服器 API；所有狀態轉換透過 `aria-live` 宣告，
 * label 不因狀態變化被取代（design.md D5）。
 */
export function NewsletterForm({ siteName, compact = false, available = true, deferred = false, retentionDays = DEFAULT_DEFERRED_RETENTION_DAYS, mode = "subscribe", placement, title, description, confirmHint }: NewsletterFormProps) {
  // hydration gate：掛載完成前禁用輸入與送出，避免 controlled input 在
  // onChange 附掛前被寫值（值會停留在 SSR 初始 state）或送出走原生表單行為
  const hydrated = useHydrated();
  const containerId = useId();
  const emailId = useId();
  const statusId = useId();

  const [email, setEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState<NewsletterSubscriptionFieldErrors>({});
  const [status, setStatus] = useState<Status>("idle");
  const [errorKind, setErrorKind] = useState<ErrorKind>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number | null>(null);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const captcha = useRecaptcha({ available });
  const { captchaToken, captchaUnavailable, resetCaptcha } = captcha;
  const isManagementRequest = mode === "manage";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "submitting") return;

    const validation = validateNewsletterSubscriptionInput({ email });
    if (!validation.ok) {
      setFieldErrors(validation.errors);
      setStatus("error");
      setErrorKind("validation");
      if (validation.errors.email) emailInputRef.current?.focus();
      return;
    }
    setFieldErrors({});

    if (!captchaToken) {
      setStatus("error");
      setErrorKind("captcha");
      return;
    }

    setStatus("submitting");
    setErrorKind(null);
    setRetryAfterSeconds(null);

    try {
      const response = await fetch(
        isManagementRequest ? "/api/newsletter/manage-request" : "/api/newsletter/subscribe",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: validation.value.email,
            captchaToken,
            ...(isManagementRequest ? {} : { retentionDays, placement }),
          }),
        }
      );

      if (response.ok) {
        // 規格要求：只有收到成功/已訂閱的泛化結果才顯示成功；
        // HTTP 2xx 但 body 非成功 envelope（或非 JSON）時視為錯誤
        const body = await response.json().catch(() => null);
        if (body && typeof body === "object" && (body as { success?: unknown }).success === true) {
          setStatus("success");
          setErrorKind(null);
          if (!isManagementRequest) sendReaderAction("newsletter_requested");
          return;
        }
        resetCaptcha();
        setStatus("error");
        setErrorKind("generic");
        return;
      }

      resetCaptcha();
      if (response.status === 429) {
        const header = response.headers.get("Retry-After");
        const seconds = header ? Number.parseInt(header, 10) : null;
        setRetryAfterSeconds(Number.isFinite(seconds) && seconds !== null ? seconds : null);
        setStatus("error");
        setErrorKind("rate-limit");
        return;
      }

      if (response.status === 503) {
        setStatus("error");
        setErrorKind("unavailable");
        return;
      }

      setStatus("error");
      setErrorKind("generic");
    } catch {
      resetCaptcha();
      setStatus("error");
      setErrorKind("generic");
    }
  }

  const statusMessage = (() => {
    if (status === "submitting") return "訂閱送出中，請稍候。";
    if (status === "success") {
      return isManagementRequest
        ? "申請已送出。若此 Email 有有效訂閱，請查看信箱中的管理連結。"
        : deferred
          ? "申請已送出。若此 Email 可訂閱，日後啟用寄信服務時才會安排確認；未確認前不會收到文章通知。"
          : `申請已送出。若此 Email 可訂閱，寄信服務可用時會安排確認連結，請留意信箱；未確認前不會收到文章通知。${confirmHint ?? ""}`;
    }
    if (status === "error") {
      if (errorKind === "validation") return "請確認輸入內容後再送出。";
      if (errorKind === "captcha") return "請完成驗證後再送出。";
      if (errorKind === "rate-limit") {
        return retryAfterSeconds
          ? `請求過於頻繁，請等待約 ${retryAfterSeconds} 秒後再試。`
          : "請求過於頻繁，請稍後再試。";
      }
      if (errorKind === "unavailable") return "訂閱服務目前無法使用，請稍後再試。";
      return "訂閱暫時無法完成，請稍後再試。";
    }
    return "";
  })();

  const containerClass = compact
    ? "relative overflow-hidden rounded-2xl border border-line bg-white p-5 shadow-soft dark:bg-base-100 dark:border-base-200"
    : "relative overflow-hidden rounded-3xl border border-line bg-white p-6 shadow-soft dark:bg-base-100 dark:border-base-200 lg:p-10";

  return (
    // 注意：id 刻意採 useId() 產生而非固定的 "newsletter"，因為文章詳情頁的
    // 探索側欄／堆疊版面會同時掛載兩個 NewsletterForm 實例（僅以 CSS 顯示/隱藏
    // 切換，未 unmount），固定 id 會造成同頁重複 id。目前站內無任何連結指向
    // 固定的 "#newsletter" 錨點（僅存於已註解的未來功能區塊）。
    <div id={containerId} className={containerClass}>
      <div className="absolute inset-0 pointer-events-none bg-linear-to-br from-orange-50/50 via-transparent to-sky-50/50 dark:from-amber-500/5 dark:via-transparent dark:to-violet-500/5" />
      <div className="relative space-y-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent-600">Newsletter</p>
          <h3 className="font-display text-base text-primary leading-snug">
            {isManagementRequest ? "取得管理連結" : title || "訂閱電子報"}
          </h3>
          {!isManagementRequest && description ? (
            <p className="whitespace-pre-line text-xs text-base-300 dark:text-base-600 leading-relaxed">{description}</p>
          ) : null}
          <p className="text-xs text-base-300 dark:text-base-600 leading-relaxed">
            {isManagementRequest
              ? "輸入訂閱 Email，我們會寄出短效管理連結。"
              : `最多每週一次，收到 ${siteName} 的新文章摘要。`}
          </p>
        </div>

        {!isManagementRequest ? (
          <p className="text-xs leading-relaxed text-base-300 dark:text-base-600">
            {deferred ? "目前先收集 Email，日後啟用寄信服務才安排確認。" : "寄信服務未啟用或暫時不可用時，先收集 Email，日後才安排確認。"}
            未確認前不會收到文章通知；延後確認的新申請最多保存 {retentionDays} 天，一般線上申請最多保存 30 天，重複提交不延長既有期限。
          </p>
        ) : null}
        <p className="text-xs text-base-300 dark:text-base-600">
          <Link href="/privacy" className="underline underline-offset-4">隱私權說明</Link>
          {" · "}<Link href="/#footer-contact" className="underline underline-offset-4">聯絡本站</Link>
        </p>

        {captchaUnavailable ? (
          <div className="space-y-3">
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
              {isManagementRequest
                ? "目前無法申請管理連結，請稍後再試。"
                : "目前無法使用訂閱功能，請稍後再試。"}
            </p>
            <button
              type="button"
              disabled
              className="w-full rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-card disabled:cursor-not-allowed disabled:opacity-60 dark:bg-amber-500 dark:text-stone-900"
            >
              {isManagementRequest ? "寄送管理連結" : "訂閱電子報"}
            </button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={handleSubmit} noValidate>
            <div className="space-y-1.5">
              <label htmlFor={emailId} className="block text-xs font-semibold text-primary">
                Email
              </label>
              <input
                id={emailId}
                ref={emailInputRef}
                type="email"
                autoComplete="email"
                disabled={!hydrated}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? `${emailId}-error` : undefined}
                placeholder="你的 Email"
                className="min-h-11 w-full rounded-lg border border-control bg-white px-3 py-2.5 text-base text-primary shadow-inner outline-hidden ring-accent/30 transition focus:ring-3 dark:bg-base-150 dark:text-primary dark:placeholder:text-base-500"
              />
              {fieldErrors.email && (
                <p id={`${emailId}-error`} className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <RecaptchaField captcha={captcha} disabled={!hydrated} />

            <button
              type="submit"
              disabled={status === "submitting" || !hydrated}
              className="w-full rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-card transition hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-amber-500 dark:text-stone-900 dark:hover:bg-amber-400"
            >
              {status === "submitting"
                ? "送出中..."
                : isManagementRequest
                  ? "寄送管理連結"
                  : "訂閱電子報"}
            </button>
          </form>
        )}

        <p id={statusId} role="status" aria-live="polite" className="text-xs font-semibold">
          {statusMessage && (
            <span
              className={
                status === "success"
                  ? "text-teal-700 dark:text-teal-400"
                  : status === "error"
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-base-300 dark:text-base-600"
              }
            >
              {statusMessage}
            </span>
          )}
        </p>
      </div>
    </div>
  );
}
