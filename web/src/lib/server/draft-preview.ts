import "server-only";
import { cookies, draftMode } from "next/headers";
import { getSession } from "@/lib/auth";
import { sessionHasPermission } from "@/lib/rbac";
import { isSiteLayout, type SiteLayout } from "@/modules/site-appearance/client";

/**
 * Next 的預覽模式只有一個開關，因此另以 cookie 記錄預覽的是文章還是版型，
 * 兩者各自驗權：預覽版型時不可一併看到草稿文章。
 */
const PREVIEWS = {
  post: { cookie: "preview_post", permission: "posts:write" },
  layout: { cookie: "preview_layout", permission: "settings:manage" },
} as const;

type PreviewKind = keyof typeof PREVIEWS;

/** 僅在預覽模式下讀取 cookie 並逐次驗權，避免一般請求失去 ISR。 */
async function readPreview(kind: PreviewKind): Promise<string | null> {
  if (!(await draftMode()).isEnabled) return null;
  const { cookie, permission } = PREVIEWS[kind];
  const value = (await cookies()).get(cookie)?.value;
  if (!value) return null;
  return sessionHasPermission(await getSession(), permission) ? value : null;
}

/** 目前使用者是否可閱讀草稿文章。 */
export async function canPreviewDraft(): Promise<boolean> {
  return (await readPreview("post")) !== null;
}

/** 目前使用者正在預覽的版型；沒有預覽時回傳 null。 */
export async function getPreviewLayout(): Promise<SiteLayout | null> {
  const layout = await readPreview("layout");
  return isSiteLayout(layout) ? layout : null;
}

/** 開始預覽並取代進行中的預覽；呼叫端須先確認權限。cookie 與 Next 的預覽 cookie 同樣在關閉瀏覽器後失效。 */
export async function startPreview(kind: PreviewKind, value: string): Promise<void> {
  await endPreview();
  (await draftMode()).enable();
  (await cookies()).set(PREVIEWS[kind].cookie, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
}

/** 結束所有預覽。 */
export async function endPreview(): Promise<void> {
  (await draftMode()).disable();
  const store = await cookies();
  for (const { cookie } of Object.values(PREVIEWS)) store.delete(cookie);
}
