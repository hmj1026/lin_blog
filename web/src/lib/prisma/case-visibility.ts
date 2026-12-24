// proxy 也會使用，不可匯入 "server-only"
import { prisma } from "@/lib/db";
import { DEFAULT_SITE_SETTING_KEY } from "@/modules/site-settings/domain/constants";

/** 實戰案例頁是否開啟；尚未建立站點設定時視為開啟。 */
export async function readShowCases(): Promise<boolean> {
  const settings = await prisma.siteSetting.findUnique({ where: { key: DEFAULT_SITE_SETTING_KEY }, select: { showCases: true } });
  return settings?.showCases ?? true;
}
