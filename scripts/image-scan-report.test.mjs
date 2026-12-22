import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateScan } from "./image-scan-report.mjs";

const vulnerability = (Severity, FixedVersion) => ({
  VulnerabilityID: `CVE-${Severity}`, PkgName: "pkg", InstalledVersion: "1.0.0", Severity, FixedVersion,
});
const scan = (...Vulnerabilities) => ({
  SchemaVersion: 2, ArtifactName: "image", Results: [{ Target: "debian", Vulnerabilities }],
});

test("可修補的 CRITICAL 使檢查失敗", () => {
  assert.equal(evaluateScan(scan(vulnerability("CRITICAL", "1.0.1"))).failed, true);
});

test("沒有修補版的 CRITICAL 不使檢查失敗，但列入摘要", () => {
  const { failed, summary } = evaluateScan(scan(vulnerability("CRITICAL")));
  assert.equal(failed, false);
  assert.match(summary, /CVE-CRITICAL/);
});

test("HIGH 只列在摘要", () => {
  const { failed, summary } = evaluateScan(scan(vulnerability("HIGH", "1.0.1")));
  assert.equal(failed, false);
  assert.match(summary, /CVE-HIGH/);
});

test("沒有弱點的結果通過", () => {
  assert.equal(evaluateScan({ SchemaVersion: 2, ArtifactName: "image", Results: [{ Target: "debian" }] }).failed, false);
});

test("無法辨識或空白的掃描結果不得通過", () => {
  for (const input of [null, {}, { SchemaVersion: 2, ArtifactName: "image" },
    { SchemaVersion: 2, ArtifactName: "image", Results: [] }]) {
    assert.throws(() => evaluateScan(input), Error, JSON.stringify(input));
  }
});

test("CLI 寫入摘要並以結束碼回報", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "image-scan-"));
  const report = path.join(dir, "report.json");
  const summary = path.join(dir, "summary.md");
  const run = content => {
    writeFileSync(report, content);
    return spawnSync(process.execPath, [
      fileURLToPath(new URL("./image-scan-report.mjs", import.meta.url)), report,
    ], { encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: summary } }).status;
  };

  assert.equal(run(JSON.stringify(scan(vulnerability("CRITICAL", "2")))), 1);
  assert.match(readFileSync(summary, "utf8"), /CVE-CRITICAL/);
  assert.equal(run(JSON.stringify(scan(vulnerability("HIGH", "2")))), 0);
  assert.equal(run("not json"), 1);
});
