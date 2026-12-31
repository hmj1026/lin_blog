/** 版型選用、編排、區塊補充內容與版面圖片：驗證、預設值，以及讀取已儲存內容的規則。 */
import { z } from "zod";
import { isSiteImage } from "@/lib/frontend/site-identity";
import { flag, hasUniqueValues, integer, isRecord } from "@/lib/validations/fields";
import { serviceId, SERVICES_LIMITS } from "@/modules/site-pages/client";
import {
  ARRANGEMENT_DECLARATIONS, isPlacementKey, LAYOUT_BLOCK_KEYS, LAYOUT_BLOCK_LABELS, LEGACY_LAYOUTS, PALETTE_KEYS, PLACEMENTS,
  SECTION_EXTRA_LABELS, type ArrangedLayout,
} from "./declarations";
import { DEFAULT_SITE_LAYOUT, isSiteLayout, SITE_LAYOUTS } from "./index";
import { copy, linkSchema, draftLinkSchema } from "./copy-fields";
import { readStoredItems, type StoredItemProblem } from "./stored-items";

export type LayoutContentPart = "layout" | "arrangements" | "sectionExtras" | "placements";
type Report = (problem: StoredItemProblem & { part: LayoutContentPart }) => void;

const coordinate = integer.min(0, "焦點須在 0 到 100 之間").max(100, "焦點須在 0 到 100 之間");
const focus = z.object({ x: coordinate, y: coordinate }).default({ x: 50, y: 50 });

/* 版面圖片 */

const draftPlacement = z.object({ image: copy(2000).default(""), alt: copy(120).default(""), focus });
const placement = draftPlacement.superRefine(({ image, alt }, context) => {
  if (!image) return;
  if (!isSiteImage(image)) context.addIssue({ code: "custom", path: ["image"], message: "請使用站內或指定 CDN 的圖片" });
  if (!alt) context.addIssue({ code: "custom", path: ["alt"], message: "請填寫替代文字" });
});

const MAX_PLACEMENTS = Object.keys(PLACEMENTS).length + SERVICES_LIMITS.services;
/** 首頁最多列出的服務數。 */
const MAX_HOME_SERVICES = 5;
const CLOSED_PLACEMENTS = Object.values(ARRANGEMENT_DECLARATIONS).flatMap(({ closedPlacements }) => closedPlacements);
const placementsOf = <T extends z.ZodType>(item: T) => z.record(z.string(), item)
  .refine((items) => Object.keys(items).every(isPlacementKey), "不認得的圖片位置")
  .refine((items) => Object.keys(items).length <= MAX_PLACEMENTS, `版面圖片最多 ${MAX_PLACEMENTS} 張`);

/* 編排 */

const blockSchema = z.object({ key: z.enum(LAYOUT_BLOCK_KEYS, "未知的版型區塊"), enabled: flag });
const paletteSchema = z.enum(PALETTE_KEYS, "請選擇內建的配色組");
const optionsSchema = z.object({ showLatest: flag }).strict();
const arrangementSchema = z.object({
  blocks: z.array(blockSchema).refine(
    (blocks) => blocks.length === LAYOUT_BLOCK_KEYS.length && hasUniqueValues(blocks.map(({ key }) => key)),
    "每個版型區塊必須剛好出現一次",
  ),
  palette: paletteSchema,
  options: optionsSchema,
});
const arrangementsSchema = z.object({ V9: arrangementSchema.optional() }).strict();
const publishArrangements = arrangementsSchema.superRefine((arrangements, context) => {
  for (const [layout, arrangement] of Object.entries(arrangements)) {
    const { closedBlocks } = ARRANGEMENT_DECLARATIONS[layout as ArrangedLayout];
    for (const { key, enabled } of arrangement.blocks) {
      if (!enabled || !closedBlocks.includes(key)) continue;
      context.addIssue({
        code: "custom", path: [layout, "blocks"],
        message: `版型「${layout}」的「${LAYOUT_BLOCK_LABELS[key]}」區塊還不能使用，請關閉後再發布`,
      });
    }
  }
});

export type LayoutArrangement = z.infer<typeof arrangementSchema>;

export function defaultArrangement(layout: ArrangedLayout): LayoutArrangement {
  const { blocks, options, closedBlocks } = ARRANGEMENT_DECLARATIONS[layout];
  return {
    blocks: blocks.map((key) => ({ key, enabled: !closedBlocks.includes(key) })),
    palette: PALETTE_KEYS[0],
    options: { ...options },
  };
}

/* 區塊補充內容 */

