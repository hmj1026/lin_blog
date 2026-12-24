/** 分類與標籤後台共用的代稱變更提示與使用量檢查（顯示在確認視窗的段落內）。 */

/** 變更前後的網址；網址以可讀的文字呈現。 */
export function SlugChangeNotice({ from, to, redirects = true }: { from: string; to: string; redirects?: boolean }) {
  return (
    <span className="block break-all">
      網址將由 <code>{decodeURIComponent(from)}</code> 改為 <code>{decodeURIComponent(to)}</code>
      {redirects ? "，舊網址會自動轉址到新網址。" : "。"}
    </span>
  );
}

/** 文章數；給了首頁引用時一併列出。 */
export function TaxonomyUsage({ postCount, homepage }: { postCount: number; homepage?: string[] }) {
  return (
    <span className="block">
      目前用於 {postCount} 篇文章。
      {homepage ? (homepage.length ? `首頁引用：${homepage.join("、")}。` : "首頁沒有引用。") : null}
    </span>
  );
}
