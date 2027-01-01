export type ChecklistItem = { id: string; text: string; important: boolean };
export function checklistProgress<T extends ChecklistItem>(items: readonly T[], checkedIds: readonly string[]): { percentage: number; reminders: T[] } {
  const checked = new Set(checkedIds);
  const total = items.reduce((sum, item) => sum + (item.important ? 2 : 1), 0);
  const completed = items.reduce((sum, item) => sum + (checked.has(item.id) ? (item.important ? 2 : 1) : 0), 0);
  const remaining = items.filter((item) => !checked.has(item.id));
  return { percentage: total ? Math.round(completed / total * 100) : 0, reminders: [...remaining.filter((item) => item.important), ...remaining.filter((item) => !item.important)] };
}
