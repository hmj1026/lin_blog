/**
 * 正式環境依賴的弱點檢查（issue #81 階段 3）。
 *
 * 未被未到期例外涵蓋的 high／critical 公告、過期的例外、npm audit 或 registry 失敗、
 * 無法辨識的輸出，一律以非零結束碼失敗。例外以「套件＋公告」比對，
 * 因此已列例外的套件出現新公告時仍會失敗。
 *
 * 用法：node scripts/audit-check.mjs [--dir web] [--exceptions <檔案>] [--report <audit.json>]
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const BLOCKING = ["high", "critical"];

/** 解析 `npm audit --json` 輸出；錯誤回應或不完整的報告一律拋出。 */
export function parseReport(text) {
  const report = JSON.parse(text);
  if (report?.error) {
    throw new Error(`npm audit 失敗：${report.message || report.error.summary || report.error.code || "未知錯誤"}`);
  }
  const counts = report?.metadata?.vulnerabilities;
  if (report?.auditReportVersion !== 2 || !report.vulnerabilities || !counts) {
    throw new Error("npm audit 輸出格式無法辨識");
  }
  const listed = Object.values(report.vulnerabilities);
  for (const severity of BLOCKING) {
    if (counts[severity] !== listed.filter(entry => entry.severity === severity).length) {
      throw new Error(`npm audit 的 ${severity} 統計與明細不一致`);
    }
  }
  return report;
}

/** 解析例外清單並驗證必要欄位。 */
export function parseExceptions(text) {
  const entries = JSON.parse(text);
  if (!Array.isArray(entries)) throw new Error("例外清單必須是陣列");
  for (const entry of entries) {
    const date = new Date(`${entry.expires}T00:00:00Z`);
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(entry.expires) &&
      !Number.isNaN(date.getTime()) && date.toISOString().startsWith(entry.expires);
    const complete = [entry.package, entry.advisory, entry.reason].every(
      value => typeof value === "string" && value.trim()
    );
    if (!complete || !Number.isInteger(entry.issue) || !validDate) {
      throw new Error(`例外需包含 package、advisory、reason、issue 與 expires（YYYY-MM-DD）：${JSON.stringify(entry)}`);
    }
  }
  return entries;
}

/** 沿 via 鏈找出造成套件受影響的公告本體（npm 以套件名稱字串表示間接影響）。 */
function advisoriesOf(vulnerabilities, name, seen = new Set()) {
  if (seen.has(name)) return [];
  seen.add(name);
  return (vulnerabilities[name]?.via ?? []).flatMap(via =>
    typeof via === "string" ? advisoriesOf(vulnerabilities, via, seen) : [via]
  );
}

/** GHSA 編號是公告的穩定識別；沒有網址時退回 npm 的 source 編號。 */
const advisoryId = advisory => advisory.url?.split("/").pop() || String(advisory.source);

/** 比對報告與例外清單；`today` 為 YYYY-MM-DD，到期日當天仍有效。 */
export function evaluate(report, exceptions, today) {
  const errors = [];
  const warnings = [];
  const findings = new Map();
  const moderate = new Set();

  for (const [name, entry] of Object.entries(report.vulnerabilities)) {
    const advisories = advisoriesOf(report.vulnerabilities, name);
    for (const advisory of advisories) {
      if (advisory.severity === "moderate") {
        moderate.add(`${advisory.name} ${advisoryId(advisory)}（moderate）${advisory.title}`);
      }
    }
    if (!BLOCKING.includes(entry.severity)) continue;

    const blocking = advisories.filter(advisory => BLOCKING.includes(advisory.severity));
    if (blocking.length === 0) errors.push(`${name}：${entry.severity} 弱點追不到對應公告`);
    for (const advisory of blocking) {
      const key = `${advisory.name} ${advisoryId(advisory)}`;
      const finding = findings.get(key) ?? {
        package: advisory.name, id: advisoryId(advisory),
        severity: advisory.severity, title: advisory.title, affects: new Set(),
      };
      finding.affects.add(name);
      findings.set(key, finding);
    }
  }

  const matches = (exception, finding) =>
    exception.package === finding.package && exception.advisory === finding.id;

  for (const exception of exceptions) {
    const label = `${exception.package} ${exception.advisory}`;
    if (exception.expires < today) {
      errors.push(`例外已過期（${exception.expires}，#${exception.issue}）：${label}`);
    } else if (![...findings.values()].some(finding => matches(exception, finding))) {
      warnings.push(`未使用的例外，請移除：${label}`);
    }
  }

  for (const finding of findings.values()) {
    if (!exceptions.some(exception => exception.expires >= today && matches(exception, finding))) {
      errors.push(
        `${finding.severity}：${finding.package} ${finding.id} ${finding.title}` +
        `（影響 ${[...finding.affects].sort().join("、")}）`
      );
    }
  }

  return { errors, warnings, notes: [...moderate] };
}

/** 執行 npm audit；有弱點時 npm 以 1 結束，仍需讀取其輸出。 */
export function runAudit(directory, spawn = spawnSync) {
  const result = spawn("npm", ["audit", "--omit=dev", "--package-lock-only", "--json"], {
    cwd: directory, encoding: "utf8", timeout: 120_000, maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error || ![0, 1].includes(result.status)) {
    const reason = result.error?.message || result.stderr || result.signal || `結束碼 ${result.status}`;
    throw new Error(`npm audit 無法完成：${reason}`);
  }
  return result.stdout;
}

/** CLI 入口；回傳結束碼。 */
function main(argv) {
  const local = relative => fileURLToPath(new URL(relative, import.meta.url));
  const { values } = parseArgs({
    args: argv,
    options: {
      dir: { type: "string", default: local("../web") },
      exceptions: { type: "string", default: local("./audit-exceptions.json") },
      report: { type: "string" },
    },
  });
  const report = parseReport(values.report ? readFileSync(values.report, "utf8") : runAudit(values.dir));
  const exceptions = parseExceptions(readFileSync(values.exceptions, "utf8"));
  const { errors, warnings, notes } = evaluate(report, exceptions, new Date().toISOString().slice(0, 10));

  for (const note of notes) console.log(note);
  for (const warning of warnings) console.log(`::warning::${warning}`);
  for (const error of errors) console.log(`::error::${error}`);
  console.log(`正式環境依賴弱點檢查：${errors.length ? "失敗" : "通過"}（錯誤 ${errors.length}、警告 ${warnings.length}）`);
  return errors.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
