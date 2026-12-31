"use client";

import { useEffect } from "react";

import { AdminDialog } from "./admin-dialog";
import { Button } from "@/components/ui/button";

type ConfirmationDialogProps = {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  pending?: boolean;
  /** 只停用確認鈕，仍可取消。 */
  confirmDisabled?: boolean;
  returnFocus?: HTMLElement | null;
  onConfirm: () => void;
  onCancel: () => void;
};

/** 顯示具影響說明、焦點管理與鍵盤取消能力的確認對話框。 */
export function ConfirmationDialog({
  open,
  title,
  description,
  confirmLabel = "確認",
  pending = false,
  confirmDisabled = false,
  returnFocus,
  onConfirm,
  onCancel,
}: ConfirmationDialogProps) {
  useEffect(() => {
    if (!open || !returnFocus) return;
    return () => {
      // 原觸發元素已移除時，瀏覽器無法還原焦點。
      if (document.activeElement === document.body) returnFocus.focus();
    };
  }, [open, returnFocus]);

  return (
    <AdminDialog
      open={open}
      title={title}
      onClose={onCancel}
      dismissible={!pending}
      actions={
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
            取消
          </Button>
          <Button type="button" variant="danger" onClick={onConfirm} disabled={pending || confirmDisabled}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <p className="mt-2 text-sm text-base-300">{description}</p>
    </AdminDialog>
  );
}
