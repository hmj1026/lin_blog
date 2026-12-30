"use client";

import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { AdminDialog } from "@/components/admin/admin-dialog";
import { Button } from "@/components/ui/button";

/** 由網址參數開啟的文章側欄；關閉時立即收起，並移除網址參數。 */
export function ArticleDrawer({ title, closeHref, children }: { title: string; closeHref: string; children: ReactNode }) {
  const router = useRouter();
  // 以換頁的等待狀態收起：換頁途中又點同一篇時元件不會重新掛載，等待結束後仍會再次開啟
  const [closing, startClosing] = useTransition();
  const close = () => startClosing(() => router.push(closeHref as never, { scroll: false }));
  return (
    <AdminDialog open={!closing} title={title} size="drawer" onClose={close} actions={<Button variant="secondary" size="sm" onClick={close}>關閉</Button>}>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">{children}</div>
    </AdminDialog>
  );
}
