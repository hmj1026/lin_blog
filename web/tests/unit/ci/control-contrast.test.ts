import { readFileSync, readdirSync } from "node:fs";
import postcss, { type Rule } from "postcss";
import tailwindcss from "tailwindcss";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import config from "../../../tailwind.config";

const css = postcss.parse(readFileSync("src/app/globals.css", "utf8"));
const adminCss = postcss.parse(readFileSync("src/app/admin.css", "utf8"));

function declarations(selector: string, source = css) {
  const found: Record<string, string> = {};
  source.walkRules((rule: Rule) => {
    if (rule.selector.replace(/\s+/g, " ") !== selector) return;
    rule.walkDecls(/^--color-/, (decl) => {
      found[decl.prop] = decl.value;
    });
  });
  return found;
}

const root = declarations(":root");
const dark = declarations(".dark");
const admin = declarations(".admin-layout", adminCss);
const editorial = declarations(':root:has([data-site-layout="editorial"])');
const editorialDark = declarations(
  '.dark:has([data-site-layout="editorial"]), [data-site-layout="editorial"] .dark'
);

const themes = [
  { name: "淺色", own: root, vars: root, control: "#7f7d89", isDark: false },
  { name: "後台", own: admin, vars: { ...root, ...admin }, control: "#7f8880", isDark: false },
  { name: "深色", own: dark, vars: { ...root, ...dark }, control: "#8c857f", isDark: true },
  { name: "編輯風淺色", own: editorial, vars: { ...root, ...editorial }, control: "#857868", isDark: false },
  {
    name: "編輯風深色",
    own: editorialDark,
    vars: { ...root, ...dark, ...editorial, ...editorialDark },
    control: "#978d83",
    isDark: true,
  },
];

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
  it.each(themes)("$name 主題定義 --color-control 且對比至少 3:1", ({ own, vars, control, isDark }) => {
    expect(own["--color-control"]).toBe(control);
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
