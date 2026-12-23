import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canReuse, required } from "./ci-reuse.mjs";

const repo = "owner/repo";
const sha = "a".repeat(40);
const run = {
  id: 123, repository: { full_name: repo }, head_sha: sha,
  path: ".github/workflows/docker-build.yml", event: "push",
  status: "completed", conclusion: "success",
  referenced_workflows: [{ path: repo + "/.github/workflows/ci.yml@" + sha, sha }],
};
const jobs = ["Lint", "Type Check", "Unit Tests", "Build", "Integration Tests (PostgreSQL)"].map(name => ({
  name: "ci / " + name, conclusion: "success", status: "completed", head_sha: sha,
}));

// 名稱對不上時不會報錯，只會每次都重跑完整 CI
test("比對的名稱都是 ci.yml 的 job 名稱", () => {
  const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const names = [...workflow.matchAll(/^    name: (.+)$/gm)].map(match => match[1]);
  assert.deepEqual(required.filter(name => !names.includes(name)), []);
});

for (const [label, runs, results, expected] of [
  ["完整成功", [run], jobs, true],
  ["查無紀錄", [], jobs, false],
  ["失敗", [{ ...run, conclusion: "failure" }], jobs, false],
  ["取消", [{ ...run, conclusion: "cancelled" }], jobs, false],
  ["進行中", [{ ...run, status: "in_progress" }], jobs, false],
  ["不同提交", [{ ...run, head_sha: "other" }], jobs, false],
  ["外部來源", [{ ...run, repository: { full_name: "fork/repo" } }], jobs, false],
  ["合併預覽", [{ ...run, event: "pull_request" }], jobs, false],
  ["其他流程", [{ ...run, path: "fake" }], jobs, false],
  ["未呼叫 CI", [{ ...run, referenced_workflows: [] }], jobs, false],
  ["缺整合測試", [run], jobs.slice(0, -1), false],
  ["略過整合", [run], [...jobs.slice(0, -1), { ...jobs.at(-1), conclusion: "skipped" }], false],
  ["查詢錯誤", null, jobs, false],
  ["工作查詢錯誤", [run], null, false],
]) {
  test(label, () => {
    const api = path => {
      const data = path.includes("/jobs") ? { jobs: results } : { workflow_runs: runs };
      if (data.jobs === null || !runs) throw new Error("API 無法使用");
      return data;
    };
    assert.equal(canReuse(repo, sha, api), expected);
  });
}
