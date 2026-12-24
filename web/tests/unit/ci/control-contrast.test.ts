import { readFileSync, readdirSync } from "node:fs";
import postcss, { type Rule } from "postcss";
import tailwindcss from "tailwindcss";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_LAYOUT, SITE_LAYOUT_REGISTRY, SITE_LAYOUTS } from "@/modules/site-appearance/domain";
import config from "../../../tailwind.config";

const css = postcss.parse(readFileSync("src/app/globals.css", "utf8"));
const adminCss = postcss.parse(readFileSync("src/app/admin.css", "utf8"));

function declarations(selector: string, source: postcss.Root) {
  const found: Record<string, string> = {};
  source.walkRules((rule: Rule) => {
    if (rule.selector.replace(/\s+/g, " ") !== selector) return;
    rule.walkDecls(/^--color-/, (decl) => {
      found[decl.prop] = decl.value;
    });
  });
  return found;
}

const themeFile = (layout: string) => `components/layouts/${layout.toLowerCase()}/theme.css`;
const themeCss = (layout: string) => postcss.parse(readFileSync(`src/${themeFile(layout)}`, "utf8"));

/** 經典版是全站預設值，其他版型以 data-site-layout 覆寫。 */
function layoutTheme(layout: string) {
  const source = themeCss(layout);
  if (layout === DEFAULT_SITE_LAYOUT) return { light: declarations(":root", source), dark: declarations(".dark", source) };
  const scope = `[data-site-layout="${layout.toLowerCase()}"]`;
  return { light: declarations(`:root:has(${scope})`, source), dark: declarations(`.dark:has(${scope}), ${scope} .dark`, source) };
}

const root = layoutTheme(DEFAULT_SITE_LAYOUT);
const themes = [
  { name: "後台", own: declarations(".admin-layout", adminCss), vars: { ...root.light, ...declarations(".admin-layout", adminCss) }, isDark: false },
  ...SITE_LAYOUTS.flatMap((layout) => {
    const { label } = SITE_LAYOUT_REGISTRY[layout];
    const { light, dark } = layoutTheme(layout);
    return [
      { name: `${label}淺色`, own: light, vars: { ...root.light, ...light }, isDark: false },
      { name: `${label}深色`, own: dark, vars: { ...root.light, ...root.dark, ...light, ...dark }, isDark: true },
    ];
  }),
];

/** 每種版型的淺色與深色都要自行定義，否則會混到經典版的顏色。 */
const REQUIRED = [
  "primary", "text-muted", "brand-bg", "purple", "purple-rgb", "line", "control", "bg",
  "neutral-50", "neutral-75", "neutral-100", "neutral-200", "neutral-500", "neutral-600",
].map((name) => `--color-${name}`);

