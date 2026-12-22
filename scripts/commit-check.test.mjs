import test from "node:test";
import assert from "node:assert/strict";
import { checkAttribution, checkMessage } from "./commit-check.mjs";

const FORMAT = /標題須為/;
const ATTRIBUTION = /不可包含 AI/;

for (const message of [
  "feat: 新增搜尋",
  "fix(blog): 編碼文章路徑以確保站內與訂閱連結可開啟（#84 階段二）",
  "refactor(newsletter)!: 收斂重複的鎖定",
  "chore(deps): bump next from 16.5.2 to 16.5.3\n\nSigned-off-by: dependabot[bot] <support@github.com>",
  "docs: 說明 Claude 與 Codex 的派工方式",
  "fix: 修正登入\n\nCo-Authored-By: 王小明 <ming@example.test>",
]) {
  test(`通過：${message.split("\n", 1)[0]}`, () => assert.deepEqual(checkMessage(message), []));
}

for (const [label, message, expected] of [
  // 前兩則是曾經合併進 develop 的實際標題
  ["沒有 type", "加快 E2E 資料庫就緒偵測並省去合併報告的整套依賴安裝", FORMAT],
  ["全形冒號", "test(#81 階段 4-2)：更新 jsdom 31 以移除測試環境的 parse5 弱點", FORMAT],
  ["未知的 type", "update: 調整文案", FORMAT],
  ["缺少空格", "fix:修正登入", FORMAT],
  ["沒有說明", "fix: ", FORMAT],
  ["Claude 署名", "fix: 修正登入\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>", ATTRIBUTION],
  ["Codex 署名", "fix: 修正登入\n\nco-authored-by: Codex <codex@openai.com>", ATTRIBUTION],
  ["session 連結", "fix: 修正登入\n\nClaude-Session: https://claude.ai/code/x", ATTRIBUTION],
  ["只有 session 網址", "fix: 修正登入\n\nhttps://claude.ai/code/session_x", ATTRIBUTION],
  ["產生工具", "fix: 修正登入\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)", ATTRIBUTION],
]) {
  test(`擋下：${label}`, () => {
    const problems = checkMessage(message);
    assert.equal(problems.length, 1);
    assert.match(problems[0], expected);
  });
}

test("擋下 PR 說明裡的署名", () => {
  // PR #36 說明的實際結尾
  assert.equal(checkAttribution("Reviews: APPROVE\n\nhttps://claude.ai/code/session_x").length, 1);
});

test("PR 說明不套用提交標題格式", () => {
  assert.deepEqual(checkAttribution("## Summary\n以 Claude 與 Codex 分工完成"), []);
});
