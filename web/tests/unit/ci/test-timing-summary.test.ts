import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(__dirname, "../../../../scripts/test-timing-summary.mjs");

describe("unit test 耗時摘要", () => {
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "timing-summary-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const run = () =>
    spawnSync(process.execPath, [SCRIPT, path.join(dir, "vitest.json"), path.join(dir, "vitest.log")], {
      encoding: "utf8",
    });

  it("列出各階段時間，並依耗時由長到短列出最慢的 10 個測試檔", () => {
    // 第 n 個檔案耗時 n 秒，共 12 個。
    const testResults = Array.from({ length: 12 }, (_, i) => ({
      name: path.join(process.cwd(), `tests/unit/file-${i + 1}.test.ts`),
      startTime: 1_000,
      endTime: 1_000 + (i + 1) * 1_000,
    }));
    writeFileSync(path.join(dir, "vitest.json"), JSON.stringify({ testResults }));
    writeFileSync(
      path.join(dir, "vitest.log"),
      "\u001b[2m   Duration \u001b[22m 12.69s (transform 6.19s, setup 6.33s, tests 21.58s)\n",
    );

    const result = run();

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("| 總時間 | 12.69s |");
    expect(result.stdout).toContain("| environment | — |");
    expect(result.stdout).toContain("| setup | 6.33s |");
    const rows = result.stdout.split("\n").filter((line) => line.includes("file-"));
    expect(rows).toHaveLength(10);
    expect(rows[0]).toBe("| tests/unit/file-12.test.ts | 12.00s |");
    expect(rows[9]).toBe("| tests/unit/file-3.test.ts | 3.00s |");
  });

  it("讀不到報告時說明原因，且不讓工作失敗", () => {
    const result = run();

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("無法產生 unit test 耗時摘要");
  });
});
