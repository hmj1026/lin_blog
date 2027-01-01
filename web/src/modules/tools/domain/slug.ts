export function toolSlugError(slug: string): string | null {
  if (!slug.trim()) return "請輸入代稱";
  if (slug.length > 80) return "代稱不能超過 80 字";
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return "代稱只能使用小寫英數字與連字號";
  return null;
}
