import { SITE_LAYOUT_REGISTRY, type SiteLayout } from "@/modules/site-appearance/client";

/** 版型預覽提示；固定在畫面底部，任何公開頁都能結束預覽。 */
export function LayoutPreviewBar({ layout }: { layout: SiteLayout }) {
  return (
    <aside
      aria-label="版型預覽"
      className="fixed inset-x-0 bottom-0 z-50 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 bg-neutral-900 px-4 py-3 text-sm text-white"
    >
      <span>正在預覽「{SITE_LAYOUT_REGISTRY[layout].label}」版型，訪客看不到。</span>
      {/* 需要整頁載入才會離開預覽模式，不可用 Link */}
      <a
        href="/api/preview/disable"
        className="rounded-xs font-semibold underline underline-offset-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
      >
        結束預覽
      </a>
    </aside>
  );
}
