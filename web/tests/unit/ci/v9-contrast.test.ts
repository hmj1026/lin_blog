import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const theme = postcss.parse(readFileSync("src/components/layouts/v9/theme.css", "utf8"));
const styles = postcss.parse(readFileSync("src/components/layouts/v9/v9.css", "utf8"));

type Rgb = [number, number, number];

/** 淺色與深色各自生效的變數；深色沿用淺色沒有覆寫的值。 */
function variables(mode: "light" | "dark") {
  const found: Record<string, string> = {};
  theme.walkRules((rule) => {
    const dark = rule.selector.includes(":where(.dark)");
    if (!rule.selector.includes(":has(") || (dark && mode === "light")) return;
    rule.walkDecls(/^--/, (decl) => { found[decl.prop] = decl.value; });
  });
  return found;
}

const hex = (value: string): Rgb => {
  expect(value).toMatch(/^#[0-9a-f]{6}$/i);
  return [1, 3, 5].map((start) => parseInt(value.slice(start, start + 2), 16)) as Rgb;
};
const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};
/** 半透明漸層疊在照片上的結果。 */
const over = (veil: Rgb, alpha: number, photo: number) => veil.map((channel) => channel * alpha + photo * (1 - alpha)) as Rgb;

/** 漸層的色標；位置是 0、`var(--v9-edge)`（文字右緣），或文字右緣再往右幾 %。 */
function veilStops(selector: string) {
  const values: string[] = [];
  styles.walkRules(selector, (rule) => { rule.walkDecls("background", (decl) => { values.push(decl.value); }); });
  expect(values, `${selector} 應有一個漸層`).toHaveLength(1);
  return [...values[0].matchAll(/\/\s*([\d.]+)\)\s*(0%|var\(--v9-edge\)|calc\(var\(--v9-edge\) \+ ([\d.]+)%\))/g)]
    .map(([, alpha, at, past]) => ({ alpha: Number(alpha), past: at === "0%" ? -1 : Number(past ?? 0) }));
}

/** 漸層在文字範圍內最淡的不透明度。 */
function weakestVeil(selector: string) {
  const inside = veilStops(selector).filter(({ past }) => past <= 0);
  expect(inside.map(({ past }) => past), "漸層須在左緣與文字右緣各有一個色標").toEqual([-1, 0]);
  return Math.min(...inside.map(({ alpha }) => alpha));
}

