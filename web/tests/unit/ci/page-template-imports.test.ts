// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/** 模組以 "@/…" 表示；目錄的 index 保留 "/index"，相對路徑才解析得對。 */
type Module = { id: string; source: string };
type Read = (name: string) => Module | null;

/** 會讀資料或讀請求內容的模組。 */
const FORBIDDEN = [
  /^@\/lib\/server-queries(\/|$)/,
  /^@\/lib\/server(\/|$)/,
  /^@\/lib\/frontend\/public-settings$/,
  /^@\/components\/discovery\/streamed-post-discovery-panel$/,
  /^next\/headers$/,
];

const parse = (source: string) => ts.createSourceFile("x.tsx", source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);

const resolve = (from: string, specifier: string) =>
  specifier.startsWith(".") ? path.posix.join(path.posix.dirname(from), specifier) : specifier;

const isImportCall = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;

function visitAll(node: ts.Node, visit: (child: ts.Node) => void) {
  visit(node);
  ts.forEachChild(node, (child) => visitAll(child, visit));
}

/** 只匯入型別的敘述在編譯後不存在。 */
function isTypeOnly(node: ts.ImportDeclaration | ts.ExportDeclaration) {
  if (ts.isExportDeclaration(node)) {
    return node.isTypeOnly || (!!node.exportClause && ts.isNamedExports(node.exportClause)
      && node.exportClause.elements.every((item) => item.isTypeOnly));
  }
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  return !clause.name && !!clause.namedBindings && ts.isNamedImports(clause.namedBindings)
    && clause.namedBindings.elements.every((item) => item.isTypeOnly);
}

function analyze(source: string) {
  const file = parse(source);
  const [first] = file.statements;
  const client = !!first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === "use client";
  const fixed: string[] = [];
  const lazy: string[] = [];
  let dynamicName: string | undefined;
  let plainDynamic = true;
  visitAll(file, (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && !isTypeOnly(node)
      && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      fixed.push(node.moduleSpecifier.text);
      if (node.moduleSpecifier.text === "next/dynamic" && ts.isImportDeclaration(node)) dynamicName = node.importClause?.name?.text;
    }
    if (isImportCall(node) && ts.isStringLiteral(node.arguments[0])) lazy.push(node.arguments[0].text);
    // 多傳選項（ssr、loading）或改用物件寫法都不算
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === dynamicName) {
      plainDynamic &&= node.arguments.length === 1 && ts.isArrowFunction(node.arguments[0]);
    }
  });
  return { client, fixed, lazy, usesDynamic: !!dynamicName, plainDynamic };
}

/** 依原始碼判斷：匯入鏈上碰到的讀取模組。 */
function readingImports(entry: string, read: Read): string[] {
  const seen = new Set<string>();
  const found = new Set<string>();
  const visit = (name: string) => {
    const module = read(name);
    if (!module || seen.has(module.id)) return;
    seen.add(module.id);
    const { fixed, lazy } = analyze(module.source);
    for (const target of [...fixed, ...lazy].map((specifier) => resolve(module.id, specifier))) {
      if (FORBIDDEN.some((pattern) => pattern.test(target))) found.add(target);
      else visit(target);
    }
  };
  visit(entry);
  return [...found];
}

/** 依原始碼判斷：版型範本匯入鏈上，有哪些寫法會讓瀏覽器程式進到每一頁。 */
function eagerClientModules(entry: string, read: Read): string[] {
  const seen = new Set<string>();
  const found = new Set<string>();
  const visit = (name: string) => {
    const module = read(name);
    if (!module || seen.has(module.id)) return;
    seen.add(module.id);
    const { client, fixed, lazy, usesDynamic, plainDynamic } = analyze(module.source);
    const targets = (specifiers: string[]) => specifiers.map((specifier) => resolve(module.id, specifier));
    if (!client) {
      // 伺服器端的 import() 不會切開瀏覽器程式，一併往下查
      targets([...fixed, ...lazy]).forEach(visit);
      return;
    }
    // 載入檔只靠 import() 取得元件，匯入鏈到此為止；套件（next/dynamic 等）不在此列
    const isLoader = usesDynamic && !targets(fixed).some((target) => target.startsWith("@/"));
    if (!isLoader) found.add(module.id);
    else if (!plainDynamic) found.add(`${module.id}：dynamic 只能傳匯入函式`);
  };
  visit(entry);
  return [...found];
}

