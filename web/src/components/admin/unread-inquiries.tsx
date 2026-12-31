"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect } from "react";

const UnreadInquiries = createContext<number | null>(null);

/** 提供選單目前顯示的未讀筆數；後台版面一律掛載。 */
export function UnreadInquiriesProvider({ count, children }: { count: number | null; children: React.ReactNode }) {
  return <UnreadInquiries.Provider value={count}>{children}</UnreadInquiries.Provider>;
}

/**
 * 站內換頁會沿用版面，選單的未讀筆數可能比清單舊；不同時重新整理一次。
 * 重新整理後兩邊在同一個請求讀取，筆數相同就停止。清單讀不到筆數（null）時不處理。
 */
export function SyncUnreadInquiries({ count }: { count: number | null }) {
  const router = useRouter();
  const shown = useContext(UnreadInquiries);
  useEffect(() => {
    if (count !== null && shown !== count) router.refresh();
  }, [shown, count, router]);
  return null;
}
