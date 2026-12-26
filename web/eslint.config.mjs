import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

// ADR-0008：公開頁的 HTML 由所有訪客共用，不可在伺服器端讀取登入狀態或個別請求資料
const sessionImport = {
  name: "@/lib/auth",
  message: "Public pages are shared cache: read the session in the browser via /api/session/admin-entry (ADR-0008)",
};

// 重複發生過的錯誤；tests/unit/ci/repeat-mistake-lint.test.ts 以過去的錯誤驗證。
/** catch 內視為已處理：往外拋、記錄、交給共用回應，或把錯誤顯示給使用者。 */
const REPORTED = [
  "ThrowStatement",
  "CallExpression[callee.object.name=/^(logger|console)$/]",
  "CallExpression[callee.name=/^(handleApiError|failure|warn)$/]",
  "CallExpression[callee.property.name='warn']",
  "CallExpression[callee.object.property.name='errors'][callee.property.name='push']", // 收集後一次回報
  "CallExpression[callee.name=/^(set[A-Z]|show[A-Z]|on\\w*Error|toast|fail$)/]", // 畫面上顯示錯誤
]
  .map((selector) => `:has(${selector})`)
  .join(", ");
/** try 內只解析 JSON：失敗原因就是格式錯誤，不需記錄。 */
const PARSE_ONLY =
  "[block.body.length=1]:has(CallExpression[callee.object.name!='Response'][callee.property.name=/^(json|parse)$/])";
const SWALLOWED_ERROR =
  "錯誤被吞掉：請用 logger.error(\"<模組>.<動作>_failed\", { … })（@/lib/logger）記錄；API route 請 return handleApiError(error)（@/lib/api-utils）；或往外拋出";

const swallowedError = [
  { selector: `TryStatement:not(${PARSE_ONLY}) > CatchClause:not(${REPORTED})`, message: SWALLOWED_ERROR },
  {
    selector: `CallExpression[callee.property.name='catch']:not([callee.object.callee.property.name='json']) > :function:not(${REPORTED})`,
    message: SWALLOWED_ERROR,
  },
];
const LOCAL_TIME =
  "伺服器跑 UTC、瀏覽器時區不一，日期會差 8 小時或差一天：顯示請用 formatTaipeiDateTime／formatTaipeiDate，datetime-local 欄位用 parseTaipeiDateTimeInput，以 UTC 為準的日期鍵用 utcDateKey（@/lib/format）";
/** 已有唯一做法、不可各自重寫的運算。 */
const ownedElsewhere = [
  {
    selector: "TemplateElement[value.raw=/^(?:https?:\\/\\/[^/]+)?\\u002F(blog|category|tag|cases|life)\\u002F$/]",
    message: "不要自行拼接網址，代稱會漏掉編碼：請用 postPath／categoryPath／tagPath／casePath／lifePath（@/lib/utils/url）",
  },
  {
    selector: "CallExpression[callee.object.name='Math'][callee.property.name='ceil'] > BinaryExpression[operator='/'][right.name=/pageSize/i]",
    message: "不要自行計算分頁，超過總頁數時會回傳空清單：請用 loadPage（@/lib/pagination-utils）",
  },
  {
    selector: "ImportDeclaration[source.value='@/lib/utils/sanitize']",
    message: "不要自行選擇消毒函式，內容模式與消毒必須一致：請用 sanitizeContentByMode 或 prepareForRender（@/lib/content-pipeline）",
  },
  {
    selector:
      "CallExpression[callee.property.name=/^((get|set)(FullYear|Month|Date|Day|Hours|Minutes|Seconds)|toLocale(Date|Time)String|toDateString|toTimeString)$/]",
    message: LOCAL_TIME,
  },
  { selector: "CallExpression[callee.property.name='toLocaleString'][callee.object.type='NewExpression'][callee.object.callee.name='Date']", message: LOCAL_TIME },
  { selector: "CallExpression[callee.property.name=/^(slice|split|substring)$/][callee.object.callee.property.name='toISOString']", message: LOCAL_TIME },
];
/** 除了寫進日誌，任何錯誤的原文都不可往外送。 */
const rawErrorMessage = {
  selector:
    "ConditionalExpression[test.operator='instanceof'][test.right.name='Error'] > MemberExpression.consequent[property.name='message']:not(CallExpression[callee.object.name='logger'] *)",
  message:
    "錯誤原文是瀏覽器或資料庫的英文訊息，可能含內部資訊：畫面請用 requestErrorMessage(error, \"<動作>失敗\")（@/lib/api-client）；伺服器只回傳 ApiException 的訊息（@/lib/errors），其他記錄到 logger",
};
/** hydration 前點擊會落空：可點擊的原生按鈕必須有停用條件，或直接使用內建閘門的元件。 */
const ungatedButton = {
  selector: "JSXOpeningElement[name.name='button']:has(> JSXAttribute[name.name='onClick']):not(:has(> JSXAttribute[name.name='disabled']))",
  message: "React 接手前點擊會落空：請用 Button，或沒有外觀的 PlainButton（@/components/ui/button），兩者在 hydration 完成前自動停用",
};
const OWNERS = ["src/lib/api-client.ts", "src/lib/format.ts", "src/lib/logger.ts", "src/lib/utils/url.ts", "src/lib/pagination-utils.ts", "src/lib/content-pipeline/**"];
const shared = [...swallowedError, ...ownedElsewhere, rawErrorMessage, ungatedButton];
const readsThroughFacade = {
  selector: "ImportSpecifier[imported.name=/UseCases$/]",
  message: "頁面與元件請從 @/lib/server-queries 讀取，同一請求才不會重複查詢；寫入請由 API route 呼叫 *UseCases",
};
const droppedClickPromise = {
  selector:
    "JSXOpeningElement[name.name='Button'] > JSXAttribute[name.name='onClick'] > JSXExpressionContainer > ArrowFunctionExpression > UnaryExpression[operator='void']",
  message: "不要用 void 丟掉操作的 Promise，否則連點會重複送出：請寫成 onClick={() => save()}，讓 Button 在完成前忽略後續點擊",
};
const CACHED_CATCH = "快取頁不可攔截讀取錯誤，否則回退內容會被當成正常頁面保存：請讓錯誤往外拋（ADR-0008）";
/** Prisma 錯誤碼（P2002／P2025）只應在模組 infrastructure/prisma 層轉換，不可外洩到路由或共用伺服器層。 */
const prismaErrorCodeLeak = {
  selector: "Literal[value=/^P20(?:02|25)$/]",
  message: "不要在 API 路由或 lib/server 判斷 Prisma 錯誤碼：請在對應模組的 infrastructure/prisma/ 內轉成結構化結果或 ApiException（@/lib/errors）",
};

