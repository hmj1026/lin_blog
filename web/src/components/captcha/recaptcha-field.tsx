"use client";

import { PlainButton } from "@/components/ui/button";
import { RecaptchaTestDoubleWidget } from "@/components/newsletter/recaptcha-test-double-widget";
import type { RecaptchaController } from "./use-recaptcha";

/**
 * 驗證元件、載入失敗的重試入口與過期後的重新驗證。
 * 提供 `failureHint` 時，載入失敗訊息附上替代做法並以警示朗讀。
 */
export function RecaptchaField({ captcha, disabled, failureHint }: { captcha: RecaptchaController; disabled: boolean; failureHint?: string }) {
  const {
    isCaptchaTestDouble, captchaExpired, captchaLoadFailed, setCaptchaToken, setCaptchaExpired,
    widgetContainerRef, reverifyButtonRef, retryCaptchaButtonRef, resetCaptcha, retryCaptcha,
  } = captcha;

  /** 清除過期的 token，讓使用者重新勾選。 */
  function reverify() {
    resetCaptcha();
    setCaptchaExpired(false);
  }

  return (
    <>
      {isCaptchaTestDouble ? (
        <RecaptchaTestDoubleWidget
          disabled={disabled}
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
          <p role={failureHint ? "alert" : undefined} className="text-xs font-semibold text-rose-600 dark:text-rose-400">
            驗證元件載入失敗，可能被瀏覽器擴充功能或網路封鎖。{failureHint}
          </p>
          <PlainButton
            type="button"
            ref={retryCaptchaButtonRef}
            onClick={retryCaptcha}
            className="w-full rounded-lg border border-line px-4 py-2.5 text-xs font-semibold text-primary transition hover:border-primary/40"
          >
            重新載入驗證
          </PlainButton>
        </div>
      )}

      {captchaExpired && (
        <PlainButton
          type="button"
          ref={reverifyButtonRef}
          onClick={reverify}
          className="w-full rounded-lg border border-line px-4 py-2.5 text-xs font-semibold text-primary transition hover:border-primary/40"
        >
          驗證已過期，請重新驗證
        </PlainButton>
      )}
    </>
  );
}
