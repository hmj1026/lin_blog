/** 版型、編排、區塊補充內容與版面圖片在變更紀錄中的比較。 */
import { isDeepStrictEqual } from "node:util";
import {
  LAYOUT_BLOCK_LABELS, LAYOUT_OPTION_LABELS, PALETTE_LABELS, placementLabel, SECTION_EXTRA_LABELS, SITE_LAYOUT_REGISTRY,
  type LayoutBlockKey, type SectionExtras,
} from "@/modules/site-appearance/client";
import { formatRevisionValue, type RevisionChange } from "../domain/revision-labels";
import type { Snapshot } from "../domain/revision";

type Format = (value: unknown) => string;

const text: Format = (value) => formatRevisionValue("", value);
const focus: Format = (value) => {
  const { x, y } = (value ?? {}) as { x?: number; y?: number };
  return x === undefined ? text("") : `水平 ${x}%、垂直 ${y}%`;
};
const layoutName: Format = (value) => SITE_LAYOUT_REGISTRY[value as keyof typeof SITE_LAYOUT_REGISTRY]?.label ?? text(value);

const placementFields = (names: ReadonlyMap<string, string>): Record<string, [string, Format]> => ({
  image: ["圖片", (value) => names.get(value as string) ?? text(value)], alt: ["替代文字", text], focus: ["焦點", focus],
});
const extraFields = (names: ReadonlyMap<string, string>): Record<string, [string, Format]> => ({
  eyebrow: ["眉標", text], title: ["標題", text], description: ["說明", text], focus: ["焦點", focus],
  links: ["連結", (value) => formatRevisionValue("links", value)],
  serviceIds: ["顯示的服務", (value) => {
    const ids = (value ?? []) as string[];
    return ids.length ? ids.map((id) => names.get(id) ?? "已刪除的服務").join("、") : "依服務頁順序";
  }],
  toolIds: ["顯示的工具", (value) => {
    const ids = (value ?? []) as string[];
    return ids.length ? ids.map((id) => names.get(id) ?? "已刪除的工具").join("、") : "最新上架的工具";
  }],
});
const ARRANGEMENT_FIELDS: Record<string, [string, Format]> = {
  blocks: ["區塊", (value) => text((value as Array<{ key: LayoutBlockKey; enabled: boolean }> | undefined)
    ?.map(({ key, enabled }) => `${LAYOUT_BLOCK_LABELS[key]}${enabled ? "" : "（隱藏）"}`))],
  palette: ["配色組", (value) => PALETTE_LABELS[value as keyof typeof PALETTE_LABELS] ?? text(value)],
  options: ["樣式選項", (value) => text(Object.entries((value ?? {}) as Record<string, boolean>)
    .map(([key, on]) => `${LAYOUT_OPTION_LABELS[key as keyof typeof LAYOUT_OPTION_LABELS]}：${on ? "是" : "否"}`))],
};

type Records = Record<string, Record<string, unknown> | undefined>;

/** 逐個鍵比較兩邊的物件，只列出不同的欄位。 */
function describeRecords(
  revision: Records, current: Records, nameOf: (key: string) => string, fields: Record<string, [string, Format]>,
): RevisionChange[] {
  return [...new Set([...Object.keys(revision), ...Object.keys(current)])].flatMap((key) => (
    Object.entries(fields).flatMap(([field, [label, format]]) => {
      const [before, now] = [revision[key]?.[field], current[key]?.[field]];
      if (isDeepStrictEqual(before, now)) return [];
      const [was, is] = [format(before), format(now)];
      // 不同檔案可能同名（例如重新裁切後上傳），只看檔名會以為沒換
      const shown = field === "image" && was === is ? `${is}（重新裁切或另一個檔案）` : is;
      return [{ label: `${nameOf(key)}：${label}`, revision: was, current: shown }];
    })
  ));
}

/** 其他欄位回傳 null，由一般方式比較。 */
export function describeLayoutField(
  field: string, revision: Snapshot, current: Snapshot, names: ReadonlyMap<string, string>,
): RevisionChange[] | null {
  if (field === "layout") return [{ label: "版型", revision: layoutName(revision.layout), current: layoutName(current.layout) }];
  const records = (snapshot: Snapshot) => (snapshot[field] ?? {}) as Records;
  if (field === "placements") {
    return describeRecords(records(revision), records(current), (key) => `版面圖片「${placementLabel(key)}」`, placementFields(names));
  }
  if (field === "arrangements") {
    return describeRecords(records(revision), records(current), (key) => `版型編排（${key}）`, ARRANGEMENT_FIELDS);
  }
  if (field === "sectionExtras") {
    const nameOf = (key: string) => `區塊「${SECTION_EXTRA_LABELS[key as keyof SectionExtras]}」`;
    return describeRecords(records(revision), records(current), nameOf, extraFields(names));
  }
  return null;
}
