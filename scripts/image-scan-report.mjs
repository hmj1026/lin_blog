/**
 * 判讀 Trivy JSON 報告（issue #81 階段 3）：有修補版的 CRITICAL 使流程失敗，
 * HIGH 與尚無修補版的 CRITICAL 列在 job summary。
 *
 * 用法：node scripts/image-scan-report.mjs <trivy.json>
 */
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** 回傳是否失敗與 Markdown 摘要；無法辨識的報告一律拋出。 */
export function evaluateScan(report) {
  if (report?.SchemaVersion !== 2 || !report.Results?.length) {
    throw new Error("Trivy 報告格式無法辨識或沒有任何掃描目標");
  }
  const found = report.Results.flatMap(result => result.Vulnerabilities ?? [])
    .filter(item => item.Severity === "CRITICAL" || item.Severity === "HIGH");
  const count = (severity, fixable) =>
    found.filter(item => item.Severity === severity && Boolean(item.FixedVersion) === fixable).length;
  const blocking = count("CRITICAL", true);

  const rows = found
    .sort((a, b) => a.Severity.localeCompare(b.Severity) || a.PkgName.localeCompare(b.PkgName))
    .map(item => `| ${item.Severity} | ${item.VulnerabilityID} | ${item.PkgName} | ` +
      `${item.InstalledVersion} | ${item.FixedVersion || "-"} |`);
  const summary = [
    "## 映像檔弱點掃描",
    "",
    "| 嚴重度 | 有修補版 | 無修補版 |",
    "| --- | --- | --- |",
    `| CRITICAL | ${blocking} | ${count("CRITICAL", false)} |`,
    `| HIGH | ${count("HIGH", true)} | ${count("HIGH", false)} |`,
    "",
    ...(rows.length ? ["| 嚴重度 | 公告 | 套件 | 目前版本 | 修補版本 |", "| --- | --- | --- | --- | --- |", ...rows, ""] : []),
  ].join("\n");

  return { failed: blocking > 0, summary };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { failed, summary } = evaluateScan(JSON.parse(readFileSync(process.argv[2], "utf8")));
    console.log(summary);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
    if (failed) console.error("::error::映像檔含有可修補的 CRITICAL 弱點");
    process.exitCode = failed ? 1 : 0;
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
