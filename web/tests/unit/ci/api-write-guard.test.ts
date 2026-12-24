import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../../../src");
const API = path.join(SRC, "app/api");
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
/** `handleTaxonomyPatch` 是 categories 與 tags 共用的 PATCH，本身另有一項檢查。 */
const GUARDS = new Set(["requireAdminMutation", "requireSameOrigin", "guardedRoute", "handleTaxonomyPatch"]);

/** 不需後台同源檢查的公開寫入端點；新增項目必須附理由。 */
const PUBLIC_WRITES: Record<string, string> = {
  "analytics/views/route.ts POST": "訪客瀏覽統計，不使用登入身分",
  "auth/[...nextauth]/route.ts POST": "NextAuth 自行檢查 CSRF token",
  "contact/route.ts POST": "訪客送出合作聯絡，以 CAPTCHA 與限流保護",
  "cron/publish-scheduled/route.ts POST": "排程器以 CRON_SECRET 驗證，沒有 Origin",
  "newsletter/confirm/route.ts POST": "訂閱者以信件內的憑證確認",
  "newsletter/manage-request/route.ts POST": "訪客索取管理連結，以 CAPTCHA 與限流保護",
  "newsletter/subscribe/route.ts POST": "訪客訂閱，以 CAPTCHA 與限流保護",
  "newsletter/unsubscribe/route.ts POST": "郵件用戶端一鍵退訂，以憑證驗證",
};

const parse = (file: string) => ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);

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

const unguarded = readdirSync(API, { recursive: true, encoding: "utf8" })
  .filter((file) => path.basename(file) === "route.ts")
  .flatMap((file) =>
    exportsOf(parse(path.join(API, file)))
      .filter(([method, body]) => WRITE_METHODS.has(method) && !(body && callsGuard(body)))
      .map(([method]) => `${file.split(path.sep).join("/")} ${method}`),
  );

describe("API 寫入端點的同源檢查", () => {
  it("後台寫入端點使用 requireAdminMutation（或 requireSameOrigin、guardedRoute）", () => {
    const missing = unguarded.filter((endpoint) => !(endpoint in PUBLIC_WRITES));

    expect(
      missing,
      "後台寫入端點請改用 requireAdminMutation(request, 權限)（src/lib/server/admin-mutation.ts）；確定是公開端點才列入 PUBLIC_WRITES 並附理由",
    ).toEqual([]);
  });

  it("公開清單沒有多餘項目", () => {
    expect(Object.keys(PUBLIC_WRITES).filter((endpoint) => !unguarded.includes(endpoint))).toEqual([]);
  });

  it("共用的分類法 PATCH 使用 requireAdminMutation", () => {
    const source = parse(path.join(SRC, "lib/server/taxonomy-patch.ts"));
    const [, handler] = exportsOf(source).find(([name]) => name === "handleTaxonomyPatch")!;

    expect(handler!.getText()).toContain("await requireAdminMutation(request, config.permission)");
  });
});
