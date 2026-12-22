"use client";

import { useEffect, useState } from "react";
import { parseApiResponse } from "@/lib/api-client";

export type AdminEntry = { email: string; roleName: string };

/**
 * 掛載後向私有 API 取一次後台入口資料。
 *
 * 公開頁 HTML 是共用快取，身分不能寫在伺服器端。取得前與失敗時一律回 `null`
 * （畫面等同匿名版），不重試。
 */
export function useAdminEntry(): AdminEntry | null {
  const [adminUser, setAdminUser] = useState<AdminEntry | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/session/admin-entry", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = await parseApiResponse<{ adminUser: AdminEntry | null }>(response);
        if (active && body.success) setAdminUser(body.data.adminUser);
      })
      .catch((error: unknown) => console.warn("讀取後台入口失敗", error));
    return () => {
      active = false;
    };
  }, []);

  return adminUser;
}
