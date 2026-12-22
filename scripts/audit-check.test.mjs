import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluate, parseReport, parseExceptions, runAudit } from "./audit-check.mjs";

const today = "2026-12-22";

/** 依 npm audit v2 的格式建立 advisory。 */
const advisory = (name, id, severity = "high") => ({
  source: 1, name, dependency: name, title: `${name} issue`, severity,
  url: `https://github.com/advisories/${id}`, range: "<9",
});

/** 建立 npm audit v2 報告；packages 為 { 名稱: [severity, via] }。 */
const report = packages => {
  const counts = { info: 0, low: 0, moderate: 0, high: 0, critical: 0 };
  const vulnerabilities = {};
  for (const [name, [severity, via]] of Object.entries(packages)) {
    counts[severity] += 1;
    vulnerabilities[name] = { name, severity, via };
  }
  counts.total = Object.keys(packages).length;
  return { auditReportVersion: 2, vulnerabilities, metadata: { vulnerabilities: counts } };
};

const exception = (overrides = {}) => ({
  package: "parse5", advisory: "GHSA-aaaa-bbbb-cccc", reason: "等待上游",
  issue: 81, expires: "2027-03-31", ...overrides,
});

const vulnerable = report({
  parse5: ["high", [advisory("parse5", "GHSA-aaaa-bbbb-cccc")]],
  cheerio: ["high", ["parse5"]],
});

test("已知有弱點的套件且無例外時失敗", () => {
  const { errors } = evaluate(vulnerable, [], today);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /parse5.*GHSA-aaaa-bbbb-cccc.*cheerio/);
});

test("critical 同樣失敗", () => {
  const input = report({ next: ["critical", [advisory("next", "GHSA-crit", "critical")]] });
  assert.equal(evaluate(input, [], today).errors.length, 1);
});

test("未到期的例外涵蓋根因後，連帶受影響的套件一併通過", () => {
  assert.deepEqual(evaluate(vulnerable, [exception()], today), { errors: [], warnings: [], notes: [] });
});

test("到期日當天仍有效", () => {
  assert.deepEqual(evaluate(vulnerable, [exception({ expires: today })], today).errors, []);
});

test("例外過期即失敗", () => {
  const { errors } = evaluate(vulnerable, [exception({ expires: "2026-12-21" })], today);
  assert.ok(errors.some(message => /過期/.test(message)));
  assert.ok(errors.some(message => /GHSA-aaaa-bbbb-cccc/.test(message) && !/過期/.test(message)));
});

test("過期但已無對應弱點的例外仍失敗", () => {
  const { errors } = evaluate(report({}), [exception({ expires: "2026-01-01" })], today);
  assert.equal(errors.length, 1);
});

test("同一套件的新公告不受舊例外涵蓋", () => {
  const input = report({
    parse5: ["high", [advisory("parse5", "GHSA-aaaa-bbbb-cccc"), advisory("parse5", "GHSA-new0-new0-new0")]],
  });
  const { errors } = evaluate(input, [exception()], today);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /GHSA-new0-new0-new0/);
});

test("例外只適用指定套件", () => {
  const input = report({ other: ["high", [advisory("other", "GHSA-aaaa-bbbb-cccc")]] });
  assert.equal(evaluate(input, [exception()], today).errors.length, 1);
});

test("未使用的例外只警告", () => {
  const { errors, warnings } = evaluate(report({}), [exception()], today);
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 1);
});

test("moderate 只列出", () => {
  const input = report({ uuid: ["moderate", [advisory("uuid", "GHSA-mod", "moderate")]] });
  const { errors, notes } = evaluate(input, [], today);
  assert.deepEqual(errors, []);
  assert.match(notes[0], /uuid.*GHSA-mod/);
});

test("high 套件追不到對應公告時失敗", () => {
  const input = report({ a: ["high", ["b"]], b: ["high", ["a"]] });
  assert.ok(evaluate(input, [], today).errors.length > 0);
});

test("npm 或 registry 錯誤、格式錯誤的報告一律拒絕", () => {
  for (const text of [
    "", "not json", "null", "{}",
    JSON.stringify({ error: { code: "ENOTFOUND", summary: "registry 無法連線" } }),
    JSON.stringify({ message: "request failed", error: {} }),
    JSON.stringify({ auditReportVersion: 2, vulnerabilities: {} }),
    JSON.stringify({ ...report({}), auditReportVersion: 1 }),
    // 統計與明細不一致，代表報告不完整
    JSON.stringify({ ...report({}), metadata: { vulnerabilities: { high: 1, critical: 0, total: 1 } } }),
  ]) {
    assert.throws(() => parseReport(text), Error, text);
  }
});

test("例外清單欄位不完整時拒絕", () => {
  for (const entries of [
    {}, [exception({ package: "" })], [exception({ advisory: undefined })],
    [exception({ reason: " " })], [exception({ issue: undefined })],
    [exception({ expires: "2027/03/31" })], [exception({ expires: "2027-02-30" })],
  ]) {
    assert.throws(() => parseExceptions(JSON.stringify(entries)), Error, JSON.stringify(entries));
  }
  assert.throws(() => parseExceptions("["));
});

test("npm 有弱點時的非零結束碼仍讀取輸出，執行失敗則拋出", () => {
  assert.equal(runAudit(".", () => ({ status: 1, stdout: "{}" })), "{}");
  assert.throws(() => runAudit(".", () => ({ error: new Error("ENOENT"), status: null, stdout: "" })));
  assert.throws(() => runAudit(".", () => ({ status: null, signal: "SIGTERM", stdout: "" })));
  assert.throws(() => runAudit(".", () => ({ status: 7, stdout: "{}", stderr: "boom" })));
});

/** 以實際 CLI 執行，確認結束碼。 */
const cli = (reportText, exceptions) => {
  const dir = mkdtempSync(path.join(tmpdir(), "audit-check-"));
  writeFileSync(path.join(dir, "report.json"), reportText);
  writeFileSync(path.join(dir, "exceptions.json"), JSON.stringify(exceptions));
  return spawnSync(process.execPath, [
    fileURLToPath(new URL("./audit-check.mjs", import.meta.url)),
    "--report", path.join(dir, "report.json"),
    "--exceptions", path.join(dir, "exceptions.json"),
  ], { encoding: "utf8" });
};

test("CLI 結束碼反映檢查結果", () => {
  assert.equal(cli(JSON.stringify(vulnerable), []).status, 1);
  assert.equal(cli(JSON.stringify(vulnerable), [exception({ expires: "2999-01-01" })]).status, 0);
  assert.equal(cli("not json", []).status, 1);
  assert.equal(cli(JSON.stringify({ error: {} }), []).status, 1);
});

test("版本庫的例外清單格式正確且都指向追蹤議題", () => {
  const entries = parseExceptions(readFileSync(new URL("./audit-exceptions.json", import.meta.url), "utf8"));
  assert.ok(entries.every(entry => entry.issue === 81));
});
