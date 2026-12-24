/**
 * proxy 專用的最小查詢：不可匯入 "server-only"（模組組合根會帶入變更紀錄的寫入端）。
 * 每次讀資料庫、不快取，重新發布後立即停止轉址。
 */
import { prisma } from "@/lib/db";

/** 合作邀約未發布而 `/contact` 開啟時，訪客應轉往 `/contact`。 */
export async function isCollaborationRedirected(): Promise<boolean> {
  const page = await prisma.sitePage.findUnique({ where: { key: "collaboration" }, select: { published: true } });
  if (page?.published) return false;
  const settings = await prisma.siteSetting.findUnique({ where: { key: "default" }, select: { showContact: true } });
  return settings?.showContact ?? false;
}
