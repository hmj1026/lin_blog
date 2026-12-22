import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const TYPES = ["feat", "fix", "refactor", "perf", "test", "docs", "style", "build", "ci", "chore", "revert"];
const SUBJECT = new RegExp(`^(${TYPES.join("|")})(\\([^()]+\\))?!?: \\S`);

/** AI 工具加上的署名；真人的 Co-Authored-By 不受影響。 */
const AI_ATTRIBUTION = [
  /^co-authored-by:.*\b(claude|anthropic|codex|openai|chatgpt|copilot|gemini|cursor|devin)\b/im,
  /^claude-session:/im,
  /\bgenerated (with|by) \[?(claude|codex|chatgpt|copilot|gemini|cursor|devin)\b/i,
];

/**
 * 檢查一則提交訊息是否符合 CONTRIBUTING.md 第 4 節。
 * @param {string} message 完整提交訊息
 * @returns {string[]} 問題說明；空陣列代表通過
 */
export function checkMessage(message) {
  const problems = [];
  if (!SUBJECT.test(message)) {
    problems.push(`標題須為「<type>(<scope>): <說明>」，使用半形冒號與空格；type 可用 ${TYPES.join("、")}`);
  }
  if (AI_ATTRIBUTION.some((pattern) => pattern.test(message))) problems.push("不可包含 AI 工具的署名");
  return problems;
}

/** 只檢查這個 PR 新增的提交：已在 main 或 develop 的舊提交不重新檢查，合併提交由工具產生也略過。 */
function newCommits() {
  const output = execFileSync(
    "git",
    ["log", "--no-merges", "--format=%h%x00%B%x01", "HEAD", "--not", "origin/main", "origin/develop"],
    { encoding: "utf8" }
  );
  return output.split("\x01").map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const [hash, message] = entry.split("\0");
    return { hash, message };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const commits = newCommits();
  let failed = false;
  for (const { hash, message } of commits) {
    for (const problem of checkMessage(message)) {
      failed = true;
      console.log(`::error::${hash} ${message.split("\n", 1)[0]} — ${problem}`);
    }
  }
  console.log(`已檢查 ${commits.length} 個提交${failed ? "，請修改提交訊息後重新推送" : "，全部符合"}`);
  if (failed) process.exitCode = 1;
}
