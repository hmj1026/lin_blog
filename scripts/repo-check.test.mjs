import test from "node:test";
import assert from "node:assert/strict";
import { checkDocument, checkTodos } from "./repo-check.mjs";

const repo = {
  files: ["web/eslint.config.mjs", "web/src/proxy.ts", "web/src/lib/pagination-utils.ts", "web/tests/AGENTS.md", "docs/api.md"],
  manifest: { scripts: { check: "", "test:e2e": "" }, dependencies: { next: "^16.5.3", react: "19.3.1", "@prisma/client": "^5.22.0" } },
};
const check = (text, file = "CLAUDE.md") => checkDocument(file, text, repo).map((problem) => problem.message);

for (const [label, text] of [
  ["目前的檔案與版本", "Next.js 16 · React 19 · Prisma 5，規則在 `web/eslint.config.mjs`，見 `proxy.ts`"],
  ["以 web/ 為基準的路徑", "見 `src/lib/pagination-utils.ts`"],
  ["@/ 別名與行號", "見 `@/lib/pagination-utils.ts:12`"],
  ["存在的 script", "執行 `npm run test:e2e`"],
  ["git 忽略的本機文件", "見 `docs/private/runbook.md`"],
  ["檔名樣式與網址", "`*.test.ts`、`tests/unit/**/*.test.ts`、`/api/posts`、`vX.Y.Z`、`application/json`"],
  ["其他產品的版本", "PostgreSQL 16、Node.js 22、Next.js 16.5"],
]) {
  test(`通過：${label}`, () => assert.deepEqual(check(text), []));
}

for (const [label, text, expected] of [
  // 以下都是文件裡實際出現過、之後才被人更正的內容
  ["改名的設定檔", "The dependency rule is ESLint-enforced (`web/.eslintrc.json`)", /web\/\.eslintrc\.json/],
  ["改名的檔案", "在 `web/src/middleware.ts` 中解密 JWT", /web\/src\/middleware\.ts/],
  ["只寫檔名", "`middleware.ts` does in-memory API rate limiting", /middleware\.ts/],
  ["搬走的檔案", "統一使用 `web/src/lib/server/pagination-utils.ts`", /pagination-utils\.ts/],
  ["舊版 Next.js", "a standalone Next.js 15 app", /Next\.js 目前是 16，文件寫 15/],
  ["舊版 React", "TypeScript · React 18 · Prisma 5", /React 目前是 19，文件寫 18/],
  ["不存在的 script", "執行 `npm run verify`", /「verify」/],
]) {
  test(`擋下：${label}`, () => {
    const problems = check(text);
    assert.equal(problems.length, 1);
    assert.match(problems[0], expected);
  });
}

test("相對於文件所在目錄的路徑也算存在", () => {
  assert.deepEqual(check("見 `docs/api.md`", "docs/README.md"), []);
});

// 以變數組合，避免這個測試檔自己被檢查擋下。
const MARK = "TODO";
for (const text of [`// ${MARK}: Newsletter 功能暫緩實作`, `{/* ${MARK}: 未來實作後啟用`, "# " + "FIXME 之後再改"]) {
  test(`擋下沒有議題編號的 TODO：${text}`, () => {
    assert.deepEqual(checkTodos(`第一行\n${text}`).map((problem) => problem.line), [2]);
  });
}

for (const text of ["// TODO(#82): 首頁改版後移除", 'const label = "TODO";', "const TODO_LIMIT = 3;"]) {
  test(`通過：${text}`, () => assert.deepEqual(checkTodos(text), []));
}
