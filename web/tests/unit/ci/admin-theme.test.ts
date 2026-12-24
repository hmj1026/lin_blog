import { readFileSync, readdirSync } from "node:fs";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import { describe, expect, it } from "vitest";
import config from "../../../tailwind.config";

const adminCss = postcss.parse(readFileSync("src/app/admin.css", "utf8"));
const tokens: Record<string, string> = {};
adminCss.walkRules((rule) => {
  if (rule.selector !== ".admin-layout") return;
  rule.walkDecls(/^--color-/, (decl) => { tokens[decl.prop.replace("--color-", "")] = decl.value; });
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

const SURFACES = ["card", "bg", "neutral-100"];
const TEXT_PAIRS: Array<[string, string[]]> = [
  ["primary", SURFACES],
  ["neutral-500", SURFACES],
  ["neutral-600", SURFACES],
  ["purple", SURFACES],
  ["success", ["card", "success-soft"]],
  ["warning", ["card", "warning-soft"]],
  ["danger", ["card", "bg", "danger-soft"]],
  ["info", ["card", "info-soft"]],
  ["rail-text", ["rail"]],
  ["rail-muted", ["rail"]],
];

describe("後台配色", () => {
  it.each(TEXT_PAIRS)("%s 文字對比至少 4.5", (text, backgrounds) => {
    for (const background of backgrounds) {
      expect(contrast(tokens[text], tokens[background]), `${text} 對 ${background}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("白字在主要按鈕、按鈕懸停與側欄目前項目上清楚可讀", () => {
    for (const background of ["brand-bg", "brand-hover", "rail-active"]) {
      expect(contrast("#ffffff", tokens[background]), background).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("側欄焦點框對比至少 3", () => {
    expect(contrast(tokens["rail-focus"], tokens.rail)).toBeGreaterThanOrEqual(3);
  });
});

it("後台內不套用深色樣式，前台維持不變", async () => {
  const result = await postcss([tailwindcss({ ...config, content: [{ raw: "dark:text-white" }] })])
    .process("@tailwind utilities;", { from: undefined });
  expect(result.css).toMatch(/\.dark \*/);
  expect(result.css).toMatch(/:where\(:not\(\.admin-layout \*\)\)/);
});

it("後台程式不寫死底色與色階", () => {
  const offenders: string[] = [];
  const pattern = /(?<![\w-])(?:bg|text|border|ring|divide|from|to)-(?:white|black|gray|slate|stone|red|green|amber|yellow|blue|orange|emerald|rose)(?:-\d+)?(?:\/\d+)?(?![\w-])|(?<![\w-])dark:/g;
  for (const root of ["src/components/admin", "src/app/(admin)"]) {
    for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file)) continue;
      const source = readFileSync(`${root}/${file}`, "utf8");
      for (const [match] of source.matchAll(pattern)) {
        // 品牌底色上的白字是固定搭配，對比由上方測試把關
        if (match !== "text-white") offenders.push(`${file}: ${match}`);
      }
    }
  }
  expect(offenders).toEqual([]);
});

it("新增的顏色名稱不與陰影名稱相同，避免陰影變成顏色", () => {
  const { colors, boxShadow } = config.theme!.extend as { colors: object; boxShadow: object };
  expect(Object.keys(boxShadow).filter((name) => name in colors)).toEqual([]);
});
