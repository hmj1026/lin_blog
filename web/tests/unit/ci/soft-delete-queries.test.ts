import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { SRC } from "./api-routes";

const SCHEMA_PATH = path.resolve(SRC, "../prisma/schema.prisma");
const READ_METHODS = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "findUnique",
  "findUniqueOrThrow",
  "count",
  "aggregate",
  "groupBy",
]);
const UNIQUE_METHODS = new Set(["findUnique", "findUniqueOrThrow"]);
const INCLUDE_DELETED_COMMENT = /\/\/\s*含已刪除：\S/;
const FILTER_MARKER = /\b(?:deletedAt|publicPostWhere)\b/;

/** 從 prisma/schema.prisma 自動解析所有帶 `deletedAt` 欄位的模型（單一事實來源）。 */
function loadSoftDeletableModels(): Set<string> {
  const schema = readFileSync(SCHEMA_PATH, "utf8");
  const models = new Set<string>();
  for (const match of schema.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)) {
    if (/\bdeletedAt\b/.test(match[2]!)) {
      const name = match[1]!;
      models.add(name[0]!.toLowerCase() + name.slice(1));
    }
  }
  return models;
}

function listSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listSourceFiles(full, out);
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** 找出包含 `node` 的最內層函式或方法節點，用來檢查同區塊的條件變數與 `.deletedAt` 過濾。 */
function enclosingFunction(node: ts.Node): ts.Node {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (
      ts.isFunctionDeclaration(current) ||
      ts.isFunctionExpression(current) ||
      ts.isArrowFunction(current) ||
      ts.isMethodDeclaration(current)
    ) {
      return current;
    }
    current = current.parent;
  }
  return node.getSourceFile();
}

/** 檢查呼叫行或前 2 行是否有明確標註「// 含已刪除：<原因>」。 */
function hasExplicitIncludeDeletedComment(lines: string[], lineIndex: number): boolean {
  const start = Math.max(0, lineIndex - 2);
  for (let i = start; i <= lineIndex; i++) {
    if (INCLUDE_DELETED_COMMENT.test(lines[i] ?? "")) return true;
  }
  return false;
}

/** 檢查 `where` 或查詢選項引數中使用的識別字／輔助函式是否在同一檔案中明確包含 `deletedAt` 或 `publicPostWhere`。 */
function referencesFilteredBinding(arg: ts.Expression, sourceFile: ts.SourceFile, fnNode: ts.Node): boolean {
  const names = new Set<string>();
  if (ts.isIdentifier(arg)) {
    names.add(arg.text);
  } else if (ts.isObjectLiteralExpression(arg)) {
    for (const prop of arg.properties) {
      if (ts.isSpreadAssignment(prop) && ts.isIdentifier(prop.expression)) {
        names.add(prop.expression.text);
      } else if (ts.isShorthandPropertyAssignment(prop) && prop.name.text === "where") {
        names.add("where");
      } else if (ts.isPropertyAssignment(prop) && prop.name.getText(sourceFile) === "where") {
        const init = prop.initializer;
        if (ts.isIdentifier(init)) names.add(init.text);
        else if (ts.isCallExpression(init) && ts.isIdentifier(init.expression)) names.add(init.expression.text);
        else if (ts.isObjectLiteralExpression(init)) {
          for (const inner of init.properties) {
            if (ts.isSpreadAssignment(inner)) {
              if (ts.isIdentifier(inner.expression)) names.add(inner.expression.text);
              else if (ts.isCallExpression(inner.expression) && ts.isIdentifier(inner.expression.expression)) {
                names.add(inner.expression.expression.text);
              }
            }
          }
        }
      }
    }
  }
  if (names.size === 0) return false;

  const hasDefinitionWithFilter = (scope: ts.Node): boolean => {
    let found = false;
    const helperNames = new Set<string>();
    const visit = (node: ts.Node) => {
      if (found) return;
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && names.has(node.name.text) && node.initializer) {
        const initText = node.initializer.getText(sourceFile);
        if (FILTER_MARKER.test(initText)) {
          found = true;
          return;
        }
        // 允許一層區域轉換，例如 `const where = toWhere(filter)` 或 `buildListWhere(params)`
        if (ts.isCallExpression(node.initializer) && ts.isIdentifier(node.initializer.expression)) {
          helperNames.add(node.initializer.expression.text);
        }
      } else if (ts.isFunctionDeclaration(node) && node.name && names.has(node.name.text)) {
        if (FILTER_MARKER.test(node.getText(sourceFile))) found = true;
      }
      ts.forEachChild(node, visit);
    };
    visit(scope);
    if (found || helperNames.size === 0) return found;
    const visitHelpers = (node: ts.Node) => {
      if (found) return;
      if (ts.isFunctionDeclaration(node) && node.name && helperNames.has(node.name.text)) {
        if (FILTER_MARKER.test(node.getText(sourceFile))) found = true;
      } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && helperNames.has(node.name.text) && node.initializer) {
        if (FILTER_MARKER.test(node.initializer.getText(sourceFile))) found = true;
      }
      ts.forEachChild(node, visitHelpers);
    };
    visitHelpers(sourceFile);
    return found;
  };

  return hasDefinitionWithFilter(fnNode) || hasDefinitionWithFilter(sourceFile);
}

