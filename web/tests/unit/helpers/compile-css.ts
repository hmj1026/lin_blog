import { readFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/postcss";
import postcss, { type AtRule, type Rule } from "postcss";

const GLOBALS = path.resolve("src/app/globals.css");

/** 以正式的 globals.css 編譯；extraClasses 是程式裡沒有、但測試要檢查的工具類別。 */
export function compileGlobals(extraClasses = "") {
  const source = readFileSync(GLOBALS, "utf8") + (extraClasses ? `\n@source inline("${extraClasses}");\n` : "");
  return postcss([tailwindcss({ optimize: false })]).process(source, { from: GLOBALS });
}

const SYSTEM_DARK = "(prefers-color-scheme: dark)";

/** 編譯後每條規則展開巢狀的完整選擇器與宣告；system 表示只在系統為深色時套用。 */
export async function compiledRules(extraClasses = "") {
  const found: Array<{ selector: string; system: boolean; declarations: string }> = [];
  const { css } = await compileGlobals(extraClasses);
  postcss.parse(css).walkDecls((decl) => {
    let selector = "";
    let system = false;
    for (let node = decl.parent as Rule | AtRule | undefined; node?.type === "rule" || node?.type === "atrule"; node = node.parent as Rule | AtRule | undefined) {
      if (node.type === "atrule") system ||= node.name === "media" && node.params === SYSTEM_DARK;
      else selector = selector ? selector.replaceAll("&", node.selector) : node.selector;
    }
    const last = found.at(-1);
    if (last?.selector === selector && last.system === system) last.declarations += `;${decl}`;
    else found.push({ selector, system, declarations: String(decl) });
  });
  return found;
}
