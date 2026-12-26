import { readFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/postcss";
import postcss from "postcss";

const GLOBALS = path.resolve("src/app/globals.css");

/** 以正式的 globals.css 編譯；extraClasses 是程式裡沒有、但測試要檢查的工具類別。 */
export function compileGlobals(extraClasses = "") {
  const source = readFileSync(GLOBALS, "utf8") + (extraClasses ? `\n@source inline("${extraClasses}");\n` : "");
  return postcss([tailwindcss({ optimize: false })]).process(source, { from: GLOBALS });
}