/** 找出原始碼中所有未明確交代 `deletedAt` 處理方式的軟刪除模型讀取查詢。 */
export function findUnguardedSoftDeleteReads(filePath: string, text: string, models: Set<string>): string[] {
  const sourceFile = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true);
  const lines = text.split("\n");
  const problems: string[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const receiver = node.expression.expression;
      if (READ_METHODS.has(method) && ts.isPropertyAccessExpression(receiver) && models.has(receiver.name.text)) {
        const lineIndex = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line;
        const arg = node.arguments[0];
        const argText = arg ? arg.getText(sourceFile) : "";
        const fnNode = enclosingFunction(node);

        const guardedByArg = FILTER_MARKER.test(argText);
        const guardedByBinding = arg ? referencesFilteredBinding(arg, sourceFile, fnNode) : false;
        const guardedByUniquePostCheck =
          UNIQUE_METHODS.has(method) && /\.deletedAt\b/.test(fnNode.getText(sourceFile));
        const guardedByComment = hasExplicitIncludeDeletedComment(lines, lineIndex);

        if (!guardedByArg && !guardedByBinding && !guardedByUniquePostCheck && !guardedByComment) {
          problems.push(`${filePath}:${lineIndex + 1} ${receiver.getText(sourceFile)}.${method}(...)`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return problems;
}

describe("軟刪除模型的讀取查詢必須明確處理 deletedAt", () => {
  const models = loadSoftDeletableModels();

  it("從 schema.prisma 讀出所有軟刪除模型", () => {
    expect(models.size).toBeGreaterThanOrEqual(10);
    expect([...models]).toEqual(expect.arrayContaining(["post", "category", "tag", "industry", "role", "user", "upload", "contactInquiry"]));
  });

  it("所有 src/ 的軟刪除模型讀取皆排除 deletedAt 或標註「// 含已刪除：原因」", () => {
    const violations = listSourceFiles(SRC).flatMap((file) => {
      const rel = path.relative(path.resolve(SRC, ".."), file);
      return findUnguardedSoftDeleteReads(rel, readFileSync(file, "utf8"), models);
    });

    expect(
      violations,
      "讀取軟刪除模型時請加上 `deletedAt: null`（或共用 `publicPostWhere`）；若刻意包含已刪除資料（例如垃圾桶、衝突檢查、歷史名稱），請在查詢上方加上「// 含已刪除：<原因>」",
    ).toEqual([]);
  });

  it.each([
    [
      "漏掉 deletedAt 的標籤查詢（舊 findBySlugOrName）",
      `export const f = (v: string) => prisma.tag.findMany({ where: { OR: [{ slug: v }, { name: v }] } });`,
    ],
    [
      "排程發佈回讀漏掉 deletedAt",
      `export const f = (ids: string[]) => prisma.post.findMany({ where: { id: { in: ids }, status: "PUBLISHED" } });`,
    ],
    [
      "組合 where 變數卻未含 deletedAt",
      `export const f = (id: string) => { const where = { id }; return prisma.post.findMany({ where }); };`,
    ],
    [
      "只寫「// 含已刪除：」但沒有說明原因",
      `// 含已刪除：\nexport const f = () => prisma.category.findMany();`,
    ],
  ])("擋下：%s", (_label, code) => {
    expect(findUnguardedSoftDeleteReads("src/test.ts", code, models)).toHaveLength(1);
  });

  it.each([
    ["明確排除 deletedAt", `export const f = () => prisma.post.findMany({ where: { deletedAt: null } });`],
    ["使用 publicPostWhere", `export const f = () => prisma.post.findMany({ where: publicPostWhere(new Date()) });`],
    ["透過含 deletedAt 的區域 where 變數", `export const f = () => { const where = { deletedAt: null }; return prisma.post.count({ where }); };`],
    ["findUnique 後於同函式檢查 deletedAt", `export const f = async (slug: string) => { const p = await prisma.post.findUnique({ where: { slug } }); return p && !p.deletedAt ? p : null; };`],
    ["明確註明含已刪除與原因", `// 含已刪除：後台垃圾桶清單須顯示已刪除項目\nexport const f = () => prisma.category.findMany();`],
  ])("不誤報：%s", (_label, code) => {
    expect(findUnguardedSoftDeleteReads("src/test.ts", code, models)).toEqual([]);
  });
});
