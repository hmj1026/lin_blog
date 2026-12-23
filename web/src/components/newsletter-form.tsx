"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { publicEnv } from "@/env.public";
import { useHydrated } from "@/hooks/use-hydrated";
import { validateNewsletterSubscriptionInput, DEFAULT_DEFERRED_RETENTION_DAYS, type NewsletterSubscriptionFieldErrors } from "@/modules/newsletter/client";
import { RecaptchaTestDoubleWidget } from "@/components/newsletter/recaptcha-test-double-widget";

type NewsletterFormProps = {
  /** 使用緊湊版型（適合側邊欄等狹窄空間） */
  compact?: boolean;
  /** Server 已確認站台開關及必要 server-only 設定皆可用。 */
  available?: boolean;
  /** 目前先收集，日後才寄出確認信。 */
  deferred?: boolean;
  /** 伺服器提供的目前延後申請政策。 */
  retentionDays?: number;
  /** 共用訂閱申請或管理連結申請流程；只有訂閱說明會顯示站點名稱。 */
} & ({ mode?: "subscribe"; siteName: string } | { mode: "manage"; siteName?: never });

const RECAPTCHA_SCRIPT_SRC = "https://www.google.com/recaptcha/api.js";
const RECAPTCHA_SCRIPT_SELECTOR = `script[src^="${RECAPTCHA_SCRIPT_SRC}"]`;

/**
 * CAPTCHA 測試替身的特殊 site key 值（僅供 Playwright E2E，見 tasks.md 9.5）。
 * 只有在此值 **且** 非 production 建置時才渲染 {@link RecaptchaTestDoubleWidget}
 * 取代 Google 的 reCAPTCHA v2 widget；即使誤將此值設進 production 建置，
 * `publicEnv.NODE_ENV === "production"` 的檢查也會擋下 stub 渲染（fail closed，
 * 不新增 npm 依賴，也不呼叫 Google）。真正的安全邊界在伺服器端
 * `NEWSLETTER_CAPTCHA_TEST_DOUBLE` + `NODE_ENV` 閘控（見
 * `src/modules/newsletter/infrastructure/captcha/test-double.ts`）。
 */
const RECAPTCHA_TEST_DOUBLE_SITE_KEY = "e2e-test";

type Status = "idle" | "submitting" | "success" | "error";
type ErrorKind = "validation" | "captcha" | "rate-limit" | "unavailable" | "generic" | null;

/** window.grecaptcha 的最小介面（reCAPTCHA v2 checkbox）。 */
type Grecaptcha = {
  render: (
    container: HTMLElement,
    params: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    }
  ) => number;
  reset: (widgetId?: number) => void;
  /**
   * api.js loader stub 提供的就緒佇列：release script 載完後 flush。
   * 兩段式載入下 `grecaptcha` 物件可能先於 `render` 出現，故此為 optional。
   */
  ready?: (callback: () => void) => void;
};

declare global {
  interface Window {
    grecaptcha?: Grecaptcha;
  }
}

/**
 * render readiness 逾時（毫秒）：自初始化起，若 `grecaptcha.render` 在此期限內
 * 仍不是可呼叫的 function（含 script 被封鎖、release script 永不載入等情境），
 * 視為失敗並走可恢復的重新載入 UI。此 deadline 由 `initCaptcha` 擁有，script `load`
 * 事件不得清除它（api.js 為兩段式載入，load 不代表 render 已就緒）。
 */
const RECAPTCHA_LOAD_TIMEOUT_MS = 10000;

/** 等待 `grecaptcha.render` 可呼叫的輪詢間隔（毫秒），作為 `ready()` 佇列的備援。 */
const RECAPTCHA_READY_POLL_INTERVAL_MS = 200;

type LoadRecaptchaHandlers = {
  /** script 標籤 `load`（或 grecaptcha 物件已存在）時呼叫，觸發一次 render readiness 檢查。 */
  onReady: () => void;
  /** script 載入失敗（例如被廣告攔截器／網路封鎖）時呼叫，供 UI 呈現可恢復入口。 */
  onError: () => void;
};

/**
 * 懶載入 Google reCAPTCHA script。本函式只負責注入（或重用）script 標籤並回報
 * 「script 標籤本身」的 `load` / `error`；`grecaptcha.render` 是否可呼叫由
 * `initCaptcha` 的 readiness 輪詢/deadline 判斷（api.js 兩段式載入，script load
 * 不代表 render 已就緒）。回傳 cleanup 以移除監聽器。
 */
function loadRecaptchaScript({ onReady, onError }: LoadRecaptchaHandlers): () => void {
  if (typeof document === "undefined") return () => {};
  if (window.grecaptcha) {
    // grecaptcha 物件已存在（script 進行中或已完成）→ 直接進入 readiness 檢查。
    onReady();
    return () => {};
  }

  let settled = false;
  const handleLoad = () => {
    if (settled) return;
    settled = true;
    onReady();
  };
  const handleError = () => {
    if (settled) return;
    settled = true;
    onError();
  };

  const existing = document.querySelector<HTMLScriptElement>(RECAPTCHA_SCRIPT_SELECTOR);
  const script = existing ?? document.createElement("script");
  if (!existing) {
    script.src = `${RECAPTCHA_SCRIPT_SRC}?render=explicit`;
    script.async = true;
    script.defer = true;
  }
  script.addEventListener("load", handleLoad, { once: true });
  script.addEventListener("error", handleError, { once: true });
  if (!existing) document.head.appendChild(script);

  return () => {
    script.removeEventListener("load", handleLoad);
    script.removeEventListener("error", handleError);
  };
}