const LAYOUT_INDEX = "@/components/layouts/index";

/** LAYOUT_COMPONENTS 各版型 templates 實際登錄的模組。 */
function registeredTemplates(indexSource: string): string[] {
  const imports = new Map<string, string>();
  const locals = new Map<string, ts.Node>();
  let registry: ts.ObjectLiteralExpression | undefined;
  visitAll(parse(indexSource), (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const { name, namedBindings } = node.importClause ?? {};
      const bindings = !namedBindings ? [] : ts.isNamespaceImport(namedBindings)
        ? [namedBindings.name] : namedBindings.elements.map((item) => item.name);
      for (const binding of [name, ...bindings]) if (binding) imports.set(binding.text, node.moduleSpecifier.text);
    }
    if (ts.isFunctionDeclaration(node) && node.name) locals.set(node.name.text, node);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      locals.set(node.name.text, node.initializer);
      if (node.name.text === "LAYOUT_COMPONENTS" && ts.isObjectLiteralExpression(node.initializer)) registry = node.initializer;
    }
  });
  const literal = (node: ts.Node | undefined): ts.ObjectLiteralExpression => {
    if (node && ts.isObjectLiteralExpression(node) && !node.properties.some(ts.isSpreadAssignment)) return node;
    throw new Error("LAYOUT_COMPONENTS 與各版型必須直接寫成物件實字（不展開），才能檢查登錄了哪些範本");
  };

  const found = new Set<string>();
  const seen = new Set<string>();
  const collect = (node: ts.Node) => visitAll(node, (child) => {
    if (isImportCall(child) && ts.isStringLiteral(child.arguments[0])) found.add(resolve(LAYOUT_INDEX, child.arguments[0].text));
    if (!ts.isIdentifier(child) || seen.has(child.text)) return;
    seen.add(child.text);
    const specifier = imports.get(child.text);
    if (specifier) found.add(resolve(LAYOUT_INDEX, specifier));
    else if (locals.has(child.text)) collect(locals.get(child.text)!);
  });
  for (const layout of literal(registry).properties) {
    for (const property of literal(ts.isPropertyAssignment(layout) ? layout.initializer : undefined).properties) {
      if (property.name && ts.isIdentifier(property.name) && property.name.text === "templates") {
        collect(ts.isPropertyAssignment(property) ? property.initializer : property.name);
      }
    }
  }
  return [...found];
}

/** 以假的檔案內容組成讀取函式；鍵是模組名稱，目錄 index 以 "…/index" 為鍵。 */
const reader = (modules: Record<string, string>): Read => (name) => {
  const id = [name, `${name}/index`].find((key) => key in modules);
  return id ? { id, source: modules[id] } : null;
};

const loader = (options = "") => `"use client";\nimport dynamic from "next/dynamic";\nexport const Lazy = dynamic(() => import("./widget")${options});`;
const WIDGET = "\"use client\";\nexport function Widget() { return null; }";
const ENTRY = "@/x/entry";