const focusOnly = z.object({ focus });
const blockCopy = (link: z.ZodType<{ label: string; href: string }>) => z.object({
  eyebrow: copy(60).default(""),
  title: copy(80).default(""),
  description: copy(400).default(""),
  links: z.array(link).max(2, "最多兩個連結").default([]),
});
/** 首頁專業服務要列出的服務；空陣列代表依服務頁順序取前 5 項上架服務。 */
const serviceIdsSchema = z.array(serviceId)
  .max(MAX_HOME_SERVICES, `最多指定 ${MAX_HOME_SERVICES} 個服務`)
  .refine(hasUniqueValues, "指定的服務重複")
  .default([]);
const extrasSchema = (link: Parameters<typeof blockCopy>[0]) => {
  const content = blockCopy(link);
  return z.object({
    hero: focusOnly.optional(), about: focusOnly.optional(),
    services: content.extend({ serviceIds: serviceIdsSchema }).optional(), tools: content.optional(), cta: content.optional(),
  }).strict();
};
const storedExtras = extrasSchema(linkSchema);

export type SectionExtras = z.infer<typeof storedExtras>;
export type Placement = z.infer<typeof draftPlacement>;
export type LayoutContent = {
  arrangements: z.infer<typeof arrangementsSchema>;
  sectionExtras: SectionExtras;
  placements: Record<string, Placement>;
};

/* 首頁草稿的四個選填鍵；缺少時發布沿用公開的值 */

export const publishLayoutFields = {
  layout: z.enum(SITE_LAYOUTS, "請選擇內建的版型").optional(),
  arrangements: publishArrangements.optional(),
  sectionExtras: storedExtras.optional(),
  placements: placementsOf(placement).superRefine((placements, context) => {
    for (const key of CLOSED_PLACEMENTS) {
      if (placements[key]?.image) {
        context.addIssue({ code: "custom", path: [key], message: "這個位置還不能使用，請移除圖片後再發布" });
      }
    }
  }).optional(),
};
export const draftLayoutFields = {
  layout: copy(40).optional(),
  arrangements: arrangementsSchema.optional(),
  sectionExtras: extrasSchema(draftLinkSchema).optional(),
  placements: placementsOf(draftPlacement).optional(),
};

/* 逐鍵併入：草稿只帶自己改過的鍵（圖片位置、版型、區塊），缺少的鍵用公開的值 */

export const KEYED_LAYOUT_FIELDS = ["arrangements", "sectionExtras", "placements"] as const;

/** 把 `edits` 疊在 `base` 上；三個版型物件往下併一層，其他欄位整個取代。清空的內容以空值表示，因此照樣蓋掉。 */
export function mergeLayoutContent<B extends object, E extends object>(base: B, edits: E | null | undefined): B & E {
  const merged = { ...base, ...edits } as Record<string, unknown>;
  for (const field of KEYED_LAYOUT_FIELDS) {
    const under = (base as Record<string, unknown>)[field];
    const own = (edits as Record<string, unknown> | null | undefined)?.[field];
    if (isRecord(under) && isRecord(own)) merged[field] = { ...under, ...own };
  }
  return merged as B & E;
}

const blankExtras = extrasSchema(draftLinkSchema).shape;
const BLANK: Record<(typeof KEYED_LAYOUT_FIELDS)[number], (key: string) => unknown> = {
  arrangements: (key) => defaultArrangement(key as ArrangedLayout),
  sectionExtras: (key) => blankExtras[key as keyof SectionExtras].unwrap().parse({}),
  placements: () => draftPlacement.parse({}),
};

/**
 * 還原舊版本用：該版本沒有、目前內容有的鍵補上空值或預設值，發布後才會回到該版本的樣子。
 * 版本紀錄沒有整個欄位時不補，沿用公開的值。
 */
export function blankMissingLayoutKeys<T extends object>(version: T, current: object): T {
  const result = { ...version } as Record<string, unknown>;
  for (const field of KEYED_LAYOUT_FIELDS) {
    const saved = result[field];
    const now = (current as Record<string, unknown>)[field];
    if (!isRecord(saved) || !isRecord(now)) continue;
    const missing = Object.keys(now).filter((key) => !Object.hasOwn(saved, key));
    result[field] = { ...saved, ...Object.fromEntries(missing.map((key) => [key, BLANK[field](key)])) };
  }
  return result as T;
}

/** 兩邊內容不同的鍵；稽核紀錄用來指出改了哪些位置。 */
export const changedKeys = (a: object = {}, b: object = {}) => [...new Set([...Object.keys(a), ...Object.keys(b)])]
  .filter((key) => !isSame(a[key as keyof typeof a], b[key as keyof typeof b]));

/** 不受鍵的順序影響的比較；資料庫回傳的 JSON 不保留順序。 */
export function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const [left, right] = [a, b] as Record<string, unknown>[];
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => Object.hasOwn(right, key) && isSame(left[key], right[key]));
}

