"use client";

import { PlainButton } from "@/components/ui/button";
import { useEffect, useState, type ReactNode } from "react";
import { logger } from "@/lib/logger";
import { useTrackedDocument } from "@/lib/tracking-marker";

const STORAGE_KEY = "tracking-guard:reloaded-at";
/** 在這段時間內重新載入過仍有標記，視為重載沒有作用。 */
const LOOP_WINDOW_MS = 10_000;

/** 重新載入目前網址；`location.replace` 到含 hash 的同一網址只會捲動，不會重載。 */
const reloadDocument = () => window.location.reload();

/** sessionStorage 可能被瀏覽器停用；此時只靠「重載後沒有標記」避免循環。 */
function withStorage<T>(operation: (storage: Storage) => T): T | undefined {
  try {
    return operation(window.sessionStorage);
  } catch (error) {
    logger.warn("tracking_guard.storage_unavailable", { code: error instanceof Error ? error.name : "UNKNOWN" });
  }
}

const reloadedRecently = () => Date.now() - Number(withStorage((storage) => storage.getItem(STORAGE_KEY)) ?? 0) < LOOP_WINDOW_MS;

/**
 * 放在有個資的頁面外層：文件載入過第三方追蹤時不渲染內容，改為整頁重新載入，
 * 讓腳本隨舊文件一起消失。涵蓋站內連結與上一頁、下一頁。
 */
export function TrackingGuard({ children = null, reload = reloadDocument }: { children?: ReactNode; reload?: () => void }) {
  const tracked = useTrackedDocument();
  // 掛載時決定一次，避免自己剛寫入的紀錄被當成上一次重載
  const [stuck] = useState(() => tracked && reloadedRecently());

  useEffect(() => {
    if (!tracked) {
      withStorage((storage) => storage.removeItem(STORAGE_KEY));
      return;
    }
    if (stuck) return;
    withStorage((storage) => storage.setItem(STORAGE_KEY, String(Date.now())));
    reload();
  }, [tracked, stuck, reload]);

  if (!tracked) return children;
  if (!stuck) return null;
  return (
    <p role="alert" className="p-4 text-sm">
      請重新整理頁面後再繼續。
      <PlainButton type="button" className="ml-2 min-h-11 underline underline-offset-4" onClick={reload}>重新整理</PlainButton>
    </p>
  );
}
