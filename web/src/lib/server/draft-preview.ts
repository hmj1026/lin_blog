import "server-only";
import { draftMode } from "next/headers";
import { getSession } from "@/lib/auth";
import { sessionHasPermission } from "@/lib/rbac";

/** 僅在預覽模式下逐次驗權，避免一般請求讀取 session 而失去 ISR。 */
export async function canPreviewDraft(): Promise<boolean> {
  if (!(await draftMode()).isEnabled) return false;
  return sessionHasPermission(await getSession(), "posts:write");
}