/**
 * 拿掉和公開值相同的版型欄位與鍵：改了又改回原值不算自己改過，之後發布才不會蓋掉他人的新內容。
 * 公開沒有的鍵視為空值，因此清掉公開已有內容的空值會留下。
 */
export function omitUnchangedLayoutKeys<T extends object>(edits: T, published: object): T {
  const result = { ...edits } as Record<string, unknown>;
  const base = published as Record<string, unknown>;
  if (result.layout === base.layout) delete result.layout;
  for (const field of KEYED_LAYOUT_FIELDS) {
    const own = result[field];
    if (!isRecord(own)) continue;
    const under = isRecord(base[field]) ? base[field] : {};
    const changed = Object.entries(own).filter(([key, value]) => {
      const blank = BLANK[field](key) as object;
      return !isSame({ ...blank, ...value as object }, { ...blank, ...under[key] as object });
    });
    if (changed.length) result[field] = Object.fromEntries(changed);
    else delete result[field];
  }
  return result as T;
}

/**
 * 併入公開值之後的版型欄位再驗證一次，只查草稿帶到、這次要改寫的欄位。
 * 草稿沒有帶的鍵出錯時，訊息註明問題在目前公開的內容。
 */
export function findMergedProblems(draft: object, merged: object) {
  return KEYED_LAYOUT_FIELDS.flatMap((field) => {
    const own = (draft as Record<string, unknown>)[field];
    if (!isRecord(own)) return [];
    const parsed = publishLayoutFields[field].safeParse((merged as Record<string, unknown>)[field]);
    if (parsed.success) return [];
    return parsed.error.issues.map(({ path, message }) => ({
      path: [field, ...path], message, fromPublic: typeof path[0] === "string" && !Object.hasOwn(own, path[0]),
    }));
  });
}

/* 選用版型 */

const selectionSchema = z.object({ layout: z.string(), legacy: z.string() });
type LegacyLayoutKey = (typeof LEGACY_LAYOUTS)[number];
const isLegacyLayout = (value: unknown): value is LegacyLayoutKey => (LEGACY_LAYOUTS as readonly unknown[]).includes(value);

/**
 * 實際要用的版型。`layoutKey` 等於選用紀錄的 `legacy` 才採用紀錄中的版型，否則代表舊版映像改過，以 `layoutKey` 為準。
 */
export function resolveSelectedLayout<T extends string = (typeof SITE_LAYOUTS)[number]>(
  { layoutKey, selection }: { layoutKey: string; selection?: unknown },
  report: Report,
  isSelectable: (value: unknown) => boolean = isSiteLayout,
): T {
  let base: string = layoutKey;
  if (!isSelectable(layoutKey)) {
    report({ part: "layout", key: layoutKey, reason: "unknown" });
    base = DEFAULT_SITE_LAYOUT;
  }
  if (selection == null) return base as T;
  const parsed = selectionSchema.safeParse(selection);
  if (!parsed.success) {
    report({ part: "layout", reason: "invalid" });
    return base as T;
  }
  const { layout, legacy } = parsed.data;
  if (legacy !== layoutKey) return base as T;
  if (isSelectable(layout)) return layout as T;
  report({ part: "layout", key: layout, reason: "unknown" });
  return base as T;
}

/** 寫入版型時的兩個欄位值；`layoutKey` 只會是舊版認得的版型。 */
export function layoutColumns(layout: string, currentLayoutKey: string | null | undefined) {
  const current: LegacyLayoutKey = isLegacyLayout(currentLayoutKey) ? currentLayoutKey : "CLASSIC";
  const layoutKey = isLegacyLayout(layout) ? layout : current;
  return { layoutKey, selection: { layout, legacy: layoutKey } };
}

/* 讀取已儲存的內容：缺少時是空值；損壞的部分用預設並回報，其他保留 */

function storedRecord(stored: unknown, part: LayoutContentPart, report: Report): [string, unknown][] {
  if (stored == null) return [];
  if (isRecord(stored)) return Object.entries(stored);
  report({ part, reason: "invalid" });
  return [];
}

/** 逐欄讀取；缺少的欄位用 schema 的預設，無效的欄位用 `fallback` 或 schema 的預設並回報，其他欄位保留。 */
function readFields(
  shape: Record<string, z.ZodType>, record: Record<string, unknown>, invalid: () => void,
  fallback: Record<string, unknown> = {},
) {
  return Object.fromEntries(Object.entries(shape).map(([field, schema]) => {
    const missing = () => (Object.hasOwn(fallback, field) ? fallback[field] : schema.safeParse(undefined).data);
    if (record[field] === undefined) return [field, missing()];
    const parsed = schema.safeParse(record[field]);
    if (parsed.success) return [field, parsed.data];
    invalid();
    return [field, missing()];
  }));
}

