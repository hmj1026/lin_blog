import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** 記錄當時狀況的文件不隨程式更新，不檢查。 */
const HISTORICAL_DOCS = /^(CHANGELOG\.md$|docs\/(adr|knowledge|superpowers)\/|openspec\/|web\/reviews\/|\.)/;

/** 文件提到的框架名稱與 web/package.json 的套件。 */
const FRAMEWORKS = { "Next.js": "next", React: "react", Prisma: "@prisma/client" };

const CODE_ROOTS = ["web/", "docs/", "scripts/", "nginx/", "openspec/", ".github/"];
const WEB_ROOTS = ["src/", "tests/", "prisma/", "scripts/", "app/", "public/"];
const PATH = /^[\w@.()[\]/-]+\/[\w@.()[\]-]+\.(?:tsx?|mjs|cjs|js|jsx|json|ya?ml|sh|md|prisma|sql|css|conf)$/;
/** 只寫檔名而沒有目錄；僅限程式檔，避免誤判產出物與設定範例。 */
const FILE_NAME = /^[\w-]+(?:\.[\w-]+)*\.(?:tsx?|mjs)$/;
/** git 忽略的本機文件，CI 看不到。 */
const LOCAL_ONLY = /^docs\/private\//;

/**
 * 找出文件裡指向不存在檔案的路徑、不存在的 npm script，以及與 package.json 不符的框架版本。
 * @param {string} file 文件相對 repo 根目錄的路徑
 * @param {string} text 文件內容
 * @param {{ files: string[], manifest: { scripts: object, dependencies: object } }} repo git 追蹤的檔案與 web/package.json
 * @returns {{ line: number, message: string }[]}
 */
export function checkDocument(file, text, { files, manifest }) {
  const problems = [];
  const paths = new Set(files);
  const names = new Set(files.map((entry) => path.posix.basename(entry)));
  text.split("\n").forEach((content, index) => {
    const report = (message) => problems.push({ line: index + 1, message });

    for (const [, code] of content.matchAll(/`([^`\s]+)`/g)) {
      const target = code.replace(/^\.\//, "").replace(/^@\//, "web/src/").replace(/:\d+(-\d+)?$/, "");
      if (FILE_NAME.test(target) && !names.has(target)) report(`找不到名為 ${code} 的檔案；請改為目前的檔案路徑，或刪除這段敘述`);
      if (!PATH.test(target) || LOCAL_ONLY.test(target)) continue;
      const candidates = [target, path.posix.join(path.posix.dirname(file), target)];
      if (WEB_ROOTS.some((root) => target.startsWith(root))) candidates.push(`web/${target}`);
      else if (!CODE_ROOTS.some((root) => target.startsWith(root))) continue;
      if (!candidates.some((candidate) => paths.has(candidate))) report(`找不到 ${code}；請改為目前的檔案路徑，或刪除這段敘述`);
    }

    for (const [, script] of content.matchAll(/\bnpm run ([\w:-]+)/g)) {
      if (!(script in manifest.scripts)) report(`web/package.json 沒有「${script}」這個 script`);
    }

    for (const [name, dependency] of Object.entries(FRAMEWORKS)) {
      const actual = manifest.dependencies[dependency].match(/\d+/)[0];
      const mention = new RegExp(`(?<![\\w.])${name.replace(".", "\\.")} (\\d+)(?!\\d)`, "g");
      for (const [, major] of content.matchAll(mention)) {
        if (major !== actual) report(`${name} 目前是 ${actual}，文件寫 ${major}`);
      }
    }
  });
  return problems;
}

/**
 * 找出沒有議題編號的 TODO／FIXME。
 * @param {string} text 檔案內容
 * @returns {{ line: number, message: string }[]}
 */
export function checkTodos(text) {
  return text.split("\n").flatMap((content, index) =>
    /(?:\/\/|\/\*|\*|#|<!--)\s*(?:TODO|FIXME)\b/.test(content) && !/#\d+/.test(content)
      ? [{ line: index + 1, message: "TODO 需附議題編號，例如「TODO(#123): …」；不打算做就刪除" }]
      : []
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(import.meta.dirname, "..");
  const read = (file) => readFileSync(path.join(root, file), "utf8");
  // 含尚未加入 git 的新檔案，讓提交前在本機執行的結果與 CI 相同。
  const files = execFileSync("git", ["-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
    .split("\0")
    .filter((file) => file && existsSync(path.join(root, file)));
  const repo = { files, manifest: JSON.parse(read("web/package.json")) };

  const documents = files.filter((file) => file.endsWith(".md") && !HISTORICAL_DOCS.test(file));
  const sources = files.filter((file) => /^(web|scripts|\.github)\/.*\.(tsx?|m?js|cjs|ya?ml|sh|css|prisma)$/.test(file));
  const problems = [
    ...documents.flatMap((file) => checkDocument(file, read(file), repo).map((problem) => ({ file, ...problem }))),
    ...sources.flatMap((file) => checkTodos(read(file)).map((problem) => ({ file, ...problem }))),
  ];

  for (const { file, line, message } of problems) console.log(`::error file=${file},line=${line}::${file}:${line} ${message}`);
  console.log(`已檢查 ${documents.length} 份文件、${sources.length} 個程式檔，${problems.length} 個問題`);
  if (problems.length > 0) process.exitCode = 1;
}