/**
 * Newsletter 訂閱表單。
 *
 * 狀態機：idle / submitting / success / error（validation / captcha / rate-limit / generic）。
 * 使用 Google reCAPTCHA v2 checkbox（懶載入 `recaptcha/api.js`，不新增 npm 依賴），
 * 送出前先做欄位驗證，再檢查 CAPTCHA token，最後才呼叫伺服器 API；所有狀態轉換透過
 * `aria-live` 宣告，label 不因狀態變化被取代（design.md D5）。
 */
export function NewsletterForm({ siteName, compact = false, available = true, deferred = false, retentionDays = DEFAULT_DEFERRED_RETENTION_DAYS, mode = "subscribe" }: NewsletterFormProps) {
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
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaExpired, setCaptchaExpired] = useState(false);
  const [captchaLoadFailed, setCaptchaLoadFailed] = useState(false);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const reverifyButtonRef = useRef<HTMLButtonElement>(null);
  const retryCaptchaButtonRef = useRef<HTMLButtonElement>(null);
  const widgetContainerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<number | null>(null);
  // 每次初始化的世代序號：retry/unmount 時遞增，使殘留的 ready/polling callback 失效。
  const initGenerationRef = useRef(0);
  // 目前初始化的 readiness cleanup（清 timer/interval 與 script 監聽器）。
  const readinessCleanupRef = useRef<(() => void) | null>(null);

  const siteKey = publicEnv.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
  const captchaUnavailable = !available || !siteKey;
  const isCaptchaTestDouble =
    siteKey === RECAPTCHA_TEST_DOUBLE_SITE_KEY && publicEnv.NODE_ENV !== "production";
  const isManagementRequest = mode === "manage";

  const initCaptcha = useCallback(() => {
    if (captchaUnavailable || isCaptchaTestDouble) return;

    // 讓上一輪（前次 init / retry）的 stale callback 失效並清掉其 timer/監聽器，
    // 再取得本輪世代序號；任何舊 closure 皆以 isCurrent() 判斷是否已被取代。
    readinessCleanupRef.current?.();
    const generation = (initGenerationRef.current += 1);
    const isCurrent = () => generation === initGenerationRef.current;

    setCaptchaLoadFailed(false);

    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
    let scriptCleanup: (() => void) | null = null;
    let readyRequested = false;

    const stopReadiness = () => {
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (deadlineTimer !== null) {
        clearTimeout(deadlineTimer);
        deadlineTimer = null;
      }
      scriptCleanup?.();
      scriptCleanup = null;
      if (readinessCleanupRef.current === stopReadiness) readinessCleanupRef.current = null;
    };

    const fail = () => {
      if (!isCurrent()) return;
      stopReadiness();
      setCaptchaLoadFailed(true);
    };

    // 回傳 true 代表 readiness 流程結束（成功渲染或 render 拋錯）；false 代表尚需等待。
    const tryRender = (): boolean => {
      if (!isCurrent()) return true;
      if (widgetIdRef.current !== null) return true;
      const container = widgetContainerRef.current;
      if (!container) return false;
      if (typeof window.grecaptcha?.render !== "function") return false;
      try {
        widgetIdRef.current = window.grecaptcha.render(container, {
          sitekey: siteKey as string,
          callback: (token: string) => {
            setCaptchaToken(token);
            setCaptchaExpired(false);
          },
          "expired-callback": () => {
            setCaptchaToken(null);
            setCaptchaExpired(true);
          },
          "error-callback": () => {
            setCaptchaToken(null);
            setCaptchaExpired(true);
          },
        });
        stopReadiness();
        return true;
      } catch {
        // 渲染失敗導入既有降級流程；widgetIdRef 保持 null 以允許重試路徑重新 render。
        widgetIdRef.current = null;
        fail();
        return true;
      }
    };

    const pump = () => {
      if (tryRender()) return;
      // grecaptcha 物件已存在但 render 尚未就緒：優先用官方 ready() 佇列（release
      // script 載完後 flush），但 ready 不得成為唯一路徑——輪詢仍持續作為備援。
      if (!readyRequested && typeof window.grecaptcha?.ready === "function") {
        readyRequested = true;
        window.grecaptcha.ready(() => pump());
      }
    };

    readinessCleanupRef.current = stopReadiness;

    pump();
    // pump 同步完成（成功渲染或已失敗，stopReadiness 會把 ref 置回 null）或本輪已被
    // 取代時，不再設定輪詢/deadline，避免重複 render 或 stale 計時器。
    if (readinessCleanupRef.current !== stopReadiness || !isCurrent()) return;

    // 有界輪詢 + deadline 是唯一的 readiness 保證，獨立於 script load 事件之外。
    pollTimer = setInterval(pump, RECAPTCHA_READY_POLL_INTERVAL_MS);
    deadlineTimer = setTimeout(fail, RECAPTCHA_LOAD_TIMEOUT_MS);
    scriptCleanup = loadRecaptchaScript({ onReady: pump, onError: fail });
  }, [captchaUnavailable, isCaptchaTestDouble, siteKey]);

  useEffect(() => {
    // 文章頁同時 SSR sidebar 與 stacked 兩個表單實例、以 CSS 依斷點只顯示其一。
    // CAPTCHA 只在本實例實際可見（進入 viewport；display:none 不會 intersect）
    // 時才初始化，避免同頁載入兩個 widget、effects 與第三方 iframe。
    // 無 IntersectionObserver（舊瀏覽器／jsdom）時退回立即初始化。
    const cleanupLoad = () => {
      // 遞增世代序號：任何殘留的 ready/polling callback 之後執行時 isCurrent() 為
      // false，不會 render 或改寫已卸載元件的狀態。再清掉 timer/監聽器。
      initGenerationRef.current += 1;
      readinessCleanupRef.current?.();
      readinessCleanupRef.current = null;
    };

    const target = widgetContainerRef.current;
    if (typeof IntersectionObserver === "undefined" || !target) {
      initCaptcha();
      return cleanupLoad;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          initCaptcha();
        }
      },
      // 提前於進入 viewport 前 200px 開始載入，避免使用者捲到表單時 widget 尚未就緒。
      { rootMargin: "200px" }
    );
    observer.observe(target);

    return () => {
      observer.disconnect();
      cleanupLoad();
    };
  }, [initCaptcha]);

  /** 重新載入 reCAPTCHA：移除先前失敗的 script 標籤後重新嘗試整個載入流程。 */
  const handleRetryCaptcha = useCallback(() => {
    document.querySelectorAll(RECAPTCHA_SCRIPT_SELECTOR).forEach((el) => el.remove());
    widgetIdRef.current = null;
    initCaptcha();
  }, [initCaptcha]);

  useEffect(() => {
    if (captchaLoadFailed) {
      retryCaptchaButtonRef.current?.focus();
    }
  }, [captchaLoadFailed]);

  useEffect(() => {
    if (captchaExpired) {
      reverifyButtonRef.current?.focus();
    }
  }, [captchaExpired]);

  function resetCaptcha() {
    if (window.grecaptcha && widgetIdRef.current !== null) {
      window.grecaptcha.reset(widgetIdRef.current);
    }
    setCaptchaToken(null);
  }

  function handleReverify() {
    resetCaptcha();
    setCaptchaExpired(false);
  }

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
            ...(isManagementRequest ? {} : { retentionDays }),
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
          : "申請已送出。若此 Email 可訂閱，寄信服務可用時會安排確認連結，請留意信箱；未確認前不會收到文章通知。";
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
      <div className="absolute inset-0 pointer-events-none bg-gradient-to-br from-orange-50/50 via-transparent to-sky-50/50 dark:from-amber-500/5 dark:via-transparent dark:to-violet-500/5" />
      <div className="relative space-y-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent-600">Newsletter</p>
          <h3 className="font-display text-base text-primary leading-snug">
            {isManagementRequest ? "取得管理連結" : "訂閱電子報"}
          </h3>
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
                className="min-h-11 w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base text-primary shadow-inner outline-none ring-accent/30 transition focus:ring dark:bg-base-150 dark:border-base-200 dark:text-primary dark:placeholder:text-base-500"
              />
              {fieldErrors.email && (
                <p id={`${emailId}-error`} className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            {isCaptchaTestDouble ? (
              <RecaptchaTestDoubleWidget
                disabled={!hydrated}
                onTokenChange={(token) => {
                  setCaptchaToken(token);
                  setCaptchaExpired(false);
                }}
                onReset={() => setCaptchaToken(null)}
              />
            ) : (
              // 預留驗證元件的高度，載入後才不會推動版面
              <div ref={widgetContainerRef} data-testid="recaptcha-widget" className={captchaLoadFailed ? undefined : "min-h-[78px]"} />
            )}

            {captchaLoadFailed && !isCaptchaTestDouble && (
              <div className="space-y-2" data-testid="recaptcha-load-failed">
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  驗證元件載入失敗，可能被瀏覽器擴充功能或網路封鎖。
                </p>
                <button
                  type="button"
                  ref={retryCaptchaButtonRef}
                  onClick={handleRetryCaptcha}
                  className="w-full rounded-lg border border-line px-4 py-2.5 text-xs font-semibold text-primary transition hover:border-primary/40"
                >
                  重新載入驗證
                </button>
              </div>
            )}

            {captchaExpired && (
              <button
                type="button"
                ref={reverifyButtonRef}
                onClick={handleReverify}
                className="w-full rounded-lg border border-line px-4 py-2.5 text-xs font-semibold text-primary transition hover:border-primary/40"
              >
                驗證已過期，請重新驗證
              </button>
            )}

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