describe("版型範本的瀏覽器程式要延遲載入", () => {
  const modules = {
    "@/x/widget": WIDGET,
    "@/x/lazy": loader(),
    "@/x/server": "import { Widget } from \"./widget\";\nexport const Server = Widget;",
    "@/x/barrel": "export { Widget } from \"./widget\";",
    "@/x/dir/index": "export { Inner } from \"./inner\";",
    "@/x/dir/inner": "\"use client\";\nexport const Inner = () => null;",
  };
  const eager = (entry: string, extra: Record<string, string> = {}) =>
    eagerClientModules(ENTRY, reader({ ...modules, ...extra, [ENTRY]: entry }));

  it.each([
    ["直接匯入", "import { Widget } from \"./widget\";", "@/x/widget"],
    ["經由伺服器元件間接匯入", "import { Server } from \"@/x/server\";", "@/x/widget"],
    ["經由轉匯出", "import { Widget } from \"@/x/barrel\";", "@/x/widget"],
    ["目錄 index 內的相對路徑", "import { Inner } from \"./dir\";", "@/x/dir/inner"],
    ["伺服器端的 import() 不會切開", "export const load = () => import(\"./widget\");", "@/x/widget"],
  ])("擋得下：%s", (_name, code, found) => {
    expect(eager(code)).toEqual([found]);
  });

  it.each([
    ["ssr: false", loader(", { ssr: false }")],
    ["loading", loader(", { loading: () => null }")],
    ["物件寫法", "\"use client\";\nimport dynamic from \"next/dynamic\";\nexport const Lazy = dynamic({ loader: () => import(\"./widget\"), ssr: false });"],
    ["改名匯入", "\"use client\";\nimport lazy from \"next/dynamic\";\nexport const Lazy = lazy(() => import(\"./widget\"), { ssr: false });"],
  ])("擋下載入檔的 %s", (_name, source) => {
    expect(eager("import { Lazy } from \"./bad\";", { "@/x/bad": source })).toEqual(["@/x/bad：dynamic 只能傳匯入函式"]);
  });

  it.each([
    ["透過 next/dynamic 的載入檔", "import { Lazy } from \"./lazy\";"],
    ["只匯入型別", "import type { Widget } from \"./widget\";"],
    ["具名匯入全是型別", "import { type Widget } from \"./widget\";"],
    ["套件", "import Link from \"next/link\";"],
  ])("放行：%s", (_name, code) => {
    expect(eager(code)).toEqual([]);
  });
});

describe("內頁範本不查資料", () => {
  const modules = {
    "@/x/server": "export { postsQueries } from \"@/lib/server-queries\";",
    "@/components/post-page": "import { StreamedPostDiscoveryPanel } from \"@/components/discovery/streamed-post-discovery-panel\";",
    "@/x/dir/index": "export * from \"./inner\";",
    "@/x/dir/inner": "import { cookies } from \"next/headers\";",
  };
  const reading = (entry: string, id = ENTRY) => readingImports(id, reader({ ...modules, [id]: entry }));

  it.each([
    ["讀取入口", "import { postsQueries } from \"@/lib/server-queries\";", "@/lib/server-queries"],
    ["伺服器讀取模組", "import { getActiveLayout } from \"@/lib/server/storefront\";", "@/lib/server/storefront"],
    ["公開設定讀取", "import { readPublicSettings } from \"@/lib/frontend/public-settings\";", "@/lib/frontend/public-settings"],
    ["會查資料的探索面板", "import { StreamedPostDiscoveryPanel } from \"@/components/discovery/streamed-post-discovery-panel\";", "@/components/discovery/streamed-post-discovery-panel"],
    ["讀 cookie 與標頭", "import { cookies } from \"next/headers\";", "next/headers"],
    ["轉匯出", "export { postsQueries } from \"@/lib/server-queries\";", "@/lib/server-queries"],
    ["動態匯入", "const load = () => import(\"@/lib/server/storefront\");", "@/lib/server/storefront"],
    ["中介模組的轉匯出", "import { postsQueries } from \"./server\";", "@/lib/server-queries"],
    ["路由層的文章模組", "import { postTemplateProps } from \"@/components/post-page\";", "@/components/discovery/streamed-post-discovery-panel"],
    ["目錄 index 之後的相對匯入", "import { x } from \"./dir\";", "next/headers"],
  ])("擋得下：%s", (_name, code, found) => {
    expect(reading(code)).toEqual([found]);
  });

  it("相對路徑先解析再比對", () => {
    expect(reading("import { x } from \"../../lib/server-queries\";", "@/components/templates/x")).toEqual(["@/lib/server-queries"]);
  });

  it("只匯入型別不算", () => {
    expect(reading("import type { DiscoverySearchResult } from \"@/lib/server-queries\";")).toEqual([]);
  });
});

