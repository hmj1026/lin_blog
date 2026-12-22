/**
 * 文章、分類與標籤儲存時都會去除首尾空白，因此空值與 . / .. 以去除後的結果判定；
 * 禁用字元仍檢查原始輸入，避免控制字元被去除空白的動作消除。
 * @param {string} slug 網址代稱
 * @returns {string | null} 可直接顯示的錯誤訊息
 */
function slugError(slug) {
  const value = slug.trim();
  if (!value) return "網址代稱（slug）不能為空";
  if (value === "." || value === "..") return "網址代稱（slug）不能只有 . 或 ..";
  if (/[/\\?#\p{Cc}]/u.test(slug)) {
    return "網址代稱（slug）不能包含斜線、反斜線、?、# 或控制字元";
  }
  return null;
}

module.exports = { slugError };
