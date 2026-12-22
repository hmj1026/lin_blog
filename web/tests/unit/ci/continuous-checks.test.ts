import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPOSITORY_ROOT = path.resolve(__dirname, "../../../..");

const readWorkflow = (name: string) =>
  readFileSync(path.join(REPOSITORY_ROOT, ".github/workflows", name), "utf8");

/** 取出 workflow 中單一 job 的內容（到下一個 job 或檔尾）。 */
const jobBlock = (workflow: string, id: string) =>
  workflow.split(new RegExp(`^  ${id}:\\n`, "m"))[1]?.split(/^  [A-Za-z0-9_-]+:\n/m)[0] ?? "";

describe("正式環境依賴弱點檢查", () => {
  const job = jobBlock(readWorkflow("ci.yml"), "dependency-audit");

  it("以獨立名稱的 job 執行檢查與其測試", () => {
    expect(job).toContain("name: Production Dependency Audit");
    expect(job).toContain("node --test scripts/audit-check.test.mjs");
    expect(job).toContain("node scripts/audit-check.mjs");
  });

  it("公告會隨時間變動，沿用 CI 結果時仍須執行", () => {
    expect(job).not.toBe("");
    expect(job).not.toMatch(/^    (if|needs|continue-on-error):/m);
  });
});
