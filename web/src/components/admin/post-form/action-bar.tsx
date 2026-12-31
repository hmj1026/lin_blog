"use client";

import type { ReactNode, Ref } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

type ActionBarProps = {
  title: string;
  showPreviewButton: boolean;
  onPreviewClick?: () => void;
  /** 預覽旁的次要操作，例如變更紀錄。 */
  extra?: ReactNode;
  message: string | null;
  /** 供操作完成後把焦點移到訊息。 */
  statusRef?: Ref<HTMLDivElement>;
  error?: string | null;
  saving: boolean;
  onSubmit: () => void;
  onBackClick?: () => void;
  listPath?: string;
};

/**
 * 頂部固定操作列：返回連結、儲存/預覽狀態指示、預覽與儲存動作。
 * 捲動長文章時仍保持可見（sticky）。
 */
export function ActionBar({
  title,
  showPreviewButton,
  onPreviewClick,
  extra,
  message,
  statusRef,
  error,
  saving,
  onSubmit,
  onBackClick,
  listPath = "/admin/posts",
}: ActionBarProps) {
  return (
    <div
      data-testid="post-form-action-bar"
      className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface/95 p-4 shadow-card backdrop-blur-sm"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-3xl text-primary">{title}</h1>
        {showPreviewButton && (
          <Button type="button" size="sm" variant="secondary" onClick={onPreviewClick}>
            預覽
          </Button>
        )}
        {extra}
      </div>
      <div className="flex items-center gap-3">
        <div data-testid="post-form-status" className="text-sm">
          <div ref={statusRef} tabIndex={-1} role="status" aria-live="polite" className="text-base-300">
            {message}
          </div>
          {error ? <div role="alert" className="text-danger">{error}</div> : null}
        </div>
        <Link
          href={listPath as never}
          className="text-sm font-semibold text-accent-600"
          onClick={onBackClick ? (event) => { event.preventDefault(); onBackClick(); } : undefined}
        >
          返回列表
        </Link>
        <Button type="button" onClick={onSubmit} disabled={saving}>
          {saving ? "儲存中..." : "儲存"}
        </Button>
      </div>
    </div>
  );
}
