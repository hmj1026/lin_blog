import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

// ADR-0008：公開頁的 HTML 由所有訪客共用，不可在伺服器端讀取登入狀態或個別請求資料
const sessionImport = {
  name: "@/lib/auth",
  message: "Public pages are shared cache: read the session in the browser via /api/session/admin-entry (ADR-0008)",
};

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
                "UI layer MUST NOT import a module's infrastructure; use the read facade (server-queries) or the module's *UseCases singleton",
            },
            {
              group: ["@/modules/*/domain", "@/modules/*/domain/**"],
              message:
                "UI layer MUST NOT import a module's domain; use the read facade (server-queries), the *UseCases singleton, the module's public index barrel, or its client-safe client.ts barrel (pure domain re-exports only)",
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
];

export default config;
