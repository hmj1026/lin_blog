import type { SiteSettingRecord } from "@/modules/site-settings";

export type SocialSettings = Pick<
  SiteSettingRecord,
  "showFacebook" | "facebookUrl" | "showInstagram" | "instagramUrl" | "showThreads" | "threadsUrl" | "showLine" | "lineUrl"
> | null;
export type SocialName = "Facebook" | "Instagram" | "Threads" | "LINE";

/** 要顯示的社群連結：已開啟且填了網址的才列出，順序固定。 */
export function visibleSocialLinks(settings: SocialSettings): Array<{ name: SocialName; href: string }> {
  if (!settings) return [];
  const all: Array<[SocialName, boolean, string | null]> = [
    ["Facebook", settings.showFacebook, settings.facebookUrl],
    ["Instagram", settings.showInstagram, settings.instagramUrl],
    ["Threads", settings.showThreads, settings.threadsUrl],
    ["LINE", settings.showLine, settings.lineUrl],
  ];
  return all.flatMap(([name, enabled, href]) => (enabled && href ? [{ name, href }] : []));
}
