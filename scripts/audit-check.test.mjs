import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluate, parseReport, parseExceptions, runAudit } from "./audit-check.mjs";

const today = "2026-12-22";

/** 依 pnpm audit 格式建立公告。 */
const advisory = (name, id, severity = "high") => ({
  id: 1, module_name: name, title: `${name} issue`, severity,
  github_advisory_id: id, url: `https://github.com/advisories/${id}`,
  findings: [{ version: "1.0.0", paths: [name] }],
});

/** 建立 pnpm audit 報告。 */
const report = packages => {
  const counts = { info: 0, low: 0, moderate: 0, high: 0, critical: 0 };
  const advisories = {};
  let index = 0;
  for (const [name, [, via]] of Object.entries(packages)) {
    for (const item of via) {
      if (typeof item === "string") {
        for (const entry of Object.values(advisories)) {
          if (entry.module_name === item) entry.findings[0].paths.push(`${name}>${item}`);
        }
      } else {
        advisories[++index] = structuredClone(item);
        counts[item.severity] += 1;
      }
    }
  }
  for (const severity of Object.keys(counts)) {
    counts[severity] = Object.values(advisories).filter(entry => entry.severity === severity)
      .reduce((total, entry) => total + (entry.findings?.reduce((sum, finding) => sum + (finding.paths?.length ?? 0), 0) ?? 0), 0);
  }
  return { actions: [], advisories, metadata: { vulnerabilities: counts } };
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

test("找不到受影響路徑時使用公告套件名稱", () => {
  for (const findings of [undefined, [], [{ paths: [">"] }]]) {
    const entry = { ...advisory("parse5", "GHSA-fallback"), findings };
    const { errors } = evaluate(report({ parse5: ["high", [entry]] }), [], today);
    assert.match(errors[0], /影響 parse5/);
  }
});

test("受影響路徑忽略根目錄標記", () => {
  const entry = { ...advisory("parse5", "GHSA-root"), findings: [{ paths: [".>cheerio>parse5"] }] };
  const { errors } = evaluate(report({ parse5: ["high", [entry]] }), [], today);
  assert.match(errors[0], /影響 cheerio、parse5/);
  assert.doesNotMatch(errors[0], /影響 .*\./);
});

test("重複公告合併路徑並依序退回網址或數字識別碼", () => {
  const first = { ...advisory("parse5", "GHSA-a"), findings: [{ paths: ["root>parse5"] }] };
  const second = { ...first, findings: [{ paths: ["other>parse5"] }] };
  const noGhsa = { ...advisory("url-package", "GHSA-url"), github_advisory_id: null };
  const noUrl = { ...advisory("id-package", "unused"), github_advisory_id: null, url: null, id: 42 };
  const input = report({ parse5: ["high", [first, second]], url: ["high", [noGhsa]], id: ["high", [noUrl]] });
  const { errors } = evaluate(input, [], today);
  assert.equal(errors.length, 3);
  assert.match(errors[0], /影響 other、parse5、root/);
  assert.match(errors[1], /GHSA-url/);
  assert.match(errors[2], /id-package 42/);
});

test("pnpm 或 registry 錯誤、格式錯誤與統計不一致的報告一律拒絕", () => {
  const empty = report({});
  const high = report({ a: ["high", [advisory("a", "GHSA-a")]] });
  for (const text of [
    "", "not json", "null", "{}",
    JSON.stringify({ error: { code: "ENOTFOUND", summary: "registry 無法連線" } }),
    JSON.stringify({ message: "request failed", error: {} }),
    JSON.stringify({ metadata: empty.metadata }),
    ...[null, [], 1, "x"].map(advisories => JSON.stringify({ ...empty, advisories })),
    ...[null, [], 1, "x"].map(vulnerabilities => JSON.stringify({ ...empty, metadata: { vulnerabilities } })),
    ...[-1, 1.5, null].map(high => JSON.stringify({ ...empty, metadata: { vulnerabilities: { high, critical: 0 } } })),
    JSON.stringify({ ...empty, metadata: { vulnerabilities: { high: 0 } } }),
    JSON.stringify({ ...empty, metadata: { vulnerabilities: { high: 1, critical: 0 } } }),
    JSON.stringify({ ...high, metadata: { vulnerabilities: { high: 0, critical: 0 } } }),
  ]) assert.throws(() => parseReport(text), Error, text);
  assert.deepEqual(parseReport(JSON.stringify(high)), high);
});

test("回報 audit 錯誤的 message", () => {
  assert.throws(() => parseReport(JSON.stringify({ error: { message: "registry 錯誤", code: "FAIL" } })), /registry 錯誤/);
});

test("公告數量與路徑數量限制 high 統計", () => {
  const first = advisory("a", "GHSA-a");
  const second = advisory("b", "GHSA-b");
  const truncated = report({ a: ["high", [first]] });
  truncated.metadata.vulnerabilities.high = 2;
  assert.throws(() => parseReport(JSON.stringify(truncated)), /high 統計與明細不一致/);

  const contradictory = report({ a: ["high", [first]], b: ["high", [second]] });
  contradictory.metadata.vulnerabilities.high = 1;
  assert.throws(() => parseReport(JSON.stringify(contradictory)), /high 統計與明細不一致/);

  const multiPath = report({ a: ["high", [{ ...first, findings: [{ paths: ["a", "b>a"] }] }]] });
  multiPath.metadata.vulnerabilities.high = 2;
  assert.deepEqual(parseReport(JSON.stringify(multiPath)), multiPath);
  for (const count of [1, 3]) {
    multiPath.metadata.vulnerabilities.high = count;
    assert.throws(() => parseReport(JSON.stringify(multiPath)), /high 統計與明細不一致/);
  }
  for (const findings of [undefined, [], [{ paths: [] }], {}, [{ paths: "a" }]]) {
    const invalid = report({ a: ["high", [first]] });
    invalid.advisories[1].findings = findings;
    assert.throws(() => parseReport(JSON.stringify(invalid)), /輸出格式無法辨識/);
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

test("pnpm 有弱點時的非零結束碼仍讀取輸出，執行失敗則拋出", () => {
  for (const status of [0, 1]) {
    assert.equal(runAudit(".", (command, args, options) => {
      assert.equal(command, "pnpm");
      assert.deepEqual(args, ["audit", "--prod", "--json"]);
      assert.deepEqual(options, { cwd: ".", encoding: "utf8", timeout: 120_000, maxBuffer: 32 * 1024 * 1024 });
      return { status, stdout: "{}" };
    }), "{}");
  }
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

test("workflow 指令中的特殊字元不會注入新的一行", () => {
  const entry = { ...advisory("a", "GHSA-a"), title: "標題%\r\n::error::偽造" };
  const output = cli(JSON.stringify(report({ a: ["high", [entry]] })), []);
  assert.equal(output.status, 1);
  const command = output.stdout.split("\n").filter(line => line.startsWith("::error::"));
  assert.equal(command.length, 1);
  assert.match(command[0], /標題%25%0D%0A::error::偽造/);

  const failure = cli(JSON.stringify({ error: { message: "錯誤%\r\n::error::偽造" } }), []);
  assert.equal(failure.status, 1);
  assert.equal(failure.stderr.trimEnd(), "::error::pnpm audit 失敗：錯誤%25%0D%0A::error::偽造");
});

test("版本庫的例外清單格式正確且都指向追蹤議題", () => {
  const entries = parseExceptions(readFileSync(new URL("./audit-exceptions.json", import.meta.url), "utf8"));
  assert.ok(entries.every(entry => entry.issue === 81));
});
