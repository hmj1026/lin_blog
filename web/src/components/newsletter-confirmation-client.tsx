"use client";

import { FormEvent, useId, useRef, useState } from "react";
import { validateOptionalNewsletterSubscriptionName, NEWSLETTER_CONSENT_NOTICE_VERSION } from "@/modules/newsletter/client";
import { useNewsletterFragmentToken } from "@/hooks/use-newsletter-fragment-token";

type SubmitState = "idle" | "submitting" | "success" | "invalid" | "failed";

/** Client-only Newsletter 確認表單；GET／SSR 不會讀取或提交 fragment token。 */
export function NewsletterConfirmationClient() {
  const token = useNewsletterFragmentToken();
  const nameId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  // 狀態綁定 token：同頁收到新連結即重新開始，舊請求的結果也不會套用到新連結。
  const [progress, setProgress] = useState<{ token: typeof token; state: SubmitState }>({ token, state: "idle" });
  const state = progress.token === token ? progress.state : "idle";
  const setState = (next: SubmitState) => setProgress({ token, state: next });
  const [nameError, setNameError] = useState<string | null>(null);

  /** 只在讀者按下確認後 POST token 與合法選填姓名。 */
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || state === "submitting") return;
    const validation = validateOptionalNewsletterSubscriptionName(name);
    if (!validation.ok) {
      setNameError(validation.error);
      nameRef.current?.focus();
      return;
    }

    setNameError(null);
    setState("submitting");
    try {
      const response = await fetch("/api/newsletter/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, ...(validation.value ? { name: validation.value } : {}) }),
      });
      const body = await response.json().catch(() => null);
      setState(response.ok && body?.success === true ? "success" : response.status === 400 ? "invalid" : "failed");
    } catch {
      setState("failed");
    }
  }

  if (token === undefined) {
    return <p role="status" className="text-sm text-base-300">正在讀取安全連結…</p>;
  }
  if (token === null) {
    return (
      <p role="alert" className="rounded-xl border border-line bg-white p-4 text-sm text-primary">
        確認連結無效或已移除，請重新送出訂閱申請。
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <div className="space-y-2">
        <label htmlFor={nameId} className="block text-sm font-semibold text-primary">姓名（選填）</label>
        <input
          id={nameId}
          ref={nameRef}
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={Boolean(nameError)}
          aria-describedby={nameError ? `${nameId}-error` : `${nameId}-hint`}
          autoComplete="name"
          className="min-h-11 w-full rounded-xl border border-control bg-white px-4 py-3 text-base text-primary outline-hidden ring-accent/30 focus:ring-3"
        />
        <p id={`${nameId}-hint`} className="text-sm text-base-300">只會在信箱確認後保存，可留白。</p>
        {nameError ? <p id={`${nameId}-error`} className="text-sm font-semibold text-rose-600">{nameError}</p> : null}
      </div>
      <button
        type="submit"
        disabled={state === "submitting" || state === "success"}
        className="min-h-11 w-full rounded-xl bg-brand px-5 py-3 font-semibold text-white transition hover:bg-brand/90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-purple/50 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {state === "submitting" ? "確認中…" : "確認訂閱"}
      </button>
      <p role="status" aria-live="polite" className="text-sm font-semibold">
        {state === "success" ? "訂閱已確認。往後最多每週收到一次新文章摘要。" : null}
        {state === "invalid" ? "確認連結無效或已逾期，請重新申請。" : null}
        {state === "failed" ? "暫時無法完成確認，請稍後再試。" : null}
      </p>
      <p className="text-xs text-base-300">同意聲明版本：{NEWSLETTER_CONSENT_NOTICE_VERSION}</p>
    </form>
  );
}
