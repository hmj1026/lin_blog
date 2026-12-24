"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { StatusBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { SITE_LAYOUT_LABELS, SITE_LAYOUTS, type SiteLayout } from "@/modules/site-appearance/client";

const DESCRIPTIONS: Record<SiteLayout, string> = {
  CLASSIC: "原有的首頁、導覽與頁尾。",
  EDITORIAL: "以留白與大小圖文交錯呈現的首頁，區塊可調整。",
};

/** 版型的預覽、啟用與切回。 */
export function LayoutSwitcher({ activeLayout }: { activeLayout: SiteLayout }) {
  const router = useRouter();
  const [active, setActive] = useState(activeLayout);
  const [pending, setPending] = useState<SiteLayout | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "error" | "success"; message: string } | null>(null);

  /** 啟用確認對話框中的版型；失敗時維持原版型。 */
  async function activate(layout: SiteLayout) {
    const label = SITE_LAYOUT_LABELS[layout];
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/site-appearance", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ layout }),
      });
      const result = await parseApiResponse<{ layout: SiteLayout }>(response);
      if (!isApiSuccess(response, result)) throw new Error(getApiErrorMessage(result, "版型切換失敗，請稍後重試"));
      setActive(result.data.layout);
      setFeedback({ tone: "success", message: `已啟用「${label}」版型` });
      router.refresh();
    } catch (error) {
      setFeedback({ tone: "error", message: error instanceof Error ? error.message : "版型切換失敗，請稍後重試" });
    } finally {
      setSaving(false);
      setPending(null);
    }
  }

  return (
    <section aria-labelledby="layout-heading" className="space-y-4 admin-card p-5">
      <h2 id="layout-heading" className="text-lg font-semibold text-primary">版型</h2>
      <ul className="grid gap-4 md:grid-cols-2">
        {SITE_LAYOUTS.map((layout) => {
          const label = SITE_LAYOUT_LABELS[layout];
          const isActive = layout === active;
          return (
            <li key={layout} className="flex flex-col gap-4 rounded-xl border border-line p-4">
              <div className="flex-1 space-y-1">
                <h3 className="font-semibold text-primary">
                  {label}
                  {isActive && <span className="ml-2"><StatusBadge tone="success">使用中</StatusBadge></span>}
                </h3>
                <p className="text-sm text-base-300">{DESCRIPTIONS[layout]}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <form method="post" action="/api/preview/layout" target="_blank">
                  <input type="hidden" name="layout" value={layout} />
                  <Button type="submit" size="sm" variant="secondary" aria-label={`預覽「${label}」（開新分頁）`}>預覽</Button>
                </form>
                {!isActive && (
                  <Button type="button" size="sm" disabled={saving} onClick={() => setPending(layout)} aria-label={`啟用「${label}」`}>
                    啟用
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-base-300">預覽只有你看得到，不會顯示未發布的文章；瀏覽前台時可由畫面底部結束預覽。</p>
      {feedback && <AdminFeedback {...feedback} />}
      <ConfirmationDialog
        open={pending !== null}
        title="啟用版型"
        description={pending ? `啟用「${SITE_LAYOUT_LABELS[pending]}」後，所有訪客會立即看到。之後可以隨時切回。` : ""}
        confirmLabel="確認啟用"
        pending={saving}
        onConfirm={() => pending && activate(pending)}
        onCancel={() => setPending(null)}
      />
    </section>
  );
}