describe("版型登錄的範本", () => {
  const index = (entry: string, extra = "") => `import { A } from "@/notebook/a";\nimport * as more from "./more";\n${extra}\nexport const LAYOUT_COMPONENTS: Record<string, unknown> = { NOTEBOOK: ${entry} };`;

  it.each([
    ["逐頁登錄", index("{ Header, templates: { postList: A } }"), ["@/notebook/a"]],
    ["另外宣告的物件", index("{ templates }", "const templates = { postList: A };"), ["@/notebook/a"]],
    ["相對路徑與命名空間", index("{ templates: { contact: more.Contact } }"), ["@/components/layouts/more"]],
    ["行內匯入", index("{ templates: { post: () => import(\"@/notebook/post\") } }"), ["@/notebook/post"]],
    ["沒有登錄", index("{ Header }"), []],
  ])("找得出%s", (_name, source, found) => {
    expect(registeredTemplates(source)).toEqual(found);
  });

  it.each([["展開其他物件", index("{ ...more.notebook }")], ["整個版型來自別處", index("more.notebook")]])("無法判讀的寫法直接失敗：%s", (_name, source) => {
    expect(() => registeredTemplates(source)).toThrow("物件實字");
  });
});

const SRC = path.join(process.cwd(), "src");

const readModule: Read = (name) => {
  if (!name.startsWith("@/")) return null;
  for (const id of [name, `${name}/index`]) {
    for (const extension of [".tsx", ".ts", ""]) {
      const file = path.join(SRC, `${id.slice(2)}${extension}`);
      if (existsSync(file) && statSync(file).isFile()) return { id, source: readFileSync(file, "utf8") };
    }
  }
  return null;
};

const modulesUnder = (pattern: RegExp) => readdirSync(path.join(SRC, "components"), { recursive: true, encoding: "utf8" })
  .map((file) => file.split(path.sep).join("/"))
  .filter((file) => pattern.test(file))
  .map((file) => `@/components/${file.replace(/\.tsx?$/, "")}`);

describe("現有範本", () => {
  const shared = modulesUnder(/^templates\/.*\.tsx?$/).filter((name) => name !== "@/components/templates/index");
  const inFolders = modulesUnder(/^layouts\/[^/]+\/templates\/.*\.tsx?$/);
  const registered = () => registeredTemplates(readModule("@/components/layouts")!.source);

  it("沒有匯入讀取模組", () => {
    expect(shared).toContain("@/components/templates/post-detail");
    const violations = [...shared, ...inFolders, ...registered()].flatMap((entry) =>
      readingImports(entry, readModule).map((name) => `${entry} 帶入 ${name}`));
    expect(violations, "範本不查資料：請由路由讀取後以 props 傳入（型別見 components/templates/types.ts）").toEqual([]);
  });

  it("版型範本沒有直接帶入瀏覽器程式", () => {
    // 資料夾裡的瀏覽器元件本身不是起點，從匯入它的範本往下查
    const entries = [...inFolders.filter((name) => !/^\s*["']use client["']/.test(readModule(name)!.source)), ...registered()];
    const violations = entries.flatMap((entry) => eagerClientModules(entry, readModule).map((name) => `${entry} 帶入 ${name}`));
    expect(violations, "請在 \"use client\" 的載入檔以 next/dynamic 匯入（不加任何選項），範本改匯入載入檔").toEqual([]);
  });
});
