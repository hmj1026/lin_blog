"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { publicEnv } from "@/env.public";

const RECAPTCHA_SCRIPT_SRC = "https://www.google.com/recaptcha/api.js";
const RECAPTCHA_SCRIPT_SELECTOR = `script[src^="${RECAPTCHA_SCRIPT_SRC}"]`;

/**
 * CAPTCHA 測試替身的特殊 site key 值（僅供 Playwright E2E）。
 * 只有在此值 **且** 非 production 建置時才渲染測試替身取代 Google 的 reCAPTCHA v2
 * widget；即使誤將此值設進 production 建置，`publicEnv.NODE_ENV === "production"`
 * 的檢查也會擋下 stub 渲染。真正的安全邊界在伺服器端
 * `NEWSLETTER_CAPTCHA_TEST_DOUBLE` + `NODE_ENV` 閘控（見 `@/lib/captcha/test-double`）。
 */
const RECAPTCHA_TEST_DOUBLE_SITE_KEY = "e2e-test";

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
 * 公開表單共用的 reCAPTCHA v2 checkbox 狀態：懶載入 `recaptcha/api.js`（不新增
 * npm 依賴）、載入失敗重試與過期重新驗證。畫面由 `RecaptchaField` 呈現。
 */
export function useRecaptcha({ available = true }: { available?: boolean } = {}) {
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaExpired, setCaptchaExpired] = useState(false);
  const [captchaLoadFailed, setCaptchaLoadFailed] = useState(false);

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
  const retryCaptcha = useCallback(() => {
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

  return {
    captchaUnavailable,
    isCaptchaTestDouble,
    captchaToken,
    setCaptchaToken,
    captchaExpired,
    setCaptchaExpired,
    captchaLoadFailed,
    widgetContainerRef,
    reverifyButtonRef,
    retryCaptchaButtonRef,
    resetCaptcha,
    retryCaptcha,
  };
}

export type RecaptchaController = ReturnType<typeof useRecaptcha>;
