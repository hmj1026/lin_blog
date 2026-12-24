import { readFileSync, readdirSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

/** 版型以覆寫既有工具類別調整內頁（ADR-0010）；內頁改掉類別時，覆寫會悄悄失效。 */
const theme = postcss.parse(readFileSync("src/components/layouts/notebook/theme.css", "utf8"));

/** 版型本身、後台、草稿預覽與登入頁不是公開內頁，出現在那裡不算仍在使用。 */
const NOT_PUBLIC = ["components/layouts/", "components/admin/", "app/(admin)/", "app/(preview)/", "app/login/"];

/** 公開內頁原始碼中出現的類別名稱。 */
const used = new Set(
  readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path) && !NOT_PUBLIC.some((folder) => path.startsWith(folder)))
    .flatMap((path) => readFileSync(`src/${path}`, "utf8").split(/[\s"'`{}]+/)),
);

/** 選擇器中的工具類別；版型自己的 notebook-* 與深色模式的 .dark 除外。 */
function overridden() {
  const names = new Set<string>();
  theme.walkRules((rule) => {
    for (const [, name] of rule.selector.matchAll(/\.((?:\\.|[\w-])+)/g)) {
      const plain = name.replace(/\\(.)/g, "$1");
      if (plain !== "dark" && !plain.startsWith("notebook-")) names.add(plain);
    }
  });
  return [...names];
}

describe("筆記風覆寫的內頁類別", () => {
  it("每個類別在公開內頁仍有使用", () => {
    expect(overridden().length).toBeGreaterThan(5);
    expect(
      overridden().filter((name) => !used.has(name)),
      "notebook/theme.css 覆寫了已沒有內頁使用的類別；請改成現行的類別或刪除該規則",
    ).toEqual([]);
  });
});
