/**
 * proxy 專用入口：不可匯入 "server-only"（模組組合根會帶入變更紀錄的寫入端）。
 * 每次讀資料庫、不快取，重新發布後立即停止轉址。
 */
import { isCollaborationPublished, isContactPublished } from "./infrastructure/prisma/publication-state.query.prisma";

/** 合作邀約未發布而 `/contact` 開啟時，訪客應轉往 `/contact`。 */
export async function isCollaborationRedirected(): Promise<boolean> {
  if (await isCollaborationPublished()) return false;
  return isContactPublished();
}
