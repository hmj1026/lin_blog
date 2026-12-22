/**
 * 檢查原始輸入，避免控制字元在文章正規化時被消除。
 * @param {string} slug 網址代稱
 * @param {boolean} [post] 文章儲存時會去除首尾空白
 * @returns {string | null} 可直接顯示的錯誤訊息
 */
function slugError(slug, post = false) {
  const value = post ? slug.trim() : slug;
  if (!value) return "網址代稱（slug）不能為空";
  if (value === "." || value === "..") return "網址代稱（slug）不能只有 . 或 ..";
  if (/[/\\?#\p{Cc}]/u.test(slug)) {
    return "網址代稱（slug）不能包含斜線、反斜線、?、# 或控制字元";
  }
  return null;
}

module.exports = { slugError };
