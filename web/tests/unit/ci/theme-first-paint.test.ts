import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { SITE_LAYOUTS } from "@/modules/site-appearance/domain";
import { compiledRules } from "../helpers/compile-css";

const SCRIPT = readFileSync("public/theme-init.js", "utf8");

/** 執行 head 中的指令碼，回傳 <html> 得到的類別。 */
function decide(stored: string | null | Error, prefersDark: boolean) {
  const classes: string[] = [];
  runInNewContext(SCRIPT, {
    localStorage: { getItem: (key: string) => {
      expect(key).toBe("lin-blog-theme");
      if (stored instanceof Error) throw stored;
      return stored;
    } },
    matchMedia: (query: string) => ({ matches: query === "(prefers-color-scheme: dark)" && prefersDark }),
    document: { documentElement: { classList: { add: (name: string) => classes.push(name) } } },
    console,
  });
  return classes;
}

describe("首次繪製前決定深淺色", () => {
  it.each([
    ["dark", false, "dark"], ["light", true, "light"], ["system", true, "dark"], ["system", false, "light"],
    [null, true, "dark"], [null, false, "light"], ["不明", true, "dark"], [new Error("禁止存取"), true, "dark"],
  ] as const)("選擇 %s、系統深色 %s 時為 %s", (stored, prefersDark, expected) => {
    expect(decide(stored as string | null | Error, prefersDark)).toEqual([expected]);
  });

  it("由外部指令碼同步執行，不使用 inline", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    const [tag] = layout.match(/<script[^>]*>/) ?? [];
    expect(tag).toContain('src="/theme-init.js"');
    expect(tag).not.toMatch(/async|defer/);
    expect(layout).toContain('storageKey="lin-blog-theme"');
  });
});

describe("沒有執行指令碼時跟隨系統", () => {
  it("深色工具類別有 .dark 與系統深色兩條規則，且都不套用到後台", async () => {
    const matched = (await compiledRules("dark:text-white")).filter(({ selector }) => selector.startsWith(".dark\\:text-white"));
    expect(matched.map(({ selector, system }) => [selector, system])).toEqual([
      [".dark\\:text-white:is(.dark *):where(:not(.admin-layout *))", false],
      [".dark\\:text-white:is(:where(html):not(.light) *):where(:not(.admin-layout *))", true],
    ]);
  });

  it("每條深色規則都有內容相同的系統深色版本", async () => {
    const all = await compiledRules();
    const byClass = all.filter(({ selector, system }) => !system && /\.dark(?![\w\\-])/.test(selector)).map(({ declarations }) => declarations);
    const bySystem = all.filter(({ system }) => system);
    expect(byClass.length).toBeGreaterThan(20);
    expect(bySystem.map(({ declarations }) => declarations)).toEqual(byClass);
    expect(bySystem.filter(({ selector }) => !selector.includes(":not(.light)"))).toEqual([]);
  });

  it("每種版型的深色變數都有系統深色版本", async () => {
    const variables = (await compiledRules()).filter(({ system, declarations }) => system && declarations.includes("--color-primary:"));
    expect(variables).toHaveLength(SITE_LAYOUTS.length);
  });
});
