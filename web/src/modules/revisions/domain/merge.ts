/** 合併時每篇文章的完整關聯（含已刪除的項目），用來判斷之後是否被人工調整。 */
export type MergeSnapshot = {
  targetId: string;
  /** 合併造成的刪除時間；來源之後若被復原或再次刪除，時間不同，這次合併就不能再撤銷。 */
  deletedAt: string;
  showInNav?: boolean;
  /** 合併前屬於來源的舊代稱；此欄位加入前的紀錄沒有。 */
  slugs?: string[];
  posts: Array<{ id: string; before: string[] }>;
};

/** 合併把來源換成目標；其他關聯不變。 */
function afterMerge(before: string[], sourceId: string, targetId: string): Set<string> {
  return new Set([...before.filter((id) => id !== sourceId), targetId]);
}

/** 逐篇比對目前關聯與合併當下的結果，相同才搬回來源。 */
export function planMergeUndo(sourceId: string, merge: MergeSnapshot, current: ReadonlyMap<string, readonly string[]>) {
  const untouched = merge.posts.filter(({ id, before }) => {
    const now = new Set(current.get(id) ?? []);
    const merged = afterMerge(before, sourceId, merge.targetId);
    return now.size === merged.size && [...merged].every((relation) => now.has(relation));
  });
  return {
    moveBack: untouched.map(({ id }) => id),
    /** 合併前就屬於目標的文章，兩邊都要保留。 */
    leaveTarget: untouched.filter(({ before }) => !before.includes(merge.targetId)).map(({ id }) => id),
    skipped: merge.posts.filter((post) => !untouched.includes(post)).map(({ id }) => id),
  };
}
