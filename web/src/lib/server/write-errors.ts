import "server-only";

import { conflict, notFoundError } from "@/lib/errors";

const hasCode = (error: unknown, code: string) => (error as { code?: unknown } | null)?.code === code;

/** 分類與標籤代稱撞到唯一鍵時轉成 409，並指出占用者是否在垃圾桶；其他錯誤原樣回傳。 */
export async function toSlugConflict(
  error: unknown, label: string, slug: string,
  list: () => Promise<Array<{ slug: string; name: string; deletedAt?: unknown }>>,
): Promise<unknown> {
  if (!hasCode(error, "P2002")) return error;
  const occupant = (await list()).find((item) => item.slug === slug);
  return conflict(occupant?.deletedAt
    ? `代稱已被使用：垃圾桶中的${label}「${occupant.name}」占用此代稱，請到垃圾桶復原並改掉它的代稱，或改用其他代稱`
    : "代稱已被使用");
}

/** 角色代稱撞到唯一鍵時轉成 409，並指出占用者是否已刪除；其他錯誤原樣回傳。 */
export async function toRoleKeyConflict(
  error: unknown, key: unknown,
  listDeleted: () => Promise<Array<{ key: string; name: string }>>,
): Promise<unknown> {
  if (!hasCode(error, "P2002")) return error;
  const occupant = (await listDeleted()).find((role) => role.key === String(key).trim());
  return conflict(occupant
    ? `角色代稱已被已刪除的角色「${occupant.name}」使用，請在「已刪除的角色」復原後改掉它的代稱，或改用其他代稱`
    : "角色代稱已被使用");
}

/** 更新不存在的資料列時轉成 404；其他錯誤原樣回傳。 */
export function toNotFound(error: unknown, message: string): unknown {
  return hasCode(error, "P2025") ? notFoundError(message) : error;
}