describe("版型配色", () => {
  it.each(SITE_LAYOUTS)("%s 定義完整的淺色與深色，並由 globals.css 匯入", (layout) => {
    const { light, dark } = layoutTheme(layout);
    expect(REQUIRED.filter((name) => !light[name])).toEqual([]);
    expect(REQUIRED.filter((name) => !dark[name])).toEqual([]);
    const imports: string[] = [];
    css.walkAtRules("import", (rule) => { imports.push(rule.params); });
    expect(imports).toContain(`"../${themeFile(layout)}"`);
  });

  it.each(themes)("$name的文字對比至少 4.5:1", ({ vars }) => {
    for (const text of ["--color-primary", "--color-text-muted"]) {
      for (const background of ["--color-bg", "--color-card"]) {
        expect(contrast(vars[text], vars[background]), `${text} 對 ${background}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("筆記風配色", () => {
  const theme = () => layoutTheme("NOTEBOOK");

  it("淺色使用定案的色碼", () => {
    expect(theme().light).toMatchObject({
      "--color-primary": "#302b27", "--color-text-muted": "#6b655e", "--color-purple": "#646959",
      "--color-brand-bg": "#646959", "--color-bg": "#fffdfa", "--color-card": "#fffdfa", "--color-neutral-100": "#f3ece3",
    });
  });

  it.each(["light", "dark"] as const)("%s：連結、導覽狀態與次要文字在各底色上至少 4.5:1，按鈕白字也是", (mode) => {
    const { light, dark } = theme();
    const vars = mode === "light" ? light : { ...light, ...dark };
    for (const text of ["--color-purple", "--color-text-muted", "--color-primary"]) {
      for (const background of ["--color-card", "--color-bg", "--color-neutral-50", "--color-neutral-75", "--color-neutral-100"]) {
        expect(contrast(vars[text], vars[background]), `${text} 對 ${background}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast("#ffffff", vars["--color-brand-bg"])).toBeGreaterThanOrEqual(4.5);
  });
});

describe("筆記風色塊上的文字", () => {
  /** 版型自訂的色塊變數；深色沿用淺色沒有覆寫的值。 */
  function blocks(mode: "light" | "dark") {
    const found: Record<string, string> = {};
    themeCss("NOTEBOOK").walkRules((rule) => {
      if (!rule.selector.includes("notebook") || (mode === "light" && rule.selector.startsWith(".dark"))) return;
      rule.walkDecls(/^--notebook-/, (decl) => { found[decl.prop] = decl.value; });
    });
    return found;
  }

  it.each(["light", "dark"] as const)("%s：精選大卡、生活靈感、貼紙與頁尾底色上至少 4.5:1", (mode) => {
    const { light, dark } = layoutTheme("NOTEBOOK");
    const vars = mode === "light" ? light : { ...light, ...dark };
    const colors = blocks(mode);
    const pairs: Array<[string, string, string]> = [
      ...["--notebook-mint", "--notebook-blush"].flatMap((background) =>
        ["--color-primary", "--color-text-muted", "--color-purple"].map((text): [string, string, string] => [text, vars[text], background])),
      ["--color-primary", vars["--color-primary"], "--notebook-rose"],
      // 頁尾固定套用深色文字
      ...["--color-primary", "--color-text-muted"].map((text): [string, string, string] => [`深色 ${text}`, dark[text], "--notebook-brown"]),
    ];
    for (const [name, text, background] of pairs) {
      expect(contrast(text, colors[background]), `${name} 對 ${background}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

function luminance(hex: string) {
  expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

describe("控制項邊框顏色", () => {
  it.each(themes)("$name 主題定義 --color-control 且對比至少 3:1", ({ own, vars, isDark }) => {
    const control = own["--color-control"];
    expect(control).toBeDefined();
    const backgrounds = [
      vars["--color-card"],
      vars["--color-bg"],
      vars["--color-neutral-50"],
      isDark ? vars["--color-neutral-200"] : vars["--color-neutral-100"],
      ...(isDark ? [] : ["#ffffff"]),
    ];
    for (const background of backgrounds) {
      expect(contrast(control, background), `${control} 對 ${background}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("提示文字使用次要文字色，不被 Tailwind 內建規則蓋掉", async () => {
    const result = await postcss([tailwindcss({ ...config, content: [] })]).process(css.toString(), { from: undefined });
    for (const element of ["input", "textarea"]) {
      // 內建規則的選擇器是 input::placeholder；只寫 ::placeholder 優先度較低，不會生效。
      const colors: string[] = [];
      result.root.walkRules((rule) => {
        if (!rule.selectors.includes(`${element}::placeholder`)) return;
        rule.walkDecls("color", (decl) => { colors.push(decl.value); });
      });
      expect(colors.at(-1)).toBe("var(--color-neutral-500)");
    }
  });
});

/** 回傳控制項實際會拿到的 class 原始碼，含同檔案內常數（inputClass、cva）的定義。 */
function controlClasses() {
  const results: Array<{ where: string; classes: string }> = [];
  for (const path of readdirSync("src", { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(path)) continue;
    const source = ts.createSourceFile(
      path, readFileSync(`src/${path}`, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX
    );
    const constants = new Map<string, string>();
    const expand = (node: ts.Node): string => {
      const names: string[] = [];
      (function collect(child: ts.Node) {
        if (ts.isIdentifier(child)) names.push(child.text);
        ts.forEachChild(child, collect);
      })(node);
      return [node.getText(), ...names.map((name) => constants.get(name) ?? "")].join(" ");
    };
    (function walk(node: ts.Node) {
      if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name)) {
        constants.set(node.name.text, node.initializer.getText());
      }
      if (
        (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) &&
        /^(input|select|textarea)$/.test(node.tagName.getText())
      ) {
        for (const attribute of node.attributes.properties) {
          if (ts.isJsxAttribute(attribute) && attribute.name.getText() === "className" && attribute.initializer) {
            results.push({ where: `${path} <${node.tagName.getText()}>`, classes: expand(attribute.initializer) });
          }
        }
      }
      // 以父層選擇器設定樣式的控制項，以及 TipTap 以 editorProps 指定的可編輯區
      if (ts.isStringLiteralLike(node)) {
        for (const token of node.text.split(/\s+/)) {
          if (/^\[&_(input|select|textarea)[^\]]*\]:/.test(token)) results.push({ where: path, classes: token });
        }
        if (/\bwysiwyg\b/.test(node.text) && /\bfocus:outline-none\b/.test(node.text)) {
          results.push({ where: `${path} contenteditable`, classes: node.text });
        }
      }
      ts.forEachChild(node, walk);
    })(source);
  }
  return results;
}

it("input、select、textarea 與編輯區都不使用 border-line", () => {
  const controls = controlClasses();
  expect(controls.length).toBeGreaterThan(50);
  const offenders = controls
    .filter(({ classes }) => /(?<![\w-])border-line(?![\w-])/.test(classes))
    .map(({ where }) => where);
  expect(offenders).toEqual([]);
});

it("控制項的深色樣式不以裝飾色覆寫邊框", () => {
  const offenders = controlClasses()
    .filter(({ classes }) => /dark:border-base-200/.test(classes))
    .map(({ where }) => where);
  expect(offenders).toEqual([]);
});
