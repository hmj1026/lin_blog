"use client";

import { PlainButton } from "@/components/ui/button";
import { useState } from "react";
import { NewsletterForm } from "@/components/newsletter-form";
import { useNewsletterFragmentToken } from "@/hooks/use-newsletter-fragment-token";

type SubmitState = "idle" | "confirming" | "submitting" | "success" | "invalid" | "failed";

/** Client-only Newsletter 管理頁；取消訂閱需經兩次明確互動才 POST。 */
export function NewsletterManagementClient({ acquisitionAvailable }: { acquisitionAvailable: boolean }) {
  const token = useNewsletterFragmentToken();
  // 狀態綁定 token：同頁收到新連結即重新開始，舊請求的結果也不會套用到新連結。
  const [progress, setProgress] = useState<{ token: typeof token; state: SubmitState }>({ token, state: "idle" });
  const state = progress.token === token ? progress.state : "idle";
  const setState = (next: SubmitState) => setProgress({ token, state: next });

  /** 提交明確取消動作；GET 與第一次按鈕互動都不會 mutation。 */
  async function unsubscribe() {
    if (!token || state === "submitting") return;
    setState("submitting");
    try {
      const response = await fetch("/api/newsletter/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await response.json().catch(() => null);
      setState(response.ok && body?.success === true ? "success" : response.status === 400 ? "invalid" : "failed");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-line bg-white p-5 shadow-soft sm:p-6" aria-labelledby="leave-title">
        <p className="mb-1 text-xs font-semibold uppercase tracking-[0.18em] text-base-300">Subscription</p>
        <h2 id="leave-title" className="font-display text-2xl text-primary">取消 Newsletter</h2>

        {token === undefined ? <p role="status" className="mt-4 text-sm text-base-300">正在讀取安全連結…</p> : null}
        {token === null ? (
          <p role="alert" className="mt-4 text-sm text-primary">管理連結無效或已移除，可在下方申請新的連結。</p>
        ) : null}
        {token && state === "idle" ? (
          <PlainButton
            type="button"
            onClick={() => setState("confirming")}
            className="mt-5 min-h-11 rounded-xl border border-rose-300 px-5 py-3 font-semibold text-rose-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
          >
            取消訂閱
          </PlainButton>
        ) : null}
        {token && state === "confirming" ? (
          <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4">
            <p className="text-sm text-rose-900">確認後將立即停止 Newsletter，姓名也會清除。</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <PlainButton
                type="button"
                onClick={unsubscribe}
                className="min-h-11 rounded-xl bg-rose-700 px-5 py-3 font-semibold text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
              >
                確認取消訂閱
              </PlainButton>
              <PlainButton
                type="button"
                onClick={() => setState("idle")}
                className="min-h-11 rounded-xl border border-line bg-white px-5 py-3 font-semibold text-primary"
              >
                返回
              </PlainButton>
            </div>
          </div>
        ) : null}
        {state === "submitting" ? <p role="status" className="mt-4 text-sm">取消處理中…</p> : null}
        {state === "success" ? <p role="status" className="mt-4 text-sm font-semibold text-teal-700">已取消訂閱，不會再收到 Newsletter。</p> : null}
        {state === "invalid" ? <p role="status" className="mt-4 text-sm font-semibold text-rose-700">管理連結無效或已逾期，請申請新的連結。</p> : null}
        {state === "failed" ? (
          <div className="mt-4 space-y-3">
            <p role="alert" className="text-sm font-semibold text-rose-700">暫時無法完成取消，請稍後再試。</p>
            <PlainButton
              type="button"
              onClick={unsubscribe}
              className="min-h-11 rounded-xl bg-rose-700 px-5 py-3 font-semibold text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
            >
              重試取消訂閱
            </PlainButton>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="new-link-title">
        <h2 id="new-link-title" className="mb-3 font-display text-2xl text-primary">取得新的管理連結</h2>
        <NewsletterForm mode="manage" compact available={acquisitionAvailable} />
      </section>
    </div>
  );
}