function readArrangements(stored: unknown, report: Report): LayoutContent["arrangements"] {
  return Object.fromEntries(storedRecord(stored, "arrangements", report).flatMap(([layout, value]) => {
    if (!Object.hasOwn(ARRANGEMENT_DECLARATIONS, layout)) {
      report({ part: "arrangements", key: layout, reason: "unknown" });
      return [];
    }
    const invalid = () => report({ part: "arrangements", key: layout, reason: "invalid" });
    const fallback = defaultArrangement(layout as ArrangedLayout);
    if (!isRecord(value)) {
      invalid();
      return [[layout, fallback]];
    }
    const blocks = readStoredItems(value.blocks, blockSchema, fallback.blocks, (problem) => report({ part: "arrangements", ...problem }));
    const fields = readFields({ palette: paletteSchema, options: optionsSchema }, value, invalid, fallback);
    return [[layout, { blocks, ...fields }]];
  })) as LayoutContent["arrangements"];
}

/** 逐個鍵讀取物件；不認得的鍵與不是物件的值略過，物件內逐欄處理。 */
function readEntries(
  stored: unknown, part: LayoutContentPart, shapeOf: (key: string) => Record<string, z.ZodType> | undefined, report: Report,
) {
  return Object.fromEntries(storedRecord(stored, part, report).flatMap(([key, value]) => {
    const shape = shapeOf(key);
    if (!shape || !isRecord(value)) {
      report({ part, key, reason: shape ? "invalid" : "unknown" });
      return [];
    }
    const invalid = () => report({ part, key, reason: "invalid" });
    const record = {
      ...value,
      ...("links" in shape && { links: readList(value.links, linkSchema, 2, invalid) }),
      ...("serviceIds" in shape && { serviceIds: readList(value.serviceIds, serviceId, MAX_HOME_SERVICES, invalid) }),
    };
    return [[key, readFields(shape, record, invalid)]];
  }));
}

/** 清單逐項保留可用且不重複的；連結是物件，不會被當成重複。 */
function readList<T>(stored: unknown, schema: z.ZodType<T>, max: number, invalid: () => void) {
  if (stored === undefined) return undefined;
  const items = Array.isArray(stored) ? stored : [];
  const kept = [...new Set(items.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  }))].slice(0, max);
  if (!Array.isArray(stored) || kept.length !== items.length) invalid();
  return kept;
}

/** 公開圖片的來源不合格就清空；有圖但沒有替代文字只記錄，圖片照常顯示。 */
function readPlacements(stored: unknown, report: Report): Record<string, Placement> {
  const placements = readEntries(stored, "placements",
    (key) => (isPlacementKey(key) ? draftPlacement.shape : undefined), report) as Record<string, Placement>;
  return Object.fromEntries(Object.entries(placements).map(([key, item]) => {
    const unsafe = Boolean(item.image) && !isSiteImage(item.image);
    if (unsafe || (item.image && !item.alt)) report({ part: "placements", key, reason: "invalid" });
    return [key, unsafe ? { ...item, image: "" } : item];
  }));
}

function extraShapeOf(key: string) {
  if (!Object.hasOwn(SECTION_EXTRA_LABELS, key)) return undefined;
  return storedExtras.shape[key as keyof SectionExtras].unwrap().shape;
}

type StoredLayoutContent = { arrangements?: unknown; sectionExtras?: unknown; placements?: unknown };

export function readLayoutContent(stored: StoredLayoutContent | null, report: Report): LayoutContent {
  return {
    arrangements: readArrangements(stored?.arrangements, report),
    sectionExtras: readEntries(stored?.sectionExtras, "sectionExtras", extraShapeOf, report) as SectionExtras,
    placements: readPlacements(stored?.placements, report),
  };
}

/** 變更紀錄只帶回它有的鍵；沒有的鍵不補上，還原後發布才會沿用公開的值。 */
export function pickLayoutContent(
  stored: StoredLayoutContent & { layout?: unknown }, report: Report,
): Partial<LayoutContent> & { layout?: (typeof SITE_LAYOUTS)[number] } {
  const content = readLayoutContent(stored, report);
  const picked: Record<string, unknown> = Object.fromEntries(
    Object.entries(content).filter(([key]) => stored[key as keyof LayoutContent] !== undefined),
  );
  if (isSiteLayout(stored.layout)) picked.layout = stored.layout;
  else if (stored.layout !== undefined) report({ part: "layout", key: String(stored.layout), reason: "unknown" });
  return picked;
}
