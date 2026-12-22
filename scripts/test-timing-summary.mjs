// 將 Vitest 的各階段時間與最慢的測試檔整理成 Markdown（寫到 stdout）。
// 僅供參考：任何讀取或解析問題都只說明原因並正常結束，不得讓 CI 工作失敗。
// 用法（於 web/ 執行）：node ../scripts/test-timing-summary.mjs <JSON 報告> <執行紀錄>
import { readFileSync } from "node:fs";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

const PHASES = ["transform", "setup", "import", "tests", "environment"];
const SLOWEST_COUNT = 10;

/** 解析預設 reporter 的「Duration 12s (transform 6s, …)」行。 */
function phaseRows(log) {
  const match = stripVTControlCharacters(log).match(/^\s*Duration\s+([\d.]+m?s)\s+\((.*)\)\s*$/m);
  const phases = new Map((match?.[2] ?? "").split(", ").map((part) => part.split(" ")));
  return [["總時間", match?.[1]], ...PHASES.map((name) => [name, phases.get(name)])]
    .map(([name, time]) => `| ${name} | ${time ?? "—"} |`);
}

/** 依檔案耗時（不含載入時間）由長到短排序。 */
function slowestRows(report) {
  return report.testResults
    .map((file) => ({ name: path.relative(process.cwd(), file.name), seconds: (file.endTime - file.startTime) / 1000 }))
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, SLOWEST_COUNT)
    .map((file) => `| ${file.name} | ${file.seconds.toFixed(2)}s |`);
}

try {
  const [reportPath, logPath] = process.argv.slice(2);
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  const log = readFileSync(logPath, "utf8");
  console.log([
    "## Unit test 耗時（參考資訊，不影響結果）",
    "",
    "各階段時間為所有 worker 的累計值，總和可能超過總時間。",
    "",
    "| 階段 | 時間 |",
    "| --- | --- |",
    ...phaseRows(log),
    "",
    `### 最慢的 ${SLOWEST_COUNT} 個測試檔`,
    "",
    "| 檔案 | 執行時間 |",
    "| --- | --- |",
    ...slowestRows(report),
  ].join("\n"));
} catch (error) {
  console.log(`無法產生 unit test 耗時摘要：${error instanceof Error ? error.message : String(error)}`);
}
