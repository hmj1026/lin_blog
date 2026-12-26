import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { API, PUBLIC_WRITES, ROUTE_FILES, SRC, WRITE_METHODS } from "./api-routes";

/**
 * 靜態檢查：寫入方法必須經由 `guardedRoute`（統一權限、同源、no-store 與安全錯誤信封）。
 * 是否確實依結果拒絕由 `api-write-behavior.test.ts` 驗證。
 * `handleTaxonomyPatch` 是 categories 與 tags 共用的 PATCH，本身另有一項檢查。
 */
const GUARDS = new Set(["guardedRoute", "handleTaxonomyPatch"]);

const parse = (file: string, text = readFileSync(file, "utf8")) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

function callsGuard(node: ts.Node): boolean {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && GUARDS.has(node.expression.text)) return true;
  return ts.forEachChild(node, (child) => callsGuard(child) || undefined) ?? false;
}

const isExported = (node: ts.Node) =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false);

/** 匯出的名稱與實作；`export { x as POST }` 與轉匯出無法追到實作，一律視為未檢查。 */
function exportsOf(source: ts.SourceFile): [string, ts.Node | undefined][] {
  return source.statements.flatMap((statement): [string, ts.Node | undefined][] => {
    if (ts.isFunctionDeclaration(statement) && isExported(statement)) return [[statement.name?.text ?? "", statement]];
    if (ts.isVariableStatement(statement) && isExported(statement)) {
      return statement.declarationList.declarations.map((declaration) => [declaration.name.getText(), declaration.initializer]);
    }
    if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      return statement.exportClause.elements.map((element) => [element.name.text, undefined]);
    }
    return [];
  });
}

const unguarded = ROUTE_FILES.flatMap((file) =>
  exportsOf(parse(path.join(API, file)))
    .filter(([method, body]) => WRITE_METHODS.has(method) && !(body && callsGuard(body)))
    .map(([method]) => `${file} ${method}`),
);

describe("API 寫入端點的同源檢查", () => {
  it("後台寫入端點一律使用 guardedRoute（不可裸用 requireSameOrigin 繞過 no-store 與安全錯誤記錄）", () => {
    const missing = unguarded.filter((endpoint) => !(endpoint in PUBLIC_WRITES));

    expect(
      missing,
      "後台寫入端點請改用 guardedRoute(request, 權限, 事件, 處理函式)（src/lib/server/guarded-route.ts）；確定是公開端點才列入 PUBLIC_WRITES 並附理由",
    ).toEqual([]);
  });

  it("裸呼叫 requireSameOrigin 不算通過", () => {
    const source = parse("route.ts", `export async function POST(request: Request) {
      const denied = requireSameOrigin(request);
      if (denied) return denied;
      return Response.json({});
    }`);

    expect(callsGuard(exportsOf(source)[0]![1]!)).toBe(false);
  });

  it("公開清單沒有多餘項目", () => {
    expect(Object.keys(PUBLIC_WRITES).filter((endpoint) => !unguarded.includes(endpoint))).toEqual([]);
  });

  it("註解與字串裡的呼叫不算通過", () => {
    const source = parse("route.ts", `export async function POST() {
      // return guardedRoute(request, "posts:write", "x", handle);
      /* requireSameOrigin(request) */
      return "guardedRoute()";
    }`);

    expect(callsGuard(exportsOf(source)[0]![1]!)).toBe(false);
  });

  it("共用的分類法 PATCH 使用 guardedRoute", () => {
    const source = parse(path.join(SRC, "lib/server/taxonomy-patch.ts"));
    const [, handler] = exportsOf(source).find(([name]) => name === "handleTaxonomyPatch")!;

    expect(handler!.getText()).toContain("return guardedRoute(request, config.permission,");
  });
});
