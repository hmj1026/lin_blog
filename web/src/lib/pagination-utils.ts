/** 頁碼上限：頁碼來自網址，沒有上限時會產生巨大的 OFFSET。 */
export const MAX_PAGE = 10_000;

/** 依 total 與 pageSize 計算總頁數，至少為 1（total 為 0 時也視為 1 頁）。 */
export function computeTotalPages(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/**
 * 分頁查詢的唯一入口。
 *
 * 頁碼先收斂到 1 至 MAX_PAGE；若超過總頁數（例如最後一頁的資料剛被刪光），改讀實際的
 * 最後一頁，讓呼叫端不會拿到「有資料卻是空清單」的結果。回傳值附上實際採用的頁碼。
 */
export async function loadPage<T extends { total: number }>(
  request: { page: number | undefined; pageSize: number },
  load: (page: number) => Promise<T>
): Promise<T & { page: number; pageSize: number; totalPages: number }> {
  const { pageSize } = request;
  const page = Number.isFinite(request.page) ? Math.min(MAX_PAGE, Math.max(1, Math.trunc(request.page as number))) : 1;

  const result = await load(page);
  const totalPages = computeTotalPages(result.total, pageSize);
  if (result.total === 0 || page <= totalPages) return { ...result, page, pageSize, totalPages };

  return { ...(await load(totalPages)), page: totalPages, pageSize, totalPages };
}
