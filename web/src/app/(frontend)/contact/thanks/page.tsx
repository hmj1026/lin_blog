import type { Metadata } from "next";
import { ContactReceipt } from "@/components/contact/contact-receipt";

export const metadata: Metadata = { title: "合作聯絡", robots: { index: false } };

// 版面含資料庫讀取，不可在 build 預先產生（ADR-0008）
export const dynamic = "force-dynamic";

/** 聯絡送出後的頁面；不含個資，因此會載入追蹤，並送出表單頁留下的讀者行動。 */
export default function ContactThanksPage() {
  return (
    <article className="section-shell space-y-6 py-12">
      <ContactReceipt />
    </article>
  );
}
