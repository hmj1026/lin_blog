import test from "node:test";
import assert from "node:assert/strict";
import { checkAgentDocument, checkDocument, checkRoute, checkTest, checkTodos } from "./repo-check.mjs";

const repo = {
  files: ["web/eslint.config.mjs", "web/src/proxy.ts", "web/src/lib/pagination-utils.ts", "web/tests/AGENTS.md", "docs/api.md"],
  manifest: { scripts: { check: "", "test:e2e": "" }, dependencies: { next: "^16.5.3", react: "19.3.1", "@prisma/client": "^5.22.0" } },
};
const check = (text, file = "CLAUDE.md") => checkDocument(file, text, repo).map((problem) => problem.message);

for (const [label, text] of [
  ["目前的檔案與版本", "Next.js 16 · React 19 · Prisma 5，規則在 `web/eslint.config.mjs`，見 `proxy.ts`"],
  ["以 web/ 為基準的路徑", "見 `src/lib/pagination-utils.ts`"],
  ["以 web/src/ 為基準的路徑", "見 `lib/pagination-utils.ts`"],
  ["@/ 別名與行號", "見 `@/lib/pagination-utils.ts:12`"],
  ["存在的 pnpm script", "執行 `pnpm run test:e2e`"],
  ["存在的 script", "執行 `npm run test:e2e`"],
  ["git 忽略的本機文件", "見 `docs/private/runbook.md`"],
  ["檔名樣式與網址", "`*.test.ts`、`tests/unit/**/*.test.ts`、`/api/posts`、`vX.Y.Z`、`application/json`"],
  ["金鑰的填寫範例", "`RESEND_API_KEY=re_xxxxxxxx`"],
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
  ["省略 web/src 的已刪除檔案", "頁首資料 `lib/server/header-navigation.ts`", /header-navigation\.ts/],
  ["舊版 Next.js", "a standalone Next.js 15 app", /Next\.js 目前是 16，文件寫 15/],
  ["舊版 React", "TypeScript · React 18 · Prisma 5", /React 目前是 19，文件寫 18/],
  ["不存在的 pnpm script", "執行 `pnpm run verify`", /「verify」/],
  ["不存在的 script", "執行 `npm run verify`", /「verify」/],
  ["寄信服務的金鑰", `RESEND_API_KEY=re_${"a1B2".repeat(2)}_${"c3D4".repeat(6)}`, /Resend API 金鑰/],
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

const messages = (problems) => problems.map((problem) => problem.message);

for (const [label, file, text, expected] of [
  // 2026-12-22 新增 lint 規則的測試時實際放錯的位置
  ["放在 unit 根目錄", "web/tests/unit/eslint-rules.test.ts", "", /tests\/unit\/ 的子資料夾/],
  ["略過測試", "web/tests/e2e/admin-posts.spec.ts", "test.skip(!hasPosts, \"沒有文章\");", /不可略過/],
  ["只跑一項", "web/tests/unit/lib/x.test.ts", "it.only(\"x\", () => {});", /不可略過/],
  ["標記待修", "web/tests/e2e/x.spec.ts", "test.fixme();", /不可略過/],
  ["以重試掩蓋", "web/playwright.config.ts", "  retries: process.env.CI ? 2 : 0,", /重試/],
]) {
  test(`擋下測試：${label}`, () => {
    const problems = messages(checkTest(file, text));
    assert.equal(problems.length, 1);
    assert.match(problems[0], expected);
  });
}

for (const [label, file, text] of [
  ["對應 src/ 的子資料夾", "web/tests/unit/lib/x.test.ts", "it(\"x\", () => {});"],
  ["關閉重試", "web/playwright.config.ts", "  retries: 0,"],
  ["陣列與查詢方法", "web/tests/unit/lib/x.test.ts", "const only = rows.skip; prisma.post.findMany({ skip: 1 });"],
]) {
  test(`通過測試：${label}`, () => assert.deepEqual(checkTest(file, text), []));
}

const mutation = "export async function POST() { await postsUseCases.createPost(); }";
test("擋下沒有交代公開快取的寫入 API", () => {
  assert.match(messages(checkRoute("web/src/app/api/posts/[id]/duplicate/route.ts", mutation))[0], /revalidatePublicContent/);
});

for (const [label, file, text] of [
  ["已讓公開頁失效", "web/src/app/api/posts/route.ts", `${mutation} revalidatePublicContent("post.created");`],
  ["說明不受影響的原因", "web/src/app/api/roles/route.ts", `// 公開快取不受影響：角色不顯示在公開頁\n${mutation}`],
  ["只有讀取", "web/src/app/api/posts/export/route.ts", "export async function GET() {}"],
]) {
  test(`通過 API：${label}`, () => assert.deepEqual(checkRoute(file, text), []));
}

test("只寫標記而沒有原因不算交代", () => {
  assert.equal(checkRoute("web/src/app/api/roles/route.ts", `// 公開快取不受影響：\n${mutation}`).length, 1);
});

for (const [label, file, text, expected] of [
  ["規則只寫在 CLAUDE.md，Codex 讀不到", "CLAUDE.md", "@AGENTS.md\n\n## Architecture\n", /AGENTS\.md/],
  ["GitNexus 重新寫回說明區塊", "AGENTS.md", "規則\n<!-- gitnexus:start -->\n# GitNexus", /--skip-agents-md/],
  ["每次都載入的內容過長", "AGENTS.md", "規則".repeat(2000), /位元組/],
]) {
  test(`擋下代理文件：${label}`, () => {
    const problems = messages(checkAgentDocument(file, text));
    assert.equal(problems.length, 1);
    assert.match(problems[0], expected);
  });
}

test("通過代理文件：CLAUDE.md 只匯入 AGENTS.md", () => {
  assert.deepEqual(checkAgentDocument("CLAUDE.md", "@AGENTS.md\n"), []);
});
