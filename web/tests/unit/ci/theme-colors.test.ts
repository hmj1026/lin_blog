import { readFileSync, readdirSync } from "node:fs";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import { expect, it } from "vitest";
import config from "../../../tailwind.config";

it("所有使用專案顏色的工具類別都能編譯", async () => {
  const uses = new Map<string, string[]>();
  const pattern = /(?<![\w-])(?:[\w-]+:|\[(?:[^\s\[\]]|\[[^\s\]]+\])+\]:)*!?(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|shadow|divide|from|via|to|decoration|accent|caret|fill|stroke|placeholder)-(?:primary|brand|accent|purple|amber|base|line|control)(?:-[\w-]+)?(?:\/(?:[\d.]+|\[[^\]]+\]))?(?![\w-])/g;
  for (const path of readdirSync("src", { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(path)) continue;
    for (const [name] of readFileSync(`src/${path}`, "utf8").matchAll(pattern)) {
      uses.set(name, [...(uses.get(name) ?? []), path]);
    }
  }
  const result = await postcss([tailwindcss({
    ...config, content: ["./src/**/*.{ts,tsx}"],
  })]).process("@tailwind utilities;", { from: undefined });
  const compiled = new Set<string>();
  result.root.walkRules(rule => {
    for (const [, token] of rule.selector.matchAll(/\.((?:\\.|[\w-])+)/g)) {
      compiled.add(token.replaceAll("\\", ""));
    }
  });
  const missing = [...uses].flatMap(([name, files]) =>
    compiled.has(name) ? [] : files.map(file => `${file} ${name}`)
  );
  expect(missing).toEqual([]);
});