describe.each(["light", "dark"] as const)("V9 %s 對比", (mode) => {
  const vars = variables(mode);

  it("主要、次要與連結文字在每個底色上至少 4.5:1", () => {
    for (const text of ["--color-primary", "--color-text-muted", "--color-purple"]) {
      for (const background of ["--color-bg", "--color-card", "--color-neutral-100", "--v9-mist", "--v9-cream"]) {
        expect(contrast(hex(vars[text]), hex(vars[background])), `${text} 對 ${background}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  // 關於我頁首只放標題與介紹，介紹在這個底色改用 --color-neutral-600；次要文字色與控制項外框不放在上面
  it("關於我頁首底色上的文字至少 4.5:1", () => {
    for (const text of ["--color-primary", "--color-neutral-600", "--color-purple"]) {
      expect(contrast(hex(vars[text]), hex(vars["--v9-abh"])), text).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("主要按鈕文字至少 4.5:1，控制項外框在每個底色上至少 3:1", () => {
    expect(contrast(hex(vars["--v9-on-brand"]), hex(vars["--color-brand-bg"]))).toBeGreaterThanOrEqual(4.5);
    for (const background of ["--color-bg", "--color-card", "--v9-mist", "--v9-cream"]) {
      expect(contrast(hex(vars["--color-control"]), hex(vars[background])), background).toBeGreaterThanOrEqual(3);
    }
  });

  it.each([["主視覺", ".v9-hero.is-pic > .v9-slot::before", "hero"], ["合作區塊", ".v9-cta.is-pic > .v9-slot::before", "cta"]])(
    "%s疊在全白與全黑照片上的文字至少 4.5:1", (_name, selector, name) => {
      const alpha = weakestVeil(selector);
      const veil = vars[`--v9-${name}-veil`].split(" ").map(Number) as Rgb;
      for (const photo of [0, 255]) {
        expect(contrast(hex(vars[`--v9-${name}-text`]), over(veil, alpha, photo)), `照片 ${photo}`).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});

it.each([".v9-hero.is-pic > .v9-slot::before", ".v9-cta.is-pic > .v9-slot::before"])(
  "%s 的漸層在文字右緣後兩成寬度內平滑淡出，沒有突然的邊界", (selector) => {
    const fade = veilStops(selector).filter(({ past }) => past >= 0);
    expect(fade.at(-1)).toMatchObject({ alpha: 0 });
    expect(fade.at(-1)!.past).toBeLessThanOrEqual(20);
    const slopes = fade.slice(1).map((stop, index) => (fade[index].alpha - stop.alpha) / (stop.past - fade[index].past));
    // 每 1% 寬度最多變化 0.06，且收尾比中段平緩
    expect(Math.max(...slopes)).toBeLessThanOrEqual(0.06);
    expect(slopes.at(-1)).toBeLessThan(Math.max(...slopes) / 2);
  },
);

it("文字範圍的右緣與漸層的色標共用同一個值，捲軸寬度不會讓兩者錯開", () => {
  const edges: string[] = [];
  styles.walkDecls("--v9-edge", (decl) => { edges.push(decl.value); });
  expect(edges).toEqual(["calc(var(--v9-pad) + var(--v9-copy))"]);
  const widths: string[] = [];
  styles.walkRules(/\.is-pic > \.v9-copy/, (rule) => {
    if (rule.parent?.type === "root") rule.walkDecls("max-width", (decl) => { widths.push(decl.value); });
  });
  expect(widths).toEqual(["var(--v9-copy)"]);
});

it("字型只有思源宋體 600 與思源黑體 400；粗體的黑體改用系統字型，不合成", () => {
  const loader = readFileSync("src/components/layouts/v9/styles.tsx", "utf8");
  expect(loader).toMatch(/Noto_Serif_TC\(\{ weight: "600"/);
  expect(loader).toMatch(/Noto_Sans_TC\(\{ weight: "400"/);
  const bold: string[] = [];
  styles.walkDecls((decl) => {
    if (/^font(-weight)?$/.test(decl.prop) && /\b[789]00\b/.test(decl.value)) bold.push(String(decl.parent && (decl.parent as postcss.Rule).selector));
    if (decl.prop === "font-weight" && decl.value === "600") {
      const rule = decl.parent as postcss.Rule;
      const own = rule.nodes.some((node) => node.type === "decl" && node.prop === "font-family");
      if (!own && !/h[123]\)?$|h[123],/.test(rule.selector)) bold.push(`${rule.selector} 未指定字型`);
    }
  });
  expect(bold).toEqual([]);
  const root = styles.nodes.find((node): node is postcss.Rule => node.type === "rule" && node.selector === '[data-site-layout="v9"]')!;
  expect(root.toString()).toContain("font-synthesis-weight: none");
});

it("頁尾與無圖合作區塊固定深綠底，套用深色配色的文字至少 4.5:1", () => {
  const dark = variables("dark");
  for (const background of [variables("light")["--v9-deep"], dark["--v9-deep"]]) {
    for (const text of ["--color-primary", "--color-text-muted", "--color-purple"]) {
      expect(contrast(hex(dark[text]), hex(background)), `${text} 對 ${background}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(hex(dark["--color-control"]), hex(background))).toBeGreaterThanOrEqual(3);
  }
});

it("位移與放大只在訪客沒有要求減少動態時套用", () => {
  const moving: string[] = [];
  styles.walkDecls(/^(transform|transition|animation|padding-left)$/, (decl) => {
    const rule = decl.parent as postcss.Rule;
    if (decl.prop === "padding-left" && !rule.selector.includes(":hover")) return;
    const query = rule.parent as postcss.AtRule;
    if (!(query.type === "atrule" && query.params.includes("prefers-reduced-motion: no-preference"))) moving.push(`${rule.selector} ${decl.prop}`);
  });
  expect(moving).toEqual([]);
});