/** 同名規則會整個覆蓋前一段，因此每段都列出完整的限制。 */
const restrict = (files, selectors, ignores = []) => ({
  files,
  ignores,
  rules: { "no-restricted-syntax": ["error", ...selectors] },
});

/**
 * ESLint 9 Flat Config
 * 由 legacy .eslintrc.json + .eslintignore 遷移；overrides 逐條對應：
 * ADR-0003 Clean Architecture 依賴規則（UI / App Router / application / domain）。
 */
const config = [
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "next-env.d.ts",
    ],
  },
  ...coreWebVitals,
  ...typescript,
  {
    files: ["src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "@/lib/db", message: "UI layer MUST NOT depend on Prisma/db; call a module use case instead" },
            { name: "@prisma/client", message: "UI layer MUST NOT depend on Prisma types" },
            sessionImport,
          ],
          patterns: [
            {
              group: ["@/modules/*/infrastructure", "@/modules/*/infrastructure/**"],
              message:
                "UI layer MUST NOT import a module's infrastructure; use the read facade (@/lib/server-queries)",
            },
            {
              group: ["@/modules/*/domain", "@/modules/*/domain/**"],
              message:
                "UI layer MUST NOT import a module's domain; use the read facade (@/lib/server-queries), the module's public index barrel, or its client-safe client.ts barrel (pure domain re-exports only)",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/app/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "@/lib/db", message: "App Router adapter MUST NOT import Prisma/db; call a module use case instead" },
            { name: "@prisma/client", message: "App Router adapter MUST NOT depend on Prisma types" },
          ],
          patterns: [
            {
              group: ["@/modules/*/infrastructure", "@/modules/*/infrastructure/**"],
              message:
                "App Router adapter MUST NOT import a module's infrastructure; use the read facade (server-queries) or the module's *UseCases singleton",
            },
            {
              group: ["@/modules/*/domain", "@/modules/*/domain/**"],
              message:
                "App Router adapter MUST NOT import a module's domain; use the read facade (server-queries), the *UseCases singleton, the module's public index barrel, or its client-safe client.ts barrel (pure domain re-exports only)",
            },
          ],
        },
      ],
    },
  },
  {
    // flat config 後面的同名規則會整個覆蓋前面的，需重複 App Router 的限制
    files: ["src/app/(frontend)/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "@/lib/db", message: "App Router adapter MUST NOT import Prisma/db; call a module use case instead" },
            { name: "@prisma/client", message: "App Router adapter MUST NOT depend on Prisma types" },
            sessionImport,
            {
              name: "next/headers",
              importNames: ["cookies", "headers"],
              message: "Public pages must stay cacheable: cookies()/headers() make the route dynamic (ADR-0008)",
            },
          ],
          patterns: [
            {
              group: ["@/modules/*/infrastructure", "@/modules/*/infrastructure/**"],
              message:
                "App Router adapter MUST NOT import a module's infrastructure; use the read facade (server-queries) or the module's *UseCases singleton",
            },
            {
              group: ["@/modules/*/domain", "@/modules/*/domain/**"],
              message:
                "App Router adapter MUST NOT import a module's domain; use the read facade (server-queries), the *UseCases singleton, the module's public index barrel, or its client-safe client.ts barrel (pure domain re-exports only)",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/modules/**/application/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@prisma/client",
              message:
                "application layer MUST NOT depend on Prisma types; define ports and inject implementations from the composition root",
            },
          ],
          patterns: [
            { group: ["next/*", "react", "react-dom"], message: "application layer MUST remain framework-free (no Next.js/React)" },
          ],
        },
      ],
    },
  },
  {
    files: ["src/modules/**/domain/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "@/lib/db", message: "domain layer MUST NOT depend on Prisma/db" },
            { name: "@prisma/client", message: "domain layer MUST NOT depend on Prisma types" },
            { name: "server-only", message: "domain layer MUST remain framework-free (no server-only)" },
          ],
          patterns: [{ group: ["next/*", "react", "react-dom"], message: "domain layer MUST NOT depend on Next.js/React" }],
        },
      ],
    },
  },
  restrict(["src/**/*.{ts,tsx}"], swallowedError),
  restrict(["src/**/*.{ts,tsx}"], shared, OWNERS),
  restrict(["src/modules/**/*.{ts,tsx}"], [
    ...shared,
    {
      selector: "ImportDeclaration[source.value=/^@\\u002Fmodules\\u002F[^\\u002F]+\\u002F(domain|infrastructure)/]",
      message: "不可匯入其他模組的 domain 或 infrastructure：請用該模組的 index.ts，或由該模組另外匯出一個入口；自己的檔案用相對路徑",
    },
  ]),
  restrict(["src/lib/server/**/*.ts"], [...shared, prismaErrorCodeLeak]),
  restrict(
    ["src/app/api/**/*.ts"],
    [
      ...shared,
      prismaErrorCodeLeak,
      {
        selector: "CallExpression[callee.object.name=/^(Next)?Response$/][callee.property.name='json']",
        message: "不要自行組回應格式，前端只認共用信封：請用 jsonOk、jsonError 或 handleApiError（@/lib/api-utils）",
      },
    ],
    // 供主機排程腳本使用，失敗時仍須回傳各工作的結果
    ["src/app/api/cron/publish-scheduled/route.ts"],
  ),
  restrict(
    ["src/components/**/*.{ts,tsx}", "src/app/**/{page,layout,sitemap,robots}.{ts,tsx}"],
    [...shared, readsThroughFacade, droppedClickPromise],
  ),
  restrict(
    ["src/components/admin/**/*.tsx"],
    [
      ...shared,
      readsThroughFacade,
      droppedClickPromise,
      {
        selector: "JSXOpeningElement[name.name='table']:not(:has(JSXAttribute[name.name='className'] > Literal[value=/sr-only/]))",
        message: "後台表格請用 AdminTable（@/components/admin/table），否則窄螢幕無法以鍵盤捲動",
      },
    ],
    ["src/components/admin/table.tsx"],
  ),
  restrict(
    [
      "src/app/(frontend)/layout.tsx",
      "src/app/(frontend)/{home,category,tag}/**/*.{ts,tsx}",
      "src/app/(frontend)/blog/\\[slug\\]/**/*.{ts,tsx}",
      "src/components/layouts/**/*.{ts,tsx}",
    ],
    [
      ...shared,
      readsThroughFacade,
      { selector: "CatchClause", message: CACHED_CATCH },
      { selector: "CallExpression[callee.property.name='catch']", message: CACHED_CATCH },
    ],
  ),
  {
    files: ["tests/e2e/**/*.spec.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name='boundingBox']",
          message: "分開量測會得到不同時間點的版面：請用 readBoxes（tests/e2e/helpers/layout.ts）一次讀取所有元素",
        },
        {
          selector: "CallExpression[callee.property.name='focus'], CallExpression[callee.property.name='press']:not([callee.object.property.name='keyboard'])",
          message: "React 接手前按鍵會落空：請用 focusWhenHydrated 或 pressWhenHydrated（tests/e2e/helpers/hydration.ts）",
        },
        {
          selector: "CallExpression[callee.property.name='waitForTimeout']",
          message: "不要固定等待：請等待明確訊號，例如 expect(locator)、expect.poll，或 helpers/scroll-observation.ts",
        },
        {
          selector: "CallExpression[callee.property.name='waitForLoadState'] > Literal[value='networkidle']",
          message: "網路閒置不代表頁面可互動：請等待控制項可用；要證明沒有送出請求時用 waitForNoPendingRequests（helpers/network.ts）",
        },
      ],
    },
  },
];

export default config;
