import type { Metadata } from "next";
import { NewsletterConfirmationClient } from "@/components/newsletter-confirmation-client";

export const metadata: Metadata = { title: "確認 Newsletter 訂閱" };

// 版面含資料庫讀取，不可在 build 預先產生（ADR-0008）
export const dynamic = "force-dynamic";

/** Newsletter 確認 GET 頁；只渲染 client shell，不在 server 讀取 fragment。 */
export default function NewsletterConfirmPage() {
  return (
    <main className="section-shell py-12 sm:py-20">
      <div className="mx-auto max-w-xl rounded-3xl border border-line bg-base-50 p-6 shadow-card sm:p-10">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent-600">Newsletter</p>
        <h1 className="mt-2 font-display text-3xl text-primary sm:text-4xl">確認你的訂閱</h1>
        <p className="mt-3 text-base leading-7 text-base-300">確認信箱後，你可以選填姓名並開始接收新文章摘要。</p>
        <div className="mt-8"><NewsletterConfirmationClient /></div>
        <noscript><p className="mt-5 text-sm text-rose-700">請啟用 JavaScript，才能從安全連結讀取 token 並明確送出確認。</p></noscript>
      </div>
    </main>
  );
}
